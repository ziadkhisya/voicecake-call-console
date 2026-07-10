const { api, currentUser } = window.VoiceCake;

const usersState = { users: [] };
const usersEls = {
  createForm: document.querySelector("#createUserForm"),
  username: document.querySelector("#newUsername"),
  displayName: document.querySelector("#newDisplayName"),
  role: document.querySelector("#newRole"),
  email: document.querySelector("#newEmail"),
  error: document.querySelector("#usersError"),
  status: document.querySelector("#usersStatus"),
  list: document.querySelector("#usersList"),
  oneTime: document.querySelector("#oneTimePassword"),
  oneTimeValue: document.querySelector("#oneTimePasswordValue"),
  copy: document.querySelector("#copyOneTimePassword"),
};

function showError(message = "") {
  usersEls.error.textContent = message;
  usersEls.error.classList.toggle("hidden", !message);
}

function showOneTimePassword(password) {
  usersEls.oneTimeValue.textContent = password || "";
  usersEls.oneTime.classList.toggle("hidden", !password);
}

function field(label, value) {
  const wrapper = document.createElement("label");
  wrapper.className = "field";
  const caption = document.createElement("span");
  caption.textContent = label;
  const input = document.createElement("input");
  input.value = value || "";
  input.autocomplete = "off";
  wrapper.append(caption, input);
  return { wrapper, input };
}

function selectField(label, value, options) {
  const wrapper = document.createElement("label");
  wrapper.className = "field";
  const caption = document.createElement("span");
  caption.textContent = label;
  const select = document.createElement("select");
  options.forEach((option) => {
    const node = document.createElement("option");
    node.value = option;
    node.textContent = option[0].toUpperCase() + option.slice(1);
    node.selected = option === value;
    select.append(node);
  });
  wrapper.append(caption, select);
  return { wrapper, select };
}

function accountCard(user) {
  const card = document.createElement("article");
  card.className = "vc-user-row";
  if (!user.username) {
    const note = document.createElement("p");
    note.textContent = `${user.displayName || user.email}: legacy external identity. Native password controls are unavailable.`;
    card.append(note);
    return card;
  }

  const username = field("Username", user.username);
  username.input.autocapitalize = "none";
  const displayName = field("Display name", user.displayName);
  const role = selectField("Role", user.role, ["setter", "manager", "owner"]);
  const status = selectField("Status", user.status, ["active", "disabled"]);
  const email = field("Label (.test only)", user.email);
  const actions = document.createElement("div");
  actions.className = "action-row";
  const save = document.createElement("button");
  save.type = "button";
  save.className = "secondary-btn";
  save.textContent = "Save";
  save.addEventListener("click", async () => {
    showError();
    try {
      await api("/api/users", {
        method: "POST",
        body: {
          action: "update",
          id: user.id,
          username: username.input.value,
          displayName: displayName.input.value,
          role: role.select.value,
          status: status.select.value,
          email: email.input.value,
        },
      });
      await loadUsers();
    } catch (error) {
      showError(error.message);
    }
  });
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "ghost-btn";
  reset.textContent = "Reset password";
  reset.addEventListener("click", async () => {
    showError();
    try {
      const response = await api("/api/users", { method: "POST", body: { action: "reset", id: user.id } });
      showOneTimePassword(response.oneTimePassword);
    } catch (error) {
      showError(error.message);
    }
  });
  actions.append(save, reset);
  card.append(username.wrapper, displayName.wrapper, role.wrapper, status.wrapper, email.wrapper, actions);
  return card;
}

function renderUsers() {
  usersEls.list.replaceChildren(...usersState.users.map(accountCard));
  usersEls.status.textContent = `${usersState.users.length} account${usersState.users.length === 1 ? "" : "s"}`;
}

async function loadUsers() {
  const payload = await api("/api/users");
  usersState.users = payload.users || [];
  renderUsers();
}

usersEls.createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showError();
  try {
    const response = await api("/api/users", {
      method: "POST",
      body: {
        action: "create",
        username: usersEls.username.value,
        displayName: usersEls.displayName.value,
        role: usersEls.role.value,
        email: usersEls.email.value,
      },
    });
    usersEls.createForm.reset();
    showOneTimePassword(response.oneTimePassword);
    await loadUsers();
  } catch (error) {
    showError(error.message);
  }
});

usersEls.copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(usersEls.oneTimeValue.textContent || "");
    usersEls.copy.textContent = "Copied";
  } catch (_) {
    usersEls.copy.textContent = "Copy unavailable";
  }
});

async function init() {
  const user = await currentUser();
  if (user?.role !== "owner") {
    usersEls.status.textContent = "Owner access required.";
    return;
  }
  await loadUsers();
}

init().catch((error) => showError(error.message));
