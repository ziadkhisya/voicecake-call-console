(() => {
  const THEME_KEY = "voicecake.theme";
  const SIDEBAR_KEY = "voicecake.sidebarCollapsed";
  let currentUserPromise = null;

  const icons = {
    Console: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 5.3 8.9 4l3.3 5.7-2.1 1.2a10 10 0 0 0 3 3l1.2-2.1 5.7 3.3-1.3 2.3c-.6 1-1.8 1.5-3 1.2-5.3-1.2-9.1-5-10.3-10.3-.3-1.2.2-2.4 1.2-3Z"/></svg>',
    Campaigns: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M8 4v5m8-5v5M6 6h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm3 8 2 2 4-5"/></svg>',
    KPIs: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19h16M7 16V9m5 7V5m5 11v-4"/></svg>',
    Leads: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8-1a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM3.8 19a4.2 4.2 0 0 1 8.4 0M13.5 18a3.4 3.4 0 0 1 6.7 0"/></svg>',
    Logs: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h7l4 4v12H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm7 0v5h5M8.5 13h7M8.5 16h5"/></svg>',
    Recordings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3Zm-7 8a7 7 0 0 0 14 0M12 19v2m-4 0h8"/></svg>',
    Users: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8-1a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM3.8 19a4.2 4.2 0 0 1 8.4 0M13.5 18a3.4 3.4 0 0 1 6.7 0"/></svg>',
    collapse: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h11M4 18h16"/></svg>',
    expand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M9 12h11M4 18h16M5 12l3-3v6l-3-3Z"/></svg>',
    light: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4V2m0 20v-2m8-8h2M2 12h2m14.4-6.4 1.4-1.4M4.2 19.8l1.4-1.4m12.8 0 1.4 1.4M4.2 4.2l1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/></svg>',
    dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 15.5A8.5 8.5 0 0 1 8.5 4a7 7 0 1 0 11.5 11.5Z"/></svg>',
    settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm0-13v3m0 13v3m8.2-11.5h-3m-10.4 0h-3m13-6.8-2.1 2.1M7.3 16.7l-2.1 2.1m13 0-2.1-2.1M7.3 7.3 5.2 5.2"/></svg>',
  };

  function safeGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function safeSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_) {
      // Local storage can be unavailable in locked-down browser contexts.
    }
  }

  async function api(path, options = {}) {
    const body = options.body;
    const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
    const isBlob = typeof Blob !== "undefined" && body instanceof Blob;
    const response = await fetch(path, {
      cache: "no-store",
      ...options,
      headers: {
        ...(body && !isFormData && !isBlob ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {}),
      },
    });
    const contentType = response.headers.get("Content-Type") || "";
    const payload = contentType.includes("application/json") ? await response.json() : await response.text();
    if (!response.ok) {
      const error = new Error((payload && typeof payload === "object" && payload.error) || response.statusText);
      error.payload = payload;
      throw error;
    }
    return payload;
  }

  function parseDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function formatDateTime(value) {
    const date = parseDate(value);
    if (!date) return "-";
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }

  function formatDuration(seconds) {
    const safe = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    if (hours) {
      return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function optionNode(value, label) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    return option;
  }

  function decisionMakerLabel(item) {
    const decisionMakers = (item?.decisionMakers || []).filter((dm) => dm?.name || dm?.role);
    if (!decisionMakers.length && (item?.decisionMakerName || item?.decisionMakerRole)) {
      decisionMakers.push({ name: item.decisionMakerName || "", role: item.decisionMakerRole || "" });
    }
    if (!decisionMakers.length) return "-";
    const shown = decisionMakers.slice(0, 2).map((dm) => [dm.name, dm.role].filter(Boolean).join(" \u00b7 "));
    return shown.join("; ") + (decisionMakers.length > shown.length ? ` +${decisionMakers.length - shown.length} more` : "");
  }

  function applyRoleAwareShell(user) {
    const role = user?.role || "";
    document.documentElement.dataset.vcRole = role || "unknown";
    document.body?.setAttribute("data-vc-role", role || "unknown");
    document.querySelectorAll("[data-vc-roles]").forEach((element) => {
      const allowed = element.dataset.vcRoles.split(",").map((value) => value.trim());
      element.hidden = Boolean(role) && !roleCanAccess(role, allowed);
    });
    if (role !== "setter") return;

    document.querySelectorAll('.vc-nav a[href="/campaigns"], .vc-nav a[href="/leads"]').forEach((link) => {
      link.hidden = true;
    });
    const sideNote = document.querySelector(".vc-side-note");
    if (sideNote) {
      const title = sideNote.querySelector("strong");
      const copy = sideNote.querySelector("p");
      if (title) title.textContent = "Assigned work";
      if (copy) copy.textContent = "Call assigned leads, save outcomes, and review your own history.";
    }
  }

  function roleCanAccess(role, allowed) {
    return allowed.includes(role) || (role === "director" && allowed.includes("manager"));
  }

  async function currentUser() {
    if (!currentUserPromise) {
      currentUserPromise = api("/api/config")
        .then((config) => {
          const user = config.user ? { ...config.user, capabilities: config.capabilities || {} } : null;
          applyRoleAwareShell(user);
          return user;
        })
        .catch((error) => {
          currentUserPromise = null;
          throw error;
        });
    }
    return currentUserPromise;
  }

  async function logout() {
    try {
      await api("/api/logout", { method: "POST" });
    } finally {
      window.location.replace("/login");
    }
  }

  function renderAccessDenied() {
    const main = document.querySelector(".vc-main");
    if (!main || document.querySelector("[data-vc-access-denied]")) return;
    const notice = document.createElement("section");
    notice.className = "vc-role-notice";
    notice.dataset.vcAccessDenied = "true";
    const title = document.createElement("h1");
    title.textContent = "This page is not part of your setter workspace";
    const copy = document.createElement("p");
    copy.textContent = "Use Console, KPIs, Logs, or Recordings for your assigned work. A manager can help with campaign changes or lead administration.";
    notice.append(title, copy);
    main.before(notice);
    main.hidden = true;
  }

  async function requireRoles(roles) {
    const user = await currentUser();
    if (!user || roleCanAccess(user.role, roles)) return true;
    renderAccessDenied();
    return false;
  }

  window.VoiceCake = {
    ...(window.VoiceCake || {}),
    api,
    decisionMakerLabel,
    formatDateTime,
    formatDuration,
    optionNode,
    parseDate,
    currentUser,
    requireRoles,
    logout,
  };

  function applyTheme(theme) {
    const nextTheme = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.vcTheme = nextTheme;
    document.body?.setAttribute("data-vc-theme", nextTheme);
    safeSet(THEME_KEY, nextTheme);

    const toggle = document.querySelector("[data-vc-theme-toggle]");
    if (toggle) {
      const switchingToDark = nextTheme !== "dark";
      toggle.innerHTML = switchingToDark ? icons.dark : icons.light;
      toggle.title = switchingToDark ? "Use dark mode" : "Use light mode";
      toggle.setAttribute("aria-label", toggle.title);
      toggle.setAttribute("aria-pressed", String(nextTheme === "dark"));
    }
  }

  function applySidebarState(collapsed) {
    const isCollapsed = Boolean(collapsed);
    document.documentElement.classList.toggle("vc-nav-collapsed", isCollapsed);
    document.body?.classList.toggle("vc-nav-collapsed", isCollapsed);
    safeSet(SIDEBAR_KEY, String(isCollapsed));

    const toggle = document.querySelector("[data-vc-sidebar-toggle]");
    if (toggle) {
      toggle.innerHTML = isCollapsed ? icons.expand : icons.collapse;
      toggle.title = isCollapsed ? "Expand sidebar" : "Collapse sidebar";
      toggle.setAttribute("aria-label", toggle.title);
      toggle.setAttribute("aria-expanded", String(!isCollapsed));
    }
  }

  function enhanceNavigation() {
    document.querySelectorAll(".vc-nav a").forEach((link) => {
      if (link.dataset.vcEnhanced === "true") return;
      const label = link.textContent.trim();
      link.dataset.vcEnhanced = "true";
      link.dataset.label = label;
      link.title = label;
      link.setAttribute("aria-label", label);

      const icon = document.createElement("span");
      icon.className = "vc-nav-icon";
      icon.innerHTML = icons[label] || icons.Console;

      const labelNode = document.createElement("span");
      labelNode.className = "vc-nav-label";
      labelNode.textContent = label;

      link.replaceChildren(icon, labelNode);
    });
  }

  function addSidebarControls() {
    const sidebar = document.querySelector(".vc-sidebar");
    const brand = sidebar?.querySelector(".vc-side-brand");
    if (!sidebar || !brand || sidebar.querySelector(".vc-sidebar-actions")) return;

    const actions = document.createElement("div");
    actions.className = "vc-sidebar-actions";

    const theme = document.createElement("button");
    theme.type = "button";
    theme.className = "vc-icon-btn";
    theme.dataset.vcThemeToggle = "true";
    theme.addEventListener("click", () => {
      applyTheme(document.documentElement.dataset.vcTheme === "dark" ? "light" : "dark");
    });

    actions.append(theme);
    brand.after(actions);
  }

  function addAccountControls(user) {
    const sidebar = document.querySelector(".vc-sidebar");
    const nav = sidebar?.querySelector(".vc-nav");
    const actions = sidebar?.querySelector(".vc-sidebar-actions");
    if (!sidebar || !nav || !actions) return;

    if (user.capabilities?.manageUsers && !nav.querySelector('a[href="/users"]')) {
      const users = document.createElement("a");
      users.href = "/users";
      users.textContent = "Users";
      nav.append(users);
      enhanceNavigation();
    }
    if (actions.querySelector("[data-vc-logout]")) return;

    const signOut = document.createElement("button");
    signOut.type = "button";
    signOut.className = "vc-icon-btn";
    signOut.dataset.vcLogout = "true";
    signOut.title = `Sign out ${user.displayName || user.username || ""}`.trim();
    signOut.setAttribute("aria-label", signOut.title);
    signOut.textContent = "↗";
    signOut.addEventListener("click", logout);
    actions.append(signOut);
  }

  function bootShell() {
    enhanceNavigation();
    addSidebarControls();
    applyTheme(safeGet(THEME_KEY) || document.documentElement.dataset.vcTheme || "light");
    applySidebarState(true);
    currentUser().then(addAccountControls).catch(() => {});
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootShell, { once: true });
  } else {
    bootShell();
  }
})();
