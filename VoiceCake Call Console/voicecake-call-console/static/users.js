const { api, currentUser } = window.VoiceCake;

const usersState = { users: [], managers: [], actor: null, manageableRoles: [], editingUser: null };
const usersEls = {
  search: document.querySelector("#usersSearch"),
  roleFilter: document.querySelector("#usersRoleFilter"),
  statusFilter: document.querySelector("#usersStatusFilter"),
  openCreate: document.querySelector("#openCreateUser"),
  error: document.querySelector("#usersError"),
  status: document.querySelector("#usersStatus"),
  list: document.querySelector("#usersList"),
  empty: document.querySelector("#usersEmpty"),
  dialog: document.querySelector("#userDialog"),
  form: document.querySelector("#userForm"),
  dialogTitle: document.querySelector("#userDialogTitle"),
  dialogDescription: document.querySelector("#userDialogDescription"),
  dialogError: document.querySelector("#userDialogError"),
  closeDialog: document.querySelector("#closeUserDialog"),
  cancelDialog: document.querySelector("#cancelUserDialog"),
  submit: document.querySelector("#submitUser"),
  username: document.querySelector("#userUsername"),
  displayName: document.querySelector("#userDisplayName"),
  role: document.querySelector("#userRole"),
  statusField: document.querySelector("#userStatusField"),
  accountStatus: document.querySelector("#userStatus"),
  supervisor: document.querySelector("#userSupervisor"),
  supervisorField: document.querySelector("#userSupervisorField"),
  email: document.querySelector("#userEmail"),
  passwordDialog: document.querySelector("#passwordDialog"),
  passwordTitle: document.querySelector("#passwordDialogTitle"),
  passwordDescription: document.querySelector("#passwordDialogDescription"),
  passwordAccount: document.querySelector("#passwordAccount"),
  oneTimeValue: document.querySelector("#oneTimePasswordValue"),
  copy: document.querySelector("#copyOneTimePassword"),
  closePassword: document.querySelector("#closePasswordDialog"),
  donePassword: document.querySelector("#donePasswordDialog"),
};

const icons = {
  edit: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 20h9"></path><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"></path></svg>',
  key: '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"></circle><path d="m11 12 8-8 2 2-2 2 2 2-3 3-2-2-2 2"></path></svg>',
};

function setError(element, message = "") {
  element.textContent = message;
  element.classList.toggle("hidden", !message);
}

function roleLabel(role) {
  return role ? role[0].toUpperCase() + role.slice(1) : "";
}

function initials(user) {
  const parts = String(user.displayName || user.username || "User").trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 3).map((part) => part[0]).join("").toUpperCase();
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

function supervisorName(user) {
  if (!user.supervisorUserId) return user.role === "manager" ? "Owner (direct)" : "—";
  const supervisor = usersState.users.find((candidate) => candidate.id === user.supervisorUserId)
    || usersState.managers.find((candidate) => candidate.id === user.supervisorUserId);
  return supervisor?.displayName || supervisor?.username || "Assigned supervisor";
}

function syncDialogHierarchy() {
  const choices = supervisorOptions(usersEls.role.value);
  const selected = choices.some((option) => option.value === usersEls.supervisor.value)
    ? usersEls.supervisor.value
    : usersState.editingUser?.supervisorUserId || "";
  renderSelect(usersEls.supervisor, choices, selected);
  const fixedManager = usersState.actor?.role === "manager" && usersEls.role.value === "setter";
  usersEls.supervisorField.hidden = !choices.length || fixedManager;
  usersEls.supervisor.disabled = fixedManager;
  usersEls.supervisor.required = usersEls.role.value === "setter" && choices.length > 0;
}

function accountPayload(user, overrides = {}) {
  return {
    action: "update",
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    email: user.email,
    supervisorUserId: user.supervisorUserId || "",
    ...overrides,
  };
}

async function updateUser(user, overrides) {
  await api("/api/users", { method: "POST", body: JSON.stringify(accountPayload(user, overrides)) });
  await loadUsers();
}

function cell(label, text, className = "") {
  const td = document.createElement("td");
  td.dataset.label = label;
  td.className = className;
  td.textContent = text || "—";
  return td;
}

function iconButton(label, icon) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "vc-user-action";
  button.setAttribute("aria-label", label);
  button.title = label;
  button.innerHTML = icon;
  return button;
}

function openUserDialog(user = null) {
  usersState.editingUser = user;
  setError(usersEls.dialogError);
  usersEls.form.reset();
  const editing = Boolean(user);
  usersEls.dialogTitle.textContent = editing ? "Edit user" : "Add user";
  usersEls.dialogDescription.textContent = editing ? "Update account access and reporting." : "Create an internal account and assign access.";
  usersEls.submit.textContent = editing ? "Save changes" : "Create user";
  usersEls.username.value = user?.username || "";
  usersEls.displayName.value = user?.displayName || "";
  usersEls.email.value = user?.email || "";
  usersEls.statusField.hidden = !editing;
  usersEls.accountStatus.value = user?.status || "active";

  const createRoles = usersState.manageableRoles.length
    ? usersState.manageableRoles
    : (usersState.actor?.role === "owner" ? ["director", "manager", "setter"] : ["setter"]);
  const roles = editing ? ["owner", "director", "manager", "setter"] : createRoles;
  const selectedRole = user?.role || (roles.includes("setter") ? "setter" : roles[0]) || "setter";
  renderSelect(usersEls.role, roles.map((role) => ({ value: role, label: roleLabel(role) })), selectedRole);
  usersEls.role.disabled = editing && !(usersState.actor?.role === "owner" && user.role !== "owner");
  renderSelect(usersEls.supervisor, supervisorOptions(usersEls.role.value), user?.supervisorUserId || "");
  syncDialogHierarchy();
  usersEls.dialog.showModal();
  requestAnimationFrame(() => usersEls.username.focus());
}

function showPassword(password, user, mode) {
  usersEls.passwordTitle.textContent = mode === "reset" ? "Password reset" : "User created";
  usersEls.passwordDescription.textContent = mode === "reset"
    ? `${user.displayName || user.username}'s new password is ready.`
    : `${user.displayName || user.username} can now sign in with this one-time password.`;
  usersEls.passwordAccount.replaceChildren();
  const avatar = document.createElement("span");
  avatar.className = "vc-user-avatar";
  avatar.textContent = initials(user);
  const details = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = user.displayName || user.username;
  const username = document.createElement("span");
  username.textContent = `@${user.username}`;
  details.append(name, username);
  const role = document.createElement("span");
  role.className = "vc-role-chip";
  role.textContent = roleLabel(user.role);
  usersEls.passwordAccount.append(avatar, details, role);
  usersEls.oneTimeValue.textContent = password || "";
  usersEls.copy.textContent = "Copy password";
  usersEls.passwordDialog.showModal();
}

function accountRow(user) {
  const row = document.createElement("tr");
  const legacy = !user.username;

  const userCell = document.createElement("td");
  userCell.dataset.label = "User";
  const identity = document.createElement("div");
  identity.className = "vc-user-identity";
  const avatar = document.createElement("span");
  avatar.className = "vc-user-avatar";
  avatar.textContent = initials(user);
  const text = document.createElement("div");
  const name = document.createElement("strong");
  name.textContent = user.displayName || user.email || user.username || "External identity";
  const meta = document.createElement("span");
  meta.className = "vc-user-meta";
  meta.textContent = user.username ? `@${user.username}` : "External identity";
  text.append(name, meta);
  identity.append(avatar, text);
  userCell.append(identity);

  const roleCell = cell("Role", roleLabel(user.role));
  const statusCell = document.createElement("td");
  statusCell.dataset.label = "Status";
  const badge = document.createElement("span");
  badge.className = `vc-status-chip ${user.status === "active" ? "active" : "disabled"}`;
  badge.textContent = roleLabel(user.status);
  statusCell.append(badge);

  const actionsCell = document.createElement("td");
  actionsCell.dataset.label = "Actions";
  const actions = document.createElement("div");
  actions.className = "vc-user-actions";
  const edit = iconButton(`Edit ${user.displayName || user.username}`, icons.edit);
  edit.disabled = legacy;
  edit.addEventListener("click", () => openUserDialog(user));
  const reset = iconButton(`Reset password for ${user.displayName || user.username}`, icons.key);
  reset.disabled = legacy;
  reset.addEventListener("click", async () => {
    if (!window.confirm(`Reset password for ${user.displayName || user.username}? The current password will stop working.`)) return;
    setError(usersEls.error);
    reset.disabled = true;
    try {
      const response = await api("/api/users", { method: "POST", body: JSON.stringify({ action: "reset", id: user.id }) });
      showPassword(response.oneTimePassword, user, "reset");
    } catch (error) {
      setError(usersEls.error, error.message);
    } finally {
      reset.disabled = false;
    }
  });
  const toggle = document.createElement("label");
  toggle.className = "vc-user-switch";
  const toggleInput = document.createElement("input");
  toggleInput.type = "checkbox";
  toggleInput.checked = user.status === "active";
  toggleInput.disabled = legacy;
  toggleInput.setAttribute("aria-label", `${toggleInput.checked ? "Disable" : "Enable"} ${user.displayName || user.username}`);
  const toggleTrack = document.createElement("span");
  toggle.append(toggleInput, toggleTrack);
  toggleInput.addEventListener("change", async () => {
    const nextStatus = toggleInput.checked ? "active" : "disabled";
    if (nextStatus === "disabled" && !window.confirm(`Disable ${user.displayName || user.username}? They will lose access immediately.`)) {
      toggleInput.checked = true;
      return;
    }
    toggleInput.disabled = true;
    setError(usersEls.error);
    try {
      await updateUser(user, { status: nextStatus });
    } catch (error) {
      toggleInput.checked = user.status === "active";
      toggleInput.disabled = false;
      setError(usersEls.error, error.message);
    }
  });
  actions.append(edit, reset, toggle);
  actionsCell.append(actions);

  row.append(
    userCell,
    cell("Username", legacy ? "Unavailable" : user.username, "vc-col-username"),
    roleCell,
    cell("Reports to", supervisorName(user), "vc-col-reports"),
    cell("Test label", user.email, "vc-col-label"),
    statusCell,
    actionsCell,
  );
  return row;
}

function filteredUsers() {
  const query = usersEls.search.value.trim().toLowerCase();
  const role = usersEls.roleFilter.value;
  const status = usersEls.statusFilter.value;
  return usersState.users.filter((user) => {
    const haystack = [user.displayName, user.username, user.email, user.role, supervisorName(user)].join(" ").toLowerCase();
    return (!query || haystack.includes(query)) && (!role || user.role === role) && (!status || user.status === status);
  });
}

function renderUsers() {
  const users = filteredUsers();
  usersEls.list.replaceChildren(...users.map(accountRow));
  usersEls.empty.classList.toggle("hidden", users.length > 0);
  usersEls.status.textContent = users.length === usersState.users.length
    ? `${users.length} user${users.length === 1 ? "" : "s"}`
    : `${users.length} of ${usersState.users.length} users`;
}

async function loadUsers() {
  const payload = await api("/api/users");
  usersState.users = payload.users || [];
  usersState.managers = payload.managers || [];
  usersState.manageableRoles = payload.manageableRoles || [];
  renderUsers();
}

usersEls.openCreate.addEventListener("click", () => openUserDialog());
usersEls.closeDialog.addEventListener("click", () => usersEls.dialog.close());
usersEls.cancelDialog.addEventListener("click", () => usersEls.dialog.close());
usersEls.role.addEventListener("change", syncDialogHierarchy);
usersEls.search.addEventListener("input", renderUsers);
usersEls.roleFilter.addEventListener("change", renderUsers);
usersEls.statusFilter.addEventListener("change", renderUsers);

usersEls.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setError(usersEls.dialogError);
  usersEls.submit.disabled = true;
  const editing = usersState.editingUser;
  const draft = {
    username: usersEls.username.value,
    displayName: usersEls.displayName.value,
    role: usersEls.role.value,
    supervisorUserId: usersEls.supervisor.value,
    email: usersEls.email.value,
  };
  if (editing) draft.status = usersEls.accountStatus.value;
  try {
    if (editing) {
      await api("/api/users", { method: "POST", body: JSON.stringify(accountPayload(editing, draft)) });
      usersEls.dialog.close();
      await loadUsers();
    } else {
      const response = await api("/api/users", { method: "POST", body: JSON.stringify({ action: "create", ...draft }) });
      usersEls.dialog.close();
      await loadUsers();
      showPassword(response.oneTimePassword, response.user || draft, "create");
    }
  } catch (error) {
    setError(usersEls.dialogError, error.message);
  } finally {
    usersEls.submit.disabled = false;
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

usersEls.closePassword.addEventListener("click", () => usersEls.passwordDialog.close());
usersEls.donePassword.addEventListener("click", () => usersEls.passwordDialog.close());
usersEls.passwordDialog.addEventListener("close", () => { usersEls.oneTimeValue.textContent = ""; });
usersEls.dialog.addEventListener("close", () => setError(usersEls.dialogError));

async function init() {
  usersState.actor = await currentUser();
  if (!(usersState.actor?.capabilities?.manageUsers || usersState.actor?.role === "owner")) {
    usersEls.status.textContent = "Account management access required.";
    usersEls.openCreate.disabled = true;
    return;
  }
  const roles = ["owner", "director", "manager", "setter"];
  usersEls.roleFilter.append(...roles.map((role) => new Option(roleLabel(role), role)));
  await loadUsers();
}

init().catch((error) => setError(usersEls.error, error.message));
