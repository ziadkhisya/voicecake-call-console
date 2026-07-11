const { api, currentUser } = window.VoiceCake;

const usersState = { users: [], managers: [], actor: null, manageableRoles: [] };
const usersEls = {
  createForm: document.querySelector("#createUserForm"),
  username: document.querySelector("#newUsername"),
  displayName: document.querySelector("#newDisplayName"),
  role: document.querySelector("#newRole"),
  supervisor: document.querySelector("#newSupervisor"),
  supervisorField: document.querySelector("#newSupervisorField"),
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

function roleLabel(role) {
  return role ? role[0].toUpperCase() + role.slice(1) : "";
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
    const node = new Option(option.label, option.value, false, option.value === value);
    select.append(node);
  });
  wrapper.append(caption, select);
  return { wrapper, select };
}

function directors() {
  return usersState.users.filter((user) => user.role === "director" && user.status === "active");
}

function supervisorOptions(role) {
  if (role === "manager") {
    if (usersState.actor?.role === "owner") {
      return [
        { value: "", label: "Owner (direct)" },
        ...directors().map((user) => ({ value: user.id, label: user.displayName || user.username })),
      ];
    }
    return [{ value: usersState.actor?.id || "", label: "Director (you)" }];
  }
  if (role === "setter") {
    if (usersState.actor?.role === "manager") return [{ value: usersState.actor.id, label: "Manager (you)" }];
    return usersState.managers.map((user) => ({ value: user.id, label: user.displayName || user.username }));
  }
  return [];
}

function renderSelect(select, options, selected = "") {
  select.replaceChildren(...options.map((option) => new Option(option.label, option.value, false, option.value === selected)));
}

function syncCreateHierarchy() {
  const options = usersState.manageableRoles.map((role) => ({ value: role, label: roleLabel(role) }));
  const currentRole = options.some((option) => option.value === usersEls.role.value) ? usersEls.role.value : options[0]?.value || "setter";
  renderSelect(usersEls.role, options, currentRole);
  const supervisors = supervisorOptions(currentRole);
  renderSelect(usersEls.supervisor, supervisors);
  const needsSupervisor = supervisors.length > 1 || (supervisors.length === 1 && usersState.actor?.role !== "manager");
  usersEls.supervisorField.hidden = !supervisors.length || !needsSupervisor;
  usersEls.supervisor.required = needsSupervisor;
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
  const role = selectField("Role", user.role, ["owner", "director", "manager", "setter"].map((value) => ({ value, label: roleLabel(value) })));
  const status = selectField("Status", user.status, ["active", "disabled"].map((value) => ({ value, label: roleLabel(value) })));
  const email = field("Label (.test only)", user.email);
  const canChangeRole = usersState.actor?.role === "owner" && user.role !== "owner";
  role.select.disabled = !canChangeRole;

  const supervisor = selectField("Reports to", user.supervisorUserId || "", supervisorOptions(user.role));
  const updateSupervisor = () => {
    const choices = supervisorOptions(role.select.value);
    renderSelect(supervisor.select, choices, user.supervisorUserId || "");
    supervisor.wrapper.hidden = !choices.length || role.select.value === "director" || (usersState.actor?.role === "manager" && role.select.value === "setter");
    supervisor.select.disabled = usersState.actor?.role === "manager";
  };
  role.select.addEventListener("change", updateSupervisor);
  updateSupervisor();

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
        body: JSON.stringify({
          action: "update",
          id: user.id,
          username: username.input.value,
          displayName: displayName.input.value,
          role: role.select.value,
          status: status.select.value,
          email: email.input.value,
          supervisorUserId: supervisor.select.value,
        }),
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
      const response = await api("/api/users", { method: "POST", body: JSON.stringify({ action: "reset", id: user.id }) });
      showOneTimePassword(response.oneTimePassword);
    } catch (error) {
      showError(error.message);
    }
  });
  actions.append(save, reset);
  card.append(username.wrapper, displayName.wrapper, role.wrapper, status.wrapper, supervisor.wrapper, email.wrapper, actions);
  return card;
}

function renderUsers() {
  usersEls.list.replaceChildren(...usersState.users.map(accountCard));
  usersEls.status.textContent = `${usersState.users.length} account${usersState.users.length === 1 ? "" : "s"} in your scope`;
}

async function loadUsers() {
  const payload = await api("/api/users");
  usersState.users = payload.users || [];
  usersState.managers = payload.managers || [];
  usersState.manageableRoles = payload.manageableRoles || [];
  syncCreateHierarchy();
  renderUsers();
}

usersEls.role.addEventListener("change", syncCreateHierarchy);
usersEls.createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showError();
  try {
    const response = await api("/api/users", {
      method: "POST",
      body: JSON.stringify({
        action: "create",
        username: usersEls.username.value,
        displayName: usersEls.displayName.value,
        role: usersEls.role.value,
        supervisorUserId: usersEls.supervisor.value,
        email: usersEls.email.value,
      }),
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
  usersState.actor = await currentUser();
  if (!usersState.actor?.capabilities?.manageUsers) {
    usersEls.status.textContent = "Account management access required.";
    return;
  }
  await loadUsers();
}

init().catch((error) => showError(error.message));
