const crypto = require("crypto");
const readline = require("readline");
const { promisify } = require("util");
const db = require("../db");

const scryptAsync = promisify(crypto.scrypt);

function ask(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  return new Promise(resolve => rl.question(question, answer => {
    rl.close();
    resolve(answer);
  }));
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const key = await scryptAsync(password, salt, 64, {
    N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024
  });
  return `scrypt$${salt}$${Buffer.from(key).toString("hex")}`;
}

async function main() {
  const username = (process.argv[2] || "").trim();

  if (!username) {
    console.error("Usage: node scripts/set-legacy-password.js <username>");
    process.exitCode = 1;
    return;
  }

  const password = await ask("New password (8–128 characters): ");

  if (password.length < 8 || password.length > 128) {
    console.error("Password must contain 8–128 characters.");
    process.exitCode = 1;
    return;
  }

  const passwordHash = await hashPassword(password);
  const [result] = await db.execute(
    `UPDATE users
     SET password_hash = ?
     WHERE username = ? AND password_hash IS NULL`,
    [passwordHash, username]
  );

  if (result.affectedRows === 1) {
    console.log(`Password set for legacy account "${username}". Existing progress was preserved.`);
  } else {
    console.log("No legacy account without a password was found for that username.");
  }
}

main()
  .catch(error => {
    console.error("Unable to update legacy account:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.end();
  });
