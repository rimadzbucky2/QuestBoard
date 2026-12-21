let state = {
  xp: 0,
  level: 1,
  coins: 0,
  quests: []
};

let currentUser = null;
let toastTimer = null;

/* NAV */
function go(page) {
  document.querySelectorAll(".page")
    .forEach(p => p.classList.remove("active"));

  const target = document.getElementById(page);
  target.classList.add("active");

  if (page === "dashboard") {
    startDashboardIntro();
  }
}

/* DASHBOARD INTRO */
function startDashboardIntro() {
  const dashboard = document.getElementById("dashboard");
  dashboard.classList.remove("is-entering");

  // Restart the entrance sequence when the dashboard is opened.
  void dashboard.offsetWidth;
  dashboard.classList.add("is-entering");

  window.setTimeout(() => {
    dashboard.classList.remove("is-entering");
  }, 1250);
}

/* REGISTER (EXISTING AUTH FLOW) */
function register() {
  const user = document.getElementById("regUser").value;

  localStorage.setItem("qb_user", user);
  go("login");
}

/* LOGIN (EXISTING AUTH FLOW) */
function login() {
  const user = document.getElementById("loginUser").value;

  currentUser = user;

  state = {
    xp: 0,
    level: 1,
    coins: 0,
    quests: []
  };

  document.getElementById("userTitle").innerText = "Welcome " + user;

  updateUI();
  renderQuests();
  go("dashboard");
}

/* SIDEBAR */
function toggleSidebar() {
  document.getElementById("sidebar")
    .classList.toggle("collapsed");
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

/* QUEST */
function addQuest() {
  const input = document.getElementById("questInput");
  const feedback = document.getElementById("questFeedback");
  const title = input.value.trim();

  if (!title) {
    feedback.textContent = "Add a short description before creating your quest.";
    feedback.classList.remove("success");
    input.focus();
    return;
  }

  state.quests.push({
    title,
    xp: 50,
    coins: 10
  });

  input.value = "";
  feedback.textContent = "Quest added. You've got this.";
  feedback.classList.add("success");

  renderQuests();
  input.focus();
  showToast("New quest added to your list.");
}

/* RENDER */
function renderQuests() {
  const list = document.getElementById("questList");
  list.innerHTML = "";

  state.quests.forEach((q, i) => {
    const div = document.createElement("article");
    div.className = "card quest-card";

    const details = document.createElement("div");
    details.className = "quest-details";

    const title = document.createElement("h4");
    title.textContent = q.title;

    const reward = document.createElement("p");
    reward.textContent = `Reward  ·  +${q.xp} XP  ·  +${q.coins} coins`;

    details.append(title, reward);

    const completeButton = document.createElement("button");
    completeButton.className = "btn";
    completeButton.type = "button";
    completeButton.textContent = "Complete";
    completeButton.setAttribute("aria-label", `Complete quest: ${q.title}`);
    completeButton.addEventListener("click", () => completeQuest(i));

    div.append(details, completeButton);
    list.appendChild(div);
  });

  const count = state.quests.length;
  document.getElementById("activeQuestCount").textContent = `${count} active`;
  document.getElementById("sidebarQuestCount").textContent = count;
}

/* COMPLETE QUEST */
function completeQuest(i) {
  const q = state.quests[i];
  if (!q) return;

  const card = document.querySelectorAll("#questList .quest-card")[i];
  const completeButton = card?.querySelector("button");

  if (completeButton) {
    completeButton.disabled = true;
    completeButton.textContent = "Completed";
    card.classList.add("is-completing");
  }

  // Brief completion feedback before removing the task.
  window.setTimeout(() => {
    const questIndex = state.quests.indexOf(q);
    if (questIndex === -1) return;

    state.xp += q.xp;
    state.coins += q.coins;
    state.quests.splice(questIndex, 1);

    let leveledUp = false;
    if (state.xp >= state.level * 100) {
      state.xp = 0;
      state.level++;
      leveledUp = true;
    }

    updateUI();
    renderQuests();

    if (leveledUp) {
      showToast(`Level up! You're now level ${state.level}.`);
    } else {
      showToast(`Quest completed · +${q.xp} XP · +${q.coins} coins`);
    }
  }, 220);
}

/* UI */
function updateUI() {
  document.getElementById("xp").innerText = state.xp;
  document.getElementById("level").innerText = state.level;
  document.getElementById("level-display").innerText = state.level;
  document.getElementById("coins").innerText = state.coins;

  const threshold = state.level * 100;
  const percent = (state.xp / threshold) * 100;
  document.getElementById("xpFill").style.width = percent + "%";

  const progressBar = document.querySelector(".xp-bar");
  progressBar.setAttribute("aria-valuenow", Math.round(percent));
  document.getElementById("xpProgressLabel").textContent = `${state.xp} / ${threshold} XP`;
}

/* TOAST FEEDBACK */
function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("is-visible");

  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
  }, 2600);
}

/* KEYBOARD SUPPORT */
document.addEventListener("DOMContentLoaded", () => {
  const questInput = document.getElementById("questInput");

  questInput.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      addQuest();
    }
  });
});

/* LOGOUT */
function logout() {
  currentUser = null;
  go("landing");
}
