let state = {
  xp: 0,
  level: 1,
  coins: 0,
  quests: []
};

let currentUser = null;
let csrfToken = null;
let toastTimer = null;
let requestInProgress = false;
let completionInProgress = false;

/* NAVIGATION */
function go(page) {
  document.querySelectorAll(".page")
    .forEach(section => section.classList.remove("active"));

  const target = document.getElementById(page);
  if (!target) return;

  target.classList.add("active");

  if (page === "dashboard") {
    startDashboardIntro();
  }
}

function startDashboardIntro() {
  const dashboard = document.getElementById("dashboard");
  dashboard.classList.remove("is-entering");
  void dashboard.offsetWidth;
  dashboard.classList.add("is-entering");

  window.setTimeout(() => {
    dashboard.classList.remove("is-entering");
  }, 1250);
}

/* API CLIENT */
async function apiRequest(endpoint, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers || {});

  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrfToken) {
    headers.set("X-CSRF-Token", csrfToken);
  }

  const response = await fetch(endpoint, {
    ...options,
    method,
    headers,
    credentials: "same-origin"
  });

  let payload = {};
  const responseText = await response.text();

  if (responseText) {
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new Error("Server returned an unreadable response. Check the backend logs.");
    }
  }

  if (!response.ok) {
    const error = new Error(payload.message || `Request failed (${response.status}).`);
    error.status = response.status;
    error.code = payload.code;
    throw error;
  }

  return payload;
}

/* AUTH FEEDBACK */
function setAuthFeedback(elementId, message = "", type = "error") {
  const element = document.getElementById(elementId);
  if (!element) return;

  element.textContent = message;
  element.classList.toggle("success", type === "success");
}

/* AUTHENTICATION */
async function register() {
  if (requestInProgress) return;

  const username = document.getElementById("regUser").value.trim();
  const password = document.getElementById("regPass").value;

  setAuthFeedback("registerFeedback");

  if (!username || !password) {
    setAuthFeedback("registerFeedback", "Username and password are required.");
    return;
  }

  if (password.length < 8) {
    setAuthFeedback("registerFeedback", "Password must contain at least 8 characters.");
    return;
  }

  setAuthBusy(true);

  try {
    const result = await apiRequest("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ username, password })
    });

    csrfToken = result.csrfToken;
    await enterDashboard(result.user);
    showToast("Account created. Welcome to QuestBoard.");
  } catch (error) {
    setAuthFeedback("registerFeedback", error.message);
  } finally {
    setAuthBusy(false);
  }
}

async function login() {
  if (requestInProgress) return;

  const username = document.getElementById("loginUser").value.trim();
  const password = document.getElementById("loginPass").value;

  setAuthFeedback("loginFeedback");

  if (!username || !password) {
    setAuthFeedback("loginFeedback", "Enter your username and password.");
    return;
  }

  setAuthBusy(true);

  try {
    const result = await apiRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password })
    });

    csrfToken = result.csrfToken;
    await enterDashboard(result.user);
    showToast(`Welcome back, ${result.user.username}.`);
  } catch (error) {
    let message = error.message;

    if (error.code === "LEGACY_ACCOUNT_PASSWORD_REQUIRED") {
      message = "This is an older account without a password. Run the local password migration described in README.md.";
    }

    setAuthFeedback("loginFeedback", message);
  } finally {
    setAuthBusy(false);
  }
}

function setAuthBusy(isBusy) {
  requestInProgress = isBusy;

  document.querySelectorAll(".auth-submit").forEach(button => {
    button.disabled = isBusy;
    if (isBusy) {
      button.dataset.originalText = button.textContent.trim();
      button.textContent = "Please wait…";
    } else if (button.dataset.originalText) {
      // Restore the visible label from the page's original button copy.
      const isLogin = button.getAttribute("onclick") === "login()";
      button.innerHTML = isLogin
        ? 'Sign in <span aria-hidden="true">→</span>'
        : 'Create account <span aria-hidden="true">→</span>';
      delete button.dataset.originalText;
    }
  });
}

async function enterDashboard(user) {
  currentUser = user;
  state = {
    xp: Number(user.xp) || 0,
    level: Number(user.level) || 1,
    coins: Number(user.coins) || 0,
    quests: []
  };

  document.getElementById("userTitle").textContent = `Welcome ${user.username}`;
  updateUI();
  await loadQuests();
  go("dashboard");
}

async function restoreSession() {
  try {
    const result = await apiRequest("/api/auth/me");

    if (!result.authenticated) {
      go("landing");
      return;
    }

    csrfToken = result.csrfToken;
    await enterDashboard(result.user);
  } catch (error) {
    console.error("Unable to restore session:", error);
    go("landing");
    showToast("Could not connect to QuestBoard. Check that the Node.js server is running.", "error");
  }
}

async function logout() {
  try {
    if (currentUser) {
      await apiRequest("/api/auth/logout", { method: "POST" });
    }
  } catch (error) {
    console.error("Logout request failed:", error);
    showToast("Could not sign out from the server. Please try again.", "error");
    return;
  }

  currentUser = null;
  csrfToken = null;
  state = { xp: 0, level: 1, coins: 0, quests: [] };
  renderQuests();
  updateUI();
  document.getElementById("loginPass").value = "";
  go("landing");
}

/* SIDEBAR */
function toggleSidebar() {
  document.getElementById("sidebar").classList.toggle("collapsed");
}

function setActiveNavigation(index) {
  document.querySelectorAll(".nav-item").forEach((item, itemIndex) => {
    const isActive = itemIndex === index;
    item.classList.toggle("active", isActive);

    if (isActive) {
      item.setAttribute("aria-current", "page");
    } else {
      item.removeAttribute("aria-current");
    }
  });
}

function scrollDashboardTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
  setActiveNavigation(0);
}

function scrollToQuests() {
  document.getElementById("active-quests-heading")
    .scrollIntoView({ behavior: "smooth", block: "start" });
  setActiveNavigation(1);
}

function focusQuestComposer() {
  const section = document.getElementById("my-quests");
  const input = document.getElementById("questInput");

  section.scrollIntoView({ behavior: "smooth", block: "start" });
  setActiveNavigation(1);
  window.setTimeout(() => input.focus({ preventScroll: true }), 320);
}

/* QUEST API */
async function loadQuests() {
  const result = await apiRequest("/api/quests?completed=0");

  state.quests = result.quests.map(quest => ({
    id: Number(quest.id),
    title: quest.title,
    xp: Number(quest.xp_reward),
    coins: Number(quest.coin_reward),
    completed: Boolean(quest.completed)
  }));

  renderQuests();
}

async function addQuest() {
  if (!currentUser || requestInProgress) return;

  const input = document.getElementById("questInput");
  const feedback = document.getElementById("questFeedback");
  const title = input.value.trim();

  feedback.textContent = "";
  feedback.classList.remove("success");

  if (!title) {
    feedback.textContent = "Add a short description before creating your quest.";
    input.focus();
    return;
  }

  if (title.length > 255) {
    feedback.textContent = "Quest title must be 255 characters or fewer.";
    input.focus();
    return;
  }

  const button = document.querySelector(".quest-input .btn");
  button.disabled = true;

  try {
    const result = await apiRequest("/api/quests", {
      method: "POST",
      body: JSON.stringify({ title })
    });

    state.quests.push({
      id: Number(result.quest.id),
      title: result.quest.title,
      xp: Number(result.quest.xp_reward),
      coins: Number(result.quest.coin_reward),
      completed: false
    });

    input.value = "";
    feedback.textContent = "Quest saved to your account.";
    feedback.classList.add("success");

    renderQuests();
    input.focus();
    showToast("New quest saved.");
  } catch (error) {
    feedback.textContent = error.message;
    showToast(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

function renderQuests() {
  const list = document.getElementById("questList");
  list.innerHTML = "";

  state.quests.forEach(quest => {
    const card = document.createElement("article");
    card.className = "card quest-card";
    card.dataset.questId = String(quest.id);

    const details = document.createElement("div");
    details.className = "quest-details";

    const title = document.createElement("h4");
    title.textContent = quest.title;

    const reward = document.createElement("p");
    reward.textContent = `Reward  ·  +${quest.xp} XP  ·  +${quest.coins} coins`;

    details.append(title, reward);

    const completeButton = document.createElement("button");
    completeButton.className = "btn";
    completeButton.type = "button";
    completeButton.textContent = "Complete";
    completeButton.setAttribute("aria-label", `Complete quest: ${quest.title}`);
    completeButton.addEventListener("click", () => completeQuest(quest.id, card));

    card.append(details, completeButton);
    list.appendChild(card);
  });

  const count = state.quests.length;
  document.getElementById("activeQuestCount").textContent = `${count} active`;
  document.getElementById("sidebarQuestCount").textContent = count;
}

async function completeQuest(questId, card) {
  if (!currentUser || completionInProgress) return;

  const button = card.querySelector("button");
  if (!button || button.disabled) return;

  completionInProgress = true;
  document.querySelectorAll("#questList .quest-card button").forEach(item => {
    item.disabled = true;
  });
  button.textContent = "Saving…";

  try {
    const result = await apiRequest(`/api/quests/${encodeURIComponent(questId)}/complete`, {
      method: "PATCH"
    });

    card.classList.add("is-completing");
    await new Promise(resolve => window.setTimeout(resolve, 220));

    state.quests = state.quests.filter(quest => quest.id !== Number(questId));
    state.xp = Number(result.user.xp);
    state.level = Number(result.user.level);
    state.coins = Number(result.user.coins);

    updateUI();
    renderQuests();

    if (result.leveledUp) {
      showToast(`Level up! You're now level ${state.level}.`);
    } else {
      showToast(`Quest completed · +${result.reward.xp} XP · +${result.reward.coins} coins`);
    }
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    completionInProgress = false;
    document.querySelectorAll("#questList .quest-card button").forEach(item => {
      item.disabled = false;
    });
  }
}

/* UI */
function updateUI() {
  document.getElementById("xp").textContent = state.xp;
  document.getElementById("level").textContent = state.level;
  document.getElementById("level-display").textContent = state.level;
  document.getElementById("coins").textContent = state.coins;

  const threshold = state.level * 100;
  const percent = Math.min(100, (state.xp / threshold) * 100);

  document.getElementById("xpFill").style.width = `${percent}%`;

  const progressBar = document.querySelector(".xp-bar");
  progressBar.setAttribute("aria-valuenow", String(Math.round(percent)));
  document.getElementById("xpProgressLabel").textContent = `${state.xp} / ${threshold} XP`;
}

/* TOAST */
function showToast(message, type = "success") {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.toggle("is-error", type === "error");
  toast.classList.add("is-visible");

  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
  }, 3000);
}

/* KEYBOARD AND INITIALIZATION */
document.addEventListener("DOMContentLoaded", () => {
  const questInput = document.getElementById("questInput");

  questInput.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      addQuest();
    }
  });

  document.getElementById("loginPass").addEventListener("keydown", event => {
    if (event.key === "Enter") login();
  });

  document.getElementById("regPass").addEventListener("keydown", event => {
    if (event.key === "Enter") register();
  });

  restoreSession();
});
