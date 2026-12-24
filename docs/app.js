/* OceanJobs EU — Client-side filtering, bookmarks, CV tracking & live sync */

const STORAGE_SAVED = "oceanjobs_saved_ids_v1";
const STORAGE_HIDDEN = "oceanjobs_hidden_ids_v1";
const STORAGE_CRM = "oceanjobs_crm_v1";
const STORAGE_THEME = "oceanjobs_theme_v1";
const STORAGE_GH_TOKEN = "oceanjobs_gh_pat_v1";

const DEFAULT_REPO = "DomenicoArmillotta/ocean-jobs-eu";

const state = {
  jobs: [],
  saved: new Set(JSON.parse(localStorage.getItem(STORAGE_SAVED) || "[]")),
  hidden: new Set(JSON.parse(localStorage.getItem(STORAGE_HIDDEN) || "[]")),
  crm: JSON.parse(localStorage.getItem(STORAGE_CRM) || "{}"),
  updatedAt: null,
  scheduleHours: [6, 18],
  search: "",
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
  search: document.getElementById("search-input"),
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
  sourceHealth: document.getElementById("source-health"),
  themeToggle: document.getElementById("theme-toggle"),
  crmStatsBars: document.getElementById("crm-stats-bars"),
  crmRate: document.getElementById("crm-rate"),
  roleStatsBars: document.getElementById("role-stats-bars"),
  countryStatsBars: document.getElementById("country-stats-bars"),
};

function persistSets() {
  localStorage.setItem(STORAGE_SAVED, JSON.stringify([...state.saved]));
  localStorage.setItem(STORAGE_HIDDEN, JSON.stringify([...state.hidden]));
  localStorage.setItem(STORAGE_CRM, JSON.stringify(state.crm));
}

function isNewJob(job) {
  const ref = job.first_seen_at || (job.published_at ? job.published_at + "T00:00:00Z" : null);
  if (!ref) return false;
  return (Date.now() - new Date(ref).getTime()) <= 48 * 3600 * 1000;
}

function crmCount() {
  return Object.values(state.crm).filter((v) => v && v.status && v.status !== "none").length;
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
  const q = state.search.trim().toLowerCase();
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

    if (q) {
      const note = (state.crm[job.id] && state.crm[job.id].note) || "";
      const hay = `${job.title} ${job.organization} ${job.location} ${job.country} ${job.summary} ${note} ${(job.matched_keywords || []).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (state.sort === "score") {
    list.sort((a, b) => (b.score || 0) - (a.score || 0) || (b.published_at || "").localeCompare(a.published_at || ""));
  } else if (state.sort === "core") {
    list.sort((a, b) => {
      const tierDiff = (b.tier === "core" ? 1 : 0) - (a.tier === "core" ? 1 : 0);
      if (tierDiff !== 0) return tierDiff;
      return (b.score || 0) - (a.score || 0);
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
      ({ label, count, cls = "" }) => `
      <div class="bar-row">
        <div class="bar-row-top"><span>${escapeHtml(label)}</span><span>${count}</span></div>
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
  const maxCrm = Math.max(1, cReview, cSent, cInterview, cRejected);

  els.crmStatsBars.innerHTML = renderBarRows(
    [
      { label: "To Review", count: cReview, cls: "fill-review" },
      { label: "CV Sent", count: cSent, cls: "fill-sent" },
      { label: "Interview", count: cInterview, cls: "fill-interview" },
      { label: "Rejected", count: cRejected, cls: "fill-rejected" },
    ],
    maxCrm
  );

  const totalApplied = cSent + cInterview + cRejected;
  const interviewRate = totalApplied > 0 ? Math.round((cInterview / totalApplied) * 100) : 0;
  els.crmRate.textContent = `Total applied: ${totalApplied} · Interview rate: ${interviewRate}%`;

  const visiblePool = state.jobs.filter((j) => !state.hidden.has(j.id));
  const rIntern = visiblePool.filter((j) => j.role_type === "internship").length;
  const rJob = visiblePool.filter((j) => j.role_type === "job").length;
  const rPhd = visiblePool.filter((j) => j.role_type === "phd_postdoc").length;
  els.roleStatsBars.innerHTML = renderBarRows(
    [
      { label: "Internship", count: rIntern, cls: "fill-review" },
      { label: "Job", count: rJob, cls: "" },
      { label: "PhD / Postdoc", count: rPhd, cls: "fill-core" },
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
    .map(([label, count]) => ({ label, count, cls: "fill-core" }));
  els.countryStatsBars.innerHTML = topCountries.length
    ? renderBarRows(topCountries, topCountries[0].count)
    : '<span class="analytics-hint">No data yet</span>';
}

function render() {
  const filtered = getFilteredJobs();
  const relatedCount = state.jobs.filter((j) => j.tier === "related" && !state.hidden.has(j.id)).length;
  renderAnalytics();

  const newCount = state.jobs.filter((j) => !state.hidden.has(j.id) && isNewJob(j) && (state.includeRelated || j.tier === "core")).length;
  const tracked = crmCount();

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
        ? `<p>There are <strong>${relatedCount}</strong> listings in related fields. Toggle <em>"Include related fields"</em> above to view them.</p>`
        : `<p>Try enabling <em>"Include related fields"</em>, clearing filters, or clicking <strong>↻ Update Now</strong>.</p>`;
    els.container.innerHTML = `
      <div class="empty-state">
        <strong>No listings match the current filters.</strong>
        ${hint}
      </div>`;
    return;
  }

  els.container.innerHTML = filtered
    .map((job) => {
      const role = roleLabel(job.role_type);
      const isSaved = state.saved.has(job.id);
      const crmEntry = state.crm[job.id] || { status: "none", note: "" };
      const st = crmEntry.status || "none";
      const score = job.score || 0;
      const scoreCls = score >= 75 ? "high" : score >= 45 ? "mid" : "";
      const newBadge = isNewJob(job) ? '<span class="badge badge-new">NEW</span>' : "";
      const tierBadge =
        job.tier === "core"
          ? '<span class="badge badge-core">Core</span>'
          : '<span class="badge badge-related">Related Field</span>';
      const kws = (job.matched_keywords || [])
        .slice(0, 5)
        .map((k) => `<span class="kw-chip">${escapeHtml(k)}</span>`)
        .join("");
      const cardCrmCls = st !== "none" ? `crm-${st}` : "";
      const selectCls = st !== "none" ? `st-${st}` : "";

      return `
        <article class="job-card ${cardCrmCls}" data-id="${escapeHtml(job.id)}">
          <div class="job-badges">
            ${newBadge}
            ${tierBadge}
            <span class="badge ${role.cls}">${role.text}</span>
            ${score ? `<span class="badge-score ${scoreCls}">${score}% Match</span>` : ""}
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
            <select class="crm-select ${selectCls}" data-action="crm-status" data-id="${escapeHtml(job.id)}" aria-label="Application status">
              <option value="none" ${st === "none" ? "selected" : ""}>Status: None</option>
              <option value="review" ${st === "review" ? "selected" : ""}>To Review</option>
              <option value="sent" ${st === "sent" ? "selected" : ""}>✓ CV Sent</option>
              <option value="interview" ${st === "interview" ? "selected" : ""}>★ Interview</option>
              <option value="rejected" ${st === "rejected" ? "selected" : ""}>✕ Rejected</option>
            </select>
            <input class="crm-note" type="text" data-action="crm-note" data-id="${escapeHtml(job.id)}"
                   value="${escapeHtml(crmEntry.note || "")}" placeholder="Add note (deadline, contact…)" />
          </div>
          <div class="job-footer">
            <div class="job-actions">
              <button class="action-btn ${isSaved ? "saved" : ""}" data-action="save" data-id="${escapeHtml(job.id)}" type="button">
                ${isSaved ? "★ Saved" : "☆ Save"}
              </button>
              <button class="action-btn" data-action="hide" data-id="${escapeHtml(job.id)}" type="button" title="Hide listing">
                Hide
              </button>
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
      "To trigger updates in 1 click directly from this page, paste a GitHub Personal Access Token (with Actions: Read & Write permission).\n\nLeave blank and click OK to open the GitHub Actions page instead."
    );
    if (entered === null) return;
    if (entered.trim()) {
      localStorage.setItem(STORAGE_GH_TOKEN, entered.trim());
    } else {
      window.open(workflowUrl, "_blank", "noopener,noreferrer");
      return;
    }
  }

  const activeToken = localStorage.getItem(STORAGE_GH_TOKEN);
  els.manualUpdateBtn.disabled = true;
  els.manualUpdateBtn.textContent = "↻ Triggering…";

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
      els.syncStatusText.textContent = "Updating now…";
      els.manualUpdateBtn.textContent = "✓ Started!";
      setTimeout(() => {
        els.manualUpdateBtn.disabled = false;
        els.manualUpdateBtn.textContent = "↻ Update Now";
        checkSyncStatus();
      }, 4000);
    } else if (res.status === 401 || res.status === 403) {
      localStorage.removeItem(STORAGE_GH_TOKEN);
      alert("Invalid or expired GitHub token. Opening GitHub Actions page instead.");
      window.open(workflowUrl, "_blank", "noopener,noreferrer");
      els.manualUpdateBtn.disabled = false;
      els.manualUpdateBtn.textContent = "↻ Update Now";
    } else {
      throw new Error(`HTTP ${res.status}`);
    }
  } catch {
    window.open(workflowUrl, "_blank", "noopener,noreferrer");
    els.manualUpdateBtn.disabled = false;
    els.manualUpdateBtn.textContent = "↻ Update Now";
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
  const diffMs = candidates[0] - now;
  const totalMins = Math.max(1, Math.floor(diffMs / 60000));
  const hh = Math.floor(totalMins / 60);
  const mm = totalMins % 60;
  els.nextUpdate.textContent = `Next update: in ${hh}h ${mm}m`;
}

async function checkSyncStatus() {
  const slug = detectRepoSlug();
  els.syncStatus.href = `https://github.com/${slug}/actions`;
  try {
    const res = await fetch(`https://api.github.com/repos/${slug}/actions/runs?per_page=1`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const run = (data.workflow_runs || [])[0];
    if (!run) {
      els.syncStatus.className = "status-pill status-idle";
      els.syncStatusText.textContent = "Awaiting 1st run";
      return;
    }
    els.syncStatus.href = run.html_url || els.syncStatus.href;
    if (run.status === "in_progress" || run.status === "queued") {
      els.syncStatus.className = "status-pill status-running";
      els.syncStatusText.textContent = "Updating now…";
    } else if (run.conclusion === "success") {
      const ageHours = (Date.now() - new Date(run.updated_at).getTime()) / 3600000;
      if (ageHours > 15) {
        els.syncStatus.className = "status-pill status-error";
        els.syncStatusText.textContent = "Stale (>15h)";
      } else {
        els.syncStatus.className = "status-pill status-ok";
        els.syncStatusText.textContent = "Active · OK";
      }
    } else {
      els.syncStatus.className = "status-pill status-error";
      els.syncStatusText.textContent = `Failed (${run.conclusion || "error"})`;
    }
  } catch {
    if (state.updatedAt) {
      const ageHours = (Date.now() - new Date(state.updatedAt).getTime()) / 3600000;
      els.syncStatus.className = ageHours > 15 ? "status-pill status-error" : "status-pill status-ok";
      els.syncStatusText.textContent = ageHours > 15 ? "Stale (>15h)" : "Active · OK";
    } else {
      els.syncStatus.className = "status-pill status-idle";
      els.syncStatusText.textContent = "Status N/A";
    }
  }
}

function initEvents() {
  els.search.addEventListener("input", (e) => { state.search = e.target.value; render(); });
  els.includeRelated.addEventListener("change", (e) => { state.includeRelated = e.target.checked; render(); });
  els.manualUpdateBtn.addEventListener("click", triggerManualUpdate);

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
    render();
  };
  els.tabAll.addEventListener("click", () => setTab("all"));
  els.tabNew.addEventListener("click", () => setTab("new"));
  els.tabSaved.addEventListener("click", () => setTab("saved"));
  els.tabApplied.addEventListener("click", () => setTab("applied"));

  els.resetHidden.addEventListener("click", () => {
    state.hidden.clear();
    persistSets();
    render();
  });

  els.resetFilters.addEventListener("click", () => {
    state.search = "";
    state.role = "all";
    state.country = "all";
    state.source = "all";
    state.days = "all";
    state.sort = "newest";
    els.search.value = "";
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
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "dark" ? "light" : "dark";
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
    if (Array.isArray(payload.schedule_utc_hours)) {
      state.scheduleHours = payload.schedule_utc_hours;
    }

    if (payload.updated_at) {
      const dt = new Date(payload.updated_at);
      els.lastUpdated.textContent = "Updated: " + dt.toLocaleString("en-GB", {
        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
      });
    } else {
      els.lastUpdated.textContent = "Updated: never";
    }

    if (payload.source_stats) {
      els.sourceHealth.innerHTML = Object.entries(payload.source_stats)
        .map(([name, info]) => `<span class="health-pill">${escapeHtml(name)}: ${info.kept}</span>`)
        .join("");
    }

    populateSelects();
    render();
  } catch {
    els.container.innerHTML = `
      <div class="empty-state">
        <strong>No data available yet.</strong>
        <p>Click <strong>↻ Update Now</strong> above to run the GitHub Actions scraper and populate <code>docs/data/jobs.json</code>.</p>
      </div>`;
  } finally {
    updateCountdown();
    checkSyncStatus();
    setInterval(updateCountdown, 60000);
    setInterval(checkSyncStatus, 120000);
  }
}

initEvents();
loadData();
