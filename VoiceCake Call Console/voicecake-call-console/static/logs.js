const logsState = {
  logs: [],
  filtered: [],
  outcomes: {},
  selectedLeadId: "",
};

const logsEls = {
  subtitle: document.querySelector("#logsSubtitle"),
  search: document.querySelector("#logSearchInput"),
  outcome: document.querySelector("#logOutcomeFilter"),
  sheet: document.querySelector("#logSheetFilter"),
  from: document.querySelector("#logFromDate"),
  to: document.querySelector("#logToDate"),
  recording: document.querySelector("#logRecordingFilter"),
  queue: document.querySelector("#logQueueFilter"),
  qa: document.querySelector("#logQaFilter"),
  clear: document.querySelector("#clearLogFiltersBtn"),
  exportCsv: document.querySelector("#logsExportCsvBtn"),
  exportXlsx: document.querySelector("#logsExportXlsxBtn"),
  visibleCount: document.querySelector("#logsVisibleCount"),
  callCount: document.querySelector("#logsCallCount"),
  responseCount: document.querySelector("#logsResponseCount"),
  callTime: document.querySelector("#logsCallTime"),
  tableBody: document.querySelector("#logsTableBody"),
  historyBusiness: document.querySelector("#historyBusiness"),
  historyAttempts: document.querySelector("#historyAttempts"),
  historyOutcome: document.querySelector("#historyOutcome"),
  historyPhone: document.querySelector("#historyPhone"),
  historyDecisionMaker: document.querySelector("#historyDecisionMaker"),
  historyList: document.querySelector("#historyList"),
  historyOpenLead: document.querySelector("#historyOpenLeadBtn"),
  historyCallLead: document.querySelector("#historyCallLeadBtn"),
};

const noResponseOutcomes = new Set(["no_answer", "voicemail", "busy"]);

async function api(path, options = {}) {
  const response = await fetch(path, {
    cache: "no-store",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || response.statusText);
  }
  return payload;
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

function isValidTimezone(timeZone) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
    return true;
  } catch (_) {
    return false;
  }
}

function formatDateTimeInTimezone(value, timeZone) {
  const date = parseDate(value);
  if (!date || !isValidTimezone(timeZone)) return "";
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

function callbackDisplay(value, timeZone = "") {
  if (!value) return "";
  const local = formatDateTime(value);
  if (!timeZone) return local;
  const prospect = formatDateTimeInTimezone(value, timeZone);
  if (!prospect || prospect === local) return prospect || local;
  return `${prospect} / ${local} local`;
}

function dateLabel(value) {
  const label = formatDateTime(value);
  return label === "-" ? "" : label;
}

function decisionMakerLabel(item) {
  const decisionMakers = (item?.decisionMakers || []).filter((dm) => dm?.name || dm?.role);
  if (!decisionMakers.length && (item?.decisionMakerName || item?.decisionMakerRole)) {
    decisionMakers.push({ name: item.decisionMakerName || "", role: item.decisionMakerRole || "" });
  }
  if (!decisionMakers.length) return "-";
  const shown = decisionMakers.slice(0, 2).map((dm) => [dm.name, dm.role].filter(Boolean).join(" · "));
  return shown.join("; ") + (decisionMakers.length > shown.length ? ` +${decisionMakers.length - shown.length} more` : "");
}

function toDateBoundary(value, end = false) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  if (end) {
    date.setDate(date.getDate() + 1);
  }
  return date;
}

function logMatchesFilters(log) {
  const term = logsEls.search.value.trim().toLowerCase();
  if (term) {
    const richHaystack = [
      log.businessName,
      log.decisionMakerName,
      log.decisionMakerRole,
      ...(log.decisionMakers || []).map((dm) => `${dm.name || ""} ${dm.role || ""}`),
      log.phone,
      log.notes,
      log.outcomeLabel,
      log.sheetName,
      log.address,
      log.category,
      log.website,
    ]
      .join(" ")
      .toLowerCase();
    if (!richHaystack.includes(term)) return false;
  }

  if (logsEls.outcome.value && log.outcome !== logsEls.outcome.value) return false;
  if (logsEls.sheet.value && log.sheetName !== logsEls.sheet.value) return false;
  if (logsEls.recording.value === "yes" && !log.recordingPath) return false;
  if (logsEls.recording.value === "no" && log.recordingPath) return false;
  if (logsEls.queue.value && log.recyclingQueue?.key !== logsEls.queue.value) return false;
  if (logsEls.qa.value === "unreviewed" && log.qaStatus) return false;
  if (logsEls.qa.value && logsEls.qa.value !== "unreviewed" && log.qaStatus !== logsEls.qa.value) return false;

  const date = parseDate(log.createdAt);
  const from = toDateBoundary(logsEls.from.value);
  const to = toDateBoundary(logsEls.to.value, true);
  if (from && (!date || date < from)) return false;
  if (to && (!date || date >= to)) return false;
  return true;
}

function populateFilters() {
  const outcomes = new Map();
  const sheets = new Set();
  const queues = new Map();

  for (const log of logsState.logs) {
    if (log.outcome) outcomes.set(log.outcome, log.outcomeLabel || logsState.outcomes[log.outcome] || log.outcome);
    if (log.sheetName) sheets.add(log.sheetName);
    if (log.recyclingQueue?.key) queues.set(log.recyclingQueue.key, log.recyclingQueue.label || log.recyclingQueue.key);
  }

  logsEls.outcome.replaceChildren(
    optionNode("", "All outcomes"),
    ...[...outcomes.entries()]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([value, label]) => optionNode(value, label)),
  );
  logsEls.sheet.replaceChildren(
    optionNode("", "All sheets"),
    ...[...sheets].sort().map((sheet) => optionNode(sheet, sheet)),
  );
  logsEls.queue.replaceChildren(
    optionNode("", "All queues"),
    ...[...queues.entries()]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([value, label]) => optionNode(value, label)),
  );
}

function optionNode(value, label) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  return option;
}

function renderKpis() {
  const callLogs = logsState.filtered.filter((log) => log.outcome !== "skipped");
  const responses = callLogs.filter((log) => !noResponseOutcomes.has(log.outcome));
  const duration = callLogs.reduce((sum, log) => sum + (Number(log.durationSec) || 0), 0);
  logsEls.visibleCount.textContent = String(logsState.filtered.length);
  logsEls.callCount.textContent = String(callLogs.length);
  logsEls.responseCount.textContent = String(responses.length);
  logsEls.callTime.textContent = formatDuration(duration);
}

function renderTable() {
  if (!logsState.filtered.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 10;
    cell.className = "empty-table-cell";
    cell.textContent = "No logs match the current filters.";
    row.append(cell);
    logsEls.tableBody.replaceChildren(row);
    return;
  }

  const fragment = document.createDocumentFragment();
  logsState.filtered.forEach((log) => {
    const row = document.createElement("tr");
    row.className = log.leadId === logsState.selectedLeadId ? "selected" : "";
    row.addEventListener("click", () => {
      logsState.selectedLeadId = log.leadId;
      render();
    });

    row.append(
      td(formatDateTime(log.createdAt), "mono-cell"),
      td(log.businessName || "Lead"),
      td(decisionMakerLabel(log)),
      td(log.phone || "-", "mono-cell"),
      td(log.outcomeLabel || logsState.outcomes[log.outcome] || log.outcome || "-"),
      td(formatDuration(log.durationSec), "mono-cell"),
      td(log.recyclingQueue?.label || "-", "mono-cell"),
      qaTd(log),
      td(log.notes || "-"),
      recordingTd(log),
    );
    fragment.append(row);
  });
  logsEls.tableBody.replaceChildren(fragment);
}

function qaTd(log) {
  const cell = document.createElement("td");
  const select = document.createElement("select");
  select.className = "mini-select";
  [
    ["", "Unreviewed"],
    ["good", "Good"],
    ["needs_review", "Needs review"],
    ["bad_recording", "Bad recording"],
  ].forEach(([value, label]) => select.append(optionNode(value, label)));
  select.value = log.qaStatus || "";
  select.addEventListener("click", (event) => event.stopPropagation());
  select.addEventListener("change", async (event) => {
    event.stopPropagation();
    try {
      const payload = await api("/api/log-review", {
        method: "POST",
        body: JSON.stringify({ logId: log.id, qaStatus: select.value, qaNotes: log.qaNotes || "" }),
      });
      log.qaStatus = payload.review.qaStatus;
      log.qaNotes = payload.review.qaNotes;
      logsEls.subtitle.textContent = "QA status saved.";
      render();
    } catch (error) {
      logsEls.subtitle.textContent = error.message;
    }
  });
  cell.append(select);
  return cell;
}

function td(text, className = "") {
  const cell = document.createElement("td");
  cell.textContent = text;
  if (className) cell.className = className;
  return cell;
}

function recordingTd(log) {
  const cell = document.createElement("td");
  if (!log.recordingPath) {
    cell.textContent = "-";
    return cell;
  }
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mini-recording-btn";
  button.textContent = "Open recording";
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    openRecording(log.recordingPath);
  });
  cell.append(button);
  return cell;
}

function historyWithAttemptNumbers(leadId) {
  return logsState.logs
    .filter((log) => log.leadId === leadId)
    .sort((a, b) => (parseDate(a.createdAt)?.getTime() || 0) - (parseDate(b.createdAt)?.getTime() || 0))
    .map((log, index) => ({ ...log, attemptNumber: index + 1 }))
    .reverse();
}

function renderHistory() {
  const leadId = logsState.selectedLeadId || logsState.filtered[0]?.leadId || "";
  const history = historyWithAttemptNumbers(leadId);

  if (!history.length) {
    logsEls.historyBusiness.textContent = "Select a log";
    logsEls.historyAttempts.textContent = "0";
    logsEls.historyOutcome.textContent = "-";
    logsEls.historyPhone.textContent = "-";
    logsEls.historyDecisionMaker.textContent = "-";
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "Click a row to inspect that lead's full call history.";
    logsEls.historyList.replaceChildren(empty);
    return;
  }

  logsState.selectedLeadId = leadId;
  const latest = history[0];
  logsEls.historyBusiness.textContent = latest.businessName || "Lead";
  logsEls.historyAttempts.textContent = String(history.filter((log) => log.outcome !== "skipped").length);
  logsEls.historyOutcome.textContent = latest.outcomeLabel || logsState.outcomes[latest.outcome] || latest.outcome || "-";
  logsEls.historyPhone.textContent = latest.phone || "-";
  logsEls.historyDecisionMaker.textContent = decisionMakerLabel(latest);

  const fragment = document.createDocumentFragment();
  history.forEach((log) => {
    const item = document.createElement("article");
    item.className = "history-item";
    const title = document.createElement("strong");
    title.textContent = `Attempt ${log.attemptNumber} · ${log.outcomeLabel || log.outcome}`;
    const meta = document.createElement("span");
    meta.textContent = [formatDateTime(log.createdAt), log.sheetName || "-", decisionMakerLabel(log), formatDuration(log.durationSec)]
      .filter((item) => item && item !== "-")
      .join(" · ");
    const notes = document.createElement("p");
    notes.textContent = log.notes || "No notes.";
    item.append(title, meta, notes);
    const queue = document.createElement("div");
    queue.className = "mini-history-followup";
    queue.textContent = `${log.recyclingQueue?.label || "Review"} · QA: ${log.qaStatus || "Unreviewed"}`;
    item.append(queue);
    if (log.callbackAt || log.meetingAt || log.outcome === "callback") {
      const followUp = document.createElement("div");
      followUp.className = "mini-history-followup";
      const callbackCopy = log.callbackAt ? `Callback: ${callbackDisplay(log.callbackAt, log.callbackTimezone) || log.callbackAt}` : "Callback: time not set";
      const meetingCopy = log.meetingAt ? `Meeting: ${dateLabel(log.meetingAt) || log.meetingAt}` : "";
      followUp.textContent = [callbackCopy, meetingCopy].filter(Boolean).join(" · ");
      item.append(followUp);
    }
    if (log.recordingPath) {
      const recording = document.createElement("button");
      recording.type = "button";
      recording.className = "mini-recording-btn";
      recording.textContent = "Open recording";
      recording.addEventListener("click", () => openRecording(log.recordingPath));
      item.append(recording);
    }
    fragment.append(item);
  });
  logsEls.historyList.replaceChildren(fragment);
}

async function openRecording(path) {
  try {
    await api("/api/open-recording", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  } catch (error) {
    logsEls.subtitle.textContent = error.message;
  }
}

function render() {
  logsState.filtered = logsState.logs
    .filter(logMatchesFilters)
    .sort((a, b) => (parseDate(b.createdAt)?.getTime() || 0) - (parseDate(a.createdAt)?.getTime() || 0));
  logsEls.subtitle.textContent = `${logsState.logs.length} total saved log${logsState.logs.length === 1 ? "" : "s"}`;
  renderKpis();
  renderTable();
  renderHistory();
}

function bindEvents() {
  [logsEls.search, logsEls.outcome, logsEls.sheet, logsEls.from, logsEls.to, logsEls.recording, logsEls.queue, logsEls.qa].forEach((input) => {
    input.addEventListener("input", render);
    input.addEventListener("change", render);
  });
  logsEls.clear.addEventListener("click", () => {
    logsEls.search.value = "";
    logsEls.outcome.value = "";
    logsEls.sheet.value = "";
    logsEls.from.value = "";
    logsEls.to.value = "";
    logsEls.recording.value = "";
    logsEls.queue.value = "";
    logsEls.qa.value = "";
    logsState.selectedLeadId = "";
    render();
  });
  logsEls.historyOpenLead.addEventListener("click", () => {
    if (logsState.selectedLeadId) window.location.href = `/leads?leadId=${encodeURIComponent(logsState.selectedLeadId)}`;
  });
  logsEls.historyCallLead.addEventListener("click", () => {
    const history = historyWithAttemptNumbers(logsState.selectedLeadId);
    const latest = history[0];
    if (latest) window.location.href = `/?leadId=${encodeURIComponent(latest.leadId)}&phone=${encodeURIComponent(latest.phone || "")}&autocall=1`;
  });
  logsEls.exportCsv.addEventListener("click", () => window.open("/api/export/logs.csv", "_blank", "noopener,noreferrer"));
  logsEls.exportXlsx.addEventListener("click", () => window.open("/api/export/updated.xlsx", "_blank", "noopener,noreferrer"));
}

async function init() {
  bindEvents();
  const payload = await api("/api/logs");
  logsState.logs = payload.logs || [];
  logsState.outcomes = payload.outcomes || {};
  populateFilters();
  render();
}

init().catch((error) => {
  logsEls.subtitle.textContent = error.message;
});
