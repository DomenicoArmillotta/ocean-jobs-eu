/* OceanJobs EU — Client-side filtering, bookmarks & theme */

const STORAGE_SAVED = "oceanjobs_saved_ids_v1";
const STORAGE_HIDDEN = "oceanjobs_hidden_ids_v1";
const STORAGE_THEME = "oceanjobs_theme_v1";

const state = {
  jobs: [],
  saved: new Set(JSON.parse(localStorage.getItem(STORAGE_SAVED) || "[]")),
  hidden: new Set(JSON.parse(localStorage.getItem(STORAGE_HIDDEN) || "[]")),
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
  statVisible: document.getElementById("stat-visible"),
  statCore: document.getElementById("stat-core"),
  statRelated: document.getElementById("stat-related"),
  statSaved: document.getElementById("stat-saved"),
  search: document.getElementById("search-input"),
  includeRelated: document.getElementById("include-related"),
  country: document.getElementById("country-filter"),
  source: document.getElementById("source-filter"),
  date: document.getElementById("date-filter"),
  sort: document.getElementById("sort-select"),
  tabAll: document.getElementById("tab-all"),
  tabSaved: document.getElementById("tab-saved"),
  tabSavedCount: document.getElementById("tab-saved-count"),
  resetHidden: document.getElementById("reset-hidden"),
  hiddenCount: document.getElementById("hidden-count"),
  resetFilters: document.getElementById("reset-filters"),
  sourceHealth: document.getElementById("source-health"),
  themeToggle: document.getElementById("theme-toggle"),
};

function persistSets() {
  localStorage.setItem(STORAGE_SAVED, JSON.stringify([...state.saved]));
  localStorage.setItem(STORAGE_HIDDEN, JSON.stringify([...state.hidden]));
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
    '<option value="all">Tutti i Paesi EU</option>' +
    countries.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");

  els.source.innerHTML =
    '<option value="all">Tutte le fonti</option>' +
    sources.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
}

function getFilteredJobs() {
  const q = state.search.trim().toLowerCase();
  const maxDays = state.days === "all" ? null : Number(state.days);

  let list = state.jobs.filter((job) => {
    if (state.hidden.has(job.id)) return false;
    if (state.tab === "saved" && !state.saved.has(job.id)) return false;
    if (!state.includeRelated && job.tier === "related" && state.tab !== "saved") return false;
    if (state.role !== "all" && job.role_type !== state.role) return false;
    if (state.country !== "all" && job.country !== state.country) return false;
    if (state.source !== "all" && job.source !== state.source) return false;
    if (maxDays !== null && daysAgo(job.published_at) > maxDays) return false;

    if (q) {
      const hay = `${job.title} ${job.organization} ${job.location} ${job.country} ${job.summary} ${(job.matched_keywords || []).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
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

function render() {
  const filtered = getFilteredJobs();

  // Stats
  els.statVisible.textContent = filtered.length;
  els.statCore.textContent = state.jobs.filter((j) => j.tier === "core" && !state.hidden.has(j.id)).length;
  els.statRelated.textContent = state.jobs.filter((j) => j.tier === "related" && !state.hidden.has(j.id)).length;
  els.statSaved.textContent = state.saved.size;
  els.tabSavedCount.textContent = state.saved.size;

  if (state.hidden.size > 0) {
    els.resetHidden.classList.remove("hidden");
    els.hiddenCount.textContent = state.hidden.size;
  } else {
    els.resetHidden.classList.add("hidden");
  }

  if (filtered.length === 0) {
    els.container.innerHTML = `
      <div class="empty-state">
        <strong>Nessuna offerta trovata con questi filtri.</strong>
        <p>Prova ad attivare il flag <em>"Includi campi affini"</em> o ad ampliare i filtri.</p>
      </div>`;
    return;
  }

  els.container.innerHTML = filtered
    .map((job) => {
      const role = roleLabel(job.role_type);
      const isSaved = state.saved.has(job.id);
      const tierBadge =
        job.tier === "core"
          ? '<span class="badge badge-core">Core</span>'
          : '<span class="badge badge-related">Campo affine</span>';
      const kws = (job.matched_keywords || [])
        .slice(0, 5)
        .map((k) => `<span class="kw-chip">${escapeHtml(k)}</span>`)
        .join("");

      return `
        <article class="job-card" data-id="${escapeHtml(job.id)}">
          <div class="job-badges">
            ${tierBadge}
            <span class="badge ${role.cls}">${role.text}</span>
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
          <div class="job-footer">
            <div class="job-actions">
              <button class="action-btn ${isSaved ? "saved" : ""}" data-action="save" data-id="${escapeHtml(job.id)}" type="button">
                ${isSaved ? "★ Salvata" : "☆ Salva"}
              </button>
              <button class="action-btn" data-action="hide" data-id="${escapeHtml(job.id)}" type="button" title="Nascondi offerta">
                Nascondi
              </button>
            </div>
            <a class="apply-btn" href="${escapeHtml(job.url)}" target="_blank" rel="noopener noreferrer">Apri ↗</a>
          </div>
        </article>
      `;
    })
    .join("");
}

function initEvents() {
  els.search.addEventListener("input", (e) => {
    state.search = e.target.value;
    render();
  });

  els.includeRelated.addEventListener("change", (e) => {
    state.includeRelated = e.target.checked;
    render();
  });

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

  els.tabAll.addEventListener("click", () => {
    state.tab = "all";
    els.tabAll.classList.add("active");
    els.tabSaved.classList.remove("active");
    render();
  });

  els.tabSaved.addEventListener("click", () => {
    state.tab = "saved";
    els.tabSaved.classList.add("active");
    els.tabAll.classList.remove("active");
    render();
  });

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

  // Theme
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

    if (payload.updated_at) {
      const dt = new Date(payload.updated_at);
      els.lastUpdated.textContent = "Aggiornato: " + dt.toLocaleString("it-IT", {
        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
      });
    }

    if (payload.source_stats) {
      els.sourceHealth.innerHTML = Object.entries(payload.source_stats)
        .map(([name, info]) => `<span class="health-pill">${escapeHtml(name)}: ${info.kept}</span>`)
        .join("");
    }

    populateSelects();
    render();
  } catch (err) {
    els.container.innerHTML = `
      <div class="empty-state">
        <strong>Dati non ancora disponibili.</strong>
        <p>Esegui <code>python scraper.py</code> oppure avvia la GitHub Action <em>Scrape Ocean Jobs</em> per generare <code>docs/data/jobs.json</code>.</p>
      </div>`;
  }
}

initEvents();
loadData();
