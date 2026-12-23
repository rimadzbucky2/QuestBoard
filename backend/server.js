const express = require("express");
const crypto = require("crypto");
const path = require("path");
const { promisify } = require("util");

const db = require("./db");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const FRONTEND_DIR = path.join(__dirname, "..", "frontend");
const SESSION_COOKIE = "qb_session";
const SESSION_DURATION_SECONDS = 7 * 24 * 60 * 60;
const SESSION_DURATION_MS = SESSION_DURATION_SECONDS * 1000;
const scryptAsync = promisify(crypto.scrypt);

app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));

function sendError(res, status, code, message) {
  return res.status(status).json({ success: false, code, message });
}

function parseCookies(header = "") {
  const cookies = {};

  header.split(";").forEach(part => {
    const separator = part.indexOf("=");
    if (separator < 0) return;

    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();

    if (!name) return;

    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = "";
    }
  });

  return cookies;
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;

  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  return leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function cookieOptions() {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DURATION_SECONDS}${secure}`;
}

function setSessionCookie(res, token) {
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; ${cookieOptions()}`
  );
}

function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
  );
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = await scryptAsync(password, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024
  });

  return `scrypt$${salt}$${Buffer.from(derivedKey).toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== "string") return false;

  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;

  const [, salt, expectedHex] = parts;
  if (!/^[a-f0-9]{32}$/i.test(salt) || !/^[a-f0-9]{128}$/i.test(expectedHex)) {
    return false;
  }

  const actual = Buffer.from(
    await scryptAsync(password, salt, 64, {
      N: 16384,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024
    })
  );
  const expected = Buffer.from(expectedHex, "hex");

  return actual.length === expected.length &&
    crypto.timingSafeEqual(actual, expected);
}

function publicUser(row) {
  return {
    id: Number(row.id),
    username: row.username,
    level: Number(row.level),
    xp: Number(row.xp),
    coins: Number(row.coins)
  };
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(token);
  const csrfToken = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

  await db.execute(
    `INSERT INTO sessions (user_id, token_hash, csrf_token, expires_at)
     VALUES (?, ?, ?, ?)`,
    [userId, tokenHash, csrfToken, expiresAt]
  );

  return { token, csrfToken };
}

/* Attach an authenticated account to API requests using the HttpOnly cookie. */
async function attachSession(req, res, next) {
  try {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];

    req.auth = null;

    if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
      return next();
    }

    const [rows] = await db.execute(
      `SELECT
         s.id AS session_id,
         s.user_id,
         s.csrf_token,
         u.username,
         u.level,
         u.xp,
         u.coins
       FROM sessions s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?
         AND s.expires_at > NOW()
       LIMIT 1`,
      [hashToken(token)]
    );

    if (rows.length > 0) {
      const row = rows[0];
      req.auth = {
        sessionId: Number(row.session_id),
        userId: Number(row.user_id),
        csrfToken: row.csrf_token,
        user: publicUser(row)
      };
    }

    return next();
  } catch (error) {
    return next(error);
  }
}

function requireAuth(req, res, next) {
  if (!req.auth) {
    return sendError(res, 401, "AUTH_REQUIRED", "Please sign in to continue.");
  }
  return next();
}

function requireCsrf(req, res, next) {
  const suppliedToken = req.get("X-CSRF-Token");

  if (!req.auth || !safeEqual(suppliedToken, req.auth.csrfToken)) {
    return sendError(res, 403, "CSRF_INVALID", "Your session token is invalid. Refresh and try again.");
  }

  return next();
}

const api = express.Router();
api.use(attachSession);

api.get("/health", async (req, res) => {
  await db.query("SELECT 1");
  res.json({ success: true, database: "connected" });
});

/* AUTH — registration creates a password hash and starts a session. */
api.post("/auth/register", async (req, res) => {
  const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body.password === "string" ? req.body.password : "";

  if (!/^[a-zA-Z0-9_.-]{3,50}$/.test(username)) {
    return sendError(
      res,
      400,
      "INVALID_USERNAME",
      "Username must be 3–50 characters and use only letters, numbers, dots, underscores, or hyphens."
    );
  }

  if (password.length < 8 || password.length > 128) {
    return sendError(res, 400, "INVALID_PASSWORD", "Password must contain 8–128 characters.");
  }

  const passwordHash = await hashPassword(password);

  try {
    const [result] = await db.execute(
      "INSERT INTO users (username, password_hash) VALUES (?, ?)",
      [username, passwordHash]
    );

    const [rows] = await db.execute(
      "SELECT id, username, level, xp, coins FROM users WHERE id = ? LIMIT 1",
      [result.insertId]
    );

    const session = await createSession(result.insertId);
    setSessionCookie(res, session.token);

    return res.status(201).json({
      success: true,
      user: publicUser(rows[0]),
      csrfToken: session.csrfToken
    });
  } catch (error) {
    if (error.code === "ER_DUP_ENTRY") {
      return sendError(res, 409, "USERNAME_TAKEN", "That username is already registered.");
    }
    throw error;
  }
});

api.post("/auth/login", async (req, res) => {
  const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body.password === "string" ? req.body.password : "";

  if (!username || !password) {
    return sendError(res, 400, "MISSING_CREDENTIALS", "Enter your username and password.");
  }

  const [rows] = await db.execute(
    `SELECT id, username, password_hash, level, xp, coins
     FROM users
     WHERE username = ?
     LIMIT 1`,
    [username]
  );

  if (rows.length === 0) {
    return sendError(res, 401, "INVALID_CREDENTIALS", "Username or password is incorrect.");
  }

  const account = rows[0];

  if (!account.password_hash) {
    return sendError(
      res,
      409,
      "LEGACY_ACCOUNT_PASSWORD_REQUIRED",
      "This account predates password authentication and needs a password to be set locally."
    );
  }

  const validPassword = await verifyPassword(password, account.password_hash);
  if (!validPassword) {
    return sendError(res, 401, "INVALID_CREDENTIALS", "Username or password is incorrect.");
  }

  // Create a fresh server-side session after successful credential verification.
  const session = await createSession(account.id);
  setSessionCookie(res, session.token);

  return res.json({
    success: true,
    user: publicUser(account),
    csrfToken: session.csrfToken
  });
});

api.get("/auth/me", (req, res) => {
  if (!req.auth) {
    return res.json({ success: true, authenticated: false });
  }

  return res.json({
    success: true,
    authenticated: true,
    user: req.auth.user,
    csrfToken: req.auth.csrfToken
  });
});

api.post("/auth/logout", requireAuth, requireCsrf, async (req, res) => {
  await db.execute("DELETE FROM sessions WHERE id = ?", [req.auth.sessionId]);
  clearSessionCookie(res);
  return res.json({ success: true });
});

/* QUESTS — all operations are scoped to the signed-in user's ID. */
api.get("/quests", requireAuth, async (req, res) => {
  const completedFilter = req.query.completed ?? "0";
  let sql = `
    SELECT id, user_id, title, xp_reward, coin_reward, completed, created_at
    FROM quests
    WHERE user_id = ?
  `;
  const params = [req.auth.userId];

  if (completedFilter === "0" || completedFilter === "1") {
    sql += " AND completed = ?";
    params.push(Number(completedFilter));
  } else if (completedFilter !== "all") {
    return sendError(res, 400, "INVALID_FILTER", "completed must be 0, 1, or all.");
  }

  sql += " ORDER BY created_at DESC, id DESC";

  const [quests] = await db.execute(sql, params);
  return res.json({ success: true, quests });
});

api.post("/quests", requireAuth, requireCsrf, async (req, res) => {
  const title = typeof req.body.title === "string" ? req.body.title.trim() : "";

  if (!title) {
    return sendError(res, 400, "INVALID_TITLE", "Quest title cannot be empty.");
  }

  if (title.length > 255) {
    return sendError(res, 400, "INVALID_TITLE", "Quest title must be 255 characters or fewer.");
  }

  const [result] = await db.execute(
    `INSERT INTO quests (user_id, title, xp_reward, coin_reward)
     VALUES (?, ?, 50, 10)`,
    [req.auth.userId, title]
  );

  const [rows] = await db.execute(
    `SELECT id, user_id, title, xp_reward, coin_reward, completed, created_at
     FROM quests
     WHERE id = ? AND user_id = ?
     LIMIT 1`,
    [result.insertId, req.auth.userId]
  );

  return res.status(201).json({ success: true, quest: rows[0] });
});

api.patch("/quests/:id/complete", requireAuth, requireCsrf, async (req, res) => {
  const questId = Number(req.params.id);

  if (!Number.isSafeInteger(questId) || questId < 1) {
    return sendError(res, 400, "INVALID_QUEST_ID", "Quest ID is invalid.");
  }

  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const [questRows] = await connection.execute(
      `SELECT id, user_id, title, xp_reward, coin_reward, completed
       FROM quests
       WHERE id = ? AND user_id = ?
       FOR UPDATE`,
      [questId, req.auth.userId]
    );

    if (questRows.length === 0) {
      await connection.rollback();
      return sendError(res, 404, "QUEST_NOT_FOUND", "Quest was not found.");
    }

    const quest = questRows[0];

    if (Number(quest.completed) === 1) {
      await connection.rollback();
      return sendError(res, 409, "QUEST_ALREADY_COMPLETED", "This quest has already been completed.");
    }

    const [userRows] = await connection.execute(
      "SELECT id, level, xp, coins FROM users WHERE id = ? FOR UPDATE",
      [req.auth.userId]
    );

    if (userRows.length === 0) {
      await connection.rollback();
      return sendError(res, 404, "USER_NOT_FOUND", "User account was not found.");
    }

    const user = userRows[0];
    const currentLevel = Number(user.level) || 1;
    let nextXp = Number(user.xp) + Number(quest.xp_reward);
    let nextLevel = currentLevel;
    const nextCoins = Number(user.coins) + Number(quest.coin_reward);

    // Preserve the existing QuestBoard progression rule:
    // reaching level * 100 XP advances one level and resets XP to zero.
    const leveledUp = nextXp >= currentLevel * 100;
    if (leveledUp) {
      nextLevel += 1;
      nextXp = 0;
    }

    await connection.execute(
      `UPDATE users
       SET level = ?, xp = ?, coins = ?
       WHERE id = ?`,
      [nextLevel, nextXp, nextCoins, req.auth.userId]
    );

    const [updateResult] = await connection.execute(
      `UPDATE quests
       SET completed = 1
       WHERE id = ? AND user_id = ? AND completed = 0`,
      [questId, req.auth.userId]
    );

    if (updateResult.affectedRows !== 1) {
      throw new Error("Quest completion could not be committed.");
    }

    await connection.commit();

    return res.json({
      success: true,
      quest: { id: questId, completed: true },
      reward: {
        xp: Number(quest.xp_reward),
        coins: Number(quest.coin_reward)
      },
      leveledUp,
      user: {
        id: Number(user.id),
        level: nextLevel,
        xp: nextXp,
        coins: nextCoins
      }
    });
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      console.error("Transaction rollback failed:", rollbackError);
    }
    throw error;
  } finally {
    connection.release();
  }
});

api.delete("/quests/:id", requireAuth, requireCsrf, async (req, res) => {
  const questId = Number(req.params.id);

  if (!Number.isSafeInteger(questId) || questId < 1) {
    return sendError(res, 400, "INVALID_QUEST_ID", "Quest ID is invalid.");
  }

  const [result] = await db.execute(
    "DELETE FROM quests WHERE id = ? AND user_id = ? AND completed = 0",
    [questId, req.auth.userId]
  );

  if (result.affectedRows !== 1) {
    return sendError(res, 404, "QUEST_NOT_FOUND", "Active quest was not found.");
  }

  return res.json({ success: true });
});

app.use("/api", api);

/* Serve the existing frontend and keep API requests on the same origin. */
app.use(express.static(FRONTEND_DIR));

app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return sendError(res, 404, "ROUTE_NOT_FOUND", "API endpoint was not found.");
  }
  return res.status(404).send("Page not found.");
});

app.use((error, req, res, next) => {
  console.error("Request error:", error);

  if (res.headersSent) return next(error);

  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    return sendError(res, 400, "INVALID_JSON", "Request body must contain valid JSON.");
  }

  return sendError(res, 500, "INTERNAL_ERROR", "An unexpected server error occurred.");
});

async function startServer() {
  try {
    await db.query("SELECT 1");
    await db.execute("DELETE FROM sessions WHERE expires_at <= NOW()");
    app.listen(PORT, () => {
      console.log(`QuestBoard running at http://localhost:${PORT}`);
      console.log("MySQL connection pool is ready.");
    });
  } catch (error) {
    console.error("Unable to connect to MySQL.");
    console.error("Check that MySQL is running and DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, and DB_NAME are correct.");
    console.error(error.message);
    process.exitCode = 1;
  }
}

startServer();
