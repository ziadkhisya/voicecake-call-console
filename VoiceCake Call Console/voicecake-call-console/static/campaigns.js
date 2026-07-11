const { api, decisionMakerLabel } = window.VoiceCake;

const campaignState = {
  options: { sheets: [], categories: [], phoneTypes: [], managers: [] },
  campaigns: [],
  user: null,
  setters: [],
  activeCampaignId: "",
  selectedCampaignId: "",
  leads: [],
  preview: null,
};

const campaignEls = {
  subtitle: document.querySelector("#campaignsSubtitle"),
  form: document.querySelector("#campaignForm"),
  error: document.querySelector("#campaignError"),
  name: document.querySelector("#campaignNameInput"),
  manager: document.querySelector("#campaignManager"),
  managerField: document.querySelector("#campaignManagerField"),
  start: document.querySelector("#campaignStartDate"),
  end: document.querySelector("#campaignEndDate"),
  dailyTarget: document.querySelector("#campaignDailyTarget"),
  totalTarget: document.querySelector("#campaignTotalTarget"),
  minRating: document.querySelector("#campaignMinRating"),
  minReviews: document.querySelector("#campaignMinReviews"),
  maxReviews: document.querySelector("#campaignMaxReviews"),
  excludeClosed: document.querySelector("#campaignExcludeClosed"),
  sheetChoices: document.querySelector("#campaignSheetChoices"),
  categoryChoices: document.querySelector("#campaignCategoryChoices"),
  phoneTypeChoices: document.querySelector("#campaignPhoneTypeChoices"),
  previewBtn: document.querySelector("#campaignPreviewBtn"),
  createBtn: document.querySelector("#campaignCreateBtn"),
  previewTitle: document.querySelector("#campaignPreviewTitle"),
  previewAvailable: document.querySelector("#previewAvailableCount"),
  previewSelected: document.querySelector("#previewSelectedCount"),
  previewSelectedHelper: document.querySelector("#previewSelectedHelper"),
  previewDailyTarget: document.querySelector("#previewDailyTarget"),
  previewDaysHelper: document.querySelector("#previewDaysHelper"),
  previewLimitStatus: document.querySelector("#previewLimitStatus"),
  previewShortfall: document.querySelector("#previewShortfall"),
  sampleList: document.querySelector("#campaignSampleList"),
  cards: document.querySelector("#campaignCards"),
  detailTitle: document.querySelector("#campaignDetailTitle"),
  detailStats: document.querySelector("#campaignDetailStats"),
  leadsBody: document.querySelector("#campaignLeadsBody"),
  builder: document.querySelector(".campaign-builder"),
  preview: document.querySelector(".campaign-preview-card"),
};

function canManageCampaigns() {
  return Boolean(campaignState.user?.capabilities?.manageCampaigns);
}

function showError(message) {
  if (!message) {
    campaignEls.error.classList.add("hidden");
    campaignEls.error.textContent = "";
    return;
  }
  campaignEls.error.textContent = message;
  campaignEls.error.classList.remove("hidden");
}

function todayIso() {
  const date = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDaysIso(value, days) {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + days);
  const pad = (item) => String(item).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function plural(count, one, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

function outcomeLabel(lead) {
  return lead.lastOutcomeLabel || lead.lastOutcome || "Fresh";
}

function campaignProgress(campaign) {
  return campaign.progress || {};
}

function selectedValues(group) {
  return [...document.querySelectorAll(`input[data-group="${group}"]:checked`)].map((input) => input.value);
}

function fieldValue(input) {
  const value = input.value.trim();
  return value === "" ? "" : value;
}

function campaignPayload() {
  const filters = {
    sheets: selectedValues("sheets"),
    categories: selectedValues("categories"),
    phoneTypes: selectedValues("phoneTypes"),
    leadTypes: selectedValues("leadTypes"),
    excludeClosed: campaignEls.excludeClosed.checked,
  };

  if (fieldValue(campaignEls.minRating)) filters.minRating = fieldValue(campaignEls.minRating);
  if (fieldValue(campaignEls.minReviews)) filters.minReviews = fieldValue(campaignEls.minReviews);
  if (fieldValue(campaignEls.maxReviews)) filters.maxReviews = fieldValue(campaignEls.maxReviews);

  return {
    name: campaignEls.name.value.trim(),
    managerUserId: campaignEls.manager.value,
    startDate: campaignEls.start.value || todayIso(),
    endDate: campaignEls.end.value || campaignEls.start.value || todayIso(),
    dailyTarget: number(campaignEls.dailyTarget.value),
    totalTarget: number(campaignEls.totalTarget.value),
    filters,
  };
}

function choiceNode(group, value, count, checked = false) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.dataset.group = group;
  input.value = value;
  input.checked = checked;
  const text = document.createElement("span");
  text.textContent = `${value} (${count})`;
  label.append(input, text);
  return label;
}

function renderChoices() {
  campaignEls.sheetChoices.replaceChildren(
    ...campaignState.options.sheets.map((item) => choiceNode("sheets", item.name, item.count, false)),
  );
  campaignEls.categoryChoices.replaceChildren(
    ...campaignState.options.categories.map((item) => choiceNode("categories", item.name, item.count, false)),
  );
  campaignEls.phoneTypeChoices.replaceChildren(
    ...campaignState.options.phoneTypes.map((item) => choiceNode("phoneTypes", item.name, item.count, false)),
  );

  if (!campaignState.options.phoneTypes.length) {
    const empty = document.createElement("div");
    empty.className = "campaign-empty-note";
    empty.textContent = "No phone type labels found in the workbook yet.";
    campaignEls.phoneTypeChoices.replaceChildren(empty);
  }
}

function renderManagers() {
  const managers = campaignState.options.managers || [];
  campaignEls.manager.replaceChildren(new Option("Choose manager", ""));
  managers.forEach((manager) => campaignEls.manager.append(new Option(manager.displayName, manager.id)));
  const isManager = campaignState.user?.role === "manager";
  campaignEls.managerField.hidden = isManager;
  campaignEls.manager.required = !isManager;
}

function statNode(label, value, helper = "") {
  const item = document.createElement("div");
  const span = document.createElement("span");
  span.textContent = label;
  const strong = document.createElement("strong");
  strong.textContent = String(value);
  item.append(span, strong);
  if (helper) {
    const small = document.createElement("small");
    small.textContent = helper;
    item.append(small);
  }
  return item;
}

function renderPreview() {
  const preview = campaignState.preview;
  if (!preview) {
    campaignEls.sampleList.replaceChildren();
    return;
  }
  const campaign = preview.campaign || {};
  campaignEls.previewTitle.textContent = campaign.name || "Previewed queue";
  campaignEls.previewAvailable.textContent = String(preview.availableCount || 0);
  campaignEls.previewSelected.textContent = String(preview.selectedCount || 0);
  campaignEls.previewDailyTarget.textContent = String(campaign.dailyTarget || 0);
  campaignEls.previewDaysHelper.textContent = plural(campaign.days || 1, "day");
  campaignEls.previewSelectedHelper.textContent = campaign.totalTarget
    ? `${campaign.totalTarget} target calls`
    : "No hard total target";
  campaignEls.previewLimitStatus.textContent = preview.inLimit ? "Ready" : "Short";
  campaignEls.previewShortfall.textContent = preview.inLimit
    ? "Lead pool covers the target."
    : `${preview.shortfall} more leads needed.`;

  const sample = preview.sample || [];
  if (!sample.length) {
    const empty = document.createElement("div");
    empty.className = "campaign-empty-note";
    empty.textContent = "No leads match these filters.";
    campaignEls.sampleList.replaceChildren(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  sample.forEach((lead) => {
    const row = document.createElement("div");
    row.className = "campaign-sample-row";
    const main = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = lead.businessName || "Unnamed lead";
    const meta = document.createElement("span");
    const dm = decisionMakerLabel(lead);
    meta.textContent = [lead.sheetName, dm !== "-" ? dm : "", lead.category, lead.googleRating || lead.averageRating].filter(Boolean).join(" / ");
    main.append(title, meta);
    const badge = document.createElement("em");
    badge.textContent = outcomeLabel(lead);
    row.append(main, badge);
    fragment.append(row);
  });
  campaignEls.sampleList.replaceChildren(fragment);
}

function renderCampaignCards() {
  if (!campaignState.campaigns.length) {
    const empty = document.createElement("div");
    empty.className = "campaign-empty-note dark";
    empty.textContent = canManageCampaigns()
      ? "No campaigns yet. Build one on the left, preview it, then create it."
      : "No active campaign is assigned. Ask a manager to assign your queue.";
    campaignEls.cards.replaceChildren(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  campaignState.campaigns.forEach((campaign) => {
    const progress = campaignProgress(campaign);
    const card = document.createElement("article");
    card.className = `campaign-card${campaign.id === campaignState.selectedCampaignId ? " active" : ""}`;

    const head = document.createElement("div");
    head.className = "campaign-card-head";
    const titleWrap = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = campaign.name;
    const meta = document.createElement("span");
    meta.textContent = `${campaign.startDate} to ${campaign.endDate}`;
    titleWrap.append(title, meta);
    const status = document.createElement("em");
    status.textContent = campaign.status;
    head.append(titleWrap, status);

    const stats = document.createElement("div");
    stats.className = "campaign-card-stats";
    stats.append(
      statNode("Today", `${progress.todayCalls || 0}/${progress.dailyTarget || 0}`, `${progress.todayRemaining || 0} left`),
      statNode("Total", progress.totalCalls || 0, `${progress.remainingLeads || 0} leads left`),
      statNode("Responses", progress.responses || 0),
      statNode("Booked", progress.booked || 0),
    );

    const actions = document.createElement("div");
    actions.className = "campaign-card-actions";
    const view = document.createElement("button");
    view.type = "button";
    view.className = "secondary-btn";
    view.dataset.action = "view";
    view.dataset.id = campaign.id;
    view.textContent = "View";
    const open = document.createElement("a");
    open.className = "campaign-open-link";
    open.href = `/?campaignId=${encodeURIComponent(campaign.id)}`;
    open.textContent = "Open in Console";
    const statusButton = document.createElement("button");
    statusButton.type = "button";
    statusButton.className = "ghost-btn";
    statusButton.dataset.action = "status";
    statusButton.dataset.id = campaign.id;
    statusButton.dataset.status = campaign.status === "active" ? "paused" : "active";
    statusButton.textContent = campaign.status === "active" ? "Pause" : "Activate";
    const complete = document.createElement("button");
    complete.type = "button";
    complete.className = "ghost-btn";
    complete.dataset.action = "status";
    complete.dataset.id = campaign.id;
    complete.dataset.status = "completed";
    complete.textContent = "Complete";
    actions.append(view, open, statusButton, complete);

    if (canManageCampaigns() && campaign.status === "active") {
      const assignment = document.createElement("select");
      assignment.className = "ghost-btn";
      assignment.dataset.assignmentFor = campaign.id;
      assignment.append(new Option("Assign setter", ""));
      campaignState.setters.forEach((setter) => assignment.append(new Option(setter.displayName || setter.email, setter.id)));
      assignment.value = campaign.assignedUserId || "";
      assignment.addEventListener("change", () => updateCampaignAssignment(campaign.id, assignment.value));
      actions.append(assignment);
    }

    card.append(head, stats, actions);
    fragment.append(card);
  });
  campaignEls.cards.replaceChildren(fragment);
}

function renderCampaignDetail() {
  const campaign = campaignState.campaigns.find((item) => item.id === campaignState.selectedCampaignId);
  if (!campaign) {
    campaignEls.detailTitle.textContent = "No campaign selected";
    campaignEls.detailStats.replaceChildren();
    campaignEls.leadsBody.innerHTML = '<tr><td class="empty-table-cell" colspan="5">Select a campaign to inspect its queue.</td></tr>';
    return;
  }

  const progress = campaignProgress(campaign);
  campaignEls.detailTitle.textContent = campaign.name;
  campaignEls.detailStats.replaceChildren(
    statNode("Selected", campaign.selectedCount || 0, "Lead pool"),
    statNode("Called", progress.uniqueCalled || 0, "Unique leads"),
    statNode("Today", `${progress.todayCalls || 0}/${progress.dailyTarget || 0}`, `${progress.todayRemaining || 0} left`),
    statNode("Callbacks", progress.callbacks || 0, `${progress.callbacksCompleted || 0} completed`),
    statNode("Booked", progress.booked || 0, "Meetings"),
  );

  if (!campaignState.leads.length) {
    campaignEls.leadsBody.innerHTML = '<tr><td class="empty-table-cell" colspan="5">No leads were selected for this campaign.</td></tr>';
    return;
  }

  const fragment = document.createDocumentFragment();
  campaignState.leads.slice(0, 500).forEach((lead) => {
    const row = document.createElement("tr");
    const leadCell = document.createElement("td");
    const name = document.createElement("strong");
    name.textContent = lead.businessName || "Unnamed lead";
    const meta = document.createElement("code");
    const dm = decisionMakerLabel(lead);
    meta.textContent = [dm !== "-" ? dm : "", lead.category, lead.address].filter(Boolean).join(" / ") || lead.id;
    leadCell.append(name, meta);

    const phone = document.createElement("td");
    phone.className = "mono-cell";
    phone.textContent = lead.phoneDial || lead.phone || "-";

    const sheet = document.createElement("td");
    sheet.textContent = `${lead.sheetName || "-"} #${lead.rowNumber || "-"}`;

    const status = document.createElement("td");
    status.textContent = `${outcomeLabel(lead)} / ${lead.attempts || 0} attempts`;

    const action = document.createElement("td");
    const link = document.createElement("a");
    link.className = "campaign-table-link";
    const params = new URLSearchParams({
      campaignId: campaign.id,
      leadId: lead.id,
      phone: lead.phoneDial || lead.phone || "",
    });
    link.href = `/?${params.toString()}`;
    link.textContent = "Call";
    action.append(link);

    row.append(leadCell, phone, sheet, status, action);
    fragment.append(row);
  });
  campaignEls.leadsBody.replaceChildren(fragment);
}

async function loadOptions() {
  campaignState.options = await api("/api/campaign-options");
  renderChoices();
  renderManagers();
}

async function loadSetters() {
  const payload = await api("/api/campaign-setters");
  campaignState.setters = payload.setters || [];
}

async function loadCampaigns() {
  const payload = await api("/api/campaigns");
  campaignState.campaigns = payload.campaigns || [];
  campaignState.activeCampaignId = payload.activeCampaignId || "";
  if (!campaignState.campaigns.some((campaign) => campaign.id === campaignState.selectedCampaignId)) {
    campaignState.selectedCampaignId = campaignState.activeCampaignId || campaignState.campaigns[0]?.id || "";
  }
  renderCampaignCards();
  if (campaignState.selectedCampaignId) {
    await loadCampaignDetail(campaignState.selectedCampaignId);
  } else {
    renderCampaignDetail();
  }
}

async function loadCampaignDetail(id) {
  campaignState.selectedCampaignId = id;
  const payload = await api(`/api/campaign-leads?campaignId=${encodeURIComponent(id)}`);
  campaignState.leads = payload.leads || [];
  const campaign = payload.campaign;
  const index = campaignState.campaigns.findIndex((item) => item.id === id);
  if (campaign && index >= 0) campaignState.campaigns[index] = campaign;
  renderCampaignCards();
  renderCampaignDetail();
}

async function previewCampaign() {
  showError("");
  campaignEls.previewBtn.disabled = true;
  try {
    campaignState.preview = await api("/api/campaign-preview", {
      method: "POST",
      body: JSON.stringify(campaignPayload()),
    });
    renderPreview();
  } catch (error) {
    showError(error.message);
  } finally {
    campaignEls.previewBtn.disabled = false;
  }
}

async function createCampaign(event) {
  event.preventDefault();
  showError("");
  campaignEls.createBtn.disabled = true;
  try {
    const payload = await api("/api/campaigns", {
      method: "POST",
      body: JSON.stringify(campaignPayload()),
    });
    campaignState.selectedCampaignId = payload.campaign?.id || "";
    campaignState.preview = null;
    await loadCampaigns();
    if (campaignState.selectedCampaignId) await loadCampaignDetail(campaignState.selectedCampaignId);
  } catch (error) {
    showError(error.message);
  } finally {
    campaignEls.createBtn.disabled = false;
  }
}

async function updateCampaignStatus(id, status) {
  showError("");
  try {
    await api("/api/campaign-status", {
      method: "POST",
      body: JSON.stringify({ id, status }),
    });
    await loadCampaigns();
  } catch (error) {
    showError(error.message);
  }
}

async function updateCampaignAssignment(campaignId, setterUserId) {
  showError("");
  if (!setterUserId) {
    showError("Choose an active setter before assigning this campaign.");
    return;
  }
  try {
    await api("/api/campaign-assignment", {
      method: "POST",
      body: JSON.stringify({ campaignId, setterUserId }),
    });
    await loadCampaigns();
  } catch (error) {
    showError(error.message);
  }
}

function bindEvents() {
  campaignEls.previewBtn.addEventListener("click", previewCampaign);
  campaignEls.form.addEventListener("submit", createCampaign);
  campaignEls.start.addEventListener("change", () => {
    if (!campaignEls.end.value || campaignEls.end.value < campaignEls.start.value) campaignEls.end.value = campaignEls.start.value;
  });
  campaignEls.cards.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const id = button.dataset.id;
    if (button.dataset.action === "view") await loadCampaignDetail(id);
    if (button.dataset.action === "status") await updateCampaignStatus(id, button.dataset.status);
  });
}

async function init() {
  if (!(await window.VoiceCake.requireRoles(["owner", "manager"]))) return;
  bindEvents();
  const today = todayIso();
  campaignEls.start.value = today;
  campaignEls.end.value = addDaysIso(today, 6);
  campaignEls.dailyTarget.value = "120";
  try {
    const config = await api("/api/config");
    campaignState.user = config.user ? { ...config.user, capabilities: config.capabilities || {} } : null;
    if (canManageCampaigns()) {
      await Promise.all([loadOptions(), loadSetters()]);
    } else {
      campaignEls.builder.hidden = true;
      campaignEls.preview.hidden = true;
    }
    await loadCampaigns();
    campaignEls.subtitle.textContent = canManageCampaigns()
      ? `${campaignState.options.sheets.length} sheets available for campaign building.`
      : "Your assigned active campaign queue.";
  } catch (error) {
    showError(error.message);
  }
}

init();
