/* OceanJobs EU — Minimal Client-side filtering, CRM, Analytics & Live Sync */

const STORAGE_SAVED = "oceanjobs_saved_ids_v1";
const STORAGE_HIDDEN = "oceanjobs_hidden_ids_v1";
const STORAGE_SEEN = "oceanjobs_seen_ids_v1";
const STORAGE_CRM = "oceanjobs_crm_v1";
const STORAGE_SPONT = "oceanjobs_spontaneous_v1";
const STORAGE_THEME = "oceanjobs_theme_v1";

const SPONTANEOUS_LABS = [
  { id: "lab-vliz", name: "VLIZ — Flanders Marine Institute", country: "Belgium", city: "Ostend", focus: ["Oceanography", "Marine Biodiversity", "eDNA", "Microplastics"], url: "https://www.vliz.be/en/research" },
  { id: "lab-rbins", name: "RBINS — Royal Belgian Institute of Natural Sciences", country: "Belgium", city: "Brussels / Ostend", focus: ["Marine Ecology", "Ecosystem Modeling", "Benthic Surveys"], url: "https://www.naturalsciences.be/en/" },
  { id: "lab-ugent", name: "UGent — Marine Biology Research Group", country: "Belgium", city: "Ghent", focus: ["Marine Biology", "Benthic Ecology", "eDNA", "Microplastics"], url: "https://www.marinebiology.ugent.be/" },
  { id: "lab-uliege", name: "ULiège — FOCUS / Oceanology Lab", country: "Belgium", city: "Liège", focus: ["Oceanography", "Biogeochemistry", "Carbon Cycle", "Marine Ecology"], url: "https://www.focus.uliege.be/" },
  { id: "lab-vito", name: "VITO — Remote Sensing & Water", country: "Belgium", city: "Mol / Antwerp", focus: ["Remote Sensing", "Water Quality", "Environmental Data"], url: "https://vito.be/en/research" },
  { id: "lab-ifremer", name: "Ifremer — Research Units", country: "France", city: "Brest / Sète / Toulon", focus: ["Oceanography", "Microplastics", "Marine Genomics", "Cruises"], url: "https://www.ifremer.fr/en" },
  { id: "lab-mercator", name: "Mercator Ocean International", country: "France", city: "Toulouse", focus: ["Ocean Modeling", "Copernicus Marine", "Carbon Cycle"], url: "https://www.mercator-ocean.eu/en/ocean-science/" },
  { id: "lab-lov", name: "LOV — Laboratoire d'Océanographie de Villefranche", country: "France", city: "Villefranche-sur-Mer", focus: ["Plankton", "Carbon Pump", "Optical Methods", "Bio-Argo"], url: "https://lov.imev-mer.fr/web/" },
  { id: "lab-roscoff", name: "Station Biologique de Roscoff (CNRS / Sorbonne)", country: "France", city: "Roscoff", focus: ["Marine Genomics", "Bioinformatics", "Plankton Ecology"], url: "https://www.sb-roscoff.fr/en/research" },
  { id: "lab-marbec", name: "MARBEC — Marine Biodiversity & Conservation", country: "France", city: "Montpellier / Sète", focus: ["Marine Ecology", "eDNA", "Fisheries", "Conservation"], url: "https://umr-marbec.fr/en/research/" },
  { id: "lab-icm", name: "ICM-CSIC — Institut de Ciències del Mar", country: "Spain", city: "Barcelona", focus: ["Oceanography", "Marine Biology", "Ecotoxicology", "Microplastics"], url: "https://www.icm.csic.es/en/research-groups" },
  { id: "lab-ulpgc", name: "ULPGC / IOCAG — Oceanography & Global Change", country: "Spain", city: "Gran Canaria", focus: ["Carbon Cycle", "Zooplankton", "Respirometry", "Oceanography"], url: "https://iocag.ulpgc.es/" },
  { id: "lab-imedea", name: "IMEDEA (CSIC-UIB)", country: "Spain", city: "Mallorca", focus: ["Coastal Oceanography", "Marine Ecology", "Climate"], url: "https://imedea.uib-csic.es/en/research/" },
  { id: "lab-azti", name: "AZTI — Marine Research", country: "Spain", city: "Pasaia / Bilbao", focus: ["Marine Monitoring", "eDNA", "Microplastics", "Fisheries"], url: "https://www.azti.es/en/" },
  { id: "lab-ciimar", name: "CIIMAR — Marine & Environmental Research", country: "Portugal", city: "Porto", focus: ["Marine Biotechnology", "Microplastics", "Genomics", "Ecology"], url: "https://www2.ciimar.up.pt/" },
  { id: "lab-ccmar", name: "CCMAR — Centre of Marine Sciences", country: "Portugal", city: "Faro", focus: ["Marine Biology", "Molecular Ecology", "Conservation"], url: "https://www.ccmar.ualg.pt/en/research-groups" },
  { id: "lab-cnr", name: "CNR-ISMAR — Institute of Marine Sciences", country: "Italy", city: "Venice / Lerici / Bologna", focus: ["Oceanography", "Microplastics", "FTIR", "Marine Geology"], url: "https://www.ismar.cnr.it/en/" },
  { id: "lab-szn", name: "Stazione Zoologica Anton Dohrn", country: "Italy", city: "Naples", focus: ["Marine Biology", "Plankton", "Marine Genomics", "Bioinformatics"], url: "https://www.szn.it/index.php/en/research" },
  { id: "lab-ogs", name: "OGS — National Institute of Oceanography", country: "Italy", city: "Trieste", focus: ["Physical Oceanography", "Biogeochemistry", "Ocean Modeling"], url: "https://www.ogs.it/en/sections/oceanography" },
  { id: "lab-cmcc", name: "CMCC — Euro-Mediterranean Climate Center", country: "Italy", city: "Bologna / Lecce", focus: ["Ocean Modeling", "Carbon Cycle", "Climate Science"], url: "https://www.cmcc.it/research" },
  { id: "lab-awi", name: "AWI — Alfred Wegener Institute", country: "Germany", city: "Bremerhaven / Sylt", focus: ["Polar Oceanography", "Microplastics", "Plankton", "Carbon Cycle"], url: "https://www.awi.de/en/science.html" },
  { id: "lab-geomar", name: "GEOMAR Helmholtz Centre", country: "Germany", city: "Kiel", focus: ["Ocean Circulation", "Biogeochemistry", "Marine Ecology"], url: "https://www.geomar.de/en/research" },
  { id: "lab-mpi", name: "Max Planck Institute for Marine Microbiology", country: "Germany", city: "Bremen", focus: ["Marine Genomics", "Metagenomics", "Biogeochemistry"], url: "https://www.mpi-bremen.de/en/Research.html" },
  { id: "lab-nioz", name: "NIOZ — Royal Netherlands Institute for Sea Research", country: "Netherlands", city: "Texel / Yerseke", focus: ["Ocean Systems", "Coastal Ecology", "Microplastics", "eDNA"], url: "https://www.nioz.nl/en/research" },
  { id: "lab-wur", name: "Wageningen Marine Research (WUR)", country: "Netherlands", city: "IJmuiden / Den Helder", focus: ["Marine Ecology", "Ecotoxicology", "Monitoring"], url: "https://www.wur.nl/en/research-results/research-institutes/marine-research.htm" },
  { id: "lab-noc", name: "NOC — National Oceanography Centre", country: "United Kingdom", city: "Southampton / Liverpool", focus: ["Oceanography", "Carbon Cycle", "AUV/Gliders", "Deep Sea"], url: "https://noc.ac.uk/science" },
  { id: "lab-pml", name: "PML — Plymouth Marine Laboratory", country: "United Kingdom", city: "Plymouth", focus: ["Microplastics", "Biogeochemistry", "Remote Sensing", "Plankton"], url: "https://www.pml.ac.uk/Research" },
  { id: "lab-imr", name: "IMR — Institute of Marine Research", country: "Norway", city: "Bergen / Tromsø", focus: ["Oceanography", "Plankton", "Marine Genomics", "Cruises"], url: "https://www.hi.no/en/hi/forskning" },
  { id: "lab-dtu", name: "DTU Aqua", country: "Denmark", city: "Kongens Lyngby", focus: ["Marine Ecology", "Oceanography", "eDNA", "Fisheries"], url: "https://www.aqua.dtu.dk/english/research" },
  { id: "lab-gu", name: "Univ. of Gothenburg — Dept. of Marine Sciences", country: "Sweden", city: "Gothenburg / Tjärnö", focus: ["Oceanography", "Marine Biology", "Biogeochemistry"], url: "https://www.gu.se/en/marina-vetenskaper/our-research" },
  { id: "lab-ilvo", name: "ILVO — Marine & Fisheries Research", country: "Belgium", city: "Ostend", focus: ["Marine Ecology", "Microplastics", "Fisheries", "Monitoring"], url: "https://ilvo.vlaanderen.be/en" },
  { id: "lab-vib", name: "VIB — Center for Plant/Microbial & Bioinformatics", country: "Belgium", city: "Ghent / Leuven", focus: ["Bioinformatics", "Genomics", "NGS", "PhD Program"], url: "https://vib.be/en/research" },
  { id: "lab-fnrs", name: "FNRS / FRIA — Belgian PhD Fellowships", country: "Belgium", city: "Brussels (Wallonia)", focus: ["PhD Funding", "FRIA Fellowship", "Oceanography", "Bioinformatics"], url: "https://www.frs-fnrs.be/en/" },
  { id: "lab-lemar", name: "LEMAR — Marine Environmental Sciences Lab (IUEM)", country: "France", city: "Brest", focus: ["Biogeochemistry", "Carbon Cycle", "Plankton", "Microplastics"], url: "https://www-iuem.univ-brest.fr/lemar/" },
  { id: "lab-banyuls", name: "Observatoire Océanologique de Banyuls (OOB)", country: "France", city: "Banyuls-sur-Mer", focus: ["Marine Biology", "Microbial Oceanography", "Genomics"], url: "https://www.obs-banyuls.fr/en/research.html" },
  { id: "lab-marum", name: "MARUM — Center for Marine Environmental Sciences", country: "Germany", city: "Bremen", focus: ["Oceanography", "Carbon Cycle", "PhD GLOMAR", "Cruises"], url: "https://www.marum.de/en/Research.html" },
  { id: "lab-hereon", name: "Helmholtz-Zentrum Hereon — Coastal Systems", country: "Germany", city: "Geesthacht", focus: ["Coastal Oceanography", "Ocean Modeling", "Carbon Cycle"], url: "https://www.hereon.de/institutes/carbon_cycles/index.php.en" },
  { id: "lab-zmt", name: "Leibniz-ZMT — Tropical Marine Research", country: "Germany", city: "Bremen", focus: ["Marine Ecology", "Biogeochemistry", "Blue Carbon", "PhD"], url: "https://www.leibniz-zmt.de/en/research.html" },
  { id: "lab-iow", name: "IOW — Leibniz Institute for Baltic Sea Research", country: "Germany", city: "Warnemünde", focus: ["Physical Oceanography", "Marine Chemistry", "Microplastics"], url: "https://www.io-warnemuende.de/research.html" },
  { id: "lab-bas", name: "BAS — British Antarctic Survey", country: "United Kingdom", city: "Cambridge", focus: ["Polar Oceanography", "Zooplankton", "Carbon Cycle", "Cruises"], url: "https://www.bas.ac.uk/science/" },
  { id: "lab-mba", name: "MBA — Marine Biological Association", country: "United Kingdom", city: "Plymouth", focus: ["Marine Biology", "Plankton", "eDNA", "PhD Fellowships"], url: "https://www.mba.ac.uk/research/" },
  { id: "lab-sams", name: "SAMS — Scottish Association for Marine Science", country: "United Kingdom", city: "Oban, Scotland", focus: ["Oceanography", "Microplastics", "Marine Biotechnology", "PhD"], url: "https://www.sams.ac.uk/science/" },
  { id: "lab-ebi", name: "EMBL-EBI — European Bioinformatics Institute (PhD)", country: "United Kingdom", city: "Hinxton / Cambridge", focus: ["Bioinformatics", "Metagenomics", "Marine Microbiome", "PhD"], url: "https://www.ebi.ac.uk/research" },
  { id: "lab-embl", name: "EMBL International PhD Programme", country: "Germany", city: "Heidelberg / Barcelona / Rome", focus: ["PhD Program", "Genomics", "Bioinformatics", "Molecular Biology"], url: "https://www.embl.org/about/info/embl-international-phd-programme/" },
  { id: "lab-ieo", name: "IEO-CSIC — Spanish Institute of Oceanography", country: "Spain", city: "Madrid / Vigo / Malaga / Palma", focus: ["Oceanography", "Marine Pollution", "Fisheries", "Cruises"], url: "https://www.ieo.es/en/" },
  { id: "lab-crg", name: "CRG — Centre for Genomic Regulation (PhD)", country: "Spain", city: "Barcelona", focus: ["Bioinformatics", "RNA Biology", "Genomics", "PhD Program"], url: "https://www.crg.eu/en/content/training/phd-students" },
  { id: "lab-eawag", name: "Eawag — Swiss Aquatic Research Institute", country: "Switzerland", city: "Dübendorf / Kastanienbaum", focus: ["Water Quality", "Microplastics", "eDNA", "Aquatic Ecology"], url: "https://www.eawag.ch/en/research/" },
  { id: "lab-uib", name: "Univ. of Bergen — Geophysical & Marine Sciences", country: "Norway", city: "Bergen", focus: ["Physical Oceanography", "Carbon Cycle", "Climate", "PhD"], url: "https://www.uib.no/en/gfi" },
  { id: "lab-slu", name: "SLU — Aquatic Resources & Bioinformatics", country: "Sweden", city: "Uppsala / Lysekil", focus: ["Aquatic Ecology", "Bioinformatics", "Genomics", "PhD"], url: "https://www.slu.se/en/" },
  { id: "lab-marine-ie", name: "Marine Institute Ireland (Cullen PhD Scholarships)", country: "Ireland", city: "Galway", focus: ["Oceanography", "Marine Biology", "PhD Scholarships"], url: "https://www.marine.ie/site-area/research-funding/research-funding" },
  { id: "lab-syke", name: "SYKE — Finnish Marine Research Centre", country: "Finland", city: "Helsinki", focus: ["Marine Ecology", "Microplastics", "Baltic Sea", "Monitoring"], url: "https://www.syke.fi/en-US" },
  { id: "lab-hcmr", name: "HCMR — Hellenic Centre for Marine Research", country: "Greece", city: "Athens / Crete", focus: ["Mediterranean Oceanography", "Marine Biology", "Genomics"], url: "https://www.hcmr.gr/en/" },
  { id: "lab-euromarine", name: "EuroMarine & MSCA PhD Networks", country: "Europe", city: "Pan-European", focus: ["MSCA PhD", "Fellowships", "Marine Science Network"], url: "https://www.euromarinenetwork.eu/opportunities" },
  { id: "lab-imbrsea", name: "IMBRSea — Marine Biological Resources Network", country: "Europe", city: "Ghent / Pan-EU", focus: ["Marine Biology", "PhD Network", "Oceanography"], url: "https://imbrsea.eu/" },
  { id: "lab-niva", name: "NIVA — Norwegian Institute for Water Research", country: "Norway", city: "Oslo / Bergen", focus: ["Microplastics", "Water Quality", "Marine Ecology"], url: "https://www.niva.no/en/research" },
  { id: "lab-smhi", name: "SMHI — Swedish Meteorological & Hydrological Inst.", country: "Sweden", city: "Norrköping / Gothenburg", focus: ["Ocean Modeling", "Physical Oceanography", "Climate"], url: "https://www.smhi.se/en/research" },
  { id: "lab-src", name: "Stockholm Resilience Centre", country: "Sweden", city: "Stockholm", focus: ["Marine Sustainability", "Ocean Policy", "PhD"], url: "https://www.stockholmresilience.org/research.html" },
  { id: "lab-ipma", name: "IPMA — Portuguese Institute for Sea & Atmosphere", country: "Portugal", city: "Lisbon", focus: ["Oceanography", "Marine Resources", "Monitoring"], url: "https://www.ipma.pt/en/pescas/" },
  { id: "lab-plocan", name: "PLOCAN — Oceanic Platform of the Canary Islands", country: "Spain", city: "Gran Canaria", focus: ["Ocean Observation", "Gliders", "Cruises"], url: "https://plocan.eu/en" },
  { id: "lab-socib", name: "SOCIB — Balearic Islands Coastal Observing System", country: "Spain", city: "Palma de Mallorca", focus: ["Operational Oceanography", "Ocean Modeling", "Gliders"], url: "https://www.socib.es/" },
  { id: "lab-deltares", name: "Deltares — Coastal & Marine Systems", country: "Netherlands", city: "Delft / Utrecht", focus: ["Coastal Modeling", "Water Quality", "Marine Systems"], url: "https://www.deltares.nl/en/expertise" },
  { id: "lab-soton", name: "Univ. of Southampton — Ocean & Earth Science (PhD)", country: "United Kingdom", city: "Southampton", focus: ["Oceanography", "Marine Biology", "Carbon Cycle", "PhD"], url: "https://www.southampton.ac.uk/about/faculties-schools-departments/school-of-ocean-and-earth-science" },
  { id: "lab-exeter", name: "Univ. of Exeter — Marine & Coastal Research", country: "United Kingdom", city: "Exeter / Penryn", focus: ["Marine Conservation", "Microplastics", "Climate", "PhD"], url: "https://www.exeter.ac.uk/research/marine/" },
  { id: "lab-uea", name: "Univ. of East Anglia — Env. Sciences & Ocean Carbon", country: "United Kingdom", city: "Norwich", focus: ["Ocean Carbon", "Biogeochemistry", "Climate", "PhD"], url: "https://www.uea.ac.uk/about/school-of-environmental-sciences" },
  { id: "lab-bsc", name: "BSC — Barcelona Supercomputing Center (Earth Sciences)", country: "Spain", city: "Barcelona", focus: ["Ocean Modeling", "Climate Modeling", "Bioinformatics"], url: "https://www.bsc.es/discover-bsc/organisation/scientific-structure/earth-sciences" },
  { id: "lab-scilifelab", name: "SciLifeLab — Genomics & Bioinformatics (Sweden)", country: "Sweden", city: "Stockholm / Uppsala", focus: ["Bioinformatics", "NGS", "eDNA", "Metagenomics"], url: "https://www.scilifelab.se/research/" },
  { id: "lab-sanger", name: "Wellcome Sanger Institute — Tree of Life / Marine Genomics", country: "United Kingdom", city: "Cambridge", focus: ["Marine Genomics", "Bioinformatics", "PhD Program"], url: "https://www.sanger.ac.uk/programme/tree-of-life/" },
  { id: "lab-iopan", name: "IOPAN — Institute of Oceanology PAS", country: "Poland", city: "Sopot", focus: ["Physical Oceanography", "Marine Ecology", "Arctic"], url: "https://www.iopan.pl/" },
  { id: "lab-iof", name: "IOF — Institute of Oceanography & Fisheries", country: "Croatia", city: "Split", focus: ["Adriatic Oceanography", "Marine Biology", "Plankton"], url: "https://www.izor.hr/web/guest/home" },
  { id: "lab-mare", name: "MARE — Marine & Environmental Sciences Centre", country: "Portugal", city: "Lisbon / Coimbra", focus: ["Marine Ecology", "Microplastics", "Blue Economy"], url: "https://www.mare-centre.pt/en" },
  { id: "lab-eth", name: "ETH Zurich — Environmental Systems Science (D-USYS)", country: "Switzerland", city: "Zurich", focus: ["Carbon Cycle", "Ocean Biogeochemistry", "Climate", "PhD"], url: "https://usys.ethz.ch/en/research.html" },
  { id: "lab-ku", name: "Univ. of Copenhagen — Marine Biological Section", country: "Denmark", city: "Helsingør", focus: ["Marine Biology", "Plankton", "Microbial Ecology", "PhD"], url: "https://www1.bio.ku.dk/english/research/mbs/" },
];
const STORAGE_GH_TOKEN = "oceanjobs_gh_pat_v1";
const STORAGE_GIST_ID = "oceanjobs_gist_id_v1";

const DEFAULT_REPO = "DomenicoArmillotta/ocean-jobs-eu";

const state = {
  jobs: [],
  saved: new Set(JSON.parse(localStorage.getItem(STORAGE_SAVED) || "[]")),
  hidden: new Set(JSON.parse(localStorage.getItem(STORAGE_HIDDEN) || "[]")),
  seen: new Set(JSON.parse(localStorage.getItem(STORAGE_SEEN) || "[]")),
  crm: JSON.parse(localStorage.getItem(STORAGE_CRM) || "{}"),
  spont: JSON.parse(localStorage.getItem(STORAGE_SPONT) || "{}"),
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
  tabOld: document.getElementById("tab-old"),
  tabSaved: document.getElementById("tab-saved"),
  tabApplied: document.getElementById("tab-applied"),
  tabSpontaneous: document.getElementById("tab-spontaneous"),
  tabAllCount: document.getElementById("tab-all-count"),
  tabOldCount: document.getElementById("tab-old-count"),
  tabSavedCount: document.getElementById("tab-saved-count"),
  tabAppliedCount: document.getElementById("tab-applied-count"),
  tabSpontaneousCount: document.getElementById("tab-spontaneous-count"),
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
  greetingTitle: document.getElementById("greeting-title"),
  greetingSummary: document.getElementById("greeting-summary"),
  oceanFact: document.getElementById("ocean-fact"),
  toast: document.getElementById("toast"),
};

const OCEAN_FACTS = [
  "Ocean Fact: Phytoplankton produce roughly 50% of Earth's oxygen while making up less than 1% of global plant biomass.",
  "Ocean Fact: The biological carbon pump exports ~10 gigatons of carbon from the surface ocean to the deep sea every year.",
  "Ocean Fact: Diel vertical migration of zooplankton is the largest daily migration of biomass on Earth.",
  "Ocean Fact: A single liter of seawater can contain eDNA traces from dozens of marine species passing through hours earlier.",
  "Ocean Fact: The ocean has absorbed roughly 25–30% of all anthropogenic CO₂ emissions since the industrial era.",
  "Ocean Fact: Over 80% of the ocean floor remains unmapped at high resolution — there is still a whole world to explore.",
  "Ocean Fact: Blue carbon ecosystems (seagrasses, salt marshes, mangroves) sequester carbon up to 10× faster per hectare than terrestrial forests.",
  "Ocean Fact: FTIR spectroscopy can identify microplastic polymers down to ~10–20 micrometers without destroying the sample.",
  "Ocean Fact: The global Argo float network (~4,000 autonomous floats) continuously profiles ocean temperature, salinity, and increasingly biogeochemistry.",
  "Ocean Fact: Deep-sea hydrothermal vents host chemosynthetic ecosystems that thrive completely without sunlight.",
  "Ocean Fact: Marine snow — falling organic detritus — is a key engine of long-term ocean carbon sequestration.",
  "Ocean Fact: The Mediterranean Sea represents <1% of global ocean area but hosts ~10% of all known marine species.",
];

let toastTimer = null;

function showToast(msg) {
  if (!els.toast) return;
  els.toast.textContent = msg;
  els.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove("show"), 3200);
}

function triggerCelebration(kind) {
  const colors = kind === "interview"
    ? ["#e2c799", "#fbbf24", "#34d399", "#6ee7b7"]
    : ["#10b981", "#34d399", "#6ee7b7", "#e2c799"];
  for (let i = 0; i < 16; i++) {
    const b = document.createElement("span");
    b.className = "celeb-bubble";
    const size = 6 + Math.random() * 9;
    b.style.width = `${size}px`;
    b.style.height = `${size}px`;
    b.style.left = `${20 + Math.random() * 60}vw`;
    b.style.background = colors[i % colors.length];
    b.style.animationDelay = `${Math.random() * 0.25}s`;
    document.body.appendChild(b);
    setTimeout(() => b.remove(), 1450);
  }
}

function updateGreeting(unreadCount) {
  if (!els.greetingTitle) return;
  const h = new Date().getHours();
  let salutation = "Bonjour, Louise 🌊";
  if (h >= 5 && h < 12) salutation = "Good morning, Louise 🌊";
  else if (h >= 12 && h < 18) salutation = "Bonjour, Louise 🌊";
  else salutation = "Good evening, Louise 🌙";
  els.greetingTitle.textContent = salutation;

  if (unreadCount === 0) {
    els.greetingSummary.textContent = "All caught up, Louise! Enjoy your day 🌊";
  } else {
    els.greetingSummary.textContent = `${unreadCount} new European opening${unreadCount > 1 ? "s" : ""} waiting for you`;
  }

  const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0)) / 86400000);
  els.oceanFact.textContent = OCEAN_FACTS[dayOfYear % OCEAN_FACTS.length];
}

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

let backendSyncAvailable = false;
let cloudPushTimer = null;

function persistSets() {
  localStorage.setItem(STORAGE_SAVED, JSON.stringify([...state.saved]));
  localStorage.setItem(STORAGE_HIDDEN, JSON.stringify([...state.hidden]));
  localStorage.setItem(STORAGE_SEEN, JSON.stringify([...state.seen]));
  localStorage.setItem(STORAGE_CRM, JSON.stringify(state.crm));
  localStorage.setItem(STORAGE_SPONT, JSON.stringify(state.spont));
  if (backendSyncAvailable) {
    clearTimeout(cloudPushTimer);
    cloudPushTimer = setTimeout(pushToBackend, 400);
  }
}

async function pullFromCloud() {
  try {
    const res = await fetch("/api/crm");
    if (!res.ok) return;
    const parsed = await res.json();
    backendSyncAvailable = true;
    if (Array.isArray(parsed.saved)) state.saved = new Set(parsed.saved);
    if (Array.isArray(parsed.hidden)) state.hidden = new Set(parsed.hidden);
    if (Array.isArray(parsed.seen)) state.seen = new Set(parsed.seen);
    if (parsed.crm && typeof parsed.crm === "object") state.crm = parsed.crm;
    if (parsed.spont && typeof parsed.spont === "object") state.spont = parsed.spont;
    localStorage.setItem(STORAGE_SAVED, JSON.stringify([...state.saved]));
    localStorage.setItem(STORAGE_HIDDEN, JSON.stringify([...state.hidden]));
    localStorage.setItem(STORAGE_SEEN, JSON.stringify([...state.seen]));
    localStorage.setItem(STORAGE_CRM, JSON.stringify(state.crm));
    localStorage.setItem(STORAGE_SPONT, JSON.stringify(state.spont));
    render();
  } catch {
    backendSyncAvailable = false;
  }
}

async function pushToBackend() {
  if (!backendSyncAvailable) return;
  try {
    await fetch("/api/crm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        saved: [...state.saved],
        hidden: [...state.hidden],
        seen: [...state.seen],
        crm: state.crm,
        spont: state.spont,
      }),
    });
  } catch {
    // Ignore transient network errors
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
  if (state.seen.has(job.id)) return false;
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
    const hasCrmStatus = Boolean(state.crm[job.id] && state.crm[job.id].status && state.crm[job.id].status !== "none");
    if (state.tab === "all" && (state.seen.has(job.id) || hasCrmStatus)) return false;
    if (state.tab === "old" && !state.seen.has(job.id)) return false;
    if (state.tab === "saved" && !state.saved.has(job.id)) return false;
    if (state.tab === "applied") {
      const entry = state.crm[job.id];
      if (!entry || !entry.status || entry.status === "none") return false;
    }
    if (!state.includeRelated && job.tier === "related" && (state.tab === "all" || state.tab === "old")) return false;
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

function renderSpontaneousRadar() {
  const labs = SPONTANEOUS_LABS.filter(
    (lab) => state.country === "all" || lab.country === state.country
  );
  const howToHtml = `
    <details class="howto-card" open>
      <summary>
        <span>🧭 How to use Spontaneous Radar (Cold Outreach to Marine Labs &amp; PIs)</span>
        <span class="meta-pill">4-step guide</span>
      </summary>
      <div class="howto-steps">
        <div class="howto-step">
          <strong>1. Pick a Lab &amp; Country</strong>
          Use the Country filter above or browse the 30 top European marine institutes below. Many PhD, MSCA &amp; technician roles are filled before being posted publicly.
        </div>
        <div class="howto-step">
          <strong>2. Find 1–2 Relevant PIs</strong>
          Click <em>Research Groups ↗</em> to open their labs directory and pick a Principal Investigator working on microplastics, carbon cycle, plankton, or marine genomics/eDNA.
        </div>
        <div class="howto-step">
          <strong>3. Send a Short Tailored Email</strong>
          Write 5–7 concise lines + attach your CV: reference one of their recent projects/papers, highlight your exact lab/cruise/bioinformatics skills, and ask about upcoming openings or MSCA/grant opportunities.
        </div>
        <div class="howto-step">
          <strong>4. Track Your Outreach</strong>
          Update each lab's status (<em>To Contact</em>, <em>Emailed</em>, <em>Replied / Call</em>) and note the PI's name &amp; date so you never lose track.
        </div>
      </div>
    </details>
  `;

  const cardsHtml = labs
    .map((lab) => {
      const entry = state.spont[lab.id] || { status: "none", note: "" };
      const st = entry.status || "none";
      const cardCls = st === "sent" ? "crm-sent" : st === "interview" ? "crm-interview" : st === "rejected" ? "crm-rejected" : "";
      const selCls = st !== "none" ? `st-${st}` : "";
      const tags = lab.focus.map((f) => `<span class="kw-chip">${escapeHtml(f)}</span>`).join("");
      return `
        <article class="job-card ${cardCls}" data-id="${escapeHtml(lab.id)}">
          <div class="job-badges">
            <span class="badge badge-core">Research Lab</span>
            <span class="badge-source">${escapeHtml(lab.country)}</span>
          </div>
          <h2 class="job-title">
            <a href="${escapeHtml(lab.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(lab.name)}</a>
          </h2>
          <div class="job-meta">
            <span>📍 ${escapeHtml(lab.city)}, ${escapeHtml(lab.country)}</span>
          </div>
          <div class="kw-list">${tags}</div>
          <div class="crm-bar">
            <select class="crm-select ${selCls}" data-action="spont-status" data-id="${escapeHtml(lab.id)}" aria-label="Outreach status">
              <option value="none" ${st === "none" ? "selected" : ""}>Status: None</option>
              <option value="review" ${st === "review" ? "selected" : ""}>To Contact</option>
              <option value="sent" ${st === "sent" ? "selected" : ""}>✓ Emailed PI</option>
              <option value="interview" ${st === "interview" ? "selected" : ""}>★ Replied / Call</option>
              <option value="rejected" ${st === "rejected" ? "selected" : ""}>✕ No Opening</option>
            </select>
            <input class="crm-note" type="text" data-action="spont-note" data-id="${escapeHtml(lab.id)}"
                   value="${escapeHtml(entry.note || "")}" placeholder="PI name, date sent…" />
          </div>
          <div class="job-footer">
            <span style="font-size:0.74rem;color:var(--text-muted)">Spontaneous outreach</span>
            <a class="apply-btn" href="${escapeHtml(lab.url)}" target="_blank" rel="noopener noreferrer">Research Groups ↗</a>
          </div>
        </article>
      `;
    })
    .join("");

  els.container.innerHTML = howToHtml + cardsHtml;
}

function render() {
  const filtered = getFilteredJobs();
  const relatedCount = state.jobs.filter((j) => j.tier === "related" && !state.hidden.has(j.id)).length;
  const unreadCount = state.jobs.filter((j) => {
    const hasCrm = Boolean(state.crm[j.id] && state.crm[j.id].status && state.crm[j.id].status !== "none");
    return !state.hidden.has(j.id) && !state.seen.has(j.id) && !hasCrm && (state.includeRelated || j.tier === "core");
  }).length;
  const oldCount = state.jobs.filter((j) => !state.hidden.has(j.id) && state.seen.has(j.id) && (state.includeRelated || j.tier === "core")).length;
  const tracked = crmCount();
  const spontContacted = Object.values(state.spont).filter((v) => v && v.status && v.status !== "none").length;

  renderAnalytics();
  updateGreeting(unreadCount);

  els.statVisible.textContent = state.tab === "spontaneous" ? SPONTANEOUS_LABS.length : filtered.length;
  els.statCore.textContent = state.jobs.filter((j) => j.tier === "core" && !state.hidden.has(j.id)).length;
  els.statRelated.textContent = relatedCount;
  els.statSaved.textContent = state.saved.size;
  els.statApplied.textContent = tracked;
  if (els.tabAllCount) els.tabAllCount.textContent = unreadCount;
  if (els.tabOldCount) els.tabOldCount.textContent = oldCount;
  els.tabSavedCount.textContent = state.saved.size;
  els.tabAppliedCount.textContent = tracked;
  if (els.tabSpontaneousCount) els.tabSpontaneousCount.textContent = `${spontContacted}/${SPONTANEOUS_LABS.length}`;

  if (state.tab === "spontaneous") {
    renderSpontaneousRadar();
    return;
  }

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

      const scrapedDate = (job.first_seen_at || "").slice(0, 10) || job.published_at || "";
      const isOldTab = state.tab === "old";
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
            <a href="${escapeHtml(job.url)}" data-open-id="${escapeHtml(job.id)}" target="_blank" rel="noopener noreferrer">${escapeHtml(job.title)}</a>
          </h2>
          <div class="job-meta">
            <span>🏛 ${escapeHtml(job.organization)}</span>
            <span>📍 ${escapeHtml(job.country)}</span>
            <span>📅 Scraped: ${escapeHtml(scrapedDate)}</span>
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
              ${isOldTab ? `<button class="action-btn" data-action="unread" data-id="${escapeHtml(job.id)}" type="button">↩ Unread</button>` : ""}
              <button class="action-btn" data-action="hide" data-id="${escapeHtml(job.id)}" type="button" title="Delete listing">🗑 Delete</button>
            </div>
            <a class="apply-btn" href="${escapeHtml(job.url)}" data-open-id="${escapeHtml(job.id)}" target="_blank" rel="noopener noreferrer">Open ↗</a>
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
    if (els.tabOld) els.tabOld.classList.toggle("active", tabName === "old");
    els.tabSaved.classList.toggle("active", tabName === "saved");
    els.tabApplied.classList.toggle("active", tabName === "applied");
    if (els.tabSpontaneous) els.tabSpontaneous.classList.toggle("active", tabName === "spontaneous");
    document.querySelectorAll(".mnav-btn").forEach((b) => b.classList.toggle("active", b.dataset.mtab === tabName));
    render();
  };
  els.tabAll.addEventListener("click", () => setTab("all"));
  if (els.tabOld) els.tabOld.addEventListener("click", () => setTab("old"));
  els.tabSaved.addEventListener("click", () => setTab("saved"));
  els.tabApplied.addEventListener("click", () => setTab("applied"));
  if (els.tabSpontaneous) els.tabSpontaneous.addEventListener("click", () => setTab("spontaneous"));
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
      const nextStatus = sel.value;
      state.crm[id] = { ...prev, status: nextStatus };
      persistSets();
      if (nextStatus === "sent") {
        const sentTotal = Object.values(state.crm).filter((v) => v && v.status === "sent").length;
        triggerCelebration("sent");
        showToast(`Great job, Louise! CV #${sentTotal} tracked ✓`);
      } else if (nextStatus === "interview") {
        triggerCelebration("interview");
        showToast("🎉 Interview logged, Louise! You've got this!");
      }
      render();
      return;
    }
    const noteEl = e.target.closest('input[data-action="crm-note"]');
    if (noteEl) {
      const { id } = noteEl.dataset;
      const prev = state.crm[id] || { status: "none", note: "" };
      state.crm[id] = { ...prev, note: noteEl.value };
      persistSets();
      return;
    }
    const spSel = e.target.closest('select[data-action="spont-status"]');
    if (spSel) {
      const { id } = spSel.dataset;
      const prev = state.spont[id] || { status: "none", note: "" };
      state.spont[id] = { ...prev, status: spSel.value };
      persistSets();
      render();
      return;
    }
    const spNote = e.target.closest('input[data-action="spont-note"]');
    if (spNote) {
      const { id } = spNote.dataset;
      const prev = state.spont[id] || { status: "none", note: "" };
      state.spont[id] = { ...prev, note: spNote.value };
      persistSets();
    }
  });

  els.container.addEventListener("click", (e) => {
    const link = e.target.closest("a[data-open-id]");
    if (link) {
      state.seen.add(link.dataset.openId);
      persistSets();
      render();
      return;
    }
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const { action, id } = btn.dataset;
    if (action === "save") {
      if (state.saved.has(id)) state.saved.delete(id);
      else state.saved.add(id);
      persistSets();
      render();
    } else if (action === "unread") {
      state.seen.delete(id);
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
