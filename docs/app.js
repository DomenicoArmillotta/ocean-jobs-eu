/* OceanJobs EU — Minimal Client-side filtering, CRM, Analytics & Live Sync */

const STORAGE_SAVED = "oceanjobs_saved_ids_v1";
const STORAGE_HIDDEN = "oceanjobs_hidden_ids_v1";
const STORAGE_CRM = "oceanjobs_crm_v1";
const STORAGE_THEME = "oceanjobs_theme_v1";
const STORAGE_GH_TOKEN = "oceanjobs_gh_pat_v1";
const STORAGE_GIST_ID = "oceanjobs_gist_id_v1";

const DEFAULT_REPO = "DomenicoArmillotta/ocean-jobs-eu";

const state = {
  jobs: [],
  saved: new Set(JSON.parse(localStorage.getItem(STORAGE_SAVED) || "[]")),
  hidden: new Set(JSON.parse(localStorage.getItem(STORAGE_HIDDEN) || "[]")),
  crm: JSON.parse(localStorage.getItem(STORAGE_CRM) || "{}"),
  updatedAt: null,
  scheduleHours: [6, 18],
  includeRelated: false,
  role: "all",
  country: "all",
  source: "all",
  days: "all",
  sort: "newest",
  tab: "all",
};

const els = {
  container: document.getElementById("jobs-container"),
  sourcesCountPill: document.getElementById("sources-count-pill"),
  lastUpdated: document.getElementById("last-updated"),
  nextUpdate: document.getElementById("next-update"),
  syncStatus: document.getElementById("sync-status"),
  syncStatusText: document.getElementById("sync-status-text"),
  manualUpdateBtn: document.getElementById("manual-update-btn"),
  statVisible: document.getElementById("stat-visible"),
  statCore: document.getElementById("stat-core"),
  statRelated: document.getElementById("stat-related"),
  statSaved: document.getElementById("stat-saved"),
  statApplied: document.getElementById("stat-applied"),
  includeRelated: document.getElementById("include-related"),
  country: document.getElementById("country-filter"),
  source: document.getElementById("source-filter"),
  date: document.getElementById("date-filter"),
  sort: document.getElementById("sort-select"),
  tabAll: document.getElementById("tab-all"),
  tabNew: document.getElementById("tab-new"),
  tabSaved: document.getElementById("tab-saved"),
  tabApplied: document.getElementById("tab-applied"),
  tabNewCount: document.getElementById("tab-new-count"),
  tabSavedCount: document.getElementById("tab-saved-count"),
  tabAppliedCount: document.getElementById("tab-applied-count"),
  resetHidden: document.getElementById("reset-hidden"),
  hiddenCount: document.getElementById("hidden-count"),
  resetFilters: document.getElementById("reset-filters"),
  themeToggle: document.getElementById("theme-toggle"),
  crmKpiGrid: document.getElementById("crm-kpi-grid"),
  crmStatsBars: document.getElementById("crm-stats-bars"),
  crmRatePill: document.getElementById("crm-rate-pill"),
  roleStatsBars: document.getElementById("role-stats-bars"),
  countryStatsBars: document.getElementById("country-stats-bars"),
  healthSummaryPill: document.getElementById("health-summary-pill"),
  healthGrid: document.getElementById("health-grid"),
  logsBtn: document.getElementById("logs-btn"),
  cloudSyncBtn: document.getElementById("cloud-sync-btn"),
  logsModal: document.getElementById("logs-modal"),
  closeLogsBtn: document.getElementById("close-logs-btn"),
  logsContent: document.getElementById("logs-content"),
};

function renderSourceHealth(stats) {
  if (!stats || !els.healthGrid) return;
  const entries = Object.entries(stats).sort((a, b) => (b[1].kept || 0) - (a[1].kept || 0) || (b[1].raw || 0) - (a[1].raw || 0));
  const workingCount = entries.filter(([, v]) => v.status === "ok" && (v.raw || 0) > 0).length;
  const failedCount = entries.length - workingCount;
  els.healthSummaryPill.textContent = `${workingCount} active · ${failedCount} red`;
  els.healthGrid.innerHTML = entries
    .map(([name, info]) => {
      const isFailed = info.status !== "ok" || (info.raw || 0) === 0;
      const cls = isFailed ? "err" : info.kept > 0 ? "ok" : "empty";
      const note = info.note ? ` · ${escapeHtml(info.note)}` : "";
      return `<div class="health-item ${cls}" title="${escapeHtml(info.note || info.status)}"><span>${escapeHtml(name)}</span><span class="health-counts">${info.kept}/${info.raw}${note}</span></div>`;
    })
    .join("");

  if (els.logsContent) {
    const lines = entries.map(([name, info]) => {
      const head = `${name} [${info.kept}/${info.raw}] ${info.note || info.status}`;
      const details = (info.logs || []).map((l) => `    ${l}`).join("\n");
      return details ? `${head}\n${details}` : head;
    });
    els.logsContent.textContent = lines.join("\n\n");
  }
}

let cloudPushTimer = null;

function persistSets() {
  localStorage.setItem(STORAGE_SAVED, JSON.stringify([...state.saved]));
  localStorage.setItem(STORAGE_HIDDEN, JSON.stringify([...state.hidden]));
  localStorage.setItem(STORAGE_CRM, JSON.stringify(state.crm));
  scheduleCloudPush();
}

function updateCloudBadge(text, ok = false) {
  if (!els.cloudSyncBtn) return;
  els.cloudSyncBtn.textContent = text;
  els.cloudSyncBtn.style.borderColor = ok ? "rgba(52, 211, 153, 0.45)" : "";
}

async function pullFromCloud() {
  const token = localStorage.getItem(STORAGE_GH_TOKEN);
  const gistId = localStorage.getItem(STORAGE_GIST_ID);
  if (!token || !gistId) return;
  try {
    updateCloudBadge("☁️ Syncing…");
    const res = await fetch(`https://api.github.com/gists/${gistId}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const raw = data.files && data.files["oceanjobs-crm.json"] && data.files["oceanjobs-crm.json"].content;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.saved)) state.saved = new Set(parsed.saved);
      if (Array.isArray(parsed.hidden)) state.hidden = new Set(parsed.hidden);
      if (parsed.crm && typeof parsed.crm === "object") state.crm = parsed.crm;
      localStorage.setItem(STORAGE_SAVED, JSON.stringify([...state.saved]));
      localStorage.setItem(STORAGE_HIDDEN, JSON.stringify([...state.hidden]));
      localStorage.setItem(STORAGE_CRM, JSON.stringify(state.crm));
      render();
    }
    updateCloudBadge("☁️ Synced", true);
  } catch {
    updateCloudBadge("☁️ Sync err");
  }
}

async function pushToCloud() {
  const token = localStorage.getItem(STORAGE_GH_TOKEN);
  if (!token) return;
  let gistId = localStorage.getItem(STORAGE_GIST_ID);
  const content = JSON.stringify(
    { saved: [...state.saved], hidden: [...state.hidden], crm: state.crm, updated_at: new Date().toISOString() },
    null,
    2
  );
  try {
    updateCloudBadge("☁️ Saving…");
    const url = gistId ? `https://api.github.com/gists/${gistId}` : "https://api.github.com/gists";
    const res = await fetch(url, {
      method: gistId ? "PATCH" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        description: "OceanJobs EU — Cloud CRM & Bookmarks",
        public: false,
        files: { "oceanjobs-crm.json": { content } },
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!gistId && data.id) {
      localStorage.setItem(STORAGE_GIST_ID, data.id);
    }
    updateCloudBadge("☁️ Synced", true);
  } catch {
    updateCloudBadge("☁️ Sync err");
  }
}

function scheduleCloudPush() {
  if (!localStorage.getItem(STORAGE_GH_TOKEN)) return;
  clearTimeout(cloudPushTimer);
  cloudPushTimer = setTimeout(pushToCloud, 800);
}

async function configureCloudSync() {
  const currentToken = localStorage.getItem(STORAGE_GH_TOKEN) || "";
  const currentGist = localStorage.getItem(STORAGE_GIST_ID) || "";
  const token = window.prompt(
    "Cloud Sync (Free via private GitHub Gist):\n1. Paste a GitHub Personal Access Token (with 'gist' scope).\n\nLeave empty to disconnect Cloud Sync.",
    currentToken
  );
  if (token === null) return;
  if (!token.trim()) {
    localStorage.removeItem(STORAGE_GH_TOKEN);
    localStorage.removeItem(STORAGE_GIST_ID);
    updateCloudBadge("☁️ Cloud Sync", false);
    return;
  }
  localStorage.setItem(STORAGE_GH_TOKEN, token.trim());
  const gist = window.prompt(
    "Optional: If you already synced on another device, paste your Gist ID here.\nLeave empty to create a new private cloud database automatically:",
    currentGist
  );
  if (gist && gist.trim()) {
    localStorage.setItem(STORAGE_GIST_ID, gist.trim());
    await pullFromCloud();
  } else {
    await pushToCloud();
    const newId = localStorage.getItem(STORAGE_GIST_ID);
    if (newId) {
      window.alert(`Cloud Sync active!\n\nYour private Gist ID (save this to link your phone/other PC):\n${newId}`);
    }
  }
}

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function roleLabel(role) {
  if (role === "internship") return { text: "Internship", cls: "badge-internship" };
  if (role === "phd_postdoc") return { text: "PhD / Postdoc", cls: "badge-phd" };
  return { text: "Job", cls: "badge-job" };
}

function daysAgo(isoDate) {
  if (!isoDate) return 999;
  const diff = Date.now() - new Date(isoDate + "T00:00:00Z").getTime();
  return Math.floor(diff / (1000 * 60 * 60 * 24));
}

function isNewJob(job) {
  const ref = job.first_seen_at || (job.published_at ? job.published_at + "T00:00:00Z" : null);
  if (!ref) return false;
  return Date.now() - new Date(ref).getTime() <= 48 * 3600 * 1000;
}

function crmCount() {
  return Object.values(state.crm).filter((v) => v && v.status && v.status !== "none").length;
}

function populateSelects() {
  const countries = [...new Set(state.jobs.map((j) => j.country).filter(Boolean))].sort();
  const sources = [...new Set(state.jobs.map((j) => j.source).filter(Boolean))].sort();

  els.country.innerHTML =
    '<option value="all">All EU Countries</option>' +
    countries.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");

  els.source.innerHTML =
    '<option value="all">All Sources</option>' +
    sources.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
}

function getFilteredJobs() {
  const maxDays = state.days === "all" ? null : Number(state.days);

  let list = state.jobs.filter((job) => {
    if (state.hidden.has(job.id)) return false;
    if (state.tab === "new" && !isNewJob(job)) return false;
    if (state.tab === "saved" && !state.saved.has(job.id)) return false;
    if (state.tab === "applied") {
      const entry = state.crm[job.id];
      if (!entry || !entry.status || entry.status === "none") return false;
    }
    if (!state.includeRelated && job.tier === "related" && (state.tab === "all" || state.tab === "new")) return false;
    if (state.role !== "all" && job.role_type !== state.role) return false;
    if (state.country !== "all" && job.country !== state.country) return false;
    if (state.source !== "all" && job.source !== state.source) return false;
    if (maxDays !== null && daysAgo(job.published_at) > maxDays) return false;
    return true;
  });

  if (state.sort === "core") {
    list.sort((a, b) => {
      const tierDiff = (b.tier === "core" ? 1 : 0) - (a.tier === "core" ? 1 : 0);
      if (tierDiff !== 0) return tierDiff;
      return (b.published_at || "").localeCompare(a.published_at || "");
    });
  } else {
    list.sort((a, b) => (b.published_at || "").localeCompare(a.published_at || ""));
  }

  return list;
}

function renderBarRows(items, maxVal) {
  const denom = Math.max(1, maxVal);
  return items
    .map(
      ({ label, count, pct, cls = "" }) => `
      <div class="bar-row">
        <div class="bar-row-top"><span>${escapeHtml(label)}</span><span>${count}${pct !== undefined ? ` (${pct}%)` : ""}</span></div>
        <div class="bar-track"><div class="bar-fill ${cls}" style="width:${Math.round((count / denom) * 100)}%"></div></div>
      </div>`
    )
    .join("");
}

function renderAnalytics() {
  const entries = Object.values(state.crm);
  const cReview = entries.filter((e) => e && e.status === "review").length;
  const cSent = entries.filter((e) => e && e.status === "sent").length;
  const cInterview = entries.filter((e) => e && e.status === "interview").length;
  const cRejected = entries.filter((e) => e && e.status === "rejected").length;
  const totalApplied = cSent + cInterview + cRejected;
  const interviewRate = totalApplied > 0 ? Math.round((cInterview / totalApplied) * 100) : 0;

  els.crmRatePill.textContent = `Applied: ${totalApplied} · Interview rate: ${interviewRate}%`;

  els.crmKpiGrid.innerHTML = `
    <div class="crm-kpi"><strong>${cReview}</strong><span>Review</span></div>
    <div class="crm-kpi"><strong style="color:#4ade80">${cSent}</strong><span>CV Sent</span></div>
    <div class="crm-kpi"><strong style="color:#38bdf8">${cInterview}</strong><span>Interview</span></div>
    <div class="crm-kpi"><strong style="color:#f87171">${cRejected}</strong><span>Rejected</span></div>
  `;

  els.crmStatsBars.innerHTML = renderBarRows(
    [
      { label: "CV Sent", count: cSent, cls: "fill-sent" },
      { label: "Interview", count: cInterview, cls: "fill-interview" },
      { label: "Rejected", count: cRejected, cls: "fill-rejected" },
    ],
    Math.max(1, cSent, cInterview, cRejected)
  );

  const visiblePool = state.jobs.filter((j) => !state.hidden.has(j.id));
  const total = Math.max(1, visiblePool.length);
  const rIntern = visiblePool.filter((j) => j.role_type === "internship").length;
  const rJob = visiblePool.filter((j) => j.role_type === "job").length;
  const rPhd = visiblePool.filter((j) => j.role_type === "phd_postdoc").length;

  els.roleStatsBars.innerHTML = renderBarRows(
    [
      { label: "Internship", count: rIntern, pct: Math.round((rIntern / total) * 100), cls: "fill-review" },
      { label: "Job", count: rJob, pct: Math.round((rJob / total) * 100), cls: "" },
      { label: "PhD / Postdoc", count: rPhd, pct: Math.round((rPhd / total) * 100), cls: "fill-sent" },
    ],
    Math.max(1, rIntern, rJob, rPhd)
  );

  const countryCounts = {};
  for (const j of visiblePool) {
    const c = j.country || "Europe";
    countryCounts[c] = (countryCounts[c] || 0) + 1;
  }
  const topCountries = Object.entries(countryCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, count]) => ({ label, count, pct: Math.round((count / total) * 100) }));

  els.countryStatsBars.innerHTML = topCountries.length
    ? renderBarRows(topCountries, topCountries[0].count)
    : '<span style="font-size:0.78rem;color:var(--text-muted)">No data yet</span>';
}

function render() {
  const filtered = getFilteredJobs();
  const relatedCount = state.jobs.filter((j) => j.tier === "related" && !state.hidden.has(j.id)).length;
  const newCount = state.jobs.filter((j) => !state.hidden.has(j.id) && isNewJob(j) && (state.includeRelated || j.tier === "core")).length;
  const tracked = crmCount();

  renderAnalytics();

  els.statVisible.textContent = filtered.length;
  els.statCore.textContent = state.jobs.filter((j) => j.tier === "core" && !state.hidden.has(j.id)).length;
  els.statRelated.textContent = relatedCount;
  els.statSaved.textContent = state.saved.size;
  els.statApplied.textContent = tracked;
  els.tabNewCount.textContent = newCount;
  els.tabSavedCount.textContent = state.saved.size;
  els.tabAppliedCount.textContent = tracked;

  if (state.hidden.size > 0) {
    els.resetHidden.classList.remove("hidden");
    els.hiddenCount.textContent = state.hidden.size;
  } else {
    els.resetHidden.classList.add("hidden");
  }

  if (filtered.length === 0) {
    const hint =
      !state.includeRelated && relatedCount > 0 && state.tab === "all"
        ? `<p>There are <strong>${relatedCount}</strong> listings in related fields. Toggle <em>"Include related fields"</em> to view them.</p>`
        : `<p>Try enabling <em>"Include related fields"</em>, clearing filters, or clicking <strong>↻ Update</strong>.</p>`;
    els.container.innerHTML = `<div class="empty-state"><strong>No listings match the current filters.</strong>${hint}</div>`;
    return;
  }

  els.container.innerHTML = filtered
    .map((job) => {
      const role = roleLabel(job.role_type);
      const isSaved = state.saved.has(job.id);
      const crmEntry = state.crm[job.id] || { status: "none", note: "" };
      const st = crmEntry.status || "none";
      const score = job.score || 0;
      const scoreCls = score >= 75 ? "high" : "";
      const newBadge = isNewJob(job) ? '<span class="badge badge-new">NEW</span>' : "";
      const tierBadge =
        job.tier === "core"
          ? '<span class="badge badge-core">Core</span>'
          : '<span class="badge badge-related">Related</span>';
      const kws = (job.matched_keywords || [])
        .slice(0, 4)
        .map((k) => `<span class="kw-chip">${escapeHtml(k)}</span>`)
        .join("");

      return `
        <article class="job-card ${st !== "none" ? `crm-${st}` : ""}" data-id="${escapeHtml(job.id)}">
          <div class="job-badges">
            ${newBadge}
            ${tierBadge}
            <span class="badge ${role.cls}">${role.text}</span>
            ${score ? `<span class="badge-score ${scoreCls}">${score}%</span>` : ""}
            <span class="badge-source">${escapeHtml(job.source)}</span>
          </div>
          <h2 class="job-title">
            <a href="${escapeHtml(job.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(job.title)}</a>
          </h2>
          <div class="job-meta">
            <span>🏛 ${escapeHtml(job.organization)}</span>
            <span>📍 ${escapeHtml(job.country)}</span>
            <span>📅 ${escapeHtml(job.published_at)}</span>
          </div>
          ${job.summary ? `<p class="job-summary">${escapeHtml(job.summary)}</p>` : ""}
          ${kws ? `<div class="kw-list">${kws}</div>` : ""}
          <div class="crm-bar">
            <select class="crm-select ${st !== "none" ? `st-${st}` : ""}" data-action="crm-status" data-id="${escapeHtml(job.id)}" aria-label="Application status">
              <option value="none" ${st === "none" ? "selected" : ""}>Status: None</option>
              <option value="review" ${st === "review" ? "selected" : ""}>To Review</option>
              <option value="sent" ${st === "sent" ? "selected" : ""}>✓ CV Sent</option>
              <option value="interview" ${st === "interview" ? "selected" : ""}>★ Interview</option>
              <option value="rejected" ${st === "rejected" ? "selected" : ""}>✕ Rejected</option>
            </select>
            <input class="crm-note" type="text" data-action="crm-note" data-id="${escapeHtml(job.id)}"
                   value="${escapeHtml(crmEntry.note || "")}" placeholder="Note (deadline, contact…)" />
          </div>
          <div class="job-footer">
            <div class="job-actions">
              <button class="action-btn ${isSaved ? "saved" : ""}" data-action="save" data-id="${escapeHtml(job.id)}" type="button">
                ${isSaved ? "★ Saved" : "☆ Save"}
              </button>
              <button class="action-btn" data-action="hide" data-id="${escapeHtml(job.id)}" type="button">Hide</button>
            </div>
            <a class="apply-btn" href="${escapeHtml(job.url)}" target="_blank" rel="noopener noreferrer">Open ↗</a>
          </div>
        </article>
      `;
    })
    .join("");
}

function detectRepoSlug() {
  const host = window.location.hostname;
  if (host.endsWith(".github.io")) {
    const owner = host.replace(".github.io", "");
    const repo = window.location.pathname.split("/").filter(Boolean)[0];
    if (owner && repo) return `${owner}/${repo}`;
  }
  return DEFAULT_REPO;
}

async function triggerManualUpdate() {
  const slug = detectRepoSlug();
  const workflowUrl = `https://github.com/${slug}/actions/workflows/scrape.yml`;
  const token = localStorage.getItem(STORAGE_GH_TOKEN);

  if (!token) {
    const entered = window.prompt(
      "To trigger updates in 1 click directly from this page, paste a GitHub Personal Access Token (Actions: Read & Write).\n\nLeave blank and click OK to open GitHub Actions instead."
    );
    if (entered === null) return;
    if (entered.trim()) localStorage.setItem(STORAGE_GH_TOKEN, entered.trim());
    else { window.open(workflowUrl, "_blank", "noopener,noreferrer"); return; }
  }

  const activeToken = localStorage.getItem(STORAGE_GH_TOKEN);
  els.manualUpdateBtn.disabled = true;
  els.manualUpdateBtn.textContent = "↻ Starting…";

  try {
    const res = await fetch(
      `https://api.github.com/repos/${slug}/actions/workflows/scrape.yml/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${activeToken}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: "main" }),
      }
    );

    if (res.status === 204) {
      els.syncStatus.className = "status-pill status-running";
      els.syncStatusText.textContent = "Updating…";
      els.manualUpdateBtn.textContent = "✓ Started";
      setTimeout(() => {
        els.manualUpdateBtn.disabled = false;
        els.manualUpdateBtn.textContent = "↻ Update";
        checkSyncStatus();
      }, 4000);
    } else if (res.status === 401 || res.status === 403) {
      localStorage.removeItem(STORAGE_GH_TOKEN);
      window.open(workflowUrl, "_blank", "noopener,noreferrer");
      els.manualUpdateBtn.disabled = false;
      els.manualUpdateBtn.textContent = "↻ Update";
    } else {
      throw new Error(`HTTP ${res.status}`);
    }
  } catch {
    window.open(workflowUrl, "_blank", "noopener,noreferrer");
    els.manualUpdateBtn.disabled = false;
    els.manualUpdateBtn.textContent = "↻ Update";
  }
}

function updateCountdown() {
  const now = new Date();
  const hours = state.scheduleHours || [6, 18];
  const candidates = [];
  for (const dayOffset of [0, 1]) {
    for (const h of hours) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + dayOffset, h, 0, 0));
      if (d > now) candidates.push(d);
    }
  }
  candidates.sort((a, b) => a - b);
  if (!candidates.length) return;
  const totalMins = Math.max(1, Math.floor((candidates[0] - now) / 60000));
  els.nextUpdate.textContent = `Next: ${Math.floor(totalMins / 60)}h ${totalMins % 60}m`;
}

async function checkSyncStatus() {
  const slug = detectRepoSlug();
  els.syncStatus.href = `https://github.com/${slug}/actions`;
  try {
    const res = await fetch(`https://api.github.com/repos/${slug}/actions/runs?per_page=1`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const run = ((await res.json()).workflow_runs || [])[0];
    if (!run) {
      els.syncStatus.className = "status-pill status-idle";
      els.syncStatusText.textContent = "Awaiting run";
      return;
    }
    els.syncStatus.href = run.html_url || els.syncStatus.href;
    if (run.status === "in_progress" || run.status === "queued") {
      els.syncStatus.className = "status-pill status-running";
      els.syncStatusText.textContent = "Updating…";
    } else if (run.conclusion === "success") {
      const ageHours = (Date.now() - new Date(run.updated_at).getTime()) / 3600000;
      els.syncStatus.className = ageHours > 15 ? "status-pill status-error" : "status-pill status-ok";
      els.syncStatusText.textContent = ageHours > 15 ? "Stale (>15h)" : "Active";
    } else {
      els.syncStatus.className = "status-pill status-error";
      els.syncStatusText.textContent = "Error";
    }
  } catch {
    if (state.updatedAt) {
      const ageHours = (Date.now() - new Date(state.updatedAt).getTime()) / 3600000;
      els.syncStatus.className = ageHours > 15 ? "status-pill status-error" : "status-pill status-ok";
      els.syncStatusText.textContent = ageHours > 15 ? "Stale (>15h)" : "Active";
    } else {
      els.syncStatus.className = "status-pill status-idle";
      els.syncStatusText.textContent = "Status N/A";
    }
  }
}

function initEvents() {
  els.includeRelated.addEventListener("change", (e) => { state.includeRelated = e.target.checked; render(); });
  els.manualUpdateBtn.addEventListener("click", triggerManualUpdate);
  if (els.logsBtn && els.logsModal) {
    els.logsBtn.addEventListener("click", () => els.logsModal.showModal());
    els.closeLogsBtn.addEventListener("click", () => els.logsModal.close());
  }
  if (els.cloudSyncBtn) {
    els.cloudSyncBtn.addEventListener("click", configureCloudSync);
  }

  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.role = btn.dataset.role;
      render();
    });
  });

  els.country.addEventListener("change", (e) => { state.country = e.target.value; render(); });
  els.source.addEventListener("change", (e) => { state.source = e.target.value; render(); });
  els.date.addEventListener("change", (e) => { state.days = e.target.value; render(); });
  els.sort.addEventListener("change", (e) => { state.sort = e.target.value; render(); });

  const setTab = (tabName) => {
    state.tab = tabName;
    els.tabAll.classList.toggle("active", tabName === "all");
    els.tabNew.classList.toggle("active", tabName === "new");
    els.tabSaved.classList.toggle("active", tabName === "saved");
    els.tabApplied.classList.toggle("active", tabName === "applied");
    document.querySelectorAll(".mnav-btn").forEach((b) => b.classList.toggle("active", b.dataset.mtab === tabName));
    render();
  };
  els.tabAll.addEventListener("click", () => setTab("all"));
  els.tabNew.addEventListener("click", () => setTab("new"));
  els.tabSaved.addEventListener("click", () => setTab("saved"));
  els.tabApplied.addEventListener("click", () => setTab("applied"));
  document.querySelectorAll(".mnav-btn").forEach((btn) => {
    btn.addEventListener("click", () => setTab(btn.dataset.mtab));
  });

  els.resetHidden.addEventListener("click", () => { state.hidden.clear(); persistSets(); render(); });

  els.resetFilters.addEventListener("click", () => {
    state.role = "all";
    state.country = "all";
    state.source = "all";
    state.days = "all";
    state.sort = "newest";
    els.country.value = "all";
    els.source.value = "all";
    els.date.value = "all";
    els.sort.value = "newest";
    document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.role === "all"));
    render();
  });

  els.container.addEventListener("change", (e) => {
    const sel = e.target.closest('select[data-action="crm-status"]');
    if (sel) {
      const { id } = sel.dataset;
      const prev = state.crm[id] || { status: "none", note: "" };
      state.crm[id] = { ...prev, status: sel.value };
      persistSets();
      render();
      return;
    }
    const noteEl = e.target.closest('input[data-action="crm-note"]');
    if (noteEl) {
      const { id } = noteEl.dataset;
      const prev = state.crm[id] || { status: "none", note: "" };
      state.crm[id] = { ...prev, note: noteEl.value };
      persistSets();
    }
  });

  els.container.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const { action, id } = btn.dataset;
    if (action === "save") {
      if (state.saved.has(id)) state.saved.delete(id);
      else state.saved.add(id);
      persistSets();
      render();
    } else if (action === "hide") {
      state.hidden.add(id);
      persistSets();
      render();
    }
  });

  const savedTheme = localStorage.getItem(STORAGE_THEME) || "dark";
  document.documentElement.setAttribute("data-theme", savedTheme);
  els.themeToggle.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(STORAGE_THEME, next);
  });
}

async function loadData() {
  try {
    const res = await fetch("data/jobs.json?t=" + Date.now());
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = await res.json();
    state.jobs = payload.jobs || [];
    state.updatedAt = payload.updated_at || null;
    if (Array.isArray(payload.schedule_utc_hours)) state.scheduleHours = payload.schedule_utc_hours;

    const sourceCount = payload.source_stats ? Object.keys(payload.source_stats).length : 0;
    els.sourcesCountPill.textContent = sourceCount ? `${sourceCount} sources` : "154 sources";
    renderSourceHealth(payload.source_stats);

    if (payload.updated_at) {
      const dt = new Date(payload.updated_at);
      els.lastUpdated.textContent = "Updated: " + dt.toLocaleString("en-GB", {
        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
      });
    } else {
      els.lastUpdated.textContent = "Updated: never";
    }

    populateSelects();
    render();
    pullFromCloud();
  } catch {
    els.container.innerHTML = `<div class="empty-state"><strong>No data available yet.</strong><p>Click <strong>↻ Update</strong> above to populate listings.</p></div>`;
  } finally {
    updateCountdown();
    checkSyncStatus();
    setInterval(updateCountdown, 60000);
    setInterval(checkSyncStatus, 120000);
  }
}

initEvents();
loadData();
