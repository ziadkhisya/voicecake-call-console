const { api, optionNode: option } = window.VoiceCake;

const kpiState = {
  user: null,
  options: null,
  payload: null,
};

function isSetter() {
  return kpiState.user?.role === "setter";
}

const kpiEls = {
  subtitle: document.querySelector("#kpiSubtitle"),
  from: document.querySelector("#kpiFromDate"),
  to: document.querySelector("#kpiToDate"),
  period: document.querySelector("#kpiPeriod"),
  campaign: document.querySelector("#kpiCampaignFilter"),
  setter: document.querySelector("#kpiSetterFilter"),
  sheet: document.querySelector("#kpiSheetFilter"),
  category: document.querySelector("#kpiCategoryFilter"),
  phoneType: document.querySelector("#kpiPhoneTypeFilter"),
  apply: document.querySelector("#kpiApplyBtn"),
  reset: document.querySelector("#kpiResetBtn"),
  error: document.querySelector("#kpiError"),
  cards: document.querySelector("#kpiCards"),
  trend: document.querySelector("#kpiTrendChart"),
  funnel: document.querySelector("#kpiFunnel"),
  groups: document.querySelector("#kpiGroups"),
  setterRows: document.querySelector("#kpiSetterRows"),
  campaignRows: document.querySelector("#kpiCampaignRows"),
  dayRows: document.querySelector("#kpiDayRows"),
  sheetRows: document.querySelector("#kpiSheetRows"),
  categoryRows: document.querySelector("#kpiCategoryRows"),
  outcomeMix: document.querySelector("#kpiOutcomeMix"),
  qaRows: document.querySelector("#kpiQaRows"),
};

function showError(message) {
  if (!message) {
    kpiEls.error.classList.add("hidden");
    kpiEls.error.textContent = "";
    return;
  }
  kpiEls.error.textContent = message;
  kpiEls.error.classList.remove("hidden");
}

function todayIso() {
  const date = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function daysAgoIso(days) {
  const date = new Date();
  date.setDate(date.getDate() - days);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatNumber(value) {
  const numeric = Number(value) || 0;
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: numeric >= 10 ? 0 : 1 }).format(numeric);
}

function formatValue(item) {
  return `${formatNumber(item.value)}${item.suffix || ""}`;
}

function metricText(value, suffix = "") {
  return `${formatNumber(value)}${suffix}`;
}

function fillOptions(select, placeholder, rows, valueKey = "name", labelKey = "name") {
  select.replaceChildren(
    option("", placeholder),
    ...rows.map((row) => {
      const value = row[valueKey] || "";
      const count = row.count || row.selectedCount || 0;
      const label = count ? `${row[labelKey] || value} (${count})` : row[labelKey] || value;
      return option(value, label);
    }),
  );
}

function queryString() {
  const params = new URLSearchParams({
    from: kpiEls.from.value,
    to: kpiEls.to.value,
    period: kpiEls.period.value,
  });
  if (kpiEls.campaign.value) params.set("campaignId", kpiEls.campaign.value);
  if (kpiEls.setter.value) params.set("setterUserId", kpiEls.setter.value);
  if (kpiEls.sheet.value) params.set("sheet", kpiEls.sheet.value);
  if (kpiEls.category.value) params.set("category", kpiEls.category.value);
  if (kpiEls.phoneType.value) params.set("phoneType", kpiEls.phoneType.value);
  return params.toString();
}

function setLoading() {
  kpiEls.cards.innerHTML = '<article class="kpi-card skeleton"></article><article class="kpi-card skeleton"></article><article class="kpi-card skeleton"></article>';
  kpiEls.trend.innerHTML = '<div class="kpi-empty">Loading trend data.</div>';
  kpiEls.funnel.innerHTML = '<div class="kpi-empty">Loading funnel.</div>';
  kpiEls.groups.innerHTML = "";
}

function sparkline(points, key) {
  const values = points.map((point) => Number(point[key]) || 0);
  if (!values.length) return "";
  const max = Math.max(...values, 1);
  const width = 142;
  const height = 42;
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const coords = values.map((value, index) => {
    const x = values.length > 1 ? index * step : width / 2;
    const y = height - (value / max) * (height - 7) - 3;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return `
    <svg viewBox="0 0 ${width} ${height}" aria-hidden="true">
      <polyline points="${coords.join(" ")}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
      <circle cx="${coords[coords.length - 1].split(",")[0]}" cy="${coords[coords.length - 1].split(",")[1]}" r="3" fill="currentColor" />
    </svg>
  `;
}

function renderCards(cards, trend) {
  const fragment = document.createDocumentFragment();
  cards.forEach((card) => {
    const article = document.createElement("article");
    article.className = "kpi-card";
    const deltaTone = card.delta?.tone || "neutral";
    article.innerHTML = `
      <div class="kpi-card-head">
        <span>${card.label}</span>
        <i class="${deltaTone}">${card.delta?.label || ""}</i>
      </div>
      <strong>${formatValue(card)}</strong>
      <p>${card.helper || ""}</p>
      <div class="kpi-sparkline">${sparkline(trend, card.key)}</div>
    `;
    fragment.append(article);
  });
  kpiEls.cards.replaceChildren(fragment);
}

function chartPath(points, key, width, height, pad) {
  const values = points.map((point) => Number(point[key]) || 0);
  if (!values.length) return "";
  const xStep = points.length > 1 ? (width - pad * 2) / (points.length - 1) : 0;
  return values
    .map((value, index) => {
      const x = points.length > 1 ? pad + index * xStep : width / 2;
      const y = height - pad - (Math.min(100, value) / 100) * (height - pad * 2);
      return `${index === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

function chartDots(points, key, className, width, height, pad) {
  return points
    .map((point, index) => {
      const value = Number(point[key]) || 0;
      const x = points.length > 1 ? pad + index * ((width - pad * 2) / (points.length - 1)) : width / 2;
      const y = height - pad - (Math.min(100, value) / 100) * (height - pad * 2);
      return `<circle class="chart-dot ${className}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" />`;
    })
    .join("");
}

function renderTrend(points) {
  if (!points.length) {
    kpiEls.trend.innerHTML = '<div class="kpi-empty">No calls match this period yet.</div>';
    return;
  }

  const width = 900;
  const height = 320;
  const pad = 38;
  const labels = points.map((point, index) => {
    if (points.length > 9 && index % Math.ceil(points.length / 8) !== 0 && index !== points.length - 1) return "";
    const x = points.length > 1 ? pad + index * ((width - pad * 2) / (points.length - 1)) : width / 2;
    return `<text x="${x.toFixed(1)}" y="300">${point.label}</text>`;
  });
  const callMax = Math.max(...points.map((point) => point.calls || 0), 1);
  const dots = points
    .map((point, index) => {
      const x = points.length > 1 ? pad + index * ((width - pad * 2) / (points.length - 1)) : width / 2;
      const count = Math.max(1, Math.round(((point.calls || 0) / callMax) * 8));
      return Array.from({ length: count })
        .map((_, dot) => `<circle cx="${x.toFixed(1)}" cy="${270 - dot * 6}" r="2.2" />`)
        .join("");
    })
    .join("");

  kpiEls.trend.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="KPI trend chart">
      <g class="kpi-grid-lines">
        <line x1="${pad}" y1="56" x2="${width - pad}" y2="56" />
        <line x1="${pad}" y1="112" x2="${width - pad}" y2="112" />
        <line x1="${pad}" y1="168" x2="${width - pad}" y2="168" />
        <line x1="${pad}" y1="224" x2="${width - pad}" y2="224" />
        <text x="0" y="60">100%</text>
        <text x="8" y="116">75%</text>
        <text x="8" y="172">50%</text>
        <text x="8" y="228">25%</text>
      </g>
      <g class="kpi-call-dots">${dots}</g>
      <path class="line response" d="${chartPath(points, "responseRate", width, height, pad)}" />
      <path class="line pitch" d="${chartPath(points, "pitchRate", width, height, pad)}" />
      <path class="line booking" d="${chartPath(points, "bookingRateFromPitched", width, height, pad)}" />
      <g>
        ${chartDots(points, "responseRate", "response", width, height, pad)}
        ${chartDots(points, "pitchRate", "pitch", width, height, pad)}
        ${chartDots(points, "bookingRateFromPitched", "booking", width, height, pad)}
      </g>
      <g class="kpi-x-labels">${labels.join("")}</g>
    </svg>
  `;
}

function renderFunnel(stages) {
  if (!stages.length) {
    kpiEls.funnel.innerHTML = '<div class="kpi-empty">No funnel data yet.</div>';
    return;
  }
  const fragment = document.createDocumentFragment();
  stages.forEach((stage) => {
    const row = document.createElement("div");
    row.className = "kpi-funnel-row";
    const width = Math.max(2, stage.fromCalls || 0);
    row.innerHTML = `
      <div class="kpi-funnel-meta">
        <strong>${stage.label}</strong>
        <span>${formatNumber(stage.value)} total / ${metricText(stage.fromPrevious, "%")} from previous</span>
      </div>
      <div class="kpi-funnel-track"><i style="width: ${width}%"></i></div>
      <em>${metricText(stage.fromCalls, "%")}</em>
    `;
    fragment.append(row);
  });
  kpiEls.funnel.replaceChildren(fragment);
}

function renderGroups(groups) {
  if (!groups.length) {
    kpiEls.groups.innerHTML = '<div class="kpi-empty">No diagnostic metrics yet.</div>';
    return;
  }
  const fragment = document.createDocumentFragment();
  groups.forEach((group) => {
    const article = document.createElement("article");
    article.className = "kpi-group-card";
    const rows = group.items
      .map(
        (item) => `
          <div>
            <span>${item.label}</span>
            <strong>${formatValue(item)}</strong>
            <small>${item.helper || ""}</small>
          </div>
        `,
      )
      .join("");
    article.innerHTML = `<h3>${group.title}</h3>${rows}`;
    fragment.append(article);
  });
  kpiEls.groups.replaceChildren(fragment);
}

function renderBreakdownTable(tbody, rows, emptyLabel) {
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="kpi-empty-cell">${emptyLabel}</td></tr>`;
    return;
  }
  tbody.replaceChildren(
    ...rows.map((row) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>${row.name}</strong></td>
        <td>${formatNumber(row.calls)}</td>
        <td>${metricText(row.responseRate, "%")}</td>
        <td>${formatNumber(row.pitched)}</td>
        <td>${formatNumber(row.booked)}</td>
      `;
      return tr;
    }),
  );
}

function renderPerformanceTable(tbody, rows, emptyLabel) {
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="kpi-empty-cell">${emptyLabel}</td></tr>`;
    return;
  }
  tbody.replaceChildren(
    ...rows.map((row) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td><strong>${row.name}</strong></td><td>${formatNumber(row.calls)}</td><td>${formatNumber(row.dmReached)}</td><td>${formatNumber(row.pitched)}</td><td>${formatNumber(row.booked)}</td>`;
      return tr;
    }),
  );
}

function renderQaQueue(rows) {
  if (!rows.length) {
    kpiEls.qaRows.innerHTML = '<tr><td colspan="5" class="kpi-empty-cell">No authorized recordings waiting for QA.</td></tr>';
    return;
  }
  kpiEls.qaRows.replaceChildren(
    ...rows.map((row) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td><strong>${row.businessName}</strong></td><td>${row.setterName}</td><td>${row.campaignName}</td><td>${row.transcriptStatus}</td><td>${row.outcomeLabel || "-"}</td>`;
      return tr;
    }),
  );
}

function renderCategoryTable(rows) {
  if (!rows.length) {
    kpiEls.categoryRows.innerHTML = '<tr><td colspan="6" class="kpi-empty-cell">No category data for these filters.</td></tr>';
    return;
  }
  kpiEls.categoryRows.replaceChildren(
    ...rows.map((row) => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>${row.name}</strong></td>
        <td>${formatNumber(row.calls)}</td>
        <td>${metricText(row.responseRate, "%")}</td>
        <td>${formatNumber(row.pitched)}</td>
        <td>${formatNumber(row.resonated)}</td>
        <td>${formatNumber(row.booked)}</td>
      `;
      return tr;
    }),
  );
}

function renderOutcomeMix(rows) {
  if (!rows.length) {
    kpiEls.outcomeMix.innerHTML = '<div class="kpi-empty">No outcomes in this range.</div>';
    return;
  }
  const max = Math.max(...rows.map((row) => row.count), 1);
  kpiEls.outcomeMix.replaceChildren(
    ...rows.slice(0, 10).map((row) => {
      const item = document.createElement("div");
      item.className = "kpi-outcome-row";
      item.innerHTML = `
        <span>${row.label}</span>
        <strong>${formatNumber(row.count)}</strong>
        <i style="width: ${Math.max(4, (row.count / max) * 100)}%"></i>
        <small>${metricText(row.rate, "%")}</small>
      `;
      return item;
    }),
  );
}

function render(payload) {
  kpiState.payload = payload;
  const summary = payload.summary || {};
  const filters = payload.filters || {};
  kpiEls.subtitle.textContent = isSetter()
    ? `${formatNumber(summary.totalCalls || 0)} of your calls from ${filters.from} to ${filters.to}`
    : `${formatNumber(summary.totalCalls || 0)} calls from ${filters.from} to ${filters.to}`;
  renderCards(payload.cards || [], payload.trend || []);
  renderTrend(payload.trend || []);
  renderFunnel(payload.funnel || []);
  renderGroups(payload.groups || []);
  renderPerformanceTable(kpiEls.setterRows, payload.breakdowns?.setters || [], "No setter data for these filters.");
  renderBreakdownTable(kpiEls.campaignRows, payload.breakdowns?.campaigns || [], "No campaign data for these filters.");
  renderPerformanceTable(kpiEls.dayRows, payload.breakdowns?.days || [], "No daily data for these filters.");
  renderBreakdownTable(kpiEls.sheetRows, payload.breakdowns?.sheets || [], "No sheet data for these filters.");
  renderCategoryTable(payload.breakdowns?.categories || []);
  renderOutcomeMix(payload.breakdowns?.outcomes || []);
  renderQaQueue(payload.quality?.qaQueue || []);
}

async function loadKpis() {
  showError("");
  setLoading();
  kpiEls.apply.disabled = true;
  try {
    const payload = await api(`/api/kpis?${queryString()}`);
    render(payload);
  } catch (error) {
    showError(error.message);
  } finally {
    kpiEls.apply.disabled = false;
  }
}

async function loadOptions() {
  kpiState.options = await api("/api/kpi-options");
  fillOptions(kpiEls.campaign, "All campaigns", kpiState.options.campaigns || [], "id", "name");
  fillOptions(kpiEls.setter, "All setters", kpiState.options.setters || [], "id", "name");
  fillOptions(kpiEls.sheet, "All sheets", kpiState.options.sheets || []);
  fillOptions(kpiEls.category, "All categories", kpiState.options.categories || []);
  fillOptions(kpiEls.phoneType, "All types", kpiState.options.phoneTypes || []);
}

function resetFilters() {
  kpiEls.from.value = daysAgoIso(isSetter() ? 6 : 29);
  kpiEls.to.value = todayIso();
  kpiEls.period.value = "day";
  kpiEls.campaign.value = "";
  kpiEls.setter.value = "";
  kpiEls.sheet.value = "";
  kpiEls.category.value = "";
  kpiEls.phoneType.value = "";
}

function bindEvents() {
  kpiEls.apply.addEventListener("click", loadKpis);
  kpiEls.reset.addEventListener("click", async () => {
    resetFilters();
    await loadKpis();
  });
  [kpiEls.period, kpiEls.campaign, kpiEls.setter, kpiEls.sheet, kpiEls.category, kpiEls.phoneType].forEach((select) => {
    select.addEventListener("change", loadKpis);
  });
}

async function init() {
  kpiState.user = await window.VoiceCake.currentUser();
  bindEvents();
  resetFilters();
  try {
    await loadOptions();
    await loadKpis();
  } catch (error) {
    showError(error.message);
  }
}

init();
