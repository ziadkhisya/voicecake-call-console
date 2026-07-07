const crmState = {
  sheets: [],
  outcomes: {},
  filtered: [],
  selectedId: "",
  leadFile: "",
  summary: {},
  details: new Map(),
  loadingDetails: new Set(),
  selectedBulk: new Set(),
};

const crmEls = {
  subtitle: document.querySelector("#leadsSubtitle"),
  sheet: document.querySelector("#leadSheetFilter"),
  savedView: document.querySelector("#leadSavedViewFilter"),
  search: document.querySelector("#leadSearchInput"),
  status: document.querySelector("#leadStatusFilter"),
  nextAction: document.querySelector("#leadNextActionFilter"),
  decisionMakerOnly: document.querySelector("#leadDecisionMakerOnlyFilter"),
  outcome: document.querySelector("#leadOutcomeFilter"),
  country: document.querySelector("#leadCountryFilter"),
  region: document.querySelector("#leadRegionFilter"),
  city: document.querySelector("#leadCityFilter"),
  minRating: document.querySelector("#leadMinRating"),
  minReviews: document.querySelector("#leadMinReviews"),
  clear: document.querySelector("#clearLeadFiltersBtn"),
  exportCsv: document.querySelector("#leadsExportCsvBtn"),
  exportXlsx: document.querySelector("#leadsExportXlsxBtn"),
  importOpen: document.querySelector("#leadImportOpenBtn"),
  deleteList: document.querySelector("#leadDeleteListBtn"),
  importModal: document.querySelector("#leadImportModal"),
  importBackdrop: document.querySelector("#leadImportBackdrop"),
  importClose: document.querySelector("#leadImportCloseBtn"),
  importCancel: document.querySelector("#leadImportCancelBtn"),
  importName: document.querySelector("#leadImportNameInput"),
  importFile: document.querySelector("#leadImportFileInput"),
  importFileLabel: document.querySelector("#leadImportFileLabel"),
  importStatus: document.querySelector("#leadImportStatus"),
  importSubmit: document.querySelector("#leadImportSubmitBtn"),
  sort: document.querySelector("#leadSortSelect"),
  visibleCount: document.querySelector("#leadVisibleCount"),
  visibleHelper: document.querySelector("#leadVisibleHelper"),
  callableCount: document.querySelector("#leadCallableCount"),
  callableRate: document.querySelector("#leadCallableRate"),
  freshCount: document.querySelector("#leadFreshCount"),
  freshRate: document.querySelector("#leadFreshRate"),
  attemptedCount: document.querySelector("#leadAttemptedCount"),
  attemptedRate: document.querySelector("#leadAttemptedRate"),
  callbackCount: document.querySelector("#leadCallbackCount"),
  callbackRate: document.querySelector("#leadCallbackRate"),
  bookedCount: document.querySelector("#leadBookedCount"),
  bookedRate: document.querySelector("#leadBookedRate"),
  tableTitle: document.querySelector("#leadTableTitle"),
  tableMeta: document.querySelector("#leadTableMeta"),
  bulkBar: document.querySelector("#leadBulkBar"),
  bulkCount: document.querySelector("#leadBulkCount"),
  bulkMarkDnc: document.querySelector("#bulkMarkDncBtn"),
  bulkClear: document.querySelector("#bulkClearSelectionBtn"),
  tableBody: document.querySelector("#leadsTableBody"),
  inspectBusiness: document.querySelector("#inspectBusiness"),
  inspectTags: document.querySelector("#inspectTags"),
  inspectAttempts: document.querySelector("#inspectAttempts"),
  inspectOutcome: document.querySelector("#inspectOutcome"),
  inspectCallable: document.querySelector("#inspectCallable"),
  inspectWebsite: document.querySelector("#inspectWebsite"),
  inspectMaps: document.querySelector("#inspectMaps"),
  inspectCall: document.querySelector("#inspectCallBtn"),
  inspectOpenConsole: document.querySelector("#inspectOpenConsoleBtn"),
  tagsInput: document.querySelector("#inspectTagsInput"),
  prioritySelect: document.querySelector("#inspectPrioritySelect"),
  nextActionSelect: document.querySelector("#inspectNextActionSelect"),
  crmNotes: document.querySelector("#inspectCrmNotes"),
  saveAnnotation: document.querySelector("#saveLeadAnnotationBtn"),
  inspectPhones: document.querySelector("#inspectPhones"),
  inspectHistory: document.querySelector("#inspectHistory"),
  inspectFields: document.querySelector("#inspectFields"),
};

const savedViews = [
  { id: "fresh_callable", label: "Fresh callable leads", filters: { status: "fresh", nextAction: "call_now" }, sort: "priority" },
  { id: "callbacks", label: "Callbacks due", filters: { status: "callbacks", nextAction: "callback" }, sort: "callback_due" },
  { id: "retry", label: "No answer retry", filters: { nextAction: "retry" }, sort: "attempts" },
  { id: "dm_followup", label: "DM reached follow-up", filters: { nextAction: "dm_followup" }, sort: "last_called" },
  { id: "proof", label: "Resonated, send proof", filters: { nextAction: "send_proof" }, sort: "last_called" },
  { id: "high_rating_no_website", label: "High rating, no website", filters: { minRating: "4.5", noWebsite: true }, sort: "priority" },
  { id: "mobile_numbers", label: "Mobile numbers only", filters: { phoneType: "Mobile" }, sort: "priority" },
];

async function api(path, options = {}) {
  const isFormData = typeof FormData !== "undefined" && options.body instanceof FormData;
  const response = await fetch(path, {
    cache: "no-store",
    ...options,
    headers: {
      ...(options.body && !isFormData ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || response.statusText);
  return payload;
}

function allLeads() {
  return crmState.sheets.flatMap((sheet) => sheet.leads || []);
}

function selectedSheetLeads() {
  if (!crmEls.sheet.value) return allLeads();
  const sheet = crmState.sheets.find((item) => item.name === crmEls.sheet.value);
  return sheet?.leads || [];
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
  if (!value) return "-";
  const local = formatDateTime(value);
  if (!timeZone) return local;
  const prospect = formatDateTimeInTimezone(value, timeZone);
  if (!prospect || prospect === local) return prospect || local;
  return `${prospect} / ${local} local`;
}

function formatDuration(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours) return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function rate(part, total) {
  if (!total) return "0% visible";
  const percent = (part / total) * 100;
  const label = percent >= 10 || percent === 0 ? Math.round(percent) : percent.toFixed(1);
  return `${label}% visible`;
}

function optionNode(value, label) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  return option;
}

function replaceOptions(select, placeholder, values) {
  const current = select.value;
  const sorted = [...values].filter(Boolean).sort((a, b) => a.localeCompare(b));
  select.replaceChildren(optionNode("", placeholder), ...sorted.map((value) => optionNode(value, value)));
  select.value = sorted.includes(current) ? current : "";
}

function setLink(link, href, label) {
  link.textContent = label;
  if (href) {
    link.href = href;
    link.removeAttribute("aria-disabled");
    link.classList.remove("disabled-link");
  } else {
    link.href = "#";
    link.setAttribute("aria-disabled", "true");
    link.classList.add("disabled-link");
  }
}

function leadLastOutcomeLabel(lead) {
  return lead.lastOutcomeLabel || crmState.outcomes[lead.lastOutcome] || lead.lastOutcome || "New";
}

function leadNextActionLabel(lead) {
  return lead.nextAction?.label || "Review lead";
}

function leadNextActionKey(lead) {
  return lead.nextAction?.key || "";
}

function primaryDial(lead) {
  return lead.phoneNumbers?.find((phone) => phone.dial)?.dial || lead.phoneDial || "";
}

function consoleUrl(lead, phone = "", autoCall = false) {
  const params = new URLSearchParams();
  params.set("leadId", lead.id);
  if (phone) params.set("phone", phone);
  if (autoCall) params.set("autocall", "1");
  return `/?${params.toString()}`;
}

function openConsoleForLead(lead, phone = "", autoCall = false) {
  if (!lead) return;
  window.location.href = consoleUrl(lead, phone || primaryDial(lead), autoCall);
}

function leadSearchHaystack(lead) {
  return [
    lead.businessName,
    lead.decisionMakerName,
    lead.decisionMakerRole,
    ...(lead.decisionMakers || []).map((dm) => `${dm.name || ""} ${dm.role || ""}`),
    lead.category,
    lead.address,
    lead.city,
    lead.region,
    lead.country,
    lead.phone,
    lead.website,
    lead.googleMapsUrl,
    lead.note,
    lead.statusNotes,
    ...(lead.phoneNumbers || []).map((phone) => `${phone.value} ${phone.type}`),
    ...(lead.tags || []),
    lead.nextAction?.label,
    lead.priority?.label,
  ]
    .join(" ")
    .toLowerCase();
}

function hasDecisionMakerName(lead) {
  if (lead.hasDecisionMakerName) return true;
  if (String(lead.decisionMakerName || "").trim()) return true;
  return (lead.decisionMakers || []).some((dm) => String(dm?.name || "").trim());
}

function isFreshLead(lead) {
  return (Number(lead.attempts) || 0) === 0 && !lead.hasImportedNote;
}

function isAttemptedLead(lead) {
  return (Number(lead.attempts) || 0) > 0 || Boolean(lead.hasImportedNote);
}

function matchesStatus(lead, status) {
  if (!status) return true;
  if (status === "callable") return Boolean(lead.callable);
  if (status === "no_phone") return !lead.callable;
  if (status === "fresh") return isFreshLead(lead);
  if (status === "attempted") return isAttemptedLead(lead);
  if (status === "callbacks") return lead.lastOutcome === "callback" || Boolean(lead.callbackAt);
  if (status === "booked") return lead.lastOutcome === "booked";
  if (status === "terminal") return Boolean(lead.terminal);
  return true;
}

function leadMatchesFilters(lead) {
  const term = crmEls.search.value.trim().toLowerCase();
  if (term && !leadSearchHaystack(lead).includes(term)) return false;
  if (!matchesStatus(lead, crmEls.status.value)) return false;
  if (crmEls.decisionMakerOnly?.checked && !hasDecisionMakerName(lead)) return false;
  if (crmEls.nextAction.value && leadNextActionKey(lead) !== crmEls.nextAction.value) return false;
  if (crmEls.outcome.value && lead.lastOutcome !== crmEls.outcome.value) return false;
  if (crmEls.country.value && lead.country !== crmEls.country.value) return false;
  if (crmEls.region.value && lead.region !== crmEls.region.value) return false;
  if (crmEls.city.value && lead.city !== crmEls.city.value) return false;

  const minRating = Number(crmEls.minRating.value);
  if (crmEls.minRating.value && (!(Number(lead.ratingNumber) >= minRating))) return false;
  const minReviews = Number(crmEls.minReviews.value);
  if (crmEls.minReviews.value && (!(Number(lead.reviewCount) >= minReviews))) return false;
  const view = savedViews.find((item) => item.id === crmEls.savedView.value);
  if (view?.filters?.noWebsite && lead.website) return false;
  if (view?.filters?.phoneType && !(lead.phoneNumbers || []).some((phone) => phone.type === view.filters.phoneType)) return false;
  return true;
}

function sortFilteredLeads() {
  const mode = crmEls.sort.value;
  crmState.filtered.sort((a, b) => {
    if (mode === "business") return String(a.businessName || "").localeCompare(String(b.businessName || ""));
    if (mode === "city") return String(a.city || "").localeCompare(String(b.city || "")) || Number(a.rowNumber || 0) - Number(b.rowNumber || 0);
    if (mode === "priority") return (Number(b.priority?.score) || 0) - (Number(a.priority?.score) || 0);
    if (mode === "attempts") return (Number(b.attempts) || 0) - (Number(a.attempts) || 0);
    if (mode === "rating") return (Number(b.ratingNumber) || -1) - (Number(a.ratingNumber) || -1);
    if (mode === "reviews") return (Number(b.reviewCount) || -1) - (Number(a.reviewCount) || -1);
    if (mode === "last_called") {
      return (parseDate(b.lastCalledAt)?.getTime() || 0) - (parseDate(a.lastCalledAt)?.getTime() || 0);
    }
    return String(a.sheetName || "").localeCompare(String(b.sheetName || "")) || Number(a.rowNumber || 0) - Number(b.rowNumber || 0);
  });
}

function populateFilters() {
  crmEls.sheet.replaceChildren(
    optionNode("", "All campaigns"),
    ...crmState.sheets.map((sheet) => optionNode(sheet.name, `${sheet.name} (${sheet.leadCount})`)),
  );
  crmEls.savedView.replaceChildren(optionNode("", "Custom filters"), ...savedViews.map((view) => optionNode(view.id, view.label)));

  const outcomes = new Map();
  const nextActions = new Map();
  for (const lead of allLeads()) {
    if (lead.lastOutcome) outcomes.set(lead.lastOutcome, leadLastOutcomeLabel(lead));
    if (leadNextActionKey(lead)) nextActions.set(leadNextActionKey(lead), leadNextActionLabel(lead));
  }
  crmEls.outcome.replaceChildren(
    optionNode("", "All outcomes"),
    ...[...outcomes.entries()]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([value, label]) => optionNode(value, label)),
  );
  crmEls.nextAction.replaceChildren(
    optionNode("", "All next actions"),
    ...[...nextActions.entries()]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([value, label]) => optionNode(value, label)),
  );
  populateLocationFilters();
}

function populateLocationFilters() {
  const leads = selectedSheetLeads();
  replaceOptions(crmEls.country, "All countries", new Set(leads.map((lead) => lead.country)));
  replaceOptions(crmEls.region, "All regions", new Set(leads.map((lead) => lead.region)));
  replaceOptions(crmEls.city, "All cities", new Set(leads.map((lead) => lead.city)));
}

function renderKpis() {
  const total = crmState.filtered.length;
  const callable = crmState.filtered.filter((lead) => lead.callable).length;
  const fresh = crmState.filtered.filter((lead) => (Number(lead.attempts) || 0) === 0).length;
  const attempted = crmState.filtered.filter((lead) => (Number(lead.attempts) || 0) > 0).length;
  const callbacks = crmState.filtered.filter((lead) => lead.lastOutcome === "callback" || lead.callbackAt).length;
  const booked = crmState.filtered.filter((lead) => lead.lastOutcome === "booked").length;

  crmEls.visibleCount.textContent = String(total);
  crmEls.visibleHelper.textContent = crmEls.sheet.value || "All campaigns";
  crmEls.callableCount.textContent = String(callable);
  crmEls.callableRate.textContent = rate(callable, total);
  crmEls.freshCount.textContent = String(fresh);
  crmEls.freshRate.textContent = rate(fresh, total);
  crmEls.attemptedCount.textContent = String(attempted);
  crmEls.attemptedRate.textContent = rate(attempted, total);
  crmEls.callbackCount.textContent = String(callbacks);
  crmEls.callbackRate.textContent = rate(callbacks, total);
  crmEls.bookedCount.textContent = String(booked);
  crmEls.bookedRate.textContent = rate(booked, total);
}

function td(content, className = "") {
  const cell = document.createElement("td");
  if (className) cell.className = className;
  if (content instanceof Node) cell.append(content);
  else cell.textContent = content;
  return cell;
}

function leadBusinessCell(lead) {
  const wrap = document.createElement("div");
  wrap.className = "lead-business-cell";
  const name = document.createElement("strong");
  name.textContent = lead.businessName || "Unnamed lead";
  const meta = document.createElement("span");
  const dm = decisionMakerLabel(lead);
  meta.textContent = [dm !== "-" ? dm : "", lead.category || "No category", `${lead.sheetName} row ${lead.rowNumber}`].filter(Boolean).join(" · ");
  wrap.append(name, meta);
  return wrap;
}

function decisionMakerLabel(lead) {
  const decisionMakers = (lead?.decisionMakers || []).filter((dm) => dm?.name || dm?.role);
  if (!decisionMakers.length && (lead?.decisionMakerName || lead?.decisionMakerRole)) {
    decisionMakers.push({ name: lead.decisionMakerName || "", role: lead.decisionMakerRole || "" });
  }
  if (!decisionMakers.length) return "-";
  const shown = decisionMakers.slice(0, 2).map((dm) => [dm.name, dm.role].filter(Boolean).join(" · "));
  return shown.join("; ") + (decisionMakers.length > shown.length ? ` +${decisionMakers.length - shown.length} more` : "");
}

function leadLocationCell(lead) {
  const wrap = document.createElement("div");
  wrap.className = "lead-location-cell";
  const primary = document.createElement("strong");
  primary.textContent = [lead.city, lead.region, lead.country].filter(Boolean).join(", ") || "-";
  const address = document.createElement("span");
  address.textContent = lead.address || "No address";
  wrap.append(primary, address);
  return wrap;
}

function leadPhoneCell(lead) {
  const wrap = document.createElement("div");
  wrap.className = "lead-phone-cell";
  const phones = lead.phoneNumbers || [];
  if (!phones.length) {
    wrap.textContent = "No phone";
    wrap.classList.add("muted-cell");
    return wrap;
  }
  const first = phones[0];
  const value = document.createElement("strong");
  value.textContent = first.value || first.dial;
  const meta = document.createElement("span");
  meta.textContent = `${first.type}${phones.length > 1 ? ` · +${phones.length - 1} more` : ""}`;
  wrap.append(value, meta);
  return wrap;
}

function leadRatingCell(lead) {
  const wrap = document.createElement("div");
  wrap.className = "lead-rating-cell";
  const rating = document.createElement("strong");
  rating.textContent = lead.googleRating || lead.yelpRating || "-";
  const reviews = document.createElement("span");
  reviews.textContent = lead.reviewCount == null ? "Reviews unknown" : `${lead.reviewCount} reviews`;
  wrap.append(rating, reviews);
  return wrap;
}

function leadSelectCell(lead) {
  const label = document.createElement("label");
  label.className = "lead-select-cell";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = crmState.selectedBulk.has(lead.id);
  input.addEventListener("click", (event) => event.stopPropagation());
  input.addEventListener("change", () => {
    if (input.checked) crmState.selectedBulk.add(lead.id);
    else crmState.selectedBulk.delete(lead.id);
    renderBulkBar();
  });
  label.append(input);
  return label;
}

function leadNextActionCell(lead) {
  const wrap = document.createElement("div");
  wrap.className = `next-action-cell ${lead.nextAction?.tone || ""}`;
  const label = document.createElement("strong");
  label.textContent = leadNextActionLabel(lead);
  const score = document.createElement("span");
  score.textContent = `${lead.priority?.label || "Priority"} · ${lead.priority?.score || 0}`;
  wrap.append(label, score);
  return wrap;
}

function leadCallCell(lead) {
  const wrap = document.createElement("div");
  wrap.className = "lead-call-cell";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mini-recording-btn";
  button.textContent = "Call";
  button.disabled = !primaryDial(lead);
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    openConsoleForLead(lead, primaryDial(lead), true);
  });
  wrap.append(button);
  return wrap;
}

function renderTable() {
  if (!crmState.filtered.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 10;
    cell.className = "empty-table-cell";
    cell.textContent = "No leads match the current filters.";
    row.append(cell);
    crmEls.tableBody.replaceChildren(row);
    return;
  }

  const fragment = document.createDocumentFragment();
  crmState.filtered.forEach((lead) => {
    const row = document.createElement("tr");
    row.className = lead.id === crmState.selectedId ? "selected" : "";
    row.addEventListener("click", () => {
      crmState.selectedId = lead.id;
      render();
    });
    row.append(
      td(leadSelectCell(lead), "select-column"),
      td(leadBusinessCell(lead)),
      td(leadLocationCell(lead)),
      td(leadPhoneCell(lead), "mono-cell"),
      td(leadRatingCell(lead), "mono-cell"),
      td(String(lead.attempts || 0), "mono-cell tight-cell"),
      td(leadNextActionCell(lead)),
      td(leadLastOutcomeLabel(lead)),
      td(callbackDisplay(lead.callbackAt, lead.callbackTimezone), "mono-cell"),
      td(leadCallCell(lead)),
    );
    fragment.append(row);
  });
  crmEls.tableBody.replaceChildren(fragment);
}

function renderBulkBar() {
  const count = crmState.selectedBulk.size;
  crmEls.bulkBar?.classList.toggle("hidden", count === 0);
  if (crmEls.bulkCount) crmEls.bulkCount.textContent = `${count} selected`;
}

function selectedLead() {
  const base = allLeads().find((lead) => lead.id === crmState.selectedId);
  if (!base) return null;
  const detail = crmState.details.get(base.id);
  return detail ? { ...base, ...detail } : base;
}

function tagNode(text, tone = "") {
  const tag = document.createElement("span");
  tag.className = `crm-tag${tone ? ` ${tone}` : ""}`;
  tag.textContent = text;
  return tag;
}

function renderPhoneStack(lead) {
  const phones = lead.phoneSlots?.length ? lead.phoneSlots : lead.phoneNumbers || [];
  if (!phones.length) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "Loading phone labels.";
    crmEls.inspectPhones.replaceChildren(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  phones.forEach((phone) => {
    const item = document.createElement("div");
    item.className = `phone-item${phone.provided === false ? " empty" : ""}`;
    const top = document.createElement("div");
    const label = document.createElement("strong");
    label.textContent = phone.label || phone.type || "Phone";
    const pill = document.createElement("span");
    pill.textContent = phone.primary ? phone.type || "Primary" : phone.type || "Expected";
    top.append(label, pill);
    if (phone.dial) {
      const number = document.createElement("a");
      number.href = `tel:${phone.dial}`;
      number.textContent = phone.value || phone.dial;
      const actions = document.createElement("div");
      actions.className = "phone-actions";
      const call = document.createElement("button");
      call.type = "button";
      call.className = "mini-recording-btn";
      call.textContent = "Call";
      call.addEventListener("click", () => openConsoleForLead(lead, phone.dial, true));
      const open = document.createElement("button");
      open.type = "button";
      open.className = "mini-recording-btn";
      open.textContent = "Console";
      open.addEventListener("click", () => openConsoleForLead(lead, phone.dial, false));
      actions.append(call, open);
      item.append(top, number, actions);
    } else {
      const missing = document.createElement("p");
      missing.textContent = "Not provided";
      item.append(top, missing);
    }
    fragment.append(item);
  });
  crmEls.inspectPhones.replaceChildren(fragment);
}

function historyCard(log) {
  const item = document.createElement("article");
  item.className = "history-item";
  const title = document.createElement("strong");
  title.textContent = `Attempt ${log.attemptNumber} · ${log.outcomeLabel || crmState.outcomes[log.outcome] || log.outcome || "-"}`;
  const meta = document.createElement("span");
  meta.textContent = `${formatDateTime(log.createdAt)} · ${formatDuration(log.durationSec)}`;
  const notes = document.createElement("p");
  notes.textContent = log.notes || "No notes.";
  item.append(title, meta, notes);
  if (log.callbackAt || log.meetingAt) {
    const follow = document.createElement("div");
    follow.className = "mini-history-followup";
    follow.textContent = [
      log.callbackAt ? `Callback: ${callbackDisplay(log.callbackAt, log.callbackTimezone)}` : "",
      log.meetingAt ? `Meeting: ${formatDateTime(log.meetingAt)}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    item.append(follow);
  }
  if (log.recordingPath) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "mini-recording-btn";
    button.textContent = "Open recording";
    button.addEventListener("click", () => openRecording(log.recordingPath));
    item.append(button);
  }
  return item;
}

function renderHistory(lead, loading = false) {
  if (loading) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "Loading attempt history.";
    crmEls.inspectHistory.replaceChildren(empty);
    return;
  }

  const history = [...(lead.history || [])].reverse();
  if (!history.length) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "No attempts have been logged for this lead yet.";
    crmEls.inspectHistory.replaceChildren(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  history.forEach((log) => fragment.append(historyCard(log)));
  crmEls.inspectHistory.replaceChildren(fragment);
}

function renderFields(lead, loading = false) {
  if (loading) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "Loading lead profile labels.";
    crmEls.inspectFields.replaceChildren(empty);
    return;
  }

  const profileFields = lead.profileFields || [];
  const extraFields = lead.rawFields || [];
  const fields = [...profileFields, ...extraFields];
  if (!fields.length) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "No lead fields found for this row.";
    crmEls.inspectFields.replaceChildren(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  profileFields.forEach((field) => {
    const row = document.createElement("div");
    row.className = `raw-field-row${field.value ? "" : " empty"}`;
    const label = document.createElement("span");
    label.textContent = field.label;
    const value = document.createElement("strong");
    value.textContent = field.value || "-";
    row.append(label, value);
    fragment.append(row);
  });

  if (extraFields.length) {
    const divider = document.createElement("div");
    divider.className = "field-divider";
    divider.textContent = "Additional workbook fields";
    fragment.append(divider);

    extraFields.forEach((field) => {
      const row = document.createElement("div");
      row.className = "raw-field-row";
      const label = document.createElement("span");
      label.textContent = field.label;
      const value = document.createElement("strong");
      value.textContent = field.value;
      row.append(label, value);
      fragment.append(row);
    });
  }
  crmEls.inspectFields.replaceChildren(fragment);
}

function renderInspector() {
  const lead = selectedLead();
  if (!lead) {
    crmEls.inspectBusiness.textContent = "Select a lead";
    crmEls.inspectTags.replaceChildren(tagNode("No selection"));
    crmEls.inspectAttempts.textContent = "0";
    crmEls.inspectOutcome.textContent = "-";
    crmEls.inspectCallable.textContent = "-";
    setLink(crmEls.inspectWebsite, "", "Website");
    setLink(crmEls.inspectMaps, "", "Maps");
    crmEls.inspectCall.disabled = true;
    crmEls.inspectOpenConsole.disabled = true;
    crmEls.tagsInput.value = "";
    crmEls.prioritySelect.value = "";
    crmEls.nextActionSelect.value = "";
    crmEls.crmNotes.value = "";
    crmEls.inspectPhones.replaceChildren();
    crmEls.inspectHistory.replaceChildren();
    crmEls.inspectFields.replaceChildren();
    return;
  }

  const detailLoading = !crmState.details.has(lead.id);
  crmEls.inspectBusiness.textContent = lead.businessName || "Unnamed lead";
  crmEls.inspectTags.replaceChildren(
    tagNode(`${lead.sheetName} row ${lead.rowNumber}`),
    tagNode(decisionMakerLabel(lead)),
    tagNode(lead.callable ? "Callable" : "No phone", lead.callable ? "positive" : "negative"),
    tagNode(lead.city || lead.country || "Location unknown"),
    tagNode(lead.ratingNumber ? `Rating ${lead.ratingNumber}` : "No rating"),
  );
  crmEls.inspectAttempts.textContent = String(lead.attempts || 0);
  crmEls.inspectOutcome.textContent = leadLastOutcomeLabel(lead);
  crmEls.inspectCallable.textContent = lead.callable ? "Yes" : "No";
  setLink(crmEls.inspectWebsite, lead.website, "Website");
  setLink(crmEls.inspectMaps, lead.googleMapsUrl, "Maps");
  crmEls.inspectCall.disabled = !primaryDial(lead);
  crmEls.inspectOpenConsole.disabled = false;
  crmEls.tagsInput.value = (lead.tags || []).join(", ");
  crmEls.prioritySelect.value = lead.annotation?.priority || lead.priority?.manual || "";
  crmEls.nextActionSelect.value = lead.annotation?.nextAction || "";
  crmEls.crmNotes.value = lead.manualNotes || lead.annotation?.notes || "";
  renderPhoneStack(lead);
  renderHistory(lead, detailLoading);
  renderFields(lead, detailLoading);
  ensureLeadDetail(lead.id);
}

function renderTableMeta() {
  const sheet = crmEls.sheet.value || "All campaigns";
  const baseCount = selectedSheetLeads().length;
  crmEls.tableTitle.textContent = sheet;
  crmEls.tableMeta.textContent = `${crmState.filtered.length} visible from ${baseCount} lead${baseCount === 1 ? "" : "s"}`;
  crmEls.subtitle.textContent = `${crmState.summary.totalLeads || allLeads().length} workbook leads · ${crmState.summary.attemptedLeads || 0} attempted`;
}

function renderDeleteListState() {
  if (!crmEls.deleteList) return;
  const sheetName = crmEls.sheet.value;
  const exists = sheetName && crmState.sheets.some((sheet) => sheet.name === sheetName);
  crmEls.deleteList.disabled = !exists;
  crmEls.deleteList.title = exists ? `Delete ${sheetName}` : "Choose one lead list before deleting.";
}

function render() {
  crmState.filtered = selectedSheetLeads().filter(leadMatchesFilters);
  sortFilteredLeads();
  if (crmState.selectedId && !crmState.filtered.some((lead) => lead.id === crmState.selectedId)) {
    crmState.selectedId = crmState.filtered[0]?.id || "";
  }
  if (!crmState.selectedId && crmState.filtered.length) {
    crmState.selectedId = crmState.filtered[0].id;
  }
  renderTableMeta();
  renderKpis();
  renderTable();
  renderBulkBar();
  renderInspector();
}

function applyInitialQuery() {
  const params = new URLSearchParams(window.location.search);
  const leadId = params.get("leadId");
  if (!leadId) return;
  const sheetName = leadId.includes("::") ? leadId.split("::")[0] : "";
  if (sheetName && crmState.sheets.some((sheet) => sheet.name === sheetName)) {
    crmEls.sheet.value = sheetName;
    populateLocationFilters();
  }
  crmState.selectedId = leadId;
}

async function openRecording(path) {
  try {
    await api("/api/open-recording", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  } catch (error) {
    crmEls.subtitle.textContent = error.message;
  }
}

async function ensureLeadDetail(leadId) {
  if (!leadId || crmState.details.has(leadId) || crmState.loadingDetails.has(leadId)) return;
  crmState.loadingDetails.add(leadId);
  try {
    const payload = await api(`/api/lead-detail?leadId=${encodeURIComponent(leadId)}`);
    if (payload.lead) {
      crmState.details.set(leadId, payload.lead);
    }
    if (payload.outcomes) {
      crmState.outcomes = payload.outcomes;
    }
  } catch (error) {
    crmEls.subtitle.textContent = error.message;
  } finally {
    crmState.loadingDetails.delete(leadId);
  }
  if (crmState.selectedId === leadId) {
    renderInspector();
  }
}

function applySavedView(viewId) {
  const view = savedViews.find((item) => item.id === viewId);
  if (!view) return;
  crmEls.status.value = view.filters.status || "";
  crmEls.nextAction.value = view.filters.nextAction || "";
  crmEls.outcome.value = view.filters.outcome || "";
  crmEls.minRating.value = view.filters.minRating || "";
  crmEls.minReviews.value = view.filters.minReviews || "";
  crmEls.sort.value = view.sort || "row";
}

async function saveLeadAnnotation() {
  const lead = selectedLead();
  if (!lead) return;
  const tags = crmEls.tagsInput.value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  try {
    const payload = await api("/api/lead-annotation", {
      method: "POST",
      body: JSON.stringify({
        leadId: lead.id,
        tags,
        priority: crmEls.prioritySelect.value,
        nextAction: crmEls.nextActionSelect.value,
        notes: crmEls.crmNotes.value.trim(),
      }),
    });
    const updated = {
      ...lead,
      annotation: payload.annotation,
      tags: payload.annotation.tags || [],
      manualNotes: payload.annotation.notes || "",
    };
    crmState.details.set(lead.id, updated);
    const base = allLeads().find((item) => item.id === lead.id);
    if (base) {
      base.annotation = payload.annotation;
      base.tags = payload.annotation.tags || [];
      base.manualNotes = payload.annotation.notes || "";
      base.nextAction = { key: payload.annotation.nextAction || lead.nextAction?.key || "", label: payload.annotation.nextAction || lead.nextAction?.label || "Review lead", tone: payload.annotation.nextAction ? "manual" : lead.nextAction?.tone || "" };
      base.priority = { ...(base.priority || {}), manual: payload.annotation.priority || "" };
    }
    crmEls.subtitle.textContent = "Lead CRM fields saved.";
    render();
  } catch (error) {
    crmEls.subtitle.textContent = error.message;
  }
}

function setImportModal(open) {
  crmEls.importModal?.classList.toggle("hidden", !open);
  document.body.classList.toggle("modal-open", open);
  if (open) {
    window.setTimeout(() => crmEls.importFile?.focus(), 0);
  }
}

function setImportStatus(message, tone = "") {
  if (!crmEls.importStatus) return;
  crmEls.importStatus.textContent = message;
  crmEls.importStatus.dataset.tone = tone;
}

function resetImportForm() {
  if (crmEls.importName) crmEls.importName.value = "";
  if (crmEls.importFile) crmEls.importFile.value = "";
  if (crmEls.importFileLabel) crmEls.importFileLabel.textContent = "Choose spreadsheet";
  setImportStatus("The current master workbook will be backed up before import.");
}

function selectSheetIfAvailable(sheetName) {
  if (!sheetName) return;
  const exists = Array.from(crmEls.sheet.options).some((option) => option.value === sheetName);
  if (!exists) return;
  crmEls.sheet.value = sheetName;
  populateLocationFilters();
}

async function loadLeadsDashboard({ selectSheet = "", applyQuery = false } = {}) {
  const previousSheet = crmEls.sheet.value;
  const payload = await api("/api/leads-dashboard");
  crmState.sheets = payload.sheets || [];
  crmState.outcomes = payload.outcomes || {};
  crmState.leadFile = payload.leadFile || "";
  crmState.summary = payload.summary || {};
  crmState.details.clear();
  crmState.loadingDetails.clear();
  crmState.selectedBulk.clear();
  if (payload.workbookError) {
    crmEls.subtitle.textContent = payload.workbookError;
  }
  populateFilters();
  selectSheetIfAvailable(selectSheet || previousSheet);
  if (applyQuery) {
    applyInitialQuery();
  } else {
    crmState.selectedId = "";
  }
  render();
}

async function deleteSelectedLeadList() {
  const sheetName = crmEls.sheet.value;
  const sheet = crmState.sheets.find((item) => item.name === sheetName);
  if (!sheetName || !sheet) {
    crmEls.subtitle.textContent = "Choose one lead list before deleting.";
    return;
  }
  const count = Number(sheet.leadCount) || selectedSheetLeads().length;
  const confirmed = window.confirm(
    `Delete lead list "${sheetName}" (${count} lead${count === 1 ? "" : "s"})?\n\n` +
      "A workbook backup will be created first. Console call status, notes, CRM annotations, campaign membership, reviews, and transcription jobs for this list will also be cleared so a corrected import starts clean. Recording audio files are not deleted.",
  );
  if (!confirmed) return;

  crmEls.deleteList.disabled = true;
  crmEls.subtitle.textContent = `Deleting ${sheetName} and backing up the workbook.`;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 60000);
  try {
    const payload = await api("/api/delete-lead-list", {
      method: "POST",
      body: JSON.stringify({ sheetName, deleteHistory: true }),
      signal: controller.signal,
    });
    crmEls.sheet.value = "";
    crmState.selectedId = "";
    crmState.selectedBulk.clear();
    await loadLeadsDashboard({ selectSheet: "" });
    crmEls.subtitle.textContent = `Deleted ${payload.deletedSheet || sheetName}. Workbook backup created.`;
  } catch (error) {
    crmEls.subtitle.textContent = error.name === "AbortError" ? "Delete timed out. Restart VoiceCake and try again." : error.message;
    renderDeleteListState();
  } finally {
    window.clearTimeout(timeout);
  }
}
async function importLeadList() {
  const file = crmEls.importFile?.files?.[0];
  if (!file) {
    setImportStatus("Choose a spreadsheet before importing.", "error");
    return;
  }

  const form = new FormData();
  form.append("file", file);
  form.append("listName", crmEls.importName?.value.trim() || "");

  crmEls.importSubmit.disabled = true;
  setImportStatus("Importing lead list and backing up the current workbook.", "loading");
  try {
    const payload = await api("/api/import-leads", {
      method: "POST",
      body: form,
    });
    const imported = payload.importedSheets || [];
    const importedNames = imported.map((sheet) => sheet.sheetName).filter(Boolean);
    const importedCount = imported.reduce((sum, sheet) => sum + (Number(sheet.leadRows) || 0), 0);
    const summary = importedNames.length
      ? `Imported ${importedCount} lead row${importedCount === 1 ? "" : "s"} into ${importedNames.join(", ")}.`
      : "Import completed.";
    setImportStatus(summary, "success");
    await loadLeadsDashboard({ selectSheet: importedNames[0] || "" });
    crmEls.subtitle.textContent = summary;
    window.setTimeout(() => {
      setImportModal(false);
      resetImportForm();
    }, 650);
  } catch (error) {
    setImportStatus(error.message, "error");
  } finally {
    crmEls.importSubmit.disabled = false;
  }
}

async function bulkMarkDnc() {
  const selected = allLeads().filter((lead) => crmState.selectedBulk.has(lead.id));
  if (!selected.length) return;
  const ok = window.confirm(`Mark ${selected.length} selected lead${selected.length === 1 ? "" : "s"} as DNC?`);
  if (!ok) return;
  crmEls.subtitle.textContent = "Saving bulk DNC updates.";
  for (const lead of selected) {
    await api("/api/logs", {
      method: "POST",
      body: JSON.stringify({
        leadId: lead.id,
        sheetName: lead.sheetName,
        rowNumber: lead.rowNumber,
        businessName: lead.businessName,
        decisionMakerName: lead.decisionMakerName || "",
        decisionMakerRole: lead.decisionMakerRole || "",
        decisionMakers: lead.decisionMakers || [],
        category: lead.category,
        address: lead.address,
        phone: primaryDial(lead) || lead.phone,
        website: lead.website,
        googleRating: lead.googleRating,
        googleMapsUrl: lead.googleMapsUrl,
        outcome: "dnc",
        notes: "Bulk marked DNC from Leads CRM.",
        durationSec: 0,
      }),
    });
  }
  crmState.selectedBulk.clear();
  const payload = await api("/api/leads-dashboard");
  crmState.sheets = payload.sheets || [];
  crmState.summary = payload.summary || {};
  populateFilters();
  crmEls.subtitle.textContent = "Bulk DNC update saved.";
  render();
}

function bindEvents() {
  crmEls.savedView.addEventListener("change", () => {
    applySavedView(crmEls.savedView.value);
    crmState.selectedId = "";
    render();
  });
  crmEls.sheet.addEventListener("change", () => {
    populateLocationFilters();
    crmState.selectedId = "";
    render();
  });
  [crmEls.search, crmEls.status, crmEls.nextAction, crmEls.decisionMakerOnly, crmEls.outcome, crmEls.country, crmEls.region, crmEls.city, crmEls.minRating, crmEls.minReviews, crmEls.sort].filter(Boolean).forEach(
    (input) => {
      input.addEventListener("input", () => {
        if (input !== crmEls.sort) crmEls.savedView.value = "";
        render();
      });
      input.addEventListener("change", () => {
        if (input !== crmEls.sort) crmEls.savedView.value = "";
        render();
      });
    },
  );
  crmEls.clear.addEventListener("click", () => {
    crmEls.search.value = "";
    crmEls.savedView.value = "";
    crmEls.status.value = "";
    crmEls.nextAction.value = "";
    crmEls.outcome.value = "";
    crmEls.country.value = "";
    crmEls.region.value = "";
    crmEls.city.value = "";
    crmEls.minRating.value = "";
    crmEls.minReviews.value = "";
    crmState.selectedId = "";
    render();
  });
  crmEls.inspectCall.addEventListener("click", () => openConsoleForLead(selectedLead(), primaryDial(selectedLead()), true));
  crmEls.inspectOpenConsole.addEventListener("click", () => openConsoleForLead(selectedLead(), primaryDial(selectedLead()), false));
  crmEls.saveAnnotation.addEventListener("click", saveLeadAnnotation);
  crmEls.bulkMarkDnc.addEventListener("click", () => bulkMarkDnc().catch((error) => (crmEls.subtitle.textContent = error.message)));
  crmEls.bulkClear.addEventListener("click", () => {
    crmState.selectedBulk.clear();
    render();
  });
  crmEls.exportCsv.addEventListener("click", () => {
    const params = new URLSearchParams();
    if (crmEls.sheet.value) params.set("sheet", crmEls.sheet.value);
    window.open(`/api/export/leads.csv${params.toString() ? `?${params.toString()}` : ""}`, "_blank", "noopener,noreferrer");
  });
  crmEls.exportXlsx.addEventListener("click", () => window.open("/api/export/updated.xlsx", "_blank", "noopener,noreferrer"));
  crmEls.importOpen?.addEventListener("click", () => setImportModal(true));
  crmEls.deleteList?.addEventListener("click", () => deleteSelectedLeadList());
  crmEls.importBackdrop?.addEventListener("click", () => setImportModal(false));
  crmEls.importClose?.addEventListener("click", () => setImportModal(false));
  crmEls.importCancel?.addEventListener("click", () => setImportModal(false));
  crmEls.importFile?.addEventListener("change", () => {
    const file = crmEls.importFile.files?.[0];
    crmEls.importFileLabel.textContent = file ? file.name : "Choose spreadsheet";
    setImportStatus(file ? `${file.name} is ready to import.` : "The current master workbook will be backed up before import.");
  });
  crmEls.importSubmit?.addEventListener("click", () => importLeadList());
}

async function init() {
  bindEvents();
  await loadLeadsDashboard({ applyQuery: true });
}

init().catch((error) => {
  crmEls.subtitle.textContent = error.message;
});
