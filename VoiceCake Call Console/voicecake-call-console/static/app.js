const { api, formatDateTime, formatDuration } = window.VoiceCake;

const state = {
  config: null,
  sheet: "",
  leads: [],
  allSheetLeads: [],
  filtered: [],
  leadState: {},
  logs: [],
  selectedIndex: 0,
  currentLead: null,
  callStartedAt: null,
  callActive: false,
  attemptEnded: false,
  lastActionMessage: "",
  lastActionTone: "idle",
  selectedOutcome: "",
  outcomeBranch: "call_status",
  lastAttemptDurationSec: "",
  timerInterval: null,
  recordingDelayMs: 5000,
  recordingScheduled: false,
  pendingRecordingStartTimer: null,
  armed: false,
  recording: false,
  historyModalOpen: false,
  displayStream: null,
  micStream: null,
  audioContext: null,
  recordingStream: null,
  mediaRecorder: null,
  chunks: [],
  activeRecording: null,
  pendingRecording: null,
  phoneOverride: "",
  callProvider: localStorage.getItem("voicecake.callProvider") || "zoom",
  decisionMakerIndexByLead: {},
  deepLink: null,
  autoCallHandled: false,
  campaigns: [],
  activeCampaignId: "",
  campaign: null,
  queuePanelCollapsed: localStorage.getItem("voicecake.queuePanelCollapsed") === "true",
  queueSource: localStorage.getItem("voicecake.console.queueSource") || "sheet",
  liveRefreshTimer: null,
  followupCollapsed: false,
  noteLargeText: false,
  noteAttachmentName: "",
  followupSaveTimer: null,
  outcomeSavePending: false,
  statsPayload: null,
  statsRefreshing: false,
  sheetsSync: null,
  sheetsSyncRunning: false,
  transcriptSync: null,
  transcriptSyncRunning: false,
};

function isSetter() {
  return state.config?.user?.role === "setter";
}

function isOwner() {
  return state.config?.user?.role === "owner";
}

const els = {
  leadFileLabel: document.querySelector("#leadFileLabel"),
  commandCampaignLabel: document.querySelector("#commandCampaignLabel"),
  workspace: document.querySelector("#workspace"),
  queuePanelToggle: document.querySelector("#queuePanelToggle"),
  queueCountMirror: document.querySelector("#queueCountMirror"),
  campaignSelect: document.querySelector("#campaignSelect"),
  campaignConsoleSummary: document.querySelector("#campaignConsoleSummary"),
  sheetSelect: document.querySelector("#sheetSelect"),
  searchInput: document.querySelector("#searchInput"),
  searchAllSheetsToggle: document.querySelector("#searchAllSheetsToggle"),
  queueMode: document.querySelector("#queueMode"),
  queueSortBy: document.querySelector("#queueSortBy"),
  queueSortDir: document.querySelector("#queueSortDir"),
  dmNameOnlyToggle: document.querySelector("#dmNameOnlyToggle"),
  autoRecordToggle: document.querySelector("#autoRecordToggle"),
  sheetQueueTab: document.querySelector("#sheetQueueTab"),
  manualQueueTab: document.querySelector("#manualQueueTab"),
  manualDialPanel: document.querySelector("#manualDialPanel"),
  manualPhoneInput: document.querySelector("#manualPhoneInput"),
  manualPhoneUseBtn: document.querySelector("#manualPhoneUseBtn"),
  leadList: document.querySelector("#leadList"),
  queueRangeLabel: document.querySelector("#queueRangeLabel"),
  queueScrollUpBtn: document.querySelector("#queueScrollUpBtn"),
  queueScrollDownBtn: document.querySelector("#queueScrollDownBtn"),
  queueMetric: document.querySelector("#queueMetric"),
  attemptMetric: document.querySelector("#attemptMetric"),
  recorderMetric: document.querySelector("#recorderMetric"),
  timerMetric: document.querySelector("#timerMetric"),
  errorBox: document.querySelector("#errorBox"),
  leadMeta: document.querySelector("#leadMeta"),
  companyName: document.querySelector("#companyName"),
  leadDecisionMakerLine: document.querySelector("#leadDecisionMakerLine"),
  leadPosition: document.querySelector("#leadPosition"),
  decisionMakerValue: document.querySelector("#decisionMakerValue"),
  phoneValue: document.querySelector("#phoneValue"),
  categoryValue: document.querySelector("#categoryValue"),
  ratingValue: document.querySelector("#ratingValue"),
  addressValue: document.querySelector("#addressValue"),
  websiteLink: document.querySelector("#websiteLink"),
  mapsLink: document.querySelector("#mapsLink"),
  armRecorderBtn: document.querySelector("#armRecorderBtn"),
  callProviderSelect: document.querySelector("#callProviderSelect"),
  callBtn: document.querySelector("#callBtn"),
  callBtnLabel: document.querySelector("#callBtnLabel"),
  recordBtn: document.querySelector("#recordBtn"),
  recordBtnLabel: document.querySelector("#recordBtnLabel"),
  stopCallBtn: document.querySelector("#stopCallBtn"),
  attemptStatus: document.querySelector("#attemptStatus"),
  notesInput: document.querySelector("#notesInput"),
  callbackFollowup: document.querySelector("#callbackFollowup"),
  callbackInput: document.querySelector("#callbackInput"),
  callbackDateBtn: document.querySelector("#callbackDateBtn"),
  callbackCalendar: document.querySelector("#callbackCalendar"),
  callbackTodayBtn: document.querySelector("#callbackTodayBtn"),
  callbackTomorrowBtn: document.querySelector("#callbackTomorrowBtn"),
  callbackTimeSelect: document.querySelector("#callbackTimeSelect"),
  callbackTimezoneSelect: document.querySelector("#callbackTimezoneSelect"),
  callbackReasonInput: document.querySelector("#callbackReasonInput"),
  meetingFollowup: document.querySelector("#meetingFollowup"),
  meetingInput: document.querySelector("#meetingInput"),
  meetingDateBtn: document.querySelector("#meetingDateBtn"),
  meetingCalendar: document.querySelector("#meetingCalendar"),
  meetingTodayBtn: document.querySelector("#meetingTodayBtn"),
  meetingTomorrowBtn: document.querySelector("#meetingTomorrowBtn"),
  meetingTimeSelect: document.querySelector("#meetingTimeSelect"),
  meetingNoteInput: document.querySelector("#meetingNoteInput"),
  followupCollapseBtn: document.querySelector("#followupCollapseBtn"),
  followupSaveBtn: document.querySelector("#followupSaveBtn"),
  noteTextBtn: document.querySelector("#noteTextBtn"),
  noteListBtn: document.querySelector("#noteListBtn"),
  noteAttachBtn: document.querySelector("#noteAttachBtn"),
  noteAttachmentInput: document.querySelector("#noteAttachmentInput"),
  noteAttachmentLabel: document.querySelector("#noteAttachmentLabel"),
  recordingStatus: document.querySelector("#recordingStatus"),
  selectedOutcomeLabel: document.querySelector("#selectedOutcomeLabel"),
  clearOutcomeBtn: document.querySelector("#clearOutcomeBtn"),
  gatekeeperDetailOptions: document.querySelector("[data-gatekeeper-details]"),
  prevBtn: document.querySelector("#prevBtn"),
  nextBtn: document.querySelector("#nextBtn"),
  callNextBtn: document.querySelector("#callNextBtn"),
  exportPopover: document.querySelector("#exportPopover"),
  exportMenuBtn: document.querySelector("#exportMenuBtn"),
  exportMenu: document.querySelector("#exportMenu"),
  exportType: document.querySelector("#exportType"),
  exportFormat: document.querySelector("#exportFormat"),
  exportRange: document.querySelector("#exportRange"),
  exportCustomDates: document.querySelector("#exportCustomDates"),
  exportFromDate: document.querySelector("#exportFromDate"),
  exportToDate: document.querySelector("#exportToDate"),
  exportRunBtn: document.querySelector("#exportRunBtn"),
  sheetsSyncPopover: document.querySelector("#sheetsSyncPopover"),
  sheetsSyncMenuBtn: document.querySelector("#sheetsSyncMenuBtn"),
  sheetsSyncMenu: document.querySelector("#sheetsSyncMenu"),
  sheetsSyncSpreadsheet: document.querySelector("#sheetsSyncSpreadsheet"),
  sheetsSyncCredentialsPath: document.querySelector("#sheetsSyncCredentialsPath"),
  sheetsSyncInterval: document.querySelector("#sheetsSyncInterval"),
  sheetsSyncEnabled: document.querySelector("#sheetsSyncEnabled"),
  sheetsSyncReadyLabel: document.querySelector("#sheetsSyncReadyLabel"),
  sheetsSyncCredentials: document.querySelector("#sheetsSyncCredentials"),
  sheetsSyncLastRun: document.querySelector("#sheetsSyncLastRun"),
  sheetsSyncStatus: document.querySelector("#sheetsSyncStatus"),
  sheetsSyncSaveBtn: document.querySelector("#sheetsSyncSaveBtn"),
  sheetsSyncNowBtn: document.querySelector("#sheetsSyncNowBtn"),
  sheetsSyncHistoryBtn: document.querySelector("#sheetsSyncHistoryBtn"),
  transcriptSyncSpreadsheet: document.querySelector("#transcriptSyncSpreadsheet"),
  transcriptSyncCredentialsPath: document.querySelector("#transcriptSyncCredentialsPath"),
  transcriptSyncInterval: document.querySelector("#transcriptSyncInterval"),
  transcriptSyncEnabled: document.querySelector("#transcriptSyncEnabled"),
  transcriptSyncReadyLabel: document.querySelector("#transcriptSyncReadyLabel"),
  transcriptSyncCredentials: document.querySelector("#transcriptSyncCredentials"),
  transcriptSyncLastRun: document.querySelector("#transcriptSyncLastRun"),
  transcriptSyncStatus: document.querySelector("#transcriptSyncStatus"),
  transcriptSyncSaveBtn: document.querySelector("#transcriptSyncSaveBtn"),
  transcriptSyncNowBtn: document.querySelector("#transcriptSyncNowBtn"),
  leadHistoryAttemptCount: document.querySelector("#leadHistoryAttemptCount"),
  leadHistoryLastOutcome: document.querySelector("#leadHistoryLastOutcome"),
  leadHistoryCallbackDue: document.querySelector("#leadHistoryCallbackDue"),
  leadHistoryLastTouch: document.querySelector("#leadHistoryLastTouch"),
  leadHistoryToggle: document.querySelector("#leadHistoryToggle"),
  leadHistoryModal: document.querySelector("#leadHistoryModal"),
  leadHistoryModalBackdrop: document.querySelector("#leadHistoryModalBackdrop"),
  leadHistoryClose: document.querySelector("#leadHistoryClose"),
  historyModalTitle: document.querySelector("#historyModalTitle"),
  historyModalSubtitle: document.querySelector("#historyModalSubtitle"),
  modalHistoryAttemptCount: document.querySelector("#modalHistoryAttemptCount"),
  modalHistoryLastOutcome: document.querySelector("#modalHistoryLastOutcome"),
  modalHistoryCallbackDue: document.querySelector("#modalHistoryCallbackDue"),
  modalHistoryLastTouch: document.querySelector("#modalHistoryLastTouch"),
  modalHistoryBusiness: document.querySelector("#modalHistoryBusiness"),
  modalHistoryPhone: document.querySelector("#modalHistoryPhone"),
  modalHistoryCategory: document.querySelector("#modalHistoryCategory"),
  modalHistoryAddress: document.querySelector("#modalHistoryAddress"),
  leadHistoryList: document.querySelector("#leadHistoryList"),
  statsRange: document.querySelector("#statsRange"),
  statsRefreshBtn: document.querySelector("#statsRefreshBtn"),
  statsSubtitle: document.querySelector("#statsSubtitle"),
  statTotalCalls: document.querySelector("#statTotalCalls"),
  statResponses: document.querySelector("#statResponses"),
  statCallbacks: document.querySelector("#statCallbacks"),
  statGatekeepers: document.querySelector("#statGatekeepers"),
  statDecisionMakers: document.querySelector("#statDecisionMakers"),
  statPitched: document.querySelector("#statPitched"),
  statResonated: document.querySelector("#statResonated"),
  statConversations: document.querySelector("#statConversations"),
  statBooked: document.querySelector("#statBooked"),
  rateTotalCalls: document.querySelector("#rateTotalCalls"),
  rateResponses: document.querySelector("#rateResponses"),
  rateCallbacks: document.querySelector("#rateCallbacks"),
  rateGatekeepers: document.querySelector("#rateGatekeepers"),
  rateDecisionMakers: document.querySelector("#rateDecisionMakers"),
  ratePitched: document.querySelector("#ratePitched"),
  rateResonated: document.querySelector("#rateResonated"),
  rateConversations: document.querySelector("#rateConversations"),
  rateBooked: document.querySelector("#rateBooked"),
  outcomeSummaryList: document.querySelector("#outcomeSummaryList"),
  funnelTotal: document.querySelector("#funnelTotal"),
  funnelResponses: document.querySelector("#funnelResponses"),
  funnelResponsesBar: document.querySelector("#funnelResponsesBar"),
  funnelResponsesRate: document.querySelector("#funnelResponsesRate"),
  funnelDm: document.querySelector("#funnelDm"),
  funnelDmBar: document.querySelector("#funnelDmBar"),
  funnelDmRate: document.querySelector("#funnelDmRate"),
  funnelPitched: document.querySelector("#funnelPitched"),
  funnelPitchedBar: document.querySelector("#funnelPitchedBar"),
  funnelPitchedRate: document.querySelector("#funnelPitchedRate"),
  funnelBooked: document.querySelector("#funnelBooked"),
  funnelBookedBar: document.querySelector("#funnelBookedBar"),
  funnelBookedRate: document.querySelector("#funnelBookedRate"),
  funnelTitle: document.querySelector("#funnelTitle"),
  sessionProgressBar: document.querySelector("#sessionProgressBar"),
  sessionProgressText: document.querySelector("#sessionProgressText"),
  qualityRecording: document.querySelector("#qualityRecording"),
  qualityTranscript: document.querySelector("#qualityTranscript"),
  qualityClip: document.querySelector("#qualityClip"),
  latestClipPanel: document.querySelector("#latestClipPanel"),
  latestClipName: document.querySelector("#latestClipName"),
  latestClipAudio: document.querySelector("#latestClipAudio"),
  openLatestClipBtn: document.querySelector("#openLatestClipBtn"),
};

const consolePrefsKey = "voicecake.console.preferences";
const gatekeeperDetailOutcomes = new Set(["gatekeeper_dm_unavailable", "gatekeeper_took_message", "gatekeeper_requested_email"]);
const callbackOutcomes = new Set(["callback", "dm_reached_busy_callback", "gatekeeper_callback_time_given", "gatekeeper_email_given"]);
const meetingOutcomes = new Set(["booked", "demo_discovery_booked"]);
const callbackTimezoneChoices = [
  ["America/New_York", "US Eastern"],
  ["America/Chicago", "US Central"],
  ["America/Denver", "US Mountain"],
  ["America/Phoenix", "US Arizona"],
  ["America/Los_Angeles", "US Pacific"],
  ["America/Anchorage", "US Alaska"],
  ["Pacific/Honolulu", "US Hawaii"],
  ["Europe/London", "UK"],
  ["Africa/Casablanca", "Morocco"],
];
const usStateTimezones = {
  AL: "America/Chicago",
  AK: "America/Anchorage",
  AZ: "America/Phoenix",
  AR: "America/Chicago",
  CA: "America/Los_Angeles",
  CO: "America/Denver",
  CT: "America/New_York",
  DC: "America/New_York",
  DE: "America/New_York",
  FL: "America/New_York",
  GA: "America/New_York",
  HI: "Pacific/Honolulu",
  IA: "America/Chicago",
  ID: "America/Denver",
  IL: "America/Chicago",
  IN: "America/New_York",
  KS: "America/Chicago",
  KY: "America/New_York",
  LA: "America/Chicago",
  MA: "America/New_York",
  MD: "America/New_York",
  ME: "America/New_York",
  MI: "America/New_York",
  MN: "America/Chicago",
  MO: "America/Chicago",
  MS: "America/Chicago",
  MT: "America/Denver",
  NC: "America/New_York",
  ND: "America/Chicago",
  NE: "America/Chicago",
  NH: "America/New_York",
  NJ: "America/New_York",
  NM: "America/Denver",
  NV: "America/Los_Angeles",
  NY: "America/New_York",
  OH: "America/New_York",
  OK: "America/Chicago",
  OR: "America/Los_Angeles",
  PA: "America/New_York",
  RI: "America/New_York",
  SC: "America/New_York",
  SD: "America/Chicago",
  TN: "America/Chicago",
  TX: "America/Chicago",
  UT: "America/Denver",
  VA: "America/New_York",
  VT: "America/New_York",
  WA: "America/Los_Angeles",
  WI: "America/Chicago",
  WV: "America/New_York",
  WY: "America/Denver",
};
const usStateNameCodes = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  california: "CA",
  colorado: "CO",
  florida: "FL",
  georgia: "GA",
  illinois: "IL",
  louisiana: "LA",
  nevada: "NV",
  "new york": "NY",
  ohio: "OH",
  oklahoma: "OK",
  pennsylvania: "PA",
  texas: "TX",
  washington: "WA",
};

const terminalOutcomes = new Set([
  "booked",
  "demo_discovery_booked",
  "not_interested",
  "not_interested_before_pitch",
  "not_interested_after_pitch",
  "dm_reached_not_interested",
  "dm_reached_already_has_solution",
  "dm_reached_already_has_good_ai",
  "dm_reached_ai_skeptical",
  "dm_reached_bad_fit",
  "dnc",
  "wrong_number",
  "number_not_in_service",
  "number_not_working",
  "bad_lead_no_contact_path",
  "duplicate_remove",
  "disqualified",
]);
const outcomeLabels = {
  not_called: "Not Called",
  no_answer: "No answer",
  voicemail: "Voicemail / Answer Machine",
  busy: "Busy",
  hung_up_disconnected: "Hung Up / Disconnected",
  connection_issue_call_failed: "Connection Issue / Call Failed",
  gatekeeper: "Gatekeeper",
  gatekeeper_blocked_no_transfer: "Gatekeeper - Blocked / No Transfer",
  gatekeeper_dm_unavailable: "GK DM unavailable",
  gatekeeper_callback_time_given: "Gatekeeper - Callback Time Given",
  gatekeeper_email_given: "Gatekeeper - Email Given / Send Info",
  gatekeeper_message_taken: "Gatekeeper - Message Taken",
  gatekeeper_transferred_dm_not_reached: "Gatekeeper - Transferred / DM Not Reached",
  ivr_phone_tree_blocked: "IVR / Bot / Phone Tree Blocked",
  asked_call_head_office: "Asked To Call Head Office / Main Office",
  dm_reached_no_pitch: "DM reached, no pitch",
  dm_reached_busy_callback: "DM Reached - Busy / Call Back",
  dm_reached_wants_email_info: "DM Reached - Wants Email / Info First",
  dm_reached_internal_review: "DM Reached - Needs Internal Review / Partner Approval",
  dm_reached_already_has_solution: "DM Reached - Already Has Solution",
  dm_reached_already_has_good_ai: "DM Reached - Already Has Good AI",
  dm_reached_not_interested: "DM Reached - Not Interested",
  dm_reached_ai_skeptical: "DM Reached - AI Skeptical / Against AI",
  dm_reached_bad_fit: "DM Reached - Bad Fit / Too Small",
  not_interested_before_pitch: "Not interested before pitch",
  not_interested_after_pitch: "Not interested after pitch",
  resonated_not_booked: "Resonated, not booked",
  interested: "Interested",
  callback: "Callback",
  booked: "Booked",
  demo_discovery_booked: "Demo / Discovery Booked",
  not_interested: "Not interested",
  dnc: "DNC",
  wrong_number: "Wrong number",
  number_not_in_service: "Number not in service",
  number_not_working: "Number not working",
  bad_lead_no_contact_path: "Bad Lead / No Contact Path",
  duplicate_remove: "Duplicate / Remove",
  wrong_dm_name: "Wrong DM name",
  gatekeeper_took_message: "GK took message",
  gatekeeper_requested_email: "GK asked email",
  disqualified: "Disqualified",
  skipped: "Skipped",
};

const outcomeBranchByOutcome = {
  not_called: "call_status",
  no_answer: "call_status",
  voicemail: "call_status",
  busy: "call_status",
  hung_up_disconnected: "call_status",
  connection_issue_call_failed: "call_status",
  wrong_number: "bad_lead",
  number_not_in_service: "bad_lead",
  number_not_working: "bad_lead",
  bad_lead_no_contact_path: "bad_lead",
  duplicate_remove: "bad_lead",
  gatekeeper: "access",
  gatekeeper_blocked_no_transfer: "call_status",
  gatekeeper_dm_unavailable: "call_status",
  gatekeeper_transferred_dm_not_reached: "access",
  ivr_phone_tree_blocked: "access",
  asked_call_head_office: "access",
  gatekeeper_took_message: "access",
  gatekeeper_requested_email: "access",
  dm_reached_no_pitch: "dm_reached",
  dm_reached_busy_callback: "dm_reached",
  dm_reached_wants_email_info: "dm_reached",
  dm_reached_internal_review: "dm_reached",
  wrong_dm_name: "access",
  not_interested_before_pitch: "dm_reached",
  not_interested_after_pitch: "pitch_result",
  dm_reached_not_interested: "pitch_result",
  dm_reached_already_has_solution: "pitch_result",
  dm_reached_already_has_good_ai: "pitch_result",
  dm_reached_ai_skeptical: "pitch_result",
  dm_reached_bad_fit: "pitch_result",
  resonated_not_booked: "pitch_result",
  interested: "pitch_result",
  booked: "pitch_result",
  demo_discovery_booked: "pitch_result",
  not_interested: "pitch_result",
  dnc: "bad_lead",
  disqualified: "bad_lead",
  callback: "follow_up",
  gatekeeper_callback_time_given: "follow_up",
  gatekeeper_email_given: "follow_up",
  gatekeeper_message_taken: "follow_up",
};

const noResponseOutcomes = new Set([
  "not_called",
  "no_answer",
  "voicemail",
  "busy",
  "hung_up_disconnected",
  "connection_issue_call_failed",
  "wrong_number",
  "number_not_in_service",
  "number_not_working",
  "bad_lead_no_contact_path",
  "duplicate_remove",
]);
const outcomeTraits = {
  gatekeeper: { response: true, gatekeeper: true },
  gatekeeper_blocked_no_transfer: { response: true, gatekeeper: true },
  gatekeeper_dm_unavailable: { response: true, gatekeeper: true },
  gatekeeper_took_message: { response: true, gatekeeper: true, conversation: true },
  gatekeeper_requested_email: { response: true, gatekeeper: true, conversation: true },
  gatekeeper_callback_time_given: { response: true, gatekeeper: true, callback: true, conversation: true },
  gatekeeper_email_given: { response: true, gatekeeper: true, conversation: true },
  gatekeeper_message_taken: { response: true, gatekeeper: true, conversation: true },
  gatekeeper_transferred_dm_not_reached: { response: true, gatekeeper: true },
  ivr_phone_tree_blocked: { response: true, gatekeeper: true },
  asked_call_head_office: { response: true, gatekeeper: true },
  callback: { response: true, callback: true, decisionMaker: true, conversation: true },
  dm_reached_no_pitch: { response: true, decisionMaker: true },
  dm_reached_busy_callback: { response: true, callback: true, decisionMaker: true, conversation: true },
  dm_reached_wants_email_info: { response: true, decisionMaker: true, conversation: true },
  dm_reached_internal_review: { response: true, decisionMaker: true, conversation: true },
  dm_reached_already_has_solution: { response: true, decisionMaker: true, pitched: true, conversation: true },
  dm_reached_already_has_good_ai: { response: true, decisionMaker: true, pitched: true, conversation: true },
  dm_reached_not_interested: { response: true, decisionMaker: true, pitched: true, conversation: true },
  dm_reached_ai_skeptical: { response: true, decisionMaker: true, pitched: true, conversation: true },
  dm_reached_bad_fit: { response: true, decisionMaker: true, pitched: true, conversation: true },
  not_interested_before_pitch: { response: true, decisionMaker: true },
  not_interested_after_pitch: { response: true, decisionMaker: true, pitched: true, conversation: true },
  resonated_not_booked: {
    response: true,
    decisionMaker: true,
    pitched: true,
    resonated: true,
    conversation: true,
  },
  booked: {
    response: true,
    decisionMaker: true,
    pitched: true,
    resonated: true,
    conversation: true,
    booked: true,
  },
  demo_discovery_booked: {
    response: true,
    decisionMaker: true,
    pitched: true,
    resonated: true,
    conversation: true,
    booked: true,
  },
  dnc: { response: true },
  hung_up_disconnected: {},
  connection_issue_call_failed: {},
  wrong_number: {},
  bad_lead_no_contact_path: {},
  duplicate_remove: {},
  number_not_in_service: {},
  number_not_working: {},
  wrong_dm_name: { response: true, gatekeeper: true },
  disqualified: { response: true },

  // Legacy outcomes from earlier versions of the console.
  interested: { response: true, decisionMaker: true, pitched: true, resonated: true, conversation: true },
  not_interested: { response: true, decisionMaker: true, pitched: true, conversation: true },
};

function isCallbackOutcome(outcome) {
  return callbackOutcomes.has(outcome);
}

function isMeetingOutcome(outcome) {
  return meetingOutcomes.has(outcome);
}

function showError(message) {
  if (!message) {
    els.errorBox.classList.add("hidden");
    els.errorBox.textContent = "";
    return;
  }
  els.errorBox.textContent = message;
  els.errorBox.classList.remove("hidden");
}

function readConsolePrefs() {
  try {
    return JSON.parse(localStorage.getItem(consolePrefsKey) || "{}") || {};
  } catch (_) {
    return {};
  }
}

function saveConsolePrefs() {
  try {
    localStorage.setItem(
      consolePrefsKey,
      JSON.stringify({
        sheet: state.sheet || "",
        campaignId: state.activeCampaignId || "",
        queueMode: els.queueMode?.value || "active",
        search: els.searchInput?.value || "",
        searchAllSheets: Boolean(els.searchAllSheetsToggle?.checked),
        queueSortBy: els.queueSortBy?.value || "row",
        queueSortDir: els.queueSortDir?.value || "desc",
        dmNameOnly: Boolean(els.dmNameOnlyToggle?.checked),
        queueSource: state.queueSource || "sheet",
        callProvider: state.callProvider || "zoom",
      }),
    );
    localStorage.setItem("voicecake.console.queueSource", state.queueSource || "sheet");
    localStorage.setItem("voicecake.callProvider", state.callProvider || "zoom");
  } catch (_) {
    // Local storage can fail in restricted browser modes. The console still works without persistence.
  }
}

function clearSearchContext() {
  if (!els.searchInput?.value) return false;
  els.searchInput.value = "";
  saveConsolePrefs();
  render();
  setAttemptStatus("Search cleared. Full queue is visible again.", "idle");
  return true;
}

function activeFilterSummary() {
  const parts = [];
  if (els.searchInput?.value.trim()) parts.push(`search "${els.searchInput.value.trim()}"`);
  if (els.queueMode?.value && els.queueMode.value !== "active") {
    parts.push(els.queueMode.options[els.queueMode.selectedIndex]?.textContent || els.queueMode.value);
  }
  return parts.join(" + ");
}

function relativeRecordingPath(path) {
  const root = state.config?.recordingsDir || "";
  if (!path || !root) return "";
  const normalizedPath = String(path).replace(/\\/g, "/");
  const normalizedRoot = String(root).replace(/\\/g, "/").replace(/\/$/, "");
  if (!normalizedPath.toLowerCase().startsWith(`${normalizedRoot.toLowerCase()}/`)) return "";
  return normalizedPath.slice(normalizedRoot.length + 1);
}

function isRecorderNavigationRisk() {
  return Boolean(state.recording || state.recordingScheduled || state.pendingRecording || state.armed || state.callActive);
}

function confirmRecorderNavigation() {
  if (!isRecorderNavigationRisk()) return true;
  return window.confirm(
    "Leaving the Console can stop the armed recorder because browser screen/audio capture belongs to this page. Stay here if you are calling or recording.",
  );
}

function formatTimer(seconds) {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const mins = String(Math.floor(safe / 60)).padStart(2, "0");
  const secs = String(safe % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function durationSec() {
  if (!state.callStartedAt) return "";
  return Math.max(0, Math.round((Date.now() - state.callStartedAt) / 1000));
}

function startTimer() {
  state.callStartedAt = Date.now();
  state.lastAttemptDurationSec = "";
  clearInterval(state.timerInterval);
  state.timerInterval = setInterval(() => {
    els.timerMetric.textContent = formatTimer(durationSec());
  }, 500);
  els.timerMetric.textContent = "00:00";
}

function stopTimer() {
  const currentDuration = durationSec();
  if (currentDuration !== "") {
    state.lastAttemptDurationSec = currentDuration;
  }
  clearInterval(state.timerInterval);
  els.timerMetric.textContent = formatTimer(state.lastAttemptDurationSec || 0);
}

function setAttemptStatus(message, tone = "idle") {
  state.lastActionMessage = message;
  state.lastActionTone = tone;
  renderAttemptStatus();
}

function resetAttemptState(message = "Ready to call.") {
  state.callStartedAt = null;
  state.callActive = false;
  state.attemptEnded = false;
  state.selectedOutcome = "";
  state.outcomeBranch = "call_status";
  state.lastAttemptDurationSec = "";
  state.activeRecording = null;
  setAttemptStatus(message, "idle");
}

function cancelScheduledRecording() {
  if (state.pendingRecordingStartTimer) {
    clearTimeout(state.pendingRecordingStartTimer);
  }
  state.pendingRecordingStartTimer = null;
  state.recordingScheduled = false;
}

function cleanPhone(phone) {
  const value = String(phone || "").trim();
  const hasPlus = value.startsWith("+");
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";
  return hasPlus ? `+${digits}` : digits;
}

function activeCallProvider() {
  return state.callProvider === "quo" ? "quo" : "zoom";
}

function callProviderLabel(provider = activeCallProvider()) {
  return provider === "quo" ? "Quo" : "Zoom";
}

function callProviderDialUrl(phone, provider = activeCallProvider()) {
  if (provider === "quo") return `tel:${phone}`;
  return `zoomphonecall://${phone}`;
}

function renderCallProvider() {
  const provider = activeCallProvider();
  state.callProvider = provider;
  if (els.callProviderSelect) els.callProviderSelect.value = provider;
  if (els.callBtnLabel) els.callBtnLabel.textContent = `Call ${callProviderLabel(provider)}`;
}

function parseConsoleDeepLink() {
  const params = new URLSearchParams(window.location.search);
  const leadId = params.get("leadId") || "";
  const campaignId = params.get("campaignId") || "";
  if (!leadId && !campaignId) return null;
  return {
    leadId,
    sheetName: leadId.includes("::") ? leadId.split("::")[0] : "",
    campaignId,
    phone: cleanPhone(params.get("phone") || ""),
    autoCall: params.get("autocall") === "1",
  };
}

function localStamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(
    date.getMinutes(),
  )}-${pad(date.getSeconds())}`;
}

function localDateInput(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function localTimeInput(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch (_) {
    return "UTC";
  }
}

function isValidTimezone(timeZone) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
    return true;
  } catch (_) {
    return false;
  }
}

function timezoneLabel(timeZone) {
  const choice = callbackTimezoneChoices.find(([value]) => value === timeZone);
  return choice?.[1] || timeZone || "Local time";
}

function timezoneParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    hour12: false,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour === "24" ? "00" : parts.hour),
    minute: Number(parts.minute),
  };
}

function zonedDateText(value, timeZone) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime()) || !isValidTimezone(timeZone)) return "";
  const parts = timezoneParts(date, timeZone);
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function zonedTimeText(value, timeZone) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime()) || !isValidTimezone(timeZone)) return "";
  const parts = timezoneParts(date, timeZone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

function zonedDateTimeToIso(dateText, timeText, timeZone) {
  if (!dateText) return "";
  if (!timeText) timeText = "09:00";
  if (!isValidTimezone(timeZone)) return combineDateTime(dateText, timeText);
  const [year, month, day] = dateText.split("-").map(Number);
  const [hour, minute] = timeText.split(":").map(Number);
  if (!year || !month || !day || Number.isNaN(hour) || Number.isNaN(minute)) return "";
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute);
  let utc = desiredUtc;
  for (let index = 0; index < 3; index += 1) {
    const parts = timezoneParts(new Date(utc), timeZone);
    const zonedAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    utc = desiredUtc - (zonedAsUtc - utc);
  }
  return new Date(utc).toISOString();
}

function formatDateTimeInTimezone(value, timeZone) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime()) || !isValidTimezone(timeZone)) return "";
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

function callbackTimezoneValue() {
  return els.callbackTimezoneSelect?.value || browserTimezone();
}

function callbackDisplay(value, timeZone = "") {
  if (!value) return "";
  const local = formatDateTime(value);
  if (!timeZone) return local;
  const prospect = formatDateTimeInTimezone(value, timeZone);
  if (!prospect) return local;
  if (timeZone === browserTimezone()) return prospect;
  return `${prospect} prospect / ${local} local`;
}

function combineDateTime(dateText, timeText) {
  if (!dateText) return "";
  return `${dateText}T${timeText || "09:00"}`;
}

function datePart(input) {
  if (input?.dataset.date) return input.dataset.date;
  if (input === els.callbackInput && input?.value) {
    return zonedDateText(input.value, callbackTimezoneValue()) || String(input.value || "").split("T")[0] || "";
  }
  return String(input?.value || "").split("T")[0] || "";
}

function timePart(input) {
  if (input?.dataset.time) return input.dataset.time;
  if (input === els.callbackInput && input?.value) {
    return zonedTimeText(input.value, callbackTimezoneValue()) || String(input.value || "").split("T")[1]?.slice(0, 5) || "";
  }
  return String(input?.value || "").split("T")[1]?.slice(0, 5) || "";
}

function roundedNextTime() {
  const date = new Date();
  date.setMinutes(Math.ceil((date.getMinutes() + 10) / 15) * 15, 0, 0);
  return localTimeInput(date);
}

function populateTimeSelect(select) {
  if (!select) return;
  const options = [new Option("Choose exact time", "")];
  for (let hour = 6; hour <= 22; hour += 1) {
    for (const minute of [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]) {
      const value = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
      options.push(new Option(value, value));
    }
  }
  select.replaceChildren(...options);
}

function populateCallbackTimezoneSelect() {
  if (!els.callbackTimezoneSelect) return;
  const local = browserTimezone();
  const options = [new Option(`This computer (${timezoneLabel(local)})`, local)];
  callbackTimezoneChoices.forEach(([value, label]) => {
    if (value !== local) options.push(new Option(label, value));
  });
  els.callbackTimezoneSelect.replaceChildren(...options);
}

function setCallbackTimezone(timeZone) {
  if (!els.callbackTimezoneSelect) return;
  const value = isValidTimezone(timeZone) ? timeZone : browserTimezone();
  if (![...els.callbackTimezoneSelect.options].some((option) => option.value === value)) {
    els.callbackTimezoneSelect.append(new Option(timezoneLabel(value), value));
  }
  els.callbackTimezoneSelect.value = value;
}

function defaultCallbackTimezoneForLead(lead) {
  if (!lead) return browserTimezone();
  const country = String(lead.country || lead.location?.country || "").trim().toLowerCase();
  const region = String(lead.region || lead.location?.region || "").trim();
  const regionUpper = region.toUpperCase();
  const code = usStateTimezones[regionUpper] ? regionUpper : usStateNameCodes[region.toLowerCase()];
  if (code && usStateTimezones[code]) return usStateTimezones[code];
  if (country.includes("morocco")) return "Africa/Casablanca";
  if (country.includes("uk") || country.includes("united kingdom") || country.includes("england")) return "Europe/London";
  if (country.includes("united states") || country === "us" || country === "usa" || country === "u.s.") {
    if (code && usStateTimezones[code]) return usStateTimezones[code];
  }
  return browserTimezone();
}

function rebuildCallbackForTimezone(shouldSave = true) {
  const dateText = datePart(els.callbackInput);
  const timeText = timePart(els.callbackInput) || els.callbackTimeSelect?.value || "";
  if (dateText && timeText) {
    els.callbackInput.dataset.date = dateText;
    els.callbackInput.dataset.time = timeText;
    els.callbackInput.value = zonedDateTimeToIso(dateText, timeText, callbackTimezoneValue());
  }
  syncTimeSelect(els.callbackInput, els.callbackTimeSelect);
  if (shouldSave) queueFollowupSave();
}

function formatCalendarLabel(dateText) {
  if (!dateText) return "Choose date";
  const [year, month, day] = dateText.split("-").map(Number);
  if (!year || !month || !day) return "Choose date";
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(year, month - 1, day));
}

function updateDateButton(input, button) {
  if (!button) return;
  button.textContent = formatCalendarLabel(datePart(input));
}

function syncTimeSelect(input, select) {
  if (!input || !select) return;
  const time = timePart(input);
  select.value = [...select.options].some((option) => option.value === time) ? time : "";
  if (input === els.callbackInput) updateDateButton(input, els.callbackDateBtn);
  if (input === els.meetingInput) updateDateButton(input, els.meetingDateBtn);
}

function setFollowupDate(input, select, offsetDays = 0, shouldSave = true) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  input.dataset.date = localDateInput(date);
  input.dataset.time = select.value || "";
  input.value = select.value
    ? input === els.callbackInput
      ? zonedDateTimeToIso(input.dataset.date, select.value, callbackTimezoneValue())
      : combineDateTime(input.dataset.date, select.value)
    : "";
  syncTimeSelect(input, select);
  if (shouldSave) queueFollowupSave();
}

function setFollowupTime(input, select) {
  const dateText = datePart(input);
  input.value =
    dateText && select.value
      ? input === els.callbackInput
        ? zonedDateTimeToIso(dateText, select.value, callbackTimezoneValue())
        : combineDateTime(dateText, select.value)
      : "";
  if (dateText) input.dataset.date = dateText;
  input.dataset.time = select.value || "";
  syncTimeSelect(input, select);
  queueFollowupSave();
}

function calendarMonthDate(input) {
  const selected = datePart(input);
  const [year, month] = selected ? selected.split("-").map(Number) : [];
  const base = year && month ? new Date(year, month - 1, 1) : new Date();
  return new Date(base.getFullYear(), base.getMonth(), 1);
}

function closeCalendars(except = null) {
  [
    [els.callbackCalendar, els.callbackDateBtn],
    [els.meetingCalendar, els.meetingDateBtn],
  ].forEach(([calendar, button]) => {
    if (!calendar || calendar === except) return;
    calendar.classList.add("hidden");
    button?.setAttribute("aria-expanded", "false");
  });
}

function renderCalendar(input, select, button, calendar) {
  if (!input || !select || !button || !calendar) return;
  const activeMonth = calendar.dataset.month
    ? new Date(`${calendar.dataset.month}-01T00:00:00`)
    : calendarMonthDate(input);
  calendar.dataset.month = localDateInput(activeMonth).slice(0, 7);
  const selectedDate = datePart(input);
  const today = localDateInput();
  const monthLabel = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(activeMonth);
  const header = document.createElement("div");
  header.className = "calendar-head";

  const prev = document.createElement("button");
  prev.type = "button";
  prev.className = "calendar-nav-btn";
  prev.dataset.calendarMove = "-1";
  prev.setAttribute("aria-label", "Previous month");
  prev.textContent = "<";

  const title = document.createElement("strong");
  title.textContent = monthLabel;

  const next = document.createElement("button");
  next.type = "button";
  next.className = "calendar-nav-btn";
  next.dataset.calendarMove = "1";
  next.setAttribute("aria-label", "Next month");
  next.textContent = ">";
  header.append(prev, title, next);

  const grid = document.createElement("div");
  grid.className = "calendar-grid";
  ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((day) => {
    const label = document.createElement("span");
    label.className = "calendar-weekday";
    label.textContent = day;
    grid.append(label);
  });

  const firstDay = new Date(activeMonth.getFullYear(), activeMonth.getMonth(), 1);
  const offset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(activeMonth.getFullYear(), activeMonth.getMonth() + 1, 0).getDate();
  for (let index = 0; index < offset; index += 1) {
    grid.append(document.createElement("span"));
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(activeMonth.getFullYear(), activeMonth.getMonth(), day);
    const value = localDateInput(date);
    const dayButton = document.createElement("button");
    dayButton.type = "button";
    dayButton.className = "calendar-day-btn";
    dayButton.dataset.date = value;
    dayButton.textContent = String(day);
    dayButton.classList.toggle("today", value === today);
    dayButton.classList.toggle("selected", value === selectedDate);
    grid.append(dayButton);
  }
  calendar.replaceChildren(header, grid);
}

function openCalendar(input, select, button, calendar) {
  if (!input || !select || !button || !calendar) return;
  closeCalendars(calendar);
  calendar.dataset.month = datePart(input)?.slice(0, 7) || localDateInput().slice(0, 7);
  renderCalendar(input, select, button, calendar);
  calendar.classList.remove("hidden");
  button.setAttribute("aria-expanded", "true");
}

function chooseCalendarDate(input, select, button, calendar, dateText) {
  input.dataset.date = dateText;
  input.dataset.time = select.value || "";
  input.value = select.value
    ? input === els.callbackInput
      ? zonedDateTimeToIso(dateText, select.value, callbackTimezoneValue())
      : combineDateTime(dateText, select.value)
    : "";
  updateDateButton(input, button);
  closeCalendars();
  queueFollowupSave();
}

function getLeadState(lead) {
  return state.leadState[lead?.id] || {};
}

function isTerminal(lead) {
  const current = getLeadState(lead);
  return current.terminal || terminalOutcomes.has(current.lastOutcome);
}

function matchesSearch(lead, term) {
  if (!term) return true;
  const dmText = (lead.decisionMakers || []).map((dm) => `${dm.name || ""} ${dm.role || ""}`).join(" ");
  const haystack = [lead.businessName, lead.decisionMakerName, lead.decisionMakerRole, dmText, lead.phone, lead.address, lead.category, lead.note].join(" ").toLowerCase();
  return haystack.includes(term.toLowerCase());
}

function firstFilled(...values) {
  return values.find((value) => value !== "" && value !== null && value !== undefined);
}

function normalizeDecisionMakerPart(value, fallbackRole = "") {
  let text = String(value || "").trim();
  if (!text) return null;
  text = text.replace(/^\s*(?:decision\s*maker|dm)?\s*\d+\s*[-:.)]\s*/i, "").trim();
  const roleMatch = text.match(/\(([^()]+)\)\s*$/);
  const role = roleMatch ? roleMatch[1].trim() : String(fallbackRole || "").trim();
  const name = (roleMatch ? text.slice(0, roleMatch.index) : text)
    .replace(/\s*[-–—]\s*(?:director|owner|manager|partner|founder|ceo|md|decision maker)\s*$/i, "")
    .trim();
  if (!name && !role) return null;
  return { name, role };
}

function splitDecisionMakerCell(name, role = "") {
  const rawName = String(name || "").trim();
  const rawRole = String(role || "").trim();
  if (!rawName) return rawRole ? [{ name: "", role: rawRole }] : [];
  const normalized = rawName
    .replace(/\s*(?:\|\||\/{2,})\s*/g, " | ")
    .replace(/\s*\|\s*/g, " | ")
    .replace(/\s*[\r\n;]+\s*/g, " | ");
  const parts = normalized.includes(" | ") ? normalized.split(" | ") : [normalized];
  return parts.map((part) => normalizeDecisionMakerPart(part, rawRole)).filter(Boolean);
}

function leadDecisionMakers(lead) {
  const decisionMakers = [];
  (lead?.decisionMakers || []).filter((dm) => dm?.name || dm?.role).forEach((dm) => {
    decisionMakers.push(...splitDecisionMakerCell(dm.name, dm.role));
  });
  if (!decisionMakers.length && (lead?.decisionMakerName || lead?.decisionMakerRole)) {
    decisionMakers.push(...splitDecisionMakerCell(lead.decisionMakerName, lead.decisionMakerRole));
  }
  const seen = new Set();
  return decisionMakers.filter((dm) => {
    const key = `${dm.name.toLowerCase()}|${dm.role.toLowerCase()}`;
    if (!key.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function decisionMakerText(dm) {
  if (!dm) return "-";
  return [dm.name, dm.role ? `(${dm.role})` : ""].filter(Boolean).join(" ") || "-";
}

function decisionMakerLabel(lead) {
  const decisionMakers = leadDecisionMakers(lead);
  if (!decisionMakers.length) return "-";
  const shown = decisionMakers.slice(0, 2).map(decisionMakerText);
  return shown.join("; ") + (decisionMakers.length > shown.length ? ` +${decisionMakers.length - shown.length} more` : "");
}

function leadPhoneOptions(lead) {
  const phones = [];
  (lead?.phoneNumbers || []).forEach((phone) => {
    const value = String(phone?.value || phone?.dial || "").trim();
    const dial = cleanPhone(phone?.dial || value);
    if (!value && !dial) return;
    phones.push({
      value: value || dial,
      dial,
      type: String(phone?.type || phone?.label || "Phone").trim() || "Phone",
      primary: Boolean(phone?.primary),
    });
  });
  const fallback = cleanPhone(lead?.phoneDial || lead?.phone || "");
  if (fallback && !phones.some((phone) => phone.dial === fallback || phone.value === lead?.phone)) {
    phones.unshift({
      value: String(lead?.phone || fallback).trim(),
      dial: fallback,
      type: "Primary",
      primary: true,
    });
  }
  const seen = new Set();
  return phones.filter((phone) => {
    const key = phone.dial || phone.value;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function selectedPhoneOption(lead) {
  const phones = leadPhoneOptions(lead);
  if (!phones.length) return null;
  const override = cleanPhone(state.phoneOverride);
  if (override) {
    return phones.find((phone) => phone.dial === override || cleanPhone(phone.value) === override) || {
      value: state.phoneOverride,
      dial: override,
      type: "Selected",
      primary: false,
    };
  }
  return phones.find((phone) => phone.primary && phone.dial) || phones.find((phone) => phone.dial) || phones[0];
}

function contactLeadKey(lead) {
  return lead?.id || `${lead?.sheetName || ""}:${lead?.rowNumber || ""}` || "current";
}

function boundedContactIndex(map, lead, total) {
  if (!total) return 0;
  const key = contactLeadKey(lead);
  const index = Number(map[key] || 0);
  if (index >= 0 && index < total) return index;
  map[key] = 0;
  return 0;
}

function selectedPhoneIndex(lead, phones) {
  if (!phones.length) return -1;
  const override = cleanPhone(state.phoneOverride);
  if (override) {
    const overrideIndex = phones.findIndex((phone) => phone.dial === override || cleanPhone(phone.value) === override);
    if (overrideIndex >= 0) return overrideIndex;
  }
  const primaryIndex = phones.findIndex((phone) => phone.primary && phone.dial);
  if (primaryIndex >= 0) return primaryIndex;
  const dialIndex = phones.findIndex((phone) => phone.dial);
  return dialIndex >= 0 ? dialIndex : 0;
}

function contactCycleButton(current, total, label, disabled, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "lead-cycle-btn";
  button.textContent = `${current}/${total}`;
  button.disabled = disabled;
  button.title = disabled ? `Only one ${label} available` : `Show next ${label}`;
  button.setAttribute("aria-label", button.title);
  if (!disabled) button.addEventListener("click", onClick);
  return button;
}

function renderLeadPersonValue(target, lead) {
  if (!target) return;
  const decisionMakers = leadDecisionMakers(lead);
  const total = Math.max(decisionMakers.length, 1);
  const wrap = document.createElement("div");
  wrap.className = "lead-value-picker";
  if (!decisionMakers.length) {
    const main = document.createElement("span");
    main.className = "lead-value-primary";
    main.textContent = "-";
    wrap.append(main, contactCycleButton(0, 0, "decision maker", true, () => {}));
    target.replaceChildren(wrap);
    return;
  }
  const index = boundedContactIndex(state.decisionMakerIndexByLead, lead, decisionMakers.length);
  const active = decisionMakers[index];
  const main = document.createElement("span");
  main.className = "lead-value-primary";
  main.textContent = decisionMakerText(active);
  main.title = decisionMakerText(active);
  const button = contactCycleButton(index + 1, total, "decision maker", decisionMakers.length <= 1, () => {
    state.decisionMakerIndexByLead[contactLeadKey(lead)] = (index + 1) % decisionMakers.length;
    renderCurrentLead();
  });
  wrap.append(main, button);
  target.replaceChildren(wrap);
}

function renderLeadPhoneValue(target, lead) {
  if (!target) return;
  const phones = leadPhoneOptions(lead);
  const wrap = document.createElement("div");
  wrap.className = "lead-value-picker";
  if (!phones.length) {
    const main = document.createElement("span");
    main.className = "lead-value-primary mono-value";
    main.textContent = "-";
    wrap.append(main, contactCycleButton(0, 0, "phone number", true, () => {}));
    target.replaceChildren(wrap);
    return;
  }
  const index = selectedPhoneIndex(lead, phones);
  const selected = phones[index] || selectedPhoneOption(lead) || phones[0];
  const main = document.createElement("span");
  main.className = "lead-value-primary mono-value";
  main.textContent = selected.value || selected.dial || "-";
  main.title = [selected.value || selected.dial, selected.type].filter(Boolean).join(" - ");
  const button = contactCycleButton(index + 1, phones.length, "phone number", phones.length <= 1, () => {
    const next = phones[(index + 1) % phones.length];
    state.phoneOverride = next.dial || cleanPhone(next.value);
    if (els.manualPhoneInput) els.manualPhoneInput.value = state.phoneOverride;
    renderCurrentLead();
    setAttemptStatus(`Selected phone: ${next.value || next.dial}`, "idle");
  });
  wrap.append(main, button);
  target.replaceChildren(wrap);
}

function numericValue(...values) {
  const value = firstFilled(...values);
  if (value === undefined) return 0;
  const match = String(value).match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : 0;
}

function reviewSortValue(lead) {
  return numericValue(lead?.reviewCount);
}

function ratingSortValue(lead) {
  return numericValue(lead?.ratingNumber, lead?.googleRating, lead?.averageRating, lead?.yelpRating);
}

function reviewsLabel(lead) {
  const count = firstFilled(lead?.reviewCount);
  return count !== undefined ? `${count} review${Number(count) === 1 ? "" : "s"}` : "-";
}

function ratingLabel(lead) {
  const rating = firstFilled(lead?.ratingNumber, lead?.googleRating, lead?.averageRating, lead?.yelpRating);
  return rating !== undefined ? `${rating} rating` : "-";
}

function isCallbackLead(lead) {
  const current = getLeadState(lead);
  return isCallbackOutcome(current.lastOutcome);
}

function hasImportedPriorActivity(lead) {
  return Boolean(lead?.hasImportedNote || String(lead?.importedNote || lead?.note || "").trim());
}

function hasDecisionMakerName(lead) {
  return Boolean(lead?.hasDecisionMakerName || String(lead?.decisionMakerName || "").trim());
}

function normalizedBusinessKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function leadPhoneKey(lead) {
  const phones = leadPhoneOptions(lead);
  return phones[0]?.dial || cleanPhone(lead?.phoneDial || lead?.phone || "");
}

function calledDuplicateKeys(excludeLeadId = "") {
  const phones = new Set();
  const businesses = new Set();
  for (const log of state.logs || []) {
    if (!log || log.outcome === "skipped" || log.leadId === excludeLeadId) continue;
    const phone = cleanPhone(log.phone || "");
    const business = normalizedBusinessKey(log.businessName);
    if (phone) phones.add(phone);
    if (business) businesses.add(business);
  }
  return { phones, businesses };
}

function wasCalledUnderAnotherLead(lead) {
  const keys = calledDuplicateKeys(lead?.id || "");
  const phone = leadPhoneKey(lead);
  const business = normalizedBusinessKey(lead?.businessName);
  return Boolean((phone && keys.phones.has(phone)) || (business && keys.businesses.has(business)));
}

function shouldSuppressDuplicateLead(lead, mode = els.queueMode?.value || "active") {
  if (!lead?.id || mode === "callbacks") return false;
  return wasCalledUnderAnotherLead(lead);
}

function nextCallableLeadIndex(startIndex) {
  for (let index = Math.max(0, startIndex); index < state.filtered.length; index += 1) {
    if (!wasCalledUnderAnotherLead(state.filtered[index])) return index;
  }
  return -1;
}
function sortQueueLeads() {
  const mode = els.queueSortBy?.value || "row";
  const dir = els.queueSortDir?.value === "asc" ? 1 : -1;
  const byRow = (a, b) => String(a.sheetName || "").localeCompare(String(b.sheetName || "")) || (Number(a.rowNumber) || 0) - (Number(b.rowNumber) || 0);
  state.filtered.sort((a, b) => {
    let result = 0;
    if (mode === "reviews") result = reviewSortValue(a) - reviewSortValue(b);
    else if (mode === "rating") result = ratingSortValue(a) - ratingSortValue(b);
    else if (mode === "business") result = String(a.businessName || "").localeCompare(String(b.businessName || ""));
    else if (mode === "city") result = String(a.city || "").localeCompare(String(b.city || ""));
    else result = byRow(a, b);
    return mode === "row" ? result : result * dir || byRow(a, b);
  });
}

function queueSourceLeads() {
  return els.searchAllSheetsToggle?.checked ? state.allSheetLeads : state.leads;
}

function filterLeads() {
  const term = els.searchInput.value.trim();
  const mode = els.queueMode.value;
  const requireDecisionMakerName = Boolean(els.dmNameOnlyToggle?.checked);
  state.filtered = queueSourceLeads().filter((lead) => {
    if (!matchesSearch(lead, term)) return false;
    if (requireDecisionMakerName && !hasDecisionMakerName(lead)) return false;
    if (mode !== "all" && !lead.phoneDial) return false;
    if (mode !== "all" && shouldSuppressDuplicateLead(lead, mode)) return false;
    if (mode === "fresh") return !getLeadState(lead).lastOutcome && !hasImportedPriorActivity(lead);
    if (mode === "callbacks") return isCallbackLead(lead);
    if (mode === "active") return !isTerminal(lead);
    return true;
  });
  sortQueueLeads();

  if (state.selectedIndex >= state.filtered.length) {
    state.selectedIndex = Math.max(0, state.filtered.length - 1);
  }
  state.currentLead = state.filtered[state.selectedIndex] || null;
}

function renderQueueSource() {
  const isManual = state.queueSource === "manual";
  els.sheetQueueTab?.classList.toggle("active", !isManual);
  els.manualQueueTab?.classList.toggle("active", isManual);
  els.sheetQueueTab?.setAttribute("aria-pressed", String(!isManual));
  els.manualQueueTab?.setAttribute("aria-pressed", String(isManual));
  els.manualDialPanel?.classList.toggle("hidden", !isManual);
  els.leadList?.classList.toggle("manual-mode", isManual);
  if (isManual) {
    els.manualPhoneInput?.focus();
  }
}

function renderLeadList() {
  const fragment = document.createDocumentFragment();
  state.filtered.slice(0, 350).forEach((lead, index) => {
    const current = getLeadState(lead);
    const button = document.createElement("button");
    button.type = "button";
    button.className = `lead-row${index === state.selectedIndex ? " active" : ""}`;
    button.addEventListener("click", () => selectLead(index));

    const body = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = lead.businessName || "Unnamed lead";
    const sub = document.createElement("span");
    sub.textContent = els.searchAllSheetsToggle?.checked ? `${lead.sheetName || "Sheet"} - ${lead.phone || lead.category || `Row ${lead.rowNumber}`}` : lead.phone || lead.category || `Row ${lead.rowNumber}`;
    body.append(title, sub);

    const pill = document.createElement("span");
    pill.className = `state-pill${isTerminal(lead) ? " terminal" : ""}`;
    pill.textContent = current.lastOutcomeLabel || current.lastOutcome || "New";

    button.append(body, pill);
    fragment.append(button);
  });
  els.leadList.replaceChildren(fragment);
  if (els.queueRangeLabel) {
    const visibleEnd = Math.min(8, state.filtered.length);
    els.queueRangeLabel.textContent = state.filtered.length ? `1-${visibleEnd} of ${state.filtered.length}` : "0-0 of 0";
  }
}

function setQueueSource(source) {
  state.queueSource = source === "manual" ? "manual" : "sheet";
  if (state.queueSource === "sheet") {
    state.phoneOverride = "";
    if (els.manualPhoneInput) els.manualPhoneInput.value = "";
    setAttemptStatus("Sheet queue mode active.", "idle");
  } else {
    setAttemptStatus("Manual mode active. Enter a phone number to override the selected lead.", "idle");
  }
  saveConsolePrefs();
  renderQueueSource();
  renderCurrentLead();
}

function useManualPhone() {
  const value = els.manualPhoneInput?.value.trim() || "";
  const cleaned = cleanPhone(value);
  if (!cleaned) {
    showError("Enter a valid phone number for manual mode.");
    return;
  }
  state.queueSource = "manual";
  state.phoneOverride = cleaned;
  showError("");
  setAttemptStatus(`Manual number loaded: ${cleaned}`, "saved");
  renderQueueSource();
  renderCurrentLead();
}


function noteDraftKey(lead = state.currentLead) {
  return lead?.id ? `voicecake.callNotesDraft.${lead.id}` : "";
}

function readNoteDraft(lead = state.currentLead) {
  const key = noteDraftKey(lead);
  if (!key) return "";
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function writeNoteDraft(lead = state.currentLead, value = els.notesInput?.value || "") {
  const key = noteDraftKey(lead);
  if (!key) return;
  try {
    localStorage.setItem(key, value);
  } catch {
    // Draft persistence is best-effort; saving the attempt still persists notes server-side.
  }
}

function clearNoteDraft(lead = state.currentLead) {
  const key = noteDraftKey(lead);
  if (!key) return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage cleanup failures.
  }
}

function queueNotesAutosave() {
  writeNoteDraft();
  clearTimeout(state.notesSaveTimer);
  state.notesSaveTimer = setTimeout(() => {
    persistSavedLeadNotes().catch((error) => showError(error.message));
  }, 500);
}

async function persistSavedLeadNotes() {
  const lead = state.currentLead;
  if (!lead || state.outcomeSavePending) return;
  const current = getLeadState(lead);
  if (!current.lastOutcome) return;
  const result = await api("/api/lead-followup", {
    method: "POST",
    body: JSON.stringify({
      leadId: lead.id,
      callbackAt: els.callbackInput.value,
      callbackTimezone: callbackTimezoneValue(),
      meetingAt: els.meetingInput.value,
      notes: buildAttemptNotes(),
      updateNotes: true,
    }),
  });
  state.leadState = result.state.leadState || {};
  state.logs = result.state.logs || [];
  renderLeadHistory();
  renderStats();
}

async function saveSelectedOutcomeBeforeLeaving() {
  if (!state.currentLead || !state.selectedOutcome || !state.outcomeDirty) return true;
  if (state.outcomeSavePending) return false;
  return await saveAttempt(state.selectedOutcome);
}
function setLink(link, href, label) {
  if (href) {
    link.href = href;
    link.textContent = label;
    link.style.display = "";
  } else {
    link.href = "#";
    link.textContent = label;
    link.style.display = "none";
  }
}

function renderCurrentLead() {
  const lead = state.currentLead;
  const current = getLeadState(lead);
  const activeAttempt = Boolean(state.callActive || state.recording || state.recordingScheduled || state.pendingRecording || state.attemptEnded);
  const preservePendingOutcome = Boolean(lead && (activeAttempt || (state.outcomeDirty && state.selectedOutcome)));
  els.queueMetric.textContent = String(state.filtered.length);
  if (els.queueCountMirror) els.queueCountMirror.textContent = String(state.filtered.length);
  els.attemptMetric.textContent = String(current.attempts || 0);
  els.leadPosition.textContent = state.filtered.length ? `${state.selectedIndex + 1} / ${state.filtered.length}` : "0 / 0";

  if (!lead) {
    const noAssignment = isSetter() && !state.activeCampaignId;
    els.leadMeta.textContent = noAssignment ? "Waiting for campaign assignment" : "No lead selected";
    els.companyName.textContent = noAssignment ? "No campaign assigned" : "No leads in queue";
    if (els.leadDecisionMakerLine) els.leadDecisionMakerLine.textContent = "";
    els.decisionMakerValue.replaceChildren("-");
    els.phoneValue.replaceChildren("-");
    els.categoryValue.textContent = "-";
    els.ratingValue.textContent = "-";
    els.addressValue.textContent = "-";
    els.notesInput.value = "";
    els.callbackInput.value = "";
    els.callbackInput.dataset.date = "";
    els.callbackInput.dataset.time = "";
    els.callbackReasonInput.value = "";
    els.meetingInput.value = "";
    els.meetingInput.dataset.date = "";
    els.meetingInput.dataset.time = "";
    els.meetingNoteInput.value = "";
    setCallbackTimezone(browserTimezone());
    state.selectedOutcome = "";
    setLink(els.websiteLink, "", "Website");
    setLink(els.mapsLink, "", "Google Maps");
    return;
  }

  els.leadMeta.textContent = `${lead.sheetName} · Row ${lead.rowNumber}`;
  els.companyName.textContent = lead.businessName || "Unnamed lead";
  if (els.leadDecisionMakerLine) els.leadDecisionMakerLine.textContent = "";
  renderLeadPersonValue(els.decisionMakerValue, lead);
  renderLeadPhoneValue(els.phoneValue, lead);
  els.categoryValue.textContent = reviewsLabel(lead);
  els.ratingValue.textContent = ratingLabel(lead);
  els.addressValue.textContent = lead.address || "-";
  setLink(els.websiteLink, lead.website, "Website");
  setLink(els.mapsLink, lead.googleMapsUrl, "Google Maps");

  els.notesInput.value = current.notes || readNoteDraft(lead) || lead.note || "";
  if (!preservePendingOutcome) {
    setCallbackTimezone(current.callbackTimezone || defaultCallbackTimezoneForLead(lead));
    els.callbackInput.value = current.callbackAt || "";
    els.meetingInput.value = current.meetingAt || "";
    els.callbackInput.dataset.date = datePart(els.callbackInput);
    els.callbackInput.dataset.time = timePart(els.callbackInput);
    els.meetingInput.dataset.date = datePart(els.meetingInput);
    els.meetingInput.dataset.time = timePart(els.meetingInput);
    els.callbackReasonInput.value = "";
    els.meetingNoteInput.value = "";
    state.noteAttachmentName = "";
    state.selectedOutcome = current.lastOutcome || "";
    state.outcomeDirty = false;
  }
  if (!state.callActive && !state.recording && !state.recordingScheduled && !state.pendingRecording && !state.attemptEnded) {
    state.activeRecording = current.recordingPath
      ? { path: current.recordingPath, fileName: current.recordingFile || current.recordingPath }
      : null;
  }
  renderRecordingStatus();
}

function renderCampaignSummary() {
  if (!els.campaignConsoleSummary) return;
  if (!state.activeCampaignId || !state.campaign) {
    if (els.commandCampaignLabel) els.commandCampaignLabel.textContent = state.sheet || "Sheet queue";
    els.campaignConsoleSummary.textContent = isSetter()
      ? "No active campaign is assigned. Ask a manager to assign your queue."
      : "No campaign selected. Sheet queue mode is active.";
    return;
  }
  const progress = state.campaign.progress || {};
  const todayCalls = progress.todayCalls || 0;
  const dailyTarget = progress.dailyTarget || state.campaign.dailyTarget || 0;
  const todayRemaining = progress.todayRemaining || Math.max(0, dailyTarget - todayCalls);
  const totalCalls = progress.totalCalls || 0;
  const remainingLeads = progress.remainingLeads || 0;
  const done = dailyTarget > 0 && todayCalls >= dailyTarget;
  if (els.commandCampaignLabel) els.commandCampaignLabel.textContent = state.campaign.name;
  els.campaignConsoleSummary.textContent = done
    ? `${state.campaign.name}: ${todayCalls}/${dailyTarget} calls done today. ${remainingLeads} leads left in campaign.`
    : `${state.campaign.name}: ${todayCalls}/${dailyTarget} today, ${todayRemaining} left. ${totalCalls} total calls logged.`;
}

function startOfLocalDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function startOfWeek(date = new Date()) {
  const day = date.getDay() || 7;
  const start = startOfLocalDay(date);
  start.setDate(start.getDate() - day + 1);
  return start;
}

function dateRangeForPeriod(period) {
  const now = new Date();
  const today = startOfLocalDay(now);
  if (period === "today") {
    return { from: today, to: new Date(today.getTime() + 86400000), label: "Today" };
  }
  if (period === "yesterday") {
    const from = new Date(today.getTime() - 86400000);
    return { from, to: today, label: "Yesterday" };
  }
  if (period === "this_week") {
    return { from: startOfWeek(now), to: new Date(), label: "This week" };
  }
  if (period === "last_week") {
    const thisWeek = startOfWeek(now);
    const lastWeek = new Date(thisWeek.getTime() - 7 * 86400000);
    return { from: lastWeek, to: thisWeek, label: "Last week" };
  }
  return { from: null, to: null, label: "All time" };
}

function localDateParam(date) {
  if (!date) return "";
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function statsKpiQuery(period) {
  const range = dateRangeForPeriod(period);
  const params = new URLSearchParams({ period: "day" });
  if (!range.from || !range.to) {
    params.set("range", "all_time");
    params.set("allTime", "1");
    return { range, query: params.toString() };
  }
  const inclusiveTo = new Date(range.to.getTime() - 1);
  params.set("from", localDateParam(range.from));
  params.set("to", localDateParam(inclusiveTo));
  return { range, query: params.toString() };
}

function logDate(log) {
  const date = new Date(log.createdAt);
  return Number.isNaN(date.getTime()) ? null : date;
}

function leadHistory(lead) {
  if (!lead) return [];
  return state.logs
    .filter((log) => log.leadId === lead.id)
    .sort((a, b) => (logDate(a)?.getTime() || 0) - (logDate(b)?.getTime() || 0))
    .map((log, index) => ({ ...log, attemptNumber: index + 1 }))
    .reverse();
}

function recordingButton(log) {
  if (!log.recordingPath) return null;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "mini-recording-btn";
  button.textContent = "Open recording";
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    openRecording(log.recordingPath);
  });
  return button;
}

function dateLabel(value) {
  if (!value) return "";
  const label = formatDateTime(value);
  return label === "-" ? "" : label;
}

function callbackStatus(history, lead) {
  const current = getLeadState(lead);
  const callbackLog = history.find((log) => log.callbackAt || isCallbackOutcome(log.outcome));
  const callbackAt = current.callbackAt || callbackLog?.callbackAt || "";
  const callbackTimezone = current.callbackTimezone || callbackLog?.callbackTimezone || "";
  if (callbackAt) return `Callback due ${callbackDisplay(callbackAt, callbackTimezone) || callbackAt}`;
  if (isCallbackOutcome(current.lastOutcome) || isCallbackOutcome(callbackLog?.outcome)) return "Callback due not set";
  return "No callback set";
}

function setHistoryModal(open) {
  state.historyModalOpen = Boolean(open);
  els.leadHistoryModal?.classList.toggle("hidden", !state.historyModalOpen);
  els.leadHistoryToggle?.setAttribute("aria-expanded", String(state.historyModalOpen));
  document.body.classList.toggle("modal-open", state.historyModalOpen);
  if (state.historyModalOpen) {
    renderLeadHistory();
    window.setTimeout(() => els.leadHistoryClose?.focus(), 0);
  }
}

function historyAttemptCard(log) {
  const item = document.createElement("article");
  item.className = "modal-attempt-card";

  const head = document.createElement("div");
  head.className = "modal-attempt-head";
  const title = document.createElement("strong");
  title.textContent = `Attempt ${log.attemptNumber}`;
  const outcome = document.createElement("span");
  outcome.textContent = log.outcomeLabel || outcomeLabels[log.outcome] || log.outcome || "-";
  head.append(title, outcome);

  const meta = document.createElement("dl");
  meta.className = "modal-attempt-meta";
  [
    ["Time", formatDateTime(log.createdAt)],
    ["Duration", formatDuration(log.durationSec)],
    ["Outcome", log.outcomeLabel || outcomeLabels[log.outcome] || log.outcome || "-"],
  ].forEach(([label, value]) => {
    const group = document.createElement("div");
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = label;
    dd.textContent = value;
    group.append(dt, dd);
    meta.append(group);
  });

  const notes = document.createElement("p");
  notes.className = "modal-attempt-notes";
  notes.textContent = log.notes || "No notes.";

  item.append(head, meta, notes);
    if (log.callbackAt || log.meetingAt || isCallbackOutcome(log.outcome) || isMeetingOutcome(log.outcome)) {
    const followUp = document.createElement("div");
    followUp.className = "mini-history-followup";
    const callbackCopy = log.callbackAt ? `Callback: ${callbackDisplay(log.callbackAt, log.callbackTimezone) || log.callbackAt}` : "Callback: time not set";
    const meetingCopy = log.meetingAt ? `Meeting: ${dateLabel(log.meetingAt) || log.meetingAt}` : "";
    followUp.textContent = [callbackCopy, meetingCopy].filter(Boolean).join(" · ");
    item.append(followUp);
  }
  const button = recordingButton(log);
  if (button) item.append(button);
  return item;
}

function renderLeadHistory() {
  const lead = state.currentLead;
  const history = leadHistory(lead);
  const callHistory = history.filter((log) => log.outcome !== "skipped");
  els.leadHistoryToggle.textContent = "More info";

  if (!lead) {
    els.leadHistoryAttemptCount.textContent = "0 calls";
    els.leadHistoryLastOutcome.textContent = "No lead selected";
    els.leadHistoryCallbackDue.textContent = "No callback set";
    els.leadHistoryLastTouch.textContent = "Not called yet";
    els.historyModalTitle.textContent = "Lead history";
    els.historyModalSubtitle.textContent = "No lead selected";
    els.modalHistoryAttemptCount.textContent = "0";
    els.modalHistoryLastOutcome.textContent = "-";
    els.modalHistoryCallbackDue.textContent = "No callback set";
    els.modalHistoryLastTouch.textContent = "Not called yet";
    els.modalHistoryBusiness.textContent = "-";
    els.modalHistoryPhone.textContent = "-";
    els.modalHistoryCategory.textContent = "-";
    els.modalHistoryAddress.textContent = "-";
    els.leadHistoryList.replaceChildren();
    return;
  }

  els.historyModalTitle.textContent = lead.businessName || "Lead history";
  els.historyModalSubtitle.textContent = [lead.sheetName || "-", `Row ${lead.rowNumber || "-"}`, decisionMakerLabel(lead) !== "-" ? decisionMakerLabel(lead) : ""]
    .filter(Boolean)
    .join(" · ");
  els.modalHistoryBusiness.textContent = lead.businessName || "Lead";
  els.modalHistoryPhone.textContent = lead.phone || lead.phoneDial || "-";
  els.modalHistoryCategory.textContent = lead.category || "-";
  els.modalHistoryAddress.textContent = lead.address || "-";

  if (!history.length) {
    els.leadHistoryAttemptCount.textContent = "0 calls";
    els.leadHistoryLastOutcome.textContent = "No prior attempts";
    els.leadHistoryCallbackDue.textContent = callbackStatus(history, lead);
    els.leadHistoryLastTouch.textContent = "Not called yet";
    els.modalHistoryAttemptCount.textContent = "0";
    els.modalHistoryLastOutcome.textContent = "No prior attempts";
    els.modalHistoryCallbackDue.textContent = callbackStatus(history, lead);
    els.modalHistoryLastTouch.textContent = "Not called yet";
    const empty = document.createElement("div");
    empty.className = "mini-history-empty";
    empty.textContent = "No previous attempts for this lead.";
    els.leadHistoryList.replaceChildren(empty);
    return;
  }

  const latest = history[0];
  els.leadHistoryAttemptCount.textContent = `${callHistory.length} call${callHistory.length === 1 ? "" : "s"}`;
  els.leadHistoryLastOutcome.textContent = latest.outcomeLabel || outcomeLabels[latest.outcome] || latest.outcome || "-";
  els.leadHistoryCallbackDue.textContent = callbackStatus(history, lead);
  els.leadHistoryLastTouch.textContent = `Last called ${dateLabel(latest.createdAt) || "-"}`;
  els.modalHistoryAttemptCount.textContent = String(callHistory.length);
  els.modalHistoryLastOutcome.textContent = latest.outcomeLabel || outcomeLabels[latest.outcome] || latest.outcome || "-";
  els.modalHistoryCallbackDue.textContent = callbackStatus(history, lead);
  els.modalHistoryLastTouch.textContent = dateLabel(latest.createdAt) || "-";

  const fragment = document.createDocumentFragment();
  history.forEach((log) => {
    fragment.append(historyAttemptCard(log));
  });
  els.leadHistoryList.replaceChildren(fragment);
}

function logsForStatsPeriod() {
  const range = dateRangeForPeriod(els.statsRange?.value || "today");
  const logs = state.logs.filter((log) => {
    const date = logDate(log);
    if (!date) return false;
    if (range.from && date < range.from) return false;
    if (range.to && date >= range.to) return false;
    return true;
  });
  return { logs, range };
}

function hasOutcomeTrait(log, trait) {
  if (trait === "response" && noResponseOutcomes.has(log.outcome)) return false;
  return Boolean(outcomeTraits[log.outcome]?.[trait]);
}

function countWithTrait(logs, trait) {
  return logs.filter((log) => hasOutcomeTrait(log, trait)).length;
}

function rate(part, total) {
  if (!total) return "0%";
  const percent = (part / total) * 100;
  return `${percent >= 10 || percent === 0 ? Math.round(percent) : percent.toFixed(1)}%`;
}

function setStat(countEl, rateEl, value, helperText) {
  if (countEl) countEl.textContent = String(value);
  if (rateEl) rateEl.textContent = helperText;
}

function setFunnelRow(countEl, barEl, rateEl, value, total) {
  if (countEl) countEl.textContent = String(value);
  const percent = total ? Math.max(3, Math.min(100, (value / total) * 100)) : 0;
  if (barEl) barEl.style.setProperty("--value", `${percent}%`);
  if (rateEl) rateEl.textContent = rate(value, total);
}

function renderOutcomeMixFromKpis(rows) {
  if (!rows?.length) {
    const empty = document.createElement("div");
    empty.className = "outcome-summary-empty";
    empty.textContent = "No outcomes in this period.";
    els.outcomeSummaryList.replaceChildren(empty);
    return;
  }
  const max = Math.max(...rows.map((row) => Number(row.count) || 0), 1);
  const fragment = document.createDocumentFragment();
  rows.slice(0, 8).forEach((row) => {
    const count = Number(row.count) || 0;
    const item = document.createElement("div");
    item.className = "outcome-summary-row";
    const label = document.createElement("span");
    label.textContent = row.label || outcomeLabels[row.key] || row.key || "Unknown";
    const value = document.createElement("strong");
    value.textContent = String(count);
    const bar = document.createElement("i");
    bar.style.width = `${Math.max(8, (count / max) * 100)}%`;
    item.append(label, value, bar);
    fragment.append(item);
  });
  els.outcomeSummaryList.replaceChildren(fragment);
}

function renderStatsFromKpis(payload, range) {
  const summary = payload.summary || {};
  const stats = {
    totalCalls: Number(summary.totalCalls) || 0,
    responses: Number(summary.responses) || 0,
    callbacks: Number(summary.callbacks) || 0,
    gatekeepers: Number(summary.gatekeepers) || 0,
    decisionMakers: Number(summary.dmReached) || 0,
    pitched: Number(summary.pitched) || 0,
    resonated: Number(summary.resonated) || 0,
    conversations: Number(summary.dmReached) || 0,
    booked: Number(summary.booked) || 0,
  };

  els.statsSubtitle.textContent = `${range.label} · global · ${stats.totalCalls} logged call${stats.totalCalls === 1 ? "" : "s"}`;
  if (els.funnelTitle) els.funnelTitle.textContent = `${range.label} funnel`;
  setStat(els.statTotalCalls, els.rateTotalCalls, stats.totalCalls, "Logged attempts");
  setStat(els.statResponses, els.rateResponses, stats.responses, `${rate(stats.responses, stats.totalCalls)} of calls`);
  setStat(els.statCallbacks, els.rateCallbacks, stats.callbacks, `${rate(stats.callbacks, stats.responses)} of responses`);
  setStat(els.statGatekeepers, els.rateGatekeepers, stats.gatekeepers, `${rate(stats.gatekeepers, stats.responses)} of responses`);
  setStat(
    els.statDecisionMakers,
    els.rateDecisionMakers,
    stats.decisionMakers,
    `${rate(stats.decisionMakers, stats.responses)} of responses`,
  );
  setStat(els.statPitched, els.ratePitched, stats.pitched, `${rate(stats.pitched, stats.decisionMakers)} of DM reached`);
  setStat(els.statResonated, els.rateResonated, stats.resonated, `${rate(stats.resonated, stats.pitched)} of pitched`);
  setStat(
    els.statConversations,
    els.rateConversations,
    stats.conversations,
    `${rate(stats.conversations, stats.decisionMakers)} of DM reached`,
  );
  setStat(els.statBooked, els.rateBooked, stats.booked, `${rate(stats.booked, stats.pitched)} of pitched`);

  if (els.funnelTotal) els.funnelTotal.textContent = String(stats.totalCalls);
  setFunnelRow(els.funnelResponses, els.funnelResponsesBar, els.funnelResponsesRate, stats.responses, stats.totalCalls);
  setFunnelRow(els.funnelDm, els.funnelDmBar, els.funnelDmRate, stats.decisionMakers, stats.responses);
  setFunnelRow(els.funnelPitched, els.funnelPitchedBar, els.funnelPitchedRate, stats.pitched, stats.decisionMakers);
  setFunnelRow(els.funnelBooked, els.funnelBookedBar, els.funnelBookedRate, stats.booked, stats.pitched);

  const dailyTarget = state.campaign?.progress?.dailyTarget || state.campaign?.dailyTarget || 200;
  const progressTotal = Math.max(1, dailyTarget);
  const sessionPercent = Math.max(0, Math.min(100, (stats.totalCalls / progressTotal) * 100));
  if (els.sessionProgressBar) els.sessionProgressBar.style.setProperty("--value", `${sessionPercent}%`);
  if (els.sessionProgressText) els.sessionProgressText.textContent = `${stats.totalCalls} / ${progressTotal}`;

  renderOutcomeMixFromKpis(payload.breakdowns?.outcomes || []);
}

function renderStats() {
  if (!els.statsRange) return;

  const { logs, range } = logsForStatsPeriod();
  if (state.statsPayload?.period === els.statsRange.value) {
    renderStatsFromKpis(state.statsPayload.payload, range);
    return;
  }

  const callLogs = logs.filter((log) => log.outcome !== "skipped");
  const outcomeCounts = new Map();
  const stats = {
    totalCalls: callLogs.length,
    responses: countWithTrait(callLogs, "response"),
    callbacks: countWithTrait(callLogs, "callback"),
    gatekeepers: countWithTrait(callLogs, "gatekeeper"),
    decisionMakers: countWithTrait(callLogs, "decisionMaker"),
    pitched: countWithTrait(callLogs, "pitched"),
    resonated: countWithTrait(callLogs, "resonated"),
    conversations: countWithTrait(callLogs, "conversation"),
    booked: countWithTrait(callLogs, "booked"),
  };

  for (const log of callLogs) {
    const key = log.outcome || "unknown";
    outcomeCounts.set(key, (outcomeCounts.get(key) || 0) + 1);
  }

  els.statsSubtitle.textContent = `${range.label} · global · ${callLogs.length} logged call${callLogs.length === 1 ? "" : "s"}`;
  if (els.funnelTitle) els.funnelTitle.textContent = `${range.label} funnel`;
  setStat(els.statTotalCalls, els.rateTotalCalls, stats.totalCalls, "Logged attempts");
  setStat(els.statResponses, els.rateResponses, stats.responses, `${rate(stats.responses, stats.totalCalls)} of calls`);
  setStat(els.statCallbacks, els.rateCallbacks, stats.callbacks, `${rate(stats.callbacks, stats.responses)} of responses`);
  setStat(els.statGatekeepers, els.rateGatekeepers, stats.gatekeepers, `${rate(stats.gatekeepers, stats.responses)} of responses`);
  setStat(
    els.statDecisionMakers,
    els.rateDecisionMakers,
    stats.decisionMakers,
    `${rate(stats.decisionMakers, stats.responses)} of responses`,
  );
  setStat(els.statPitched, els.ratePitched, stats.pitched, `${rate(stats.pitched, stats.decisionMakers)} of DM reached`);
  setStat(els.statResonated, els.rateResonated, stats.resonated, `${rate(stats.resonated, stats.pitched)} of pitched`);
  setStat(
    els.statConversations,
    els.rateConversations,
    stats.conversations,
    `${rate(stats.conversations, stats.decisionMakers)} of DM reached`,
  );
  setStat(els.statBooked, els.rateBooked, stats.booked, `${rate(stats.booked, stats.pitched)} of pitched`);

  if (els.funnelTotal) els.funnelTotal.textContent = String(stats.totalCalls);
  setFunnelRow(els.funnelResponses, els.funnelResponsesBar, els.funnelResponsesRate, stats.responses, stats.totalCalls);
  setFunnelRow(els.funnelDm, els.funnelDmBar, els.funnelDmRate, stats.decisionMakers, stats.responses);
  setFunnelRow(els.funnelPitched, els.funnelPitchedBar, els.funnelPitchedRate, stats.pitched, stats.decisionMakers);
  setFunnelRow(els.funnelBooked, els.funnelBookedBar, els.funnelBookedRate, stats.booked, stats.pitched);

  const dailyTarget = state.campaign?.progress?.dailyTarget || state.campaign?.dailyTarget || 200;
  const progressTotal = Math.max(1, dailyTarget);
  const sessionPercent = Math.max(0, Math.min(100, (stats.totalCalls / progressTotal) * 100));
  if (els.sessionProgressBar) els.sessionProgressBar.style.setProperty("--value", `${sessionPercent}%`);
  if (els.sessionProgressText) els.sessionProgressText.textContent = `${stats.totalCalls} / ${progressTotal}`;

  const sortedOutcomes = [...outcomeCounts.entries()].sort((a, b) => b[1] - a[1]);
  if (!sortedOutcomes.length) {
    const empty = document.createElement("div");
    empty.className = "outcome-summary-empty";
    empty.textContent = "No outcomes in this period.";
    els.outcomeSummaryList.replaceChildren(empty);
    return;
  }

  const max = Math.max(...sortedOutcomes.map(([, count]) => count));
  const fragment = document.createDocumentFragment();
  sortedOutcomes.slice(0, 8).forEach(([outcome, count]) => {
    const row = document.createElement("div");
    row.className = "outcome-summary-row";
    const label = document.createElement("span");
    label.textContent = outcomeLabels[outcome] || outcome;
    const value = document.createElement("strong");
    value.textContent = String(count);
    const bar = document.createElement("i");
    bar.style.width = `${Math.max(8, (count / max) * 100)}%`;
    row.append(label, value, bar);
    fragment.append(row);
  });
  els.outcomeSummaryList.replaceChildren(fragment);
}

function renderRecorder() {
  const warningOff = state.callActive && els.autoRecordToggle.checked && !state.recording && !state.recordingScheduled && !state.armed;
  els.recordBtn.classList.toggle("is-recording", state.recording);
  els.recordBtn.classList.toggle("is-queued", state.recordingScheduled);
  els.recordBtn.classList.toggle("is-armed", state.armed && !state.recording && !state.recordingScheduled);
  els.recordBtn.classList.toggle("is-off-warning", warningOff);
  els.recorderMetric.closest(".metric")?.classList.toggle("recorder-warning", warningOff);
  renderSystemStatus();

  if (state.recordingScheduled) {
    els.recorderMetric.textContent = "Queued";
    els.recordBtnLabel.textContent = "Recording Starting";
    els.recordBtn.disabled = true;
    return;
  }
  if (state.recording) {
    els.recorderMetric.textContent = "Recording";
    els.recordBtnLabel.textContent = "Recording Live";
    els.recordBtn.disabled = true;
    return;
  }
  if (state.armed) {
    els.recorderMetric.textContent = "Armed";
    els.armRecorderBtn.textContent = "Recorder Armed";
    els.recordBtnLabel.textContent = "Recorder Ready";
    els.recordBtn.disabled = true;
    return;
  }
  if (warningOff) {
    els.recorderMetric.textContent = "Off";
    els.armRecorderBtn.textContent = "Arm Recorder";
    els.recordBtnLabel.textContent = "Not Recording";
    els.recordBtn.disabled = true;
    return;
  }
  els.recorderMetric.textContent = "Off";
  els.armRecorderBtn.textContent = "Arm Recorder";
  els.recordBtnLabel.textContent = "Recorder Off";
  els.recordBtn.disabled = true;
}

function renderSystemStatus() {
  if (els.qualityRecording) {
    els.qualityRecording.textContent = state.recording
      ? "Recording live"
      : state.recordingScheduled
        ? "Starts soon"
        : state.armed
          ? "Armed"
          : "Off";
  }
  if (els.qualityTranscript) {
    els.qualityTranscript.textContent = state.recording || state.recordingScheduled
      ? "Waiting for save"
      : state.activeRecording?.path
        ? "Ready on Recordings page"
        : "Waiting for clip";
  }
  if (els.qualityClip) {
    els.qualityClip.textContent = state.pendingRecording
      ? "Saving"
      : state.activeRecording?.fileName
        ? String(state.activeRecording.fileName).split(/[\\/]/).pop()
        : "None";
  }
}

function renderLatestClip() {
  if (!els.latestClipPanel || !els.latestClipAudio || !els.latestClipName) return;
  const recording = state.activeRecording;
  const path = recording?.path || "";
  if (!path) {
    els.latestClipPanel.classList.add("hidden");
    els.latestClipAudio.removeAttribute("src");
    els.latestClipName.textContent = "No recording yet";
    return;
  }

  const fileName = recording.fileName || String(path).split(/[\\/]/).pop() || "Recording";
  const relative = relativeRecordingPath(path);
  els.latestClipName.textContent = fileName;
  els.latestClipPanel.classList.remove("hidden");
  if (relative) {
    const audioUrl = `/api/recording-audio?path=${encodeURIComponent(relative)}`;
    if (els.latestClipAudio.getAttribute("src") !== audioUrl) {
      els.latestClipAudio.src = audioUrl;
    }
  } else {
    els.latestClipAudio.removeAttribute("src");
  }
}

function renderAttemptStatus() {
  const providerLabel = callProviderLabel();
  const message =
    state.lastActionMessage ||
    (state.callActive ? `Call in progress. End the ${providerLabel} call, then click End Attempt.` : "Ready to call.");
  els.attemptStatus.textContent = message;
  els.attemptStatus.className = `attempt-status ${state.lastActionTone || "idle"}`;
  els.stopCallBtn.classList.toggle("attempt-live", state.callActive);
  els.stopCallBtn.classList.toggle("attempt-ended", state.attemptEnded);
  els.stopCallBtn.textContent = state.attemptEnded ? "Attempt Ended" : "End Attempt";
}

function isGatekeeperOutcome(outcome) {
  return outcome === "gatekeeper" || gatekeeperDetailOutcomes.has(outcome);
}

function clearFollowupDraft() {
  els.callbackInput.value = "";
  els.callbackInput.dataset.date = "";
  els.callbackInput.dataset.time = "";
  els.callbackReasonInput.value = "";
  els.meetingInput.value = "";
  els.meetingInput.dataset.date = "";
  els.meetingInput.dataset.time = "";
  els.meetingNoteInput.value = "";
  updateDateButton(els.callbackInput, els.callbackDateBtn);
  updateDateButton(els.meetingInput, els.meetingDateBtn);
  syncTimeSelect(els.callbackInput, els.callbackTimeSelect);
  syncTimeSelect(els.meetingInput, els.meetingTimeSelect);
  closeCalendars();
}

function switchOutcomeBranch(branch) {
  const nextBranch = branch || "call_status";
  const selectedBranch = outcomeBranchByOutcome[state.selectedOutcome] || "";
  if (state.selectedOutcome && selectedBranch && selectedBranch !== nextBranch) {
    state.selectedOutcome = "";
    state.outcomeDirty = false;
    clearFollowupDraft();
    setAttemptStatus("Outcome cleared. Select an outcome from this branch.", "idle");
  }
  setOutcomeBranch(nextBranch);
  renderOutcomeButtons();
}

function setOutcomeBranch(branch) {
  state.outcomeBranch = branch || "call_status";
  document.querySelectorAll("[data-outcome-branch]").forEach((button) => {
    const active = button.dataset.outcomeBranch === state.outcomeBranch;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll("[data-outcome-group]").forEach((group) => {
    group.classList.toggle("hidden", group.dataset.outcomeGroup !== state.outcomeBranch);
  });
}

function renderOutcomeButtons() {
  const selectedBranch = outcomeBranchByOutcome[state.selectedOutcome] || state.outcomeBranch || "call_status";
  setOutcomeBranch(selectedBranch);
  document.querySelectorAll(".outcome-btn").forEach((button) => {
    const outcome = button.dataset.outcome || "";
    const active =
      outcome === state.selectedOutcome ||
      (outcome === "gatekeeper" && gatekeeperDetailOutcomes.has(state.selectedOutcome));
    button.classList.toggle("selected", active);
    button.disabled = false;
  });
  els.gatekeeperDetailOptions?.classList.toggle("expanded", isGatekeeperOutcome(state.selectedOutcome));
  const label = state.selectedOutcome ? outcomeLabels[state.selectedOutcome] || state.selectedOutcome : "No outcome selected";
  els.selectedOutcomeLabel.textContent = label;
  els.clearOutcomeBtn.disabled = !state.currentLead || (!state.selectedOutcome && !els.callbackInput.value && !els.meetingInput.value);
  renderFollowupFields();
}

function renderFollowupFields() {
  const isCallback = isCallbackOutcome(state.selectedOutcome);
  const isBooked = isMeetingOutcome(state.selectedOutcome);
  const showFollowup = isCallback || isBooked;
  const shell = document.querySelector(".followup-shell");
  shell?.classList.toggle("hidden", !showFollowup);
  els.callbackFollowup.classList.toggle("hidden", !isCallback);
  els.meetingFollowup.classList.toggle("hidden", !isBooked);
  shell?.classList.remove("is-collapsed");
  els.followupCollapseBtn?.setAttribute("aria-expanded", "true");
  if (els.followupSaveBtn) {
    els.followupSaveBtn.textContent = isBooked ? "Save meeting" : "Save follow-up";
    els.followupSaveBtn.disabled = !showFollowup || !state.currentLead || state.outcomeSavePending;
  }
  if (!isCallback) {
    els.callbackInput.value = "";
    els.callbackInput.dataset.date = "";
    els.callbackInput.dataset.time = "";
    els.callbackReasonInput.value = "";
    updateDateButton(els.callbackInput, els.callbackDateBtn);
  }
  if (!isBooked) {
    els.meetingInput.value = "";
    els.meetingInput.dataset.date = "";
    els.meetingInput.dataset.time = "";
    els.meetingNoteInput.value = "";
    updateDateButton(els.meetingInput, els.meetingDateBtn);
  }
  syncTimeSelect(els.callbackInput, els.callbackTimeSelect);
  syncTimeSelect(els.meetingInput, els.meetingTimeSelect);
}

function renderNoteTools() {
  els.notesInput?.classList.toggle("large-note-text", state.noteLargeText);
  els.noteTextBtn?.classList.toggle("active", state.noteLargeText);
  if (els.noteAttachmentLabel) {
    els.noteAttachmentLabel.classList.toggle("hidden", !state.noteAttachmentName);
    els.noteAttachmentLabel.textContent = state.noteAttachmentName ? `Attached reference: ${state.noteAttachmentName}` : "";
  }
}

function toggleFollowupCollapse() {
  state.followupCollapsed = !state.followupCollapsed;
  renderFollowupFields();
}

function toggleNoteTextSize() {
  state.noteLargeText = !state.noteLargeText;
  renderNoteTools();
  els.notesInput?.focus();
}

function insertAtCursor(input, text) {
  if (!input) return;
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? input.value.length;
  input.value = `${input.value.slice(0, start)}${text}${input.value.slice(end)}`;
  const next = start + text.length;
  input.focus();
  input.setSelectionRange(next, next);
  queueFollowupSave();
}

function insertNoteBullet() {
  const input = els.notesInput;
  if (!input) return;
  const start = input.selectionStart ?? input.value.length;
  const prefix = start > 0 && input.value[start - 1] !== "\n" ? "\n- " : "- ";
  insertAtCursor(input, prefix);
}

function attachNoteReference(file) {
  if (!file) return;
  state.noteAttachmentName = file.name;
  const line = `[Attachment reference: ${file.name}]`;
  if (!els.notesInput.value.includes(line)) {
    const spacer = els.notesInput.value.trim() ? "\n" : "";
    els.notesInput.value = `${els.notesInput.value}${spacer}${line}`;
  }
  renderNoteTools();
  queueFollowupSave();
}

function renderRecordingStatus() {
  if (state.callActive && els.autoRecordToggle.checked && !state.armed && !state.recording && !state.recordingScheduled) {
    els.recordingStatus.textContent = "Warning: this call is not being recorded. Arm recorder before dialing.";
    els.recordingStatus.classList.add("warning");
    return;
  }
  els.recordingStatus.classList.remove("warning");
  if (state.pendingRecording) {
    els.recordingStatus.textContent = "Saving recording";
    return;
  }
  if (state.recordingScheduled) {
    els.recordingStatus.textContent = `Recording will start ${state.recordingDelayMs / 1000}s after Call Zoom.`;
    return;
  }
  if (state.recording) {
    els.recordingStatus.textContent = "Recording current attempt";
    return;
  }
  if (state.activeRecording?.path) {
    els.recordingStatus.textContent = state.activeRecording.path;
    return;
  }
  if (state.armed) {
    els.recordingStatus.textContent = "Recorder armed. Stay on Console while calling; leaving this page can stop capture.";
    return;
  }
  els.recordingStatus.textContent = "Arm recorder once, choose Entire screen, and enable system audio.";
}

async function refreshConsoleData({ quiet = true } = {}) {
  if (state.recording || state.recordingScheduled || state.pendingRecording) return;
  const selectedId = state.currentLead?.id || "";
  try {
    await refreshState();
    await refreshPerformanceStats({ quiet: true });
    await loadCampaigns({ keepSelection: true });
    filterLeads();
    if (selectedId) {
      const selectedIndex = state.filtered.findIndex((lead) => lead.id === selectedId);
      if (selectedIndex >= 0) state.selectedIndex = selectedIndex;
    }
    state.currentLead = state.filtered[state.selectedIndex] || null;
    render();
  } catch (error) {
    if (!quiet) showError(error.message);
  }
}

async function refreshPerformanceStats({ quiet = true } = {}) {
  if (!els.statsRange || state.statsRefreshing) return;
  const period = els.statsRange.value || "today";
  const { query } = statsKpiQuery(period);
  state.statsRefreshing = true;
  if (els.statsRefreshBtn) {
    els.statsRefreshBtn.disabled = true;
    els.statsRefreshBtn.classList.add("is-refreshing");
    els.statsRefreshBtn.setAttribute("aria-busy", "true");
  }
  try {
    const payload = await api(`/api/kpis?${query}`);
    state.statsPayload = { period, payload, refreshedAt: Date.now() };
    renderStats();
  } catch (error) {
    state.statsPayload = null;
    renderStats();
    if (!quiet) showError(error.message);
  } finally {
    state.statsRefreshing = false;
    if (els.statsRefreshBtn) {
      els.statsRefreshBtn.disabled = false;
      els.statsRefreshBtn.classList.remove("is-refreshing");
      els.statsRefreshBtn.removeAttribute("aria-busy");
    }
  }
}

function startLiveRefresh() {
  clearInterval(state.liveRefreshTimer);
  if (isSetter()) return;
  state.liveRefreshTimer = setInterval(() => {
    if (document.visibilityState !== "visible") return;
    refreshConsoleData().catch(() => {});
  }, 60000);
}

function render() {
  filterLeads();
  renderQueuePanel();
  renderQueueSource();
  renderLeadList();
  renderCurrentLead();
  renderLeadHistory();
  renderStats();
  renderRecorder();
  renderLatestClip();
  renderCallProvider();
  renderAttemptStatus();
  renderOutcomeButtons();
  renderNoteTools();
  renderCampaignSummary();
  if (!state.currentLead) {
    [els.armRecorderBtn, els.callBtn, els.recordBtn, els.stopCallBtn, els.callNextBtn, els.prevBtn, els.nextBtn, els.followupSaveBtn, els.clearOutcomeBtn]
      .filter(Boolean)
      .forEach((button) => {
        button.disabled = true;
      });
    document.querySelectorAll(".outcome-btn").forEach((button) => {
      button.disabled = true;
    });
  }
}

function renderQueuePanel() {
  els.workspace?.classList.toggle("queue-collapsed", state.queuePanelCollapsed);
  if (els.queuePanelToggle) {
    els.queuePanelToggle.setAttribute("aria-expanded", String(!state.queuePanelCollapsed));
    els.queuePanelToggle.querySelector("span").textContent = state.queuePanelCollapsed ? "Show queue controls" : "Hide queue controls";
  }
}

async function selectLead(index) {
  if (state.recording) {
    showError("Stop the active recording before changing leads.");
    return;
  }
  state.selectedIndex = Math.max(0, Math.min(index, state.filtered.length - 1));
  state.currentLead = state.filtered[state.selectedIndex] || null;
  state.phoneOverride = "";
  setHistoryModal(false);
  cancelScheduledRecording();
  clearInterval(state.timerInterval);
  els.timerMetric.textContent = "00:00";
  resetAttemptState("Ready to call.");
  showError("");
  render();
}

async function loadConfig() {
  state.config = await api("/api/config");
  state.deepLink = parseConsoleDeepLink();
  const prefs = readConsolePrefs();
  els.leadFileLabel.textContent = state.config.leadFile;
  els.sheetSelect.replaceChildren(
    ...state.config.sheets.map((sheet) => {
      const option = document.createElement("option");
      option.value = sheet.name;
      option.textContent = `${sheet.name} (${sheet.callableCount})`;
      return option;
    }),
  );
  state.sheet =
    state.config.sheets.find((sheet) => sheet.name === state.config.defaultSheet)?.name || state.config.sheets[0]?.name || "";
  if (!state.deepLink && prefs.sheet && state.config.sheets.some((sheet) => sheet.name === prefs.sheet)) {
    state.sheet = prefs.sheet;
  }
  if (state.deepLink?.sheetName && state.config.sheets.some((sheet) => sheet.name === state.deepLink.sheetName)) {
    state.sheet = state.deepLink.sheetName;
  }
  els.sheetSelect.value = state.sheet;
  if (isSetter()) {
    state.sheet = "";
    state.queueSource = "sheet";
    els.sheetSelect.value = "";
    els.sheetSelect.disabled = true;
    els.manualQueueTab.hidden = true;
    els.searchAllSheetsToggle?.closest("label")?.setAttribute("hidden", "");
  }
  if (prefs.queueMode && [...els.queueMode.options].some((option) => option.value === prefs.queueMode)) {
    els.queueMode.value = prefs.queueMode;
  }
  if (typeof prefs.search === "string") {
    els.searchInput.value = prefs.search;
  }
  if (typeof prefs.searchAllSheets === "boolean" && els.searchAllSheetsToggle) {
    els.searchAllSheetsToggle.checked = prefs.searchAllSheets;
  }
  if (prefs.queueSortBy && els.queueSortBy && [...els.queueSortBy.options].some((option) => option.value === prefs.queueSortBy)) {
    els.queueSortBy.value = prefs.queueSortBy;
  }
  if (prefs.queueSortDir && els.queueSortDir && [...els.queueSortDir.options].some((option) => option.value === prefs.queueSortDir)) {
    els.queueSortDir.value = prefs.queueSortDir;
  }
  if (typeof prefs.dmNameOnly === "boolean" && els.dmNameOnlyToggle) {
    els.dmNameOnlyToggle.checked = prefs.dmNameOnly;
  }
  if (prefs.callProvider === "quo" || prefs.callProvider === "zoom") {
    state.callProvider = prefs.callProvider;
  }
  renderCallProvider();
  if (!isSetter() && prefs.queueSource === "manual") {
    state.queueSource = "manual";
  }
}

async function loadCampaigns({ keepSelection = false } = {}) {
  const payload = await api("/api/campaigns");
  state.campaigns = payload.campaigns || [];
  const linked = state.deepLink?.campaignId || "";
  const prefs = readConsolePrefs();
  state.activeCampaignId = isSetter()
    ? (state.campaigns.length === 1 ? state.campaigns[0].id : payload.activeCampaignId || "")
    : keepSelection
    ? state.activeCampaignId
    : linked || prefs.campaignId || payload.activeCampaignId || "";
  if (state.activeCampaignId && !state.campaigns.some((campaign) => campaign.id === state.activeCampaignId)) {
    state.activeCampaignId = "";
  }
  state.campaign = state.campaigns.find((campaign) => campaign.id === state.activeCampaignId) || null;
  const options = state.campaigns
    .filter((campaign) => campaign.status !== "archived")
    .map((campaign) => {
      const option = document.createElement("option");
      const progress = campaign.progress || {};
      option.value = campaign.id;
      option.textContent = `${campaign.name} (${progress.todayCalls || 0}/${progress.dailyTarget || campaign.dailyTarget || 0} today)`;
      return option;
    });
  if (!isSetter()) {
    options.unshift((() => {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = state.sheet || "No campaign";
      return option;
    })());
  }
  els.campaignSelect.replaceChildren(...options);
  els.campaignSelect.value = state.activeCampaignId;
  els.campaignSelect.disabled = isSetter() && state.campaigns.length <= 1;
  els.campaignSelect.hidden = isSetter() && state.campaigns.length <= 1;
  renderCampaignSummary();
}


async function ensureAllSheetLeads() {
  if (state.allSheetLeads.length) return;
  const payload = await api("/api/leads-dashboard");
  state.allSheetLeads = (payload.sheets || []).flatMap((sheet) => sheet.leads || []);
}
async function loadLeads() {
  if (!state.sheet && !state.activeCampaignId) {
    if (isSetter()) {
      const logsPayload = await api("/api/logs");
      state.logs = logsPayload.logs || [];
      state.leadState = logsPayload.leadState || {};
      state.leads = [];
      render();
    }
    return;
  }
  let payload;
  if (state.activeCampaignId) {
    payload = await api(`/api/campaign-leads?campaignId=${encodeURIComponent(state.activeCampaignId)}`);
    state.campaign = payload.campaign || state.campaign;
    state.leads = payload.leads || [];
    els.sheetSelect.disabled = true;
  } else {
    payload = await api(`/api/leads?sheet=${encodeURIComponent(state.sheet)}`);
    state.leads = payload.leads || [];
    state.leadState = payload.state?.leadState || {};
    state.campaign = null;
    els.sheetSelect.disabled = false;
  }
  if (!isSetter() && els.searchAllSheetsToggle?.checked) await ensureAllSheetLeads();
  const logsPayload = await api("/api/logs");
  state.logs = logsPayload.logs || [];
  state.leadState = logsPayload.leadState || state.leadState || {};
  state.selectedIndex = 0;
  render();

  if (state.deepLink?.leadId) {
    let linkedIndex = state.filtered.findIndex((lead) => lead.id === state.deepLink.leadId);
    if (linkedIndex < 0) {
      els.queueMode.value = "all";
      render();
      linkedIndex = state.filtered.findIndex((lead) => lead.id === state.deepLink.leadId);
    }
    if (linkedIndex >= 0) {
      state.selectedIndex = linkedIndex;
      state.currentLead = state.filtered[state.selectedIndex] || null;
      state.phoneOverride = state.deepLink.phone || "";
      render();
      if (state.deepLink.autoCall && !state.autoCallHandled) {
        state.autoCallHandled = true;
        window.setTimeout(() => dialCurrentLead(), 250);
      }
    }
  }
  saveConsolePrefs();
}

async function refreshState() {
  const payload = await api("/api/logs");
  state.leadState = payload.leadState || {};
  state.logs = payload.logs || [];
}

async function nextLead() {
  const oldLeadId = state.currentLead?.id;
  const oldIndex = state.selectedIndex;
  writeNoteDraft();
  if (!(await saveSelectedOutcomeBeforeLeaving())) return;
  filterLeads();
  if (!state.filtered.length) return;
  const visibleIndex = state.filtered.findIndex((lead) => lead.id === oldLeadId);
  const targetIndex = nextCallableLeadIndex(visibleIndex >= 0 ? visibleIndex + 1 : oldIndex);
  if (targetIndex < 0 || targetIndex >= state.filtered.length) {
    const filter = activeFilterSummary();
    setAttemptStatus(
      filter
        ? `No next lead inside the current ${filter} view. Clear search or change queue mode to continue.`
        : "You are already on the last visible lead.",
      "idle",
    );
    render();
    return;
  }
  return selectLead(targetIndex);
}

function previousLead() {
  const oldLeadId = state.currentLead?.id;
  const oldIndex = state.selectedIndex;
  filterLeads();
  if (!state.filtered.length) return;
  const visibleIndex = state.filtered.findIndex((lead) => lead.id === oldLeadId);
  const targetIndex = visibleIndex >= 0 ? visibleIndex - 1 : oldIndex - 1;
  if (targetIndex < 0) {
    const filter = activeFilterSummary();
    setAttemptStatus(
      filter
        ? `No previous lead inside the current ${filter} view. Clear search or change queue mode to continue.`
        : "You are already on the first visible lead.",
      "idle",
    );
    render();
    return;
  }
  return selectLead(targetIndex);
}

async function callNextLead() {
  if ((state.recording || state.recordingScheduled || state.pendingRecording) && !state.selectedOutcome) {
    showError("Select an outcome first so the current recording can be stopped and saved before calling the next lead.");
    return;
  }
  const oldLeadId = state.currentLead?.id;
  const oldIndex = state.selectedIndex;
  writeNoteDraft();
  if (!(await saveSelectedOutcomeBeforeLeaving())) return;
  filterLeads();
  if (!state.filtered.length) return;
  const visibleIndex = state.filtered.findIndex((lead) => lead.id === oldLeadId);
  const targetIndex = nextCallableLeadIndex(visibleIndex >= 0 ? visibleIndex + 1 : oldIndex);
  if (targetIndex < 0 || targetIndex >= state.filtered.length) {
    const filter = activeFilterSummary();
    setAttemptStatus(
      filter
        ? `No next lead inside the current ${filter} view. Clear search or change queue mode before Call Next.`
        : "No next lead is available in the current queue.",
      "idle",
    );
    render();
    return;
  }
  await selectLead(targetIndex);
  await dialCurrentLead();
}

async function armRecorder() {
  showError("");
  if (!navigator.mediaDevices?.getDisplayMedia) {
    showError("Screen audio capture is not available in this browser.");
    return;
  }

  try {
    const displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    let micStream = null;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (error) {
      showError("Microphone was not added. The clip will use shared screen/system audio only.");
    }

    const context = new AudioContext();
    const destination = context.createMediaStreamDestination();
    let sources = 0;

    if (displayStream.getAudioTracks().length) {
      context.createMediaStreamSource(displayStream).connect(destination);
      sources += 1;
    }
    if (micStream?.getAudioTracks().length) {
      context.createMediaStreamSource(micStream).connect(destination);
      sources += 1;
    }
    if (!sources) {
      displayStream.getTracks().forEach((track) => track.stop());
      micStream?.getTracks().forEach((track) => track.stop());
      await context.close();
      showError("No audio source was shared. Arm again and enable system audio.");
      return;
    }

    displayStream.getVideoTracks().forEach((track) => {
      track.addEventListener("ended", () => {
        state.armed = false;
        renderRecorder();
      });
    });

    state.displayStream = displayStream;
    state.micStream = micStream;
    state.audioContext = context;
    state.recordingStream = destination.stream;
    state.armed = true;
    renderRecorder();
    showError(displayStream.getAudioTracks().length ? "" : "System audio was not shared. Re-arm if Zoom audio is missing.");
  } catch (error) {
    showError(error.message || "Recorder setup was cancelled.");
  }
}

function supportedMimeType() {
  const options = ["audio/webm;codecs=opus", "audio/webm", "video/webm;codecs=opus", "video/webm"];
  return options.find((item) => MediaRecorder.isTypeSupported(item)) || "";
}

function startRecording() {
  cancelScheduledRecording();
  if (!state.armed || !state.recordingStream) {
    showError("Arm the recorder first.");
    return;
  }
  if (state.recording) return;

  showError("");
  state.chunks = [];
  state.activeRecording = null;
  const mimeType = supportedMimeType();
  const recorder = new MediaRecorder(state.recordingStream, mimeType ? { mimeType } : undefined);
  recorder.addEventListener("dataavailable", (event) => {
    if (event.data && event.data.size) state.chunks.push(event.data);
  });
  recorder.start(1000);
  state.mediaRecorder = recorder;
  state.recording = true;
  renderRecorder();
  renderRecordingStatus();
}

function stopRecording() {
  cancelScheduledRecording();
  if (!state.recording || !state.mediaRecorder) {
    return Promise.resolve(state.activeRecording);
  }

  const lead = state.currentLead;
  const startedAt = localStamp(new Date(state.callStartedAt || Date.now()));

  state.pendingRecording = new Promise((resolve, reject) => {
    state.mediaRecorder.addEventListener(
      "stop",
      async () => {
        try {
          const mimeType = state.mediaRecorder?.mimeType || "audio/webm";
          const extension = mimeType.includes("webm") ? "webm" : "dat";
          const blob = new Blob(state.chunks, { type: mimeType });
          const result = await fetch("/api/recordings", {
            method: "POST",
            headers: {
              "Content-Type": mimeType,
              "X-VC-Company": encodeURIComponent(lead?.businessName || "lead"),
              "X-VC-Phone": encodeURIComponent(state.phoneOverride || lead?.phoneDial || lead?.phone || ""),
              "X-VC-Started-At": startedAt,
              "X-VC-Extension": extension,
              "X-VC-Campaign-ID": state.activeCampaignId || "",
              "X-VC-Lead-ID": lead?.id || "",
            },
            body: blob,
          });
          const payload = await result.json();
          if (!result.ok) throw new Error(payload.error || "Recording upload failed.");
          state.activeRecording = payload;
          resolve(payload);
        } catch (error) {
          reject(error);
        } finally {
          state.pendingRecording = null;
          renderRecordingStatus();
        }
      },
      { once: true },
    );
    state.mediaRecorder.stop();
  });

  state.recording = false;
  renderRecorder();
  renderRecordingStatus();
  return state.pendingRecording;
}

function scheduleAutoRecording() {
  cancelScheduledRecording();

  if (!els.autoRecordToggle.checked) {
    renderRecordingStatus();
    return;
  }

  if (!state.armed || !state.recordingStream) {
    showError("Recorder is not armed. Click Arm Recorder once, choose Entire screen, and enable system audio.");
    renderRecordingStatus();
    return;
  }

  state.recordingScheduled = true;
  renderRecorder();
  renderRecordingStatus();
  state.pendingRecordingStartTimer = setTimeout(() => {
    state.pendingRecordingStartTimer = null;
    state.recordingScheduled = false;
    if (state.callStartedAt && state.armed && !state.recording) {
      startRecording();
    } else {
      renderRecorder();
      renderRecordingStatus();
    }
  }, state.recordingDelayMs);
}

async function endCurrentAttempt() {
  cancelScheduledRecording();

  try {
    if (state.recording) {
      await stopRecording();
    }
    if (state.pendingRecording) {
      await state.pendingRecording;
    }
    stopTimer();
    state.callStartedAt = null;
    state.callActive = false;
    state.attemptEnded = true;
    setAttemptStatus("Attempt ended. Select the call outcome to save it, then move to the next lead.", "ended");
    renderRecorder();
    renderRecordingStatus();
    renderAttemptStatus();
  } catch (error) {
    showError(error.message);
  }
}

async function dialCurrentLead() {
  const lead = state.currentLead;
  if (!lead) return;
  const phone = state.phoneOverride || lead.phoneDial || cleanPhone(lead.phone);
  if (!phone) {
    showError("This lead has no callable phone number.");
    return;
  }

  const provider = activeCallProvider();
  const providerLabel = callProviderLabel(provider);
  if (els.autoRecordToggle.checked && (!state.armed || !state.recordingStream)) {
    showError("Recorder is not armed. Click Arm Recorder before dialing, or turn Auto record off to call without recording.");
    setAttemptStatus("Dial paused. Arm recorder first, then call again.", "error");
    renderRecordingStatus();
    return;
  }

  startTimer();
  state.callActive = true;
  state.attemptEnded = false;
  state.selectedOutcome = "";
  state.outcomeBranch = "call_status";
  state.activeRecording = null;
  setAttemptStatus(`${providerLabel} call in progress. Recording will run automatically if the recorder is armed.`, "live");
  scheduleAutoRecording();
  render();

  window.location.href = callProviderDialUrl(phone, provider);
}

async function finalizeActiveCapture() {
  cancelScheduledRecording();
  if (state.recording) {
    state.activeRecording = await stopRecording();
  }
  if (state.pendingRecording) {
    state.activeRecording = await state.pendingRecording;
  }
  stopTimer();
  state.callStartedAt = null;
  state.callActive = false;
  state.attemptEnded = true;
  renderRecorder();
  renderRecordingStatus();
  renderAttemptStatus();
}

async function selectOutcome(outcome) {
  state.selectedOutcome = outcome;
  state.outcomeBranch = outcomeBranchByOutcome[outcome] || state.outcomeBranch || "call_status";
  if (isCallbackOutcome(outcome) || isMeetingOutcome(outcome)) state.followupCollapsed = false;
  state.outcomeDirty = true;
  queueNotesAutosave();
  try {
    if (state.callActive || state.recording || state.recordingScheduled || state.pendingRecording) {
      setAttemptStatus(`Selected: ${outcomeLabels[outcome] || outcome}. Stopping recording.`, "saving");
      await finalizeActiveCapture();
    }
    setAttemptStatus(`Selected: ${outcomeLabels[outcome] || outcome}. Click Next Lead to save this attempt.`, "idle");
  } catch (error) {
    showError(error.message);
    setAttemptStatus("Recording was not stopped. Check the error and try again.", "error");
  }
  renderOutcomeButtons();
}

async function clearOutcomeStatus() {
  const lead = state.currentLead;
  if (!lead) return;
  if (state.recording || state.recordingScheduled || state.pendingRecording) {
    showError("Finish the current recording before clearing this outcome.");
    return;
  }
  showError("");
  state.selectedOutcome = "";
  state.outcomeDirty = false;
  els.callbackInput.value = "";
  els.callbackInput.dataset.date = "";
  els.callbackInput.dataset.time = "";
  els.callbackReasonInput.value = "";
  els.meetingInput.value = "";
  els.meetingInput.dataset.date = "";
  els.meetingInput.dataset.time = "";
  els.meetingNoteInput.value = "";
  queueNotesAutosave();
  setAttemptStatus("Outcome cleared. Notes were kept.", "idle");
  renderOutcomeButtons();
}
function buildAttemptNotes() {
  const parts = [];
  const baseNote = els.notesInput.value.trim();
  if (baseNote) parts.push(baseNote);
  if (isCallbackOutcome(state.selectedOutcome)) {
    const reason = els.callbackReasonInput.value.trim();
    if (reason) parts.push(`Callback reason: ${reason}`);
  }
  if (isMeetingOutcome(state.selectedOutcome)) {
    const meetingNote = els.meetingNoteInput.value.trim();
    if (meetingNote) parts.push(`Meeting note: ${meetingNote}`);
  }
  return parts.join("\n\n");
}

function queueFollowupSave() {
  clearTimeout(state.followupSaveTimer);
  state.followupSaveTimer = setTimeout(() => {
    persistFollowup().catch((error) => {
      showError(error.message);
      setAttemptStatus("Follow-up details were not saved. Check the error and try again.", "error");
    });
  }, 450);
}

async function persistFollowup() {
  const lead = state.currentLead;
  if (!lead || state.outcomeSavePending || !state.selectedOutcome) return;
  if (!isCallbackOutcome(state.selectedOutcome) && !isMeetingOutcome(state.selectedOutcome)) return;
  const current = getLeadState(lead);
  if (!current.lastOutcome) return;
  const result = await api("/api/lead-followup", {
    method: "POST",
    body: JSON.stringify({
      leadId: lead.id,
      campaignId: state.activeCampaignId || "",
      callbackAt: els.callbackInput.value,
      callbackTimezone: callbackTimezoneValue(),
      meetingAt: els.meetingInput.value,
      notes: buildAttemptNotes(),
      updateNotes: true,
    }),
  });
  state.leadState = result.state?.leadState || state.leadState;
  state.logs = result.state?.logs || state.logs;
  setAttemptStatus("Follow-up details saved.", "saved");
  renderLeadHistory();
  renderCurrentLead();
  renderStats();
}

function activeFollowupValue() {
  if (isCallbackOutcome(state.selectedOutcome)) return els.callbackInput.value;
  if (isMeetingOutcome(state.selectedOutcome)) return els.meetingInput.value;
  return "";
}

async function saveFollowupNow() {
  const lead = state.currentLead;
  if (!lead) return false;
  if (!state.selectedOutcome || (!isCallbackOutcome(state.selectedOutcome) && !isMeetingOutcome(state.selectedOutcome))) {
    setAttemptStatus("Select a callback or booked outcome before saving follow-up.", "error");
    return false;
  }
  if (!activeFollowupValue()) {
    setAttemptStatus("Choose the follow-up date and exact time before saving.", "error");
    return false;
  }
  showError("");
  if (els.followupSaveBtn) els.followupSaveBtn.disabled = true;
  try {
    const current = getLeadState(lead);
    if (state.outcomeDirty || !current.lastOutcome) {
      return await saveAttempt(state.selectedOutcome);
    }
    await persistFollowup();
    return true;
  } finally {
    renderFollowupFields();
  }
}

async function saveAttempt(outcomeOverride = "") {
  const lead = state.currentLead;
  if (!lead) return false;
  if (state.outcomeSavePending) return false;
  const outcome = outcomeOverride || state.selectedOutcome;
  if (!outcome) {
    setAttemptStatus("Select an outcome before saving the attempt.", "error");
    return false;
  }
  state.outcomeSavePending = true;
  showError("");
  setAttemptStatus(`Saving attempt as ${outcomeLabels[outcome] || outcome}.`, "saving");
  renderOutcomeButtons();

  try {
    cancelScheduledRecording();
    let recording = state.activeRecording;
    if (state.recording) {
      recording = await stopRecording();
    }
    if (state.pendingRecording) {
      recording = await state.pendingRecording;
    }
    stopTimer();

    const payload = {
      leadId: lead.id,
      sheetName: lead.sheetName,
      rowNumber: lead.rowNumber,
      businessName: lead.businessName,
      decisionMakerName: lead.decisionMakerName || "",
      decisionMakerRole: lead.decisionMakerRole || "",
      decisionMakers: lead.decisionMakers || [],
      category: lead.category,
      address: lead.address,
      phone: state.phoneOverride || lead.phoneDial || lead.phone,
      website: lead.website,
      googleRating: lead.googleRating,
      googleMapsUrl: lead.googleMapsUrl,
      outcome,
      notes: buildAttemptNotes(),
      callbackAt: els.callbackInput.value,
      callbackTimezone: callbackTimezoneValue(),
      meetingAt: els.meetingInput.value,
      durationSec: durationSec() || state.lastAttemptDurationSec,
      recordingFile: recording?.fileName || "",
      recordingPath: recording?.path || "",
      recordingId: recording?.recordingId || "",
      campaignId: state.activeCampaignId || "",
    };
    const result = await api("/api/logs", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    if (result.state) {
      state.leadState = result.state.leadState || {};
      state.logs = result.state.logs || [];
    } else if (result.log) {
      state.logs = [...state.logs, result.log];
      state.leadState[lead.id] = {
        ...(state.leadState[lead.id] || {}),
        attempts: (state.leadState[lead.id]?.attempts || 0) + (outcome === "skipped" ? 0 : 1),
        lastOutcome: outcome,
        lastOutcomeLabel: outcomeLabels[outcome] || outcome,
        lastCalledAt: result.log.createdAt || "",
        callbackAt: result.log.callbackAt || "",
        callbackTimezone: result.log.callbackTimezone || "",
        meetingAt: result.log.meetingAt || "",
      };
    }
    await loadCampaigns({ keepSelection: true });
    clearNoteDraft(lead);
    state.activeRecording = null;
    state.callStartedAt = null;
    state.callActive = false;
    state.attemptEnded = false;
    state.phoneOverride = "";
    state.lastAttemptDurationSec = "";
    state.selectedOutcome = outcome;
    state.outcomeDirty = false;
    els.timerMetric.textContent = "00:00";
    setAttemptStatus(`Saved: ${outcomeLabels[outcome] || outcome}.`, "saved");
    renderLeadList();
    renderCurrentLead();
    renderLeadHistory();
    renderStats();
    renderRecorder();
    renderRecordingStatus();
    renderOutcomeButtons();
    renderCampaignSummary();
    return true;
  } catch (error) {
    showError(error.message);
    setAttemptStatus("Outcome was not saved. Check the error and try again.", "error");
    return false;
  } finally {
    state.outcomeSavePending = false;
    renderOutcomeButtons();
  }
}

async function skipLead() {
  const lead = state.currentLead;
  if (!lead) return;
  cancelScheduledRecording();
  if (state.recording) {
    await stopRecording();
  }
  stopTimer();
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
      phone: state.phoneOverride || lead.phoneDial || lead.phone,
      website: lead.website,
      googleRating: lead.googleRating,
      googleMapsUrl: lead.googleMapsUrl,
      outcome: "skipped",
      notes: els.notesInput.value.trim(),
      durationSec: durationSec(),
      campaignId: state.activeCampaignId || "",
    }),
  });
  await refreshState();
  await loadCampaigns({ keepSelection: true });
  state.phoneOverride = "";
  nextLead();
}

function openDownload(path) {
  window.open(path, "_blank", "noopener,noreferrer");
}

function setExportMenu(open) {
  els.exportMenu?.classList.toggle("hidden", !open);
  els.exportMenuBtn?.setAttribute("aria-expanded", String(open));
}

function exportFormatOption(value, label) {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  return option;
}

function syncExportFormatOptions() {
  if (!els.exportType || !els.exportFormat) return;
  const tableTypes = new Set(["performance", "logs", "transcriptions", "analysis_pack"]);
  const allowCsv = tableTypes.has(els.exportType.value);
  const current = els.exportFormat.value || "xlsx";
  els.exportFormat.replaceChildren(
    exportFormatOption("xlsx", "Excel"),
    ...(allowCsv ? [exportFormatOption("csv", "CSV")] : []),
    exportFormatOption("json", "JSON"),
  );
  els.exportFormat.value = allowCsv && current === "csv" ? "csv" : current === "json" ? "json" : "xlsx";
}

function syncExportCustomDates() {
  const custom = els.exportRange?.value === "custom";
  els.exportCustomDates?.classList.toggle("hidden", !custom);
  if (custom) {
    const today = localDateParam(new Date());
    if (els.exportFromDate && !els.exportFromDate.value) els.exportFromDate.value = today;
    if (els.exportToDate && !els.exportToDate.value) els.exportToDate.value = today;
  }
}

function exportDownloadUrl() {
  const params = new URLSearchParams({
    type: els.exportType?.value || "performance",
    format: els.exportFormat?.value || "xlsx",
    range: els.exportRange?.value || "today",
  });
  if (els.exportRange?.value === "custom") {
    if (els.exportFromDate?.value) params.set("from", els.exportFromDate.value);
    if (els.exportToDate?.value) params.set("to", els.exportToDate.value);
  }
  return `/api/export/console?${params.toString()}`;
}

function setSheetsSyncMenu(open) {
  els.sheetsSyncMenu?.classList.toggle("hidden", !open);
  els.sheetsSyncMenuBtn?.setAttribute("aria-expanded", String(open));
}

function sheetsSyncIntervalValue(minutes) {
  const value = String(Number(minutes) || 0);
  if (!els.sheetsSyncInterval) return value;
  const hasOption = [...els.sheetsSyncInterval.options].some((option) => option.value === value);
  if (!hasOption && value !== "0") {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = `Every ${value} minutes`;
    els.sheetsSyncInterval.appendChild(option);
  }
  return value;
}

function sheetsSyncLastRunLabel(value) {
  if (!value) return "Last sync: never";
  return `Last sync: ${formatDateTime(value)}`;
}

function sheetsSyncCredentialLabel(status) {
  if (!status) return "Credentials: checking";
  if (!status.dependenciesAvailable) return "Setup: Google libraries need install";
  if (!status.credentialsPresent) return "Credentials: JSON key missing";
  if (status.serviceAccountEmail) return `Credentials: ${status.serviceAccountEmail}`;
  return "Credentials: JSON key found";
}

function renderSheetsSyncStatus(status = state.sheetsSync, message = "") {
  if (!els.sheetsSyncMenu) return;
  state.sheetsSync = status || state.sheetsSync || {};
  const current = state.sheetsSync;
  if (els.sheetsSyncSpreadsheet) els.sheetsSyncSpreadsheet.value = current.spreadsheetId || "";
  if (isOwner() && els.sheetsSyncCredentialsPath) els.sheetsSyncCredentialsPath.value = current.credentialsPath || "";
  if (els.sheetsSyncInterval) els.sheetsSyncInterval.value = sheetsSyncIntervalValue(current.autoSyncMinutes);
  if (els.sheetsSyncEnabled) els.sheetsSyncEnabled.checked = current.enabled !== false;
  if (els.sheetsSyncReadyLabel) {
    els.sheetsSyncReadyLabel.textContent = current.ready ? "Ready to sync KPIs" : "Setup needed";
  }
  if (els.sheetsSyncCredentials) els.sheetsSyncCredentials.textContent = sheetsSyncCredentialLabel(current);
  if (els.sheetsSyncLastRun) els.sheetsSyncLastRun.textContent = sheetsSyncLastRunLabel(current.lastSyncAt);

  const fallback = current.ready
    ? "Manual and automatic KPI sync are ready."
    : isOwner()
      ? `Place the service account JSON at ${current.credentialsPath || "the VoiceCake data secrets folder"}.`
      : "Google Sheets setup is not ready yet.";
  const text = message || current.lastError || fallback;
  if (els.sheetsSyncStatus) {
    els.sheetsSyncStatus.textContent = text;
    els.sheetsSyncStatus.dataset.tone = current.ready && !current.lastError ? "ready" : current.lastError ? "error" : "setup";
  }
  if (els.sheetsSyncNowBtn) els.sheetsSyncNowBtn.disabled = state.sheetsSyncRunning;
  if (els.sheetsSyncHistoryBtn) els.sheetsSyncHistoryBtn.disabled = state.sheetsSyncRunning;
  if (els.sheetsSyncSaveBtn) els.sheetsSyncSaveBtn.disabled = state.sheetsSyncRunning;
}

async function loadSheetsSyncStatus({ quiet = false } = {}) {
  try {
    const status = await api("/api/google-sheets-sync");
    renderSheetsSyncStatus(status, quiet ? "" : "Sheets setup refreshed.");
    return status;
  } catch (error) {
    if (!quiet) showError(error.message);
    return null;
  }
}

async function saveSheetsSyncSettings({ quiet = false } = {}) {
  const payload = {
    enabled: Boolean(els.sheetsSyncEnabled?.checked),
    spreadsheetId: els.sheetsSyncSpreadsheet?.value.trim() || "",
    credentialsPath: els.sheetsSyncCredentialsPath?.value.trim() || "",
    autoSyncMinutes: Number(els.sheetsSyncInterval?.value || 0),
  };
  const response = await api("/api/google-sheets-sync", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  renderSheetsSyncStatus(response.status, quiet ? "" : "Sheets sync settings saved.");
  return response.status;
}

async function runSheetsSyncNow({ history = false } = {}) {
  state.sheetsSyncRunning = true;
  renderSheetsSyncStatus(state.sheetsSync, history ? "Syncing all historical KPI rows..." : "Syncing KPI tabs now...");
  try {
    if (isOwner()) await saveSheetsSyncSettings({ quiet: true });
    const response = await api("/api/google-sheets-sync/run", {
      method: "POST",
      body: JSON.stringify({ mode: history ? "history" : "manual" }),
    });
    const rows = Object.values(response.rowCounts || {}).reduce((sum, value) => sum + Number(value || 0), 0);
    const dailyRows = Number(response.rowCounts?.VC_Daily_KPIs || 0);
    renderSheetsSyncStatus(
      response.status,
      history
        ? `Backfilled ${dailyRows} KPI day${dailyRows === 1 ? "" : "s"} into Google Sheets.`
        : `Synced ${rows} KPI rows into Google Sheets.`,
    );
    setAttemptStatus(history ? "Google Sheets KPI history sync finished." : "Google Sheets KPI sync finished.", "saved");
  } catch (error) {
    const status = error.payload?.status || state.sheetsSync;
    renderSheetsSyncStatus(status, error.message);
    showError(error.message);
  } finally {
    state.sheetsSyncRunning = false;
    if (els.sheetsSyncNowBtn) els.sheetsSyncNowBtn.disabled = false;
    if (els.sheetsSyncHistoryBtn) els.sheetsSyncHistoryBtn.disabled = false;
    if (els.sheetsSyncSaveBtn) els.sheetsSyncSaveBtn.disabled = false;
  }
}

function transcriptSyncIntervalValue(minutes) {
  const value = String(Number(minutes) || 0);
  if (!els.transcriptSyncInterval) return value;
  const hasOption = [...els.transcriptSyncInterval.options].some((option) => option.value === value);
  if (!hasOption && value !== "0") {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = `Every ${value} minutes`;
    els.transcriptSyncInterval.appendChild(option);
  }
  return value;
}

function renderTranscriptSyncStatus(status = state.transcriptSync, message = "") {
  if (!els.sheetsSyncMenu) return;
  state.transcriptSync = status || state.transcriptSync || {};
  const current = state.transcriptSync;
  if (els.transcriptSyncSpreadsheet) els.transcriptSyncSpreadsheet.value = current.spreadsheetId || "";
  if (isOwner() && els.transcriptSyncCredentialsPath) els.transcriptSyncCredentialsPath.value = current.credentialsPath || "";
  if (els.transcriptSyncInterval) els.transcriptSyncInterval.value = transcriptSyncIntervalValue(current.autoSyncMinutes);
  if (els.transcriptSyncEnabled) els.transcriptSyncEnabled.checked = current.enabled !== false;
  if (els.transcriptSyncReadyLabel) {
    els.transcriptSyncReadyLabel.textContent = current.ready ? "Ready to sync transcripts" : "Setup needed";
  }
  if (els.transcriptSyncCredentials) els.transcriptSyncCredentials.textContent = sheetsSyncCredentialLabel(current);
  if (els.transcriptSyncLastRun) els.transcriptSyncLastRun.textContent = sheetsSyncLastRunLabel(current.lastSyncAt);

  const fallback = current.ready
    ? "Manual and automatic transcript sync are ready."
    : isOwner()
      ? `Place the service account JSON at ${current.credentialsPath || "the VoiceCake data secrets folder"}.`
      : "Transcript Sheets setup is not ready yet.";
  const text = message || current.lastError || fallback;
  if (els.transcriptSyncStatus) {
    els.transcriptSyncStatus.textContent = text;
    els.transcriptSyncStatus.dataset.tone = current.ready && !current.lastError ? "ready" : current.lastError ? "error" : "setup";
  }
  if (els.transcriptSyncNowBtn) els.transcriptSyncNowBtn.disabled = state.transcriptSyncRunning;
  if (els.transcriptSyncSaveBtn) els.transcriptSyncSaveBtn.disabled = state.transcriptSyncRunning;
}

async function loadTranscriptSyncStatus({ quiet = false } = {}) {
  try {
    const status = await api("/api/google-transcript-sheets-sync");
    renderTranscriptSyncStatus(status, quiet ? "" : "Transcript sheet setup refreshed.");
    return status;
  } catch (error) {
    if (!quiet) showError(error.message);
    return null;
  }
}

async function saveTranscriptSyncSettings({ quiet = false } = {}) {
  const payload = {
    enabled: Boolean(els.transcriptSyncEnabled?.checked),
    spreadsheetId: els.transcriptSyncSpreadsheet?.value.trim() || "",
    credentialsPath: els.transcriptSyncCredentialsPath?.value.trim() || "",
    autoSyncMinutes: Number(els.transcriptSyncInterval?.value || 0),
  };
  const response = await api("/api/google-transcript-sheets-sync", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  renderTranscriptSyncStatus(response.status, quiet ? "" : "Transcript sync settings saved.");
  return response.status;
}

async function runTranscriptSyncNow() {
  state.transcriptSyncRunning = true;
  renderTranscriptSyncStatus(state.transcriptSync, "Syncing transcript tabs now...");
  try {
    if (isOwner()) await saveTranscriptSyncSettings({ quiet: true });
    const response = await api("/api/google-transcript-sheets-sync/run", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const rows = Object.values(response.rowCounts || {}).reduce((sum, value) => sum + Number(value || 0), 0);
    renderTranscriptSyncStatus(response.status, `Synced ${rows} transcript and analysis rows into Google Sheets.`);
    setAttemptStatus("Google Sheets transcript sync finished.", "saved");
  } catch (error) {
    const status = error.payload?.status || state.transcriptSync;
    renderTranscriptSyncStatus(status, error.message);
    showError(error.message);
  } finally {
    state.transcriptSyncRunning = false;
    if (els.transcriptSyncNowBtn) els.transcriptSyncNowBtn.disabled = false;
    if (els.transcriptSyncSaveBtn) els.transcriptSyncSaveBtn.disabled = false;
  }
}

async function openRecordingsFolder() {
  try {
    await api("/api/open-folder", {
      method: "POST",
      body: JSON.stringify({ path: state.config?.recordingsDir || "" }),
    });
  } catch (error) {
    showError(error.message);
  }
}

async function openRecording(path) {
  try {
    await api("/api/open-recording", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  } catch (error) {
    showError(error.message);
  }
}

function bindEvents() {
  document.addEventListener("toggle", (event) => {
    const menu = event.target;
    if (!(menu instanceof HTMLDetailsElement) || !menu.matches(".lead-more-menu") || !menu.open) return;
    document.querySelectorAll(".lead-more-menu[open]").forEach((openMenu) => {
      if (openMenu !== menu) openMenu.open = false;
    });
  }, true);

  els.queuePanelToggle?.addEventListener("click", () => {
    state.queuePanelCollapsed = !state.queuePanelCollapsed;
    localStorage.setItem("voicecake.queuePanelCollapsed", String(state.queuePanelCollapsed));
    renderQueuePanel();
  });
  els.campaignSelect.addEventListener("change", async () => {
    state.activeCampaignId = els.campaignSelect.value;
    state.campaign = state.campaigns.find((campaign) => campaign.id === state.activeCampaignId) || null;
    state.selectedIndex = 0;
    state.phoneOverride = "";
    saveConsolePrefs();
    await loadLeads();
  });
  els.sheetSelect.addEventListener("change", async () => {
    state.sheet = els.sheetSelect.value;
    state.activeCampaignId = "";
    els.campaignSelect.value = "";
    saveConsolePrefs();
    await loadLeads();
  });
  els.searchInput.addEventListener("input", () => {
    state.selectedIndex = 0;
    saveConsolePrefs();
    render();
  });
  els.searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && clearSearchContext()) {
      event.preventDefault();
    }
  });
  els.searchAllSheetsToggle?.addEventListener("change", async () => {
    if (els.searchAllSheetsToggle.checked) await ensureAllSheetLeads();
    state.selectedIndex = 0;
    saveConsolePrefs();
    render();
  });  els.queueMode.addEventListener("change", () => {
    state.selectedIndex = 0;
    saveConsolePrefs();
    render();
  });
  els.queueSortBy?.addEventListener("change", () => {
    state.selectedIndex = 0;
    saveConsolePrefs();
    render();
  });
  els.queueSortDir?.addEventListener("change", () => {
    state.selectedIndex = 0;
    saveConsolePrefs();
    render();
  });
  els.dmNameOnlyToggle?.addEventListener("change", () => {
    state.selectedIndex = 0;
    saveConsolePrefs();
    render();
  });  els.sheetQueueTab?.addEventListener("click", () => setQueueSource("sheet"));
  els.manualQueueTab?.addEventListener("click", () => setQueueSource("manual"));
  els.manualPhoneUseBtn?.addEventListener("click", useManualPhone);
  els.manualPhoneInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      useManualPhone();
    }
  });
  els.queueScrollUpBtn?.addEventListener("click", () => {
    els.leadList?.scrollBy({ top: -320, behavior: "smooth" });
  });
  els.queueScrollDownBtn?.addEventListener("click", () => {
    els.leadList?.scrollBy({ top: 320, behavior: "smooth" });
  });
  els.autoRecordToggle.addEventListener("change", () => {
    renderRecorder();
    renderRecordingStatus();
  });
  els.callProviderSelect?.addEventListener("change", () => {
    state.callProvider = els.callProviderSelect.value === "quo" ? "quo" : "zoom";
    saveConsolePrefs();
    renderCallProvider();
    setAttemptStatus(`Calling platform set to ${callProviderLabel()}.`, "saved");
  });
  els.notesInput.addEventListener("input", queueNotesAutosave);
  els.callbackDateBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    openCalendar(els.callbackInput, els.callbackTimeSelect, els.callbackDateBtn, els.callbackCalendar);
  });
  els.meetingDateBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    openCalendar(els.meetingInput, els.meetingTimeSelect, els.meetingDateBtn, els.meetingCalendar);
  });
  els.callbackCalendar?.addEventListener("click", (event) => {
    event.stopPropagation();
    const moveButton = event.target.closest("[data-calendar-move]");
    if (moveButton) {
      const current = new Date(`${els.callbackCalendar.dataset.month || localDateInput().slice(0, 7)}-01T00:00:00`);
      current.setMonth(current.getMonth() + Number(moveButton.dataset.calendarMove || 0));
      els.callbackCalendar.dataset.month = localDateInput(current).slice(0, 7);
      renderCalendar(els.callbackInput, els.callbackTimeSelect, els.callbackDateBtn, els.callbackCalendar);
      return;
    }
    const dayButton = event.target.closest("[data-date]");
    if (dayButton) chooseCalendarDate(els.callbackInput, els.callbackTimeSelect, els.callbackDateBtn, els.callbackCalendar, dayButton.dataset.date);
  });
  els.meetingCalendar?.addEventListener("click", (event) => {
    event.stopPropagation();
    const moveButton = event.target.closest("[data-calendar-move]");
    if (moveButton) {
      const current = new Date(`${els.meetingCalendar.dataset.month || localDateInput().slice(0, 7)}-01T00:00:00`);
      current.setMonth(current.getMonth() + Number(moveButton.dataset.calendarMove || 0));
      els.meetingCalendar.dataset.month = localDateInput(current).slice(0, 7);
      renderCalendar(els.meetingInput, els.meetingTimeSelect, els.meetingDateBtn, els.meetingCalendar);
      return;
    }
    const dayButton = event.target.closest("[data-date]");
    if (dayButton) chooseCalendarDate(els.meetingInput, els.meetingTimeSelect, els.meetingDateBtn, els.meetingCalendar, dayButton.dataset.date);
  });
  document.addEventListener("click", () => closeCalendars());
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeCalendars();
  });
  els.callbackTodayBtn?.addEventListener("click", () => setFollowupDate(els.callbackInput, els.callbackTimeSelect, 0));
  els.callbackTomorrowBtn?.addEventListener("click", () => setFollowupDate(els.callbackInput, els.callbackTimeSelect, 1));
  els.callbackTimeSelect?.addEventListener("change", () => setFollowupTime(els.callbackInput, els.callbackTimeSelect));
  els.callbackTimezoneSelect?.addEventListener("change", () => rebuildCallbackForTimezone());
  els.callbackInput?.addEventListener("change", () => {
    syncTimeSelect(els.callbackInput, els.callbackTimeSelect);
    queueFollowupSave();
  });
  els.callbackReasonInput?.addEventListener("input", queueFollowupSave);
  els.meetingTodayBtn?.addEventListener("click", () => setFollowupDate(els.meetingInput, els.meetingTimeSelect, 0));
  els.meetingTomorrowBtn?.addEventListener("click", () => setFollowupDate(els.meetingInput, els.meetingTimeSelect, 1));
  els.meetingTimeSelect?.addEventListener("change", () => setFollowupTime(els.meetingInput, els.meetingTimeSelect));
  els.meetingInput?.addEventListener("change", () => {
    syncTimeSelect(els.meetingInput, els.meetingTimeSelect);
    queueFollowupSave();
  });
  els.meetingNoteInput?.addEventListener("input", queueFollowupSave);
  els.followupSaveBtn?.addEventListener("click", () => {
    saveFollowupNow().catch((error) => {
      showError(error.message);
      setAttemptStatus("Follow-up was not saved. Check the error and try again.", "error");
      renderFollowupFields();
    });
  });
  els.followupCollapseBtn?.addEventListener("click", toggleFollowupCollapse);
  els.noteTextBtn?.addEventListener("click", toggleNoteTextSize);
  els.noteListBtn?.addEventListener("click", insertNoteBullet);
  els.noteAttachBtn?.addEventListener("click", () => els.noteAttachmentInput?.click());
  els.noteAttachmentInput?.addEventListener("change", () => {
    attachNoteReference(els.noteAttachmentInput.files?.[0]);
    els.noteAttachmentInput.value = "";
  });
  els.statsRange?.addEventListener("change", () => {
    state.statsPayload = null;
    renderStats();
    refreshPerformanceStats({ quiet: false }).catch(() => {});
  });
  els.statsRefreshBtn?.addEventListener("click", () => {
    refreshPerformanceStats({ quiet: false }).catch(() => {});
  });
  els.leadHistoryToggle?.addEventListener("click", () => {
    setHistoryModal(true);
  });
  els.leadHistoryClose?.addEventListener("click", () => setHistoryModal(false));
  els.leadHistoryModalBackdrop?.addEventListener("click", () => setHistoryModal(false));
  els.armRecorderBtn.addEventListener("click", armRecorder);
  els.callBtn.addEventListener("click", dialCurrentLead);
  els.recordBtn.addEventListener("click", async () => {
    if (state.recordingScheduled) {
      cancelScheduledRecording();
      renderRecorder();
      renderRecordingStatus();
      return;
    }
    if (state.recording) {
      try {
        await stopRecording();
      } catch (error) {
        showError(error.message);
      }
    } else {
      startRecording();
    }
  });
  els.stopCallBtn.addEventListener("click", endCurrentAttempt);
  document.querySelectorAll(".outcome-btn").forEach((button) => {
    button.addEventListener("click", () => selectOutcome(button.dataset.outcome));
  });
  document.querySelectorAll("[data-outcome-branch]").forEach((button) => {
    button.addEventListener("click", () => {
      switchOutcomeBranch(button.dataset.outcomeBranch || "call_status");
    });
  });
  els.clearOutcomeBtn.addEventListener("click", clearOutcomeStatus);
  els.prevBtn.addEventListener("click", previousLead);
  els.nextBtn.addEventListener("click", nextLead);
  els.callNextBtn.addEventListener("click", callNextLead);
  els.exportMenuBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    setSheetsSyncMenu(false);
    setExportMenu(els.exportMenu?.classList.contains("hidden"));
  });
  els.sheetsSyncMenuBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    setExportMenu(false);
    setSheetsSyncMenu(els.sheetsSyncMenu?.classList.contains("hidden"));
    loadSheetsSyncStatus({ quiet: true }).catch(() => {});
    loadTranscriptSyncStatus({ quiet: true }).catch(() => {});
  });
  els.exportType?.addEventListener("change", syncExportFormatOptions);
  els.exportRange?.addEventListener("change", syncExportCustomDates);
  els.exportRunBtn?.addEventListener("click", () => {
    openDownload(exportDownloadUrl());
    setExportMenu(false);
  });
  els.sheetsSyncSaveBtn?.addEventListener("click", () => {
    saveSheetsSyncSettings().catch((error) => {
      renderSheetsSyncStatus(error.payload?.status || state.sheetsSync, error.message);
      showError(error.message);
    });
  });
  els.sheetsSyncNowBtn?.addEventListener("click", () => {
    runSheetsSyncNow();
  });
  els.sheetsSyncHistoryBtn?.addEventListener("click", () => {
    runSheetsSyncNow({ history: true });
  });
  els.transcriptSyncSaveBtn?.addEventListener("click", () => {
    saveTranscriptSyncSettings().catch((error) => {
      renderTranscriptSyncStatus(error.payload?.status || state.transcriptSync, error.message);
      showError(error.message);
    });
  });
  els.transcriptSyncNowBtn?.addEventListener("click", () => {
    runTranscriptSyncNow();
  });
  document.addEventListener("click", (event) => {
    if (!els.exportPopover?.contains(event.target)) setExportMenu(false);
    if (!els.sheetsSyncPopover?.contains(event.target)) setSheetsSyncMenu(false);
  });
  els.openLatestClipBtn?.addEventListener("click", () => {
    if (state.activeRecording?.path) {
      openRecording(state.activeRecording.path);
    }
  });

  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (String(window.getSelection?.() || "").trim()) return;
    if (event.key === "Escape" && !els.exportMenu?.classList.contains("hidden")) {
      setExportMenu(false);
      return;
    }
    if (event.key === "Escape" && !els.sheetsSyncMenu?.classList.contains("hidden")) {
      setSheetsSyncMenu(false);
      return;
    }
    if (event.key === "Escape" && state.historyModalOpen) {
      setHistoryModal(false);
      return;
    }
    const tag = document.activeElement?.tagName?.toLowerCase();
    if (["input", "textarea", "select"].includes(tag)) return;
    if (event.key >= "1" && event.key <= "9") {
      const button = document.querySelector(`.outcome-btn span:first-child`);
      const indexed = [...document.querySelectorAll(".outcome-btn")].find((item) => item.textContent.trim().startsWith(event.key));
      indexed?.click();
    }
    if (event.key.toLowerCase() === "c") dialCurrentLead();
    if (event.key.toLowerCase() === "r") {
      if (state.recordingScheduled) {
        cancelScheduledRecording();
        renderRecorder();
        renderRecordingStatus();
      } else if (state.recording) stopRecording().catch((error) => showError(error.message));
      else startRecording();
    }
    if (event.key === "ArrowRight") nextLead();
    if (event.key.toLowerCase() === "n") callNextLead();
    if (event.key === "ArrowLeft") previousLead();
    if (event.key === "Escape" && !state.historyModalOpen && document.activeElement === els.searchInput) clearSearchContext();
  });

  document.querySelectorAll(".vc-sidebar a").forEach((link) => {
    link.addEventListener("click", (event) => {
      if (!confirmRecorderNavigation()) {
        event.preventDefault();
      }
    });
  });

  window.addEventListener("beforeunload", (event) => {
    if (!isRecorderNavigationRisk()) return;
    event.preventDefault();
    event.returnValue = "";
  });
}

async function init() {
  populateCallbackTimezoneSelect();
  populateTimeSelect(els.callbackTimeSelect);
  populateTimeSelect(els.meetingTimeSelect);
  updateDateButton(els.callbackInput, els.callbackDateBtn);
  updateDateButton(els.meetingInput, els.meetingDateBtn);
  bindEvents();
  syncExportFormatOptions();
  syncExportCustomDates();
  try {
    await loadConfig();
    if (!isSetter()) {
      await loadSheetsSyncStatus({ quiet: true });
      await loadTranscriptSyncStatus({ quiet: true });
    }
    await loadCampaigns();
    await loadLeads();
    await refreshPerformanceStats({ quiet: true });
    startLiveRefresh();
  } catch (error) {
    showError(error.message);
  }
}

init();
