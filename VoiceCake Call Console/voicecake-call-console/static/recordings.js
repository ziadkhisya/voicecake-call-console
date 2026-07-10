const { api, decisionMakerLabel, formatDateTime, formatDuration, optionNode, parseDate } = window.VoiceCake;

const recordingsState = {
  user: null,
  recordings: [],
  filtered: [],
  recordingsDir: "",
  selectedId: "",
  selectedForCleanup: new Set(),
  retentionCleanupReport: null,
  transcriptionSettings: null,
  refreshTimer: null,
};

function isSetter() {
  return recordingsState.user?.role === "setter";
}

function canManageQa() {
  return ["owner", "manager"].includes(recordingsState.user?.role);
}

function isOwner() {
  return recordingsState.user?.role === "owner";
}

const recordingsEls = {
  subtitle: document.querySelector("#recordingsSubtitle"),
  search: document.querySelector("#recordingSearchInput"),
  outcome: document.querySelector("#recordingOutcomeFilter"),
  sheet: document.querySelector("#recordingSheetFilter"),
  from: document.querySelector("#recordingFromDate"),
  to: document.querySelector("#recordingToDate"),
  source: document.querySelector("#recordingSourceFilter"),
  review: document.querySelector("#recordingReviewFilter"),
  transcriptFilter: document.querySelector("#recordingTranscriptFilter"),
  clear: document.querySelector("#clearRecordingFiltersBtn"),
  openFolder: document.querySelector("#recordingsOpenFolderBtn"),
  visibleCount: document.querySelector("#recordingsVisibleCount"),
  linkedCount: document.querySelector("#recordingsLinkedCount"),
  totalSize: document.querySelector("#recordingsTotalSize"),
  missingCount: document.querySelector("#recordingsMissingCount"),
  transcribedCount: document.querySelector("#recordingsTranscribedCount"),
  selectionSummary: document.querySelector("#recordingSelectionSummary"),
  selectVisible: document.querySelector("#selectVisibleRecordingsBtn"),
  clearSelection: document.querySelector("#clearRecordingSelectionBtn"),
  deleteSelected: document.querySelector("#deleteSelectedRecordingsBtn"),
  previewRetentionCleanup: document.querySelector("#previewRetentionCleanupBtn"),
  runRetentionCleanup: document.querySelector("#runRetentionCleanupBtn"),
  retentionCleanupStatus: document.querySelector("#retentionCleanupStatus"),
  list: document.querySelector("#recordingsList"),
  playerBusiness: document.querySelector("#playerBusiness"),
  playerOutcome: document.querySelector("#playerOutcome"),
  playerTime: document.querySelector("#playerTime"),
  playerSize: document.querySelector("#playerSize"),
  audio: document.querySelector("#recordingAudio"),
  back10: document.querySelector("#back10Btn"),
  back5: document.querySelector("#back5Btn"),
  forward5: document.querySelector("#forward5Btn"),
  forward10: document.querySelector("#forward10Btn"),
  openSelected: document.querySelector("#openSelectedRecordingBtn"),
  openSelectedFolder: document.querySelector("#openSelectedFolderBtn"),
  openLead: document.querySelector("#openRecordingLeadBtn"),
  callLead: document.querySelector("#callRecordingLeadBtn"),
  reviewStatus: document.querySelector("#recordingReviewStatus"),
  reviewNotes: document.querySelector("#recordingReviewNotes"),
  saveReview: document.querySelector("#saveRecordingReviewBtn"),
  notes: document.querySelector("#playerNotes"),
  autoTranscribe: document.querySelector("#autoTranscribeToggle"),
  transcribeAllRecordings: document.querySelector("#transcribeAllRecordingsToggle"),
  provider: document.querySelector("#transcriptionProviderSelect"),
  groqModel: document.querySelector("#groqModelSelect"),
  groqKeyOne: document.querySelector("#groqKeyOneInput"),
  groqKeyTwo: document.querySelector("#groqKeyTwoInput"),
  minDuration: document.querySelector("#transcriptionMinDurationInput"),
  localModel: document.querySelector("#localModelSelect"),
  localFallback: document.querySelector("#localFallbackToggle"),
  saveTranscriptionSettings: document.querySelector("#saveTranscriptionSettingsBtn"),
  transcriptionSettingsStatus: document.querySelector("#transcriptionSettingsStatus"),
  transcriptStatus: document.querySelector("#transcriptStatus"),
  transcriptMeta: document.querySelector("#transcriptMeta"),
  transcriptText: document.querySelector("#transcriptText"),
  transcribeNow: document.querySelector("#transcribeNowBtn"),
  retryTranscript: document.querySelector("#retryTranscriptBtn"),
  downloadTranscriptTxt: document.querySelector("#downloadTranscriptTxtBtn"),
  downloadTranscriptJson: document.querySelector("#downloadTranscriptJsonBtn"),
  retentionStatus: document.querySelector("#retentionStatus"),
  keepRecording: document.querySelector("#keepRecordingBtn"),
};

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function toDateBoundary(value, end = false) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  if (end) date.setDate(date.getDate() + 1);
  return date;
}

function recordingDate(recording) {
  return parseDate(recording.createdAt) || parseDate(recording.modifiedAt);
}

function matchesFilters(recording) {
  const term = recordingsEls.search.value.trim().toLowerCase();
  if (term) {
    const haystack = [
      recording.businessName,
      recording.decisionMakerName,
      recording.decisionMakerRole,
      ...(recording.decisionMakers || []).map((dm) => `${dm.name || ""} ${dm.role || ""}`),
      recording.phone,
      recording.notes,
      recording.outcomeLabel,
      recording.sheetName,
      recording.recordingFile,
      isSetter() ? "" : recording.recordingPath,
    ]
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(term)) return false;
  }

  if (recordingsEls.outcome.value && recording.outcome !== recordingsEls.outcome.value) return false;
  if (recordingsEls.sheet.value && recording.sheetName !== recordingsEls.sheet.value) return false;
  if (recordingsEls.source.value === "log" && recording.source !== "log") return false;
  if (recordingsEls.source.value === "file" && recording.source !== "file") return false;
  if (recordingsEls.source.value === "missing" && recording.exists) return false;
  if (recordingsEls.review.value === "unreviewed" && recording.reviewStatus) return false;
  if (recordingsEls.review.value && recordingsEls.review.value !== "unreviewed" && recording.reviewStatus !== recordingsEls.review.value) return false;
  const transcriptStatus = recording.transcription?.status || "none";
  if (recordingsEls.transcriptFilter.value && transcriptStatus !== recordingsEls.transcriptFilter.value) return false;

  const date = recordingDate(recording);
  const from = toDateBoundary(recordingsEls.from.value);
  const to = toDateBoundary(recordingsEls.to.value, true);
  if (from && (!date || date < from)) return false;
  if (to && (!date || date >= to)) return false;
  return true;
}

function populateFilters() {
  const outcomes = new Map();
  const sheets = new Set();
  const selectedOutcome = recordingsEls.outcome.value;
  const selectedSheet = recordingsEls.sheet.value;
  for (const recording of recordingsState.recordings) {
    if (recording.outcome) outcomes.set(recording.outcome, recording.outcomeLabel || recording.outcome);
    if (recording.sheetName) sheets.add(recording.sheetName);
  }
  recordingsEls.outcome.replaceChildren(
    optionNode("", "All outcomes"),
    ...[...outcomes.entries()]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([value, label]) => optionNode(value, label)),
  );
  recordingsEls.sheet.replaceChildren(
    optionNode("", "All sheets"),
    ...[...sheets].sort().map((sheet) => optionNode(sheet, sheet)),
  );
  if ([...recordingsEls.outcome.options].some((option) => option.value === selectedOutcome)) {
    recordingsEls.outcome.value = selectedOutcome;
  }
  if ([...recordingsEls.sheet.options].some((option) => option.value === selectedSheet)) {
    recordingsEls.sheet.value = selectedSheet;
  }
}

function renderKpis() {
  const visible = recordingsState.filtered;
  recordingsEls.visibleCount.textContent = String(visible.length);
  recordingsEls.linkedCount.textContent = String(visible.filter((item) => item.source === "log").length);
  recordingsEls.totalSize.textContent = formatBytes(visible.reduce((sum, item) => sum + (Number(item.sizeBytes) || 0), 0));
  recordingsEls.missingCount.textContent = String(visible.filter((item) => !item.exists).length);
  recordingsEls.transcribedCount.textContent = String(visible.filter((item) => item.transcription?.status === "done").length);
}

function cleanupSelection() {
  const existing = new Set(recordingsState.recordings.map((recording) => recording.id));
  [...recordingsState.selectedForCleanup].forEach((id) => {
    if (!existing.has(id)) recordingsState.selectedForCleanup.delete(id);
  });
}

function selectedCleanupRecordings() {
  return recordingsState.recordings.filter((recording) => recordingsState.selectedForCleanup.has(recording.id));
}

function renderCleanupSummary() {
  const selected = selectedCleanupRecordings();
  const bytes = selected.reduce((sum, recording) => sum + (Number(recording.sizeBytes) || 0), 0);
  recordingsEls.selectionSummary.textContent = `${selected.length} selected / ${formatBytes(bytes)}`;
  recordingsEls.deleteSelected.disabled = selected.length === 0;
  recordingsEls.clearSelection.disabled = selected.length === 0;
  recordingsEls.selectVisible.disabled = recordingsState.filtered.length === 0;
}

function transcriptBadge(recording) {
  const status = recording.transcription?.status || "none";
  return recording.transcription?.label || {
    none: "Not queued",
    queued: "Queued",
    transcribing: "Transcribing",
    done: "Transcribed",
    failed: "Failed",
    skipped: "Skipped",
  }[status] || status;
}

function renderList() {
  if (!recordingsState.filtered.length) {
    const empty = document.createElement("div");
    empty.className = "recordings-empty";
    empty.innerHTML = isSetter()
      ? "<strong>No recordings yet</strong><span>Your authorized call recordings and transcripts will appear here after a saved call includes audio.</span>"
      : "<strong>No recordings found</strong><span>Recorded calls will appear here after a call is saved with an attached audio file.</span>";
    recordingsEls.list.replaceChildren(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  recordingsState.filtered.forEach((recording) => {
    const button = document.createElement("div");
    button.className = `recording-card${recording.id === recordingsState.selectedId ? " active" : ""}${recording.exists ? "" : " missing"}${recordingsState.selectedForCleanup.has(recording.id) ? " selected-cleanup" : ""}`;
    button.tabIndex = 0;
    button.setAttribute("role", "button");
    button.addEventListener("click", () => selectRecording(recording.id));
    button.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectRecording(recording.id);
      }
    });

    const head = document.createElement("div");
    head.className = "recording-card-head";
    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "recording-cleanup-check";
    check.checked = recordingsState.selectedForCleanup.has(recording.id);
    check.disabled = !recording.exists;
    check.title = "Select for cleanup";
    check.addEventListener("click", (event) => event.stopPropagation());
    check.addEventListener("change", (event) => {
      event.stopPropagation();
      toggleCleanupSelection(recording.id, check.checked);
    });
    const title = document.createElement("strong");
    title.textContent = recording.businessName || recording.recordingFile || "Recording";
    const outcome = document.createElement("span");
    outcome.textContent = recording.exists ? recording.reviewStatus || transcriptBadge(recording) || recording.outcomeLabel || "Recording" : "Missing file";
    if (isOwner()) head.append(check);
    head.append(title, outcome);

    const meta = document.createElement("small");
    meta.textContent = [
      formatDateTime(recording.createdAt || recording.modifiedAt),
      recording.sheetName || "Unlinked",
      decisionMakerLabel(recording),
      formatBytes(recording.sizeBytes),
      transcriptBadge(recording),
    ]
      .filter((item) => item && item !== "-")
      .join(" · ");

    const notes = document.createElement("p");
    notes.textContent = recording.notes || recording.recordingFile || "No notes attached.";

    button.append(head, meta, notes);
    fragment.append(button);
  });
  recordingsEls.list.replaceChildren(fragment);
}

function selectedRecording() {
  return recordingsState.recordings.find((recording) => recording.id === recordingsState.selectedId) || null;
}

function renderRetention(recording) {
  const storage = recording?.storage || {};
  if (!storage.id) {
    recordingsEls.retentionStatus.textContent = "Metadata will appear after a saved recording is linked to its call.";
    recordingsEls.keepRecording.disabled = true;
    return;
  }
  const bits = [
    storage.retentionStatus || "temporary",
    storage.deleteAfter ? `due ${formatDateTime(storage.deleteAfter)}` : "",
    storage.retentionReason || "",
  ].filter(Boolean);
  recordingsEls.retentionStatus.textContent = bits.join(" · ");
  recordingsEls.keepRecording.disabled = !canManageQa() || storage.retentionStatus === "kept" || storage.retentionStatus === "deleted";
}

function renderPlayer() {
  const recording = selectedRecording();
  if (!recording) {
    recordingsEls.playerBusiness.textContent = "Select a recording";
    recordingsEls.playerOutcome.textContent = "-";
    recordingsEls.playerTime.textContent = "-";
    recordingsEls.playerSize.textContent = "-";
    recordingsEls.notes.textContent = "Select a recording to inspect its call notes and playback.";
    recordingsEls.reviewStatus.value = "";
    recordingsEls.reviewNotes.value = "";
    recordingsEls.transcriptStatus.textContent = "Not queued";
    recordingsEls.transcriptMeta.textContent = "Select a recording to inspect its transcript state.";
    recordingsEls.transcriptText.textContent = "No transcript loaded.";
    renderRetention(null);
    recordingsEls.audio.removeAttribute("src");
    recordingsEls.audio.load();
    setPlayerDisabled(true);
    return;
  }

  const dm = decisionMakerLabel(recording);
  recordingsEls.playerBusiness.textContent = [recording.businessName || recording.recordingFile || "Recording", dm !== "-" ? dm : ""]
    .filter(Boolean)
    .join(" · ");
  recordingsEls.playerOutcome.textContent = recording.outcomeLabel || "-";
  recordingsEls.playerTime.textContent = formatDateTime(recording.createdAt || recording.modifiedAt);
  recordingsEls.playerSize.textContent = formatBytes(recording.sizeBytes);
  recordingsEls.notes.textContent = recording.notes || "No notes attached.";
  recordingsEls.reviewStatus.value = recording.reviewStatus || "";
  recordingsEls.reviewNotes.value = recording.reviewNotes || "";
  if (recording.exists && recording.audioUrl) {
    if (recordingsEls.audio.getAttribute("src") !== recording.audioUrl) {
      recordingsEls.audio.src = recording.audioUrl;
    }
    setPlayerDisabled(false);
  } else {
    if (recordingsEls.audio.getAttribute("src")) {
      recordingsEls.audio.removeAttribute("src");
      recordingsEls.audio.load();
    }
    setPlayerDisabled(true);
  }
  recordingsEls.openLead.disabled = !recording.leadId;
  recordingsEls.callLead.disabled = !recording.leadId;
  renderTranscript(recording);
  renderRetention(recording);
}

function renderTranscript(recording) {
  const job = recording.transcription || { status: "none", label: "Not queued" };
  recordingsEls.transcriptStatus.textContent = job.label || transcriptBadge(recording);
  const bits = [
    job.provider && job.model ? `${job.provider} / ${job.model}` : "",
    job.updatedAt ? `Updated ${formatDateTime(job.updatedAt)}` : "",
    job.error ? `Error: ${job.error}` : "",
    job.skipReason && job.status === "skipped" ? job.skipReason : "",
  ].filter(Boolean);
  recordingsEls.transcriptMeta.textContent = bits.join(" · ") || "No transcript job exists yet.";
  recordingsEls.transcriptText.textContent = job.transcriptText || (job.status === "done" ? "Transcript file exists, but no preview text was saved." : "No transcript loaded.");
  recordingsEls.transcribeNow.disabled = !recording.exists;
  recordingsEls.retryTranscript.disabled = !recording.exists || !["failed", "skipped", "none"].includes(job.status || "none");
  recordingsEls.downloadTranscriptTxt.disabled = !job.hasTranscript;
  recordingsEls.downloadTranscriptJson.disabled = !job.hasTranscript;
}

function setPlayerDisabled(disabled) {
  [recordingsEls.back10, recordingsEls.back5, recordingsEls.forward5, recordingsEls.forward10, recordingsEls.openSelected, recordingsEls.openSelectedFolder, recordingsEls.openLead, recordingsEls.callLead, recordingsEls.saveReview, recordingsEls.transcribeNow, recordingsEls.retryTranscript, recordingsEls.downloadTranscriptTxt, recordingsEls.downloadTranscriptJson, recordingsEls.keepRecording].forEach(
    (button) => {
      button.disabled = disabled;
    },
  );
  recordingsEls.audio.controls = !disabled;
}

function render() {
  cleanupSelection();
  recordingsState.filtered = recordingsState.recordings
    .filter(matchesFilters)
    .sort((a, b) => (recordingDate(b)?.getTime() || 0) - (recordingDate(a)?.getTime() || 0));
  if (recordingsState.selectedId && !recordingsState.filtered.some((item) => item.id === recordingsState.selectedId)) {
    recordingsState.selectedId = recordingsState.filtered[0]?.id || "";
  }
  if (!recordingsState.selectedId && recordingsState.filtered.length) {
    recordingsState.selectedId = recordingsState.filtered[0].id;
  }
  recordingsEls.subtitle.textContent = isSetter()
    ? `${recordingsState.recordings.length} saved recording${recordingsState.recordings.length === 1 ? "" : "s"} from your calls`
    : `${recordingsState.recordings.length} saved recording${recordingsState.recordings.length === 1 ? "" : "s"}`;
  renderKpis();
  renderCleanupSummary();
  renderList();
  renderPlayer();
  manageAutoRefresh();
}

function manageAutoRefresh() {
  const active = recordingsState.recordings.some((recording) => ["queued", "transcribing"].includes(recording.transcription?.status));
  if (active && !recordingsState.refreshTimer) {
    recordingsState.refreshTimer = setInterval(() => {
      loadRecordings({ keepSelection: true }).catch((error) => (recordingsEls.subtitle.textContent = error.message));
    }, 6000);
  }
  if (!active && recordingsState.refreshTimer) {
    clearInterval(recordingsState.refreshTimer);
    recordingsState.refreshTimer = null;
  }
}

function selectRecording(id) {
  recordingsState.selectedId = id;
  render();
}

function toggleCleanupSelection(id, selected) {
  if (selected) recordingsState.selectedForCleanup.add(id);
  else recordingsState.selectedForCleanup.delete(id);
  render();
}

function skipAudio(seconds) {
  if (!recordingsEls.audio.src) return;
  recordingsEls.audio.currentTime = Math.max(0, recordingsEls.audio.currentTime + seconds);
}

async function openRecording(path) {
  if (!isOwner()) return;
  await api("/api/open-recording", {
    method: "POST",
    body: JSON.stringify({ path }),
  });
}

async function openFolder(path) {
  if (!isOwner()) return;
  await api("/api/open-folder", {
    method: "POST",
    body: JSON.stringify({ path }),
  });
}

function applyTranscriptionSettings(settings) {
  recordingsState.transcriptionSettings = settings || {};
  recordingsEls.autoTranscribe.checked = Boolean(settings?.autoTranscribe);
  recordingsEls.transcribeAllRecordings.checked = Boolean(settings?.transcribeAllRecordings);
  recordingsEls.provider.value = settings?.provider || "groq";
  recordingsEls.groqModel.value = settings?.groqModel || "whisper-large-v3-turbo";
  recordingsEls.minDuration.value = settings?.minDurationSec ?? 40;
  recordingsEls.localModel.value = settings?.localModel || "large-v3";
  recordingsEls.localFallback.checked = Boolean(settings?.useLocalFallback);
  const keyCount = Number(settings?.groqKeyCount || 0);
  recordingsEls.groqKeyOne.placeholder = keyCount >= 1 ? "Saved key 1 active" : "Paste Groq key";
  recordingsEls.groqKeyTwo.placeholder = keyCount >= 2 ? "Saved key 2 active" : "Optional backup key";
}

async function saveTranscriptionSettings() {
  recordingsEls.transcriptionSettingsStatus.textContent = "Saving transcription settings...";
  const keys = [recordingsEls.groqKeyOne.value.trim(), recordingsEls.groqKeyTwo.value.trim()].filter(Boolean);
  const body = {
    autoTranscribe: recordingsEls.autoTranscribe.checked,
    transcribeAllRecordings: recordingsEls.transcribeAllRecordings.checked,
    provider: recordingsEls.provider.value,
    groqModel: recordingsEls.groqModel.value,
    minDurationSec: Number(recordingsEls.minDuration.value) || 0,
    localModel: recordingsEls.localModel.value,
    useLocalFallback: recordingsEls.localFallback.checked,
  };
  if (keys.length) body.groqApiKeys = keys;
  const payload = await api("/api/transcription-settings", {
    method: "POST",
    body: JSON.stringify(body),
  });
  recordingsEls.groqKeyOne.value = "";
  recordingsEls.groqKeyTwo.value = "";
  applyTranscriptionSettings(payload.settings);
  recordingsEls.transcriptionSettingsStatus.textContent = "Transcription settings saved.";
}

async function queueTranscript(recording, force = true) {
  if (!recording || !canManageQa()) return;
  recordingsEls.subtitle.textContent = "Queuing transcription...";
  await api("/api/transcription-job", {
    method: "POST",
    body: JSON.stringify({
      recordingId: recording.id,
      recordingPath: recording.recordingPath,
      force,
    }),
  });
  await loadRecordings({ keepSelection: true });
  recordingsEls.subtitle.textContent = "Transcription queued.";
}

function downloadTranscript(format) {
  const recording = selectedRecording();
  const job = recording?.transcription;
  if (!job?.id || !job.hasTranscript) return;
  window.location.href = `/api/transcript-download?id=${encodeURIComponent(job.id)}&format=${encodeURIComponent(format)}`;
}

async function deleteSelectedRecordings() {
  if (!isOwner()) return;
  const selected = selectedCleanupRecordings().filter((recording) => recording.exists);
  if (!selected.length) return;
  const bytes = selected.reduce((sum, recording) => sum + (Number(recording.sizeBytes) || 0), 0);
  const ok = window.confirm(`Permanently delete ${selected.length} audio file(s)?\n\nTranscript text stays available. This frees about ${formatBytes(bytes)}.`);
  if (!ok) return;
  recordingsEls.subtitle.textContent = "Deleting selected recordings...";
  const payload = await api("/api/recording-delete", {
    method: "POST",
    body: JSON.stringify({
      confirm: true,
      items: selected.map((recording) => ({
        id: recording.id,
        recordingPath: recording.recordingPath,
      })),
    }),
  });
  selected.forEach((recording) => recordingsState.selectedForCleanup.delete(recording.id));
  recordingsState.selectedId = "";
  await loadRecordings({ keepSelection: false });
  recordingsEls.subtitle.textContent = `Deleted ${payload.deletedCount || 0} recording(s), freed ${formatBytes(payload.bytesFreed || 0)}${payload.skippedCount ? `, skipped ${payload.skippedCount}` : ""}.`;
}

async function previewRetentionCleanup() {
  if (!isOwner()) return;
  recordingsEls.retentionCleanupStatus.textContent = "Checking due audio...";
  const report = await api("/api/recording-retention-cleanup", {
    method: "POST",
    body: JSON.stringify({ dryRun: true }),
  });
  recordingsState.retentionCleanupReport = report;
  recordingsEls.runRetentionCleanup.disabled = !report.count;
  recordingsEls.retentionCleanupStatus.textContent = `${report.count} due file${report.count === 1 ? "" : "s"} / ${formatBytes(report.bytes)}. Review complete.`;
}

async function runRetentionCleanup() {
  const report = recordingsState.retentionCleanupReport;
  if (!isOwner() || !report?.count) return;
  const ok = window.confirm(`Delete ${report.count} reported audio file${report.count === 1 ? "" : "s"}? Transcript text remains available.`);
  if (!ok) return;
  const result = await api("/api/recording-retention-cleanup", {
    method: "POST",
    body: JSON.stringify({ dryRun: false, confirm: true }),
  });
  recordingsState.retentionCleanupReport = null;
  recordingsEls.runRetentionCleanup.disabled = true;
  recordingsEls.retentionCleanupStatus.textContent = `Deleted ${result.deleted.length} file${result.deleted.length === 1 ? "" : "s"}${result.skipped.length ? `, skipped ${result.skipped.length}` : ""}.`;
  await loadRecordings({ keepSelection: true });
}

function bindEvents() {
  [recordingsEls.search, recordingsEls.outcome, recordingsEls.sheet, recordingsEls.from, recordingsEls.to, recordingsEls.source, recordingsEls.review, recordingsEls.transcriptFilter].forEach((input) => {
    input.addEventListener("input", render);
    input.addEventListener("change", render);
  });
  recordingsEls.clear.addEventListener("click", () => {
    recordingsEls.search.value = "";
    recordingsEls.outcome.value = "";
    recordingsEls.sheet.value = "";
    recordingsEls.from.value = "";
    recordingsEls.to.value = "";
    recordingsEls.source.value = "";
    recordingsEls.review.value = "";
    recordingsEls.transcriptFilter.value = "";
    recordingsState.selectedId = "";
    render();
  });
  recordingsEls.selectVisible.addEventListener("click", () => {
    recordingsState.filtered.filter((recording) => recording.exists).forEach((recording) => recordingsState.selectedForCleanup.add(recording.id));
    render();
  });
  recordingsEls.clearSelection.addEventListener("click", () => {
    recordingsState.selectedForCleanup.clear();
    render();
  });
  recordingsEls.deleteSelected.addEventListener("click", () => {
    deleteSelectedRecordings().catch((error) => (recordingsEls.subtitle.textContent = error.message));
  });
  recordingsEls.previewRetentionCleanup.addEventListener("click", () => {
    previewRetentionCleanup().catch((error) => (recordingsEls.retentionCleanupStatus.textContent = error.message));
  });
  recordingsEls.runRetentionCleanup.addEventListener("click", () => {
    runRetentionCleanup().catch((error) => (recordingsEls.retentionCleanupStatus.textContent = error.message));
  });
  recordingsEls.openFolder.addEventListener("click", () => openFolder(recordingsState.recordingsDir).catch((error) => (recordingsEls.subtitle.textContent = error.message)));
  recordingsEls.openSelected.addEventListener("click", () => {
    const recording = selectedRecording();
    if (recording) openRecording(recording.recordingPath).catch((error) => (recordingsEls.subtitle.textContent = error.message));
  });
  recordingsEls.openSelectedFolder.addEventListener("click", () => {
    const recording = selectedRecording();
    if (recording) openFolder(recording.recordingPath).catch((error) => (recordingsEls.subtitle.textContent = error.message));
  });
  recordingsEls.openLead.addEventListener("click", () => {
    const recording = selectedRecording();
    if (recording?.leadId) window.location.href = `/leads?leadId=${encodeURIComponent(recording.leadId)}`;
  });
  recordingsEls.callLead.addEventListener("click", () => {
    const recording = selectedRecording();
    if (recording?.leadId) window.location.href = `/?leadId=${encodeURIComponent(recording.leadId)}&phone=${encodeURIComponent(recording.phone || "")}&autocall=1`;
  });
  recordingsEls.saveReview.addEventListener("click", async () => {
    const recording = selectedRecording();
    if (!recording || !canManageQa()) return;
    try {
      const payload = await api("/api/recording-review", {
        method: "POST",
        body: JSON.stringify({
          recordingKey: recording.id,
          reviewStatus: recordingsEls.reviewStatus.value,
          reviewNotes: recordingsEls.reviewNotes.value.trim(),
        }),
      });
      recording.reviewStatus = payload.review.reviewStatus;
      recording.reviewNotes = payload.review.reviewNotes;
      recordingsEls.subtitle.textContent = "Recording review saved.";
      render();
    } catch (error) {
      recordingsEls.subtitle.textContent = error.message;
    }
  });
  recordingsEls.keepRecording.addEventListener("click", async () => {
    const recording = selectedRecording();
    if (!recording || !canManageQa() || recording.id.startsWith("file::")) return;
    try {
      const payload = await api("/api/recording-retention-keep", {
        method: "POST",
        body: JSON.stringify({ recordingId: recording.id }),
      });
      recording.storage = payload.storage;
      recordingsEls.subtitle.textContent = "Audio retention set to keep.";
      render();
    } catch (error) {
      recordingsEls.subtitle.textContent = error.message;
    }
  });
  recordingsEls.saveTranscriptionSettings.addEventListener("click", () => {
    saveTranscriptionSettings().catch((error) => (recordingsEls.transcriptionSettingsStatus.textContent = error.message));
  });
  recordingsEls.transcribeNow.addEventListener("click", () => {
    queueTranscript(selectedRecording(), true).catch((error) => (recordingsEls.subtitle.textContent = error.message));
  });
  recordingsEls.retryTranscript.addEventListener("click", () => {
    queueTranscript(selectedRecording(), true).catch((error) => (recordingsEls.subtitle.textContent = error.message));
  });
  recordingsEls.downloadTranscriptTxt.addEventListener("click", () => downloadTranscript("txt"));
  recordingsEls.downloadTranscriptJson.addEventListener("click", () => downloadTranscript("json"));
  recordingsEls.back10.addEventListener("click", () => skipAudio(-10));
  recordingsEls.back5.addEventListener("click", () => skipAudio(-5));
  recordingsEls.forward5.addEventListener("click", () => skipAudio(5));
  recordingsEls.forward10.addEventListener("click", () => skipAudio(10));
}

async function loadRecordings({ keepSelection = false } = {}) {
  const payload = await api("/api/recordings");
  const previous = recordingsState.selectedId;
  recordingsState.recordings = payload.recordings || [];
  recordingsState.recordingsDir = isOwner() ? payload.recordingsDir || "" : "";
  if (isOwner()) applyTranscriptionSettings(payload.transcriptionSettings || {});
  if (keepSelection && previous) recordingsState.selectedId = previous;
  populateFilters();
  render();
}

async function init() {
  recordingsState.user = await window.VoiceCake.currentUser();
  bindEvents();
  await loadRecordings();
}

init().catch((error) => {
  recordingsEls.subtitle.textContent = error.message;
});
