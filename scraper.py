"""
OceanJobs EU — Professional European Oceanography, Marine Biology, Carbon Cycle
& Ocean Modeling job/internship aggregator.

Features:
- 25+ European university portals, marine research institutes & science job boards
- 3-layer anti-false-positive engine:
    1. Title blacklist (eliminates HR, Finance, Admin, Marketing, Legal, etc.)
    2. Deep application-page inspection for generic scientific titles
    3. Relevance Score (0-100) with Core vs Related classification
- Persistent `first_seen_at` tracking for accurate NEW (48h) badges
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

import feedparser
import httpx
from bs4 import BeautifulSoup

try:
    from curl_cffi import requests as curl_requests  # type: ignore
except ImportError:
    curl_requests = None

try:
    from playwright.sync_api import sync_playwright  # type: ignore
except ImportError:
    sync_playwright = None

from config import (
    CORE_KEYWORDS,
    EUROPE_COUNTRIES,
    EXCLUDE_TITLE_KEYWORDS,
    GENERIC_SCIENTIFIC_TITLES,
    INTERNSHIP_KEYWORDS,
    NON_EUROPE_INDICATORS,
    PHD_POSTDOC_KEYWORDS,
    RELATED_KEYWORDS,
    TECH_BONUS_KEYWORDS,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("oceanjobs")

OUTPUT_PATH = Path(__file__).parent / "docs" / "data" / "jobs.json"
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)
HTTP_TIMEOUT = 18.0
DEEP_CHECK_TIMEOUT = 10.0
MAX_DEEP_CHECKS = 45
MIN_RELEVANCE_SCORE = 20

# Tracks per-source HTTP errors, detailed logs, and JS-fallback candidates
SOURCE_NOTES: dict[str, str] = {}
SOURCE_LOGS: dict[str, list[str]] = {}
PLAYWRIGHT_QUEUE: list[dict[str, Any]] = []


def log_source(name: str, msg: str) -> None:
    SOURCE_LOGS.setdefault(name, []).append(msg)


# ---------------------------------------------------------------------------
# Helpers: text normalization, date parsing, scoring & classification
# ---------------------------------------------------------------------------
def clean_text(text: str | None) -> str:
    if not text:
        return ""
    if "<" in text and ">" in text:
        text = BeautifulSoup(text, "lxml").get_text(" ", strip=True)
    return re.sub(r"\s+", " ", text).strip()


def parse_date(raw: str | None) -> str:
    now = datetime.now(timezone.utc)
    if not raw:
        return now.strftime("%Y-%m-%d")
    raw = raw.strip()
    try:
        dt = parsedate_to_datetime(raw)
        return dt.astimezone(timezone.utc).strftime("%Y-%m-%d")
    except Exception:
        pass
    for fmt in (
        "%Y-%m-%dT%H:%M:%S%z",
        "%Y-%m-%dT%H:%M:%SZ",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d",
        "%d/%m/%Y",
        "%d %b %Y",
        "%d %B %Y",
    ):
        try:
            dt = datetime.strptime(raw[:25], fmt)
            return dt.strftime("%Y-%m-%d")
        except Exception:
            continue
    match = re.search(r"(\d{4}-\d{2}-\d{2})", raw)
    if match:
        return match.group(1)
    return now.strftime("%Y-%m-%d")


def find_matches(text_lower: str, keywords: list[str]) -> list[str]:
    found: list[str] = []
    for kw in keywords:
        if len(kw) <= 4:
            if re.search(rf"\b{re.escape(kw.strip())}\b", text_lower):
                found.append(kw.strip())
        elif kw in text_lower:
            found.append(kw.strip())
    return found


def is_blacklisted_title(title_lower: str) -> bool:
    for bad in EXCLUDE_TITLE_KEYWORDS:
        if len(bad.strip()) <= 3:
            if re.search(rf"\b{re.escape(bad.strip())}\b", title_lower):
                return True
        elif bad in title_lower:
            return True
    return False


def is_generic_scientific_title(title_lower: str) -> bool:
    return any(tok in title_lower for tok in GENERIC_SCIENTIFIC_TITLES)


def detect_country(location: str, full_text: str, force_europe: bool = False) -> tuple[str, bool]:
    loc_lower = location.lower()
    text_lower = f"{loc_lower} {full_text[:900].lower()}"

    for non_eu in NON_EUROPE_INDICATORS:
        if re.search(rf"\b{re.escape(non_eu)}\b", loc_lower):
            return ("Outside Europe", False)

    for country, aliases in EUROPE_COUNTRIES.items():
        for alias in aliases:
            if re.search(rf"\b{re.escape(alias)}\b", loc_lower):
                return (country, True)

    for country, aliases in EUROPE_COUNTRIES.items():
        for alias in aliases:
            if len(alias) > 2 and re.search(rf"\b{re.escape(alias)}\b", text_lower):
                return (country, True)

    for non_eu in NON_EUROPE_INDICATORS:
        if re.search(rf"\b{re.escape(non_eu)}\b", text_lower):
            return ("Outside Europe", False)

    if force_europe:
        return ("Europe", True)
    return ("Europe / International", True)


def fetch_page_text(url: str) -> str:
    """Fetch application page text to verify generic scientific titles."""
    try:
        with httpx.Client(
            headers={"User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.9"},
            timeout=DEEP_CHECK_TIMEOUT,
            follow_redirects=True,
        ) as client:
            resp = client.get(url)
            if resp.status_code != 200:
                return ""
            soup = BeautifulSoup(resp.text, "lxml")
            for tag in soup(["script", "style", "nav", "footer", "header"]):
                tag.decompose()
            return clean_text(soup.get_text(" ", strip=True))[:4500]
    except Exception:
        return ""


CV_REFERENCE_TEXT = (
    "oceanography marine biology marine ecology carbon cycle zooplankton biomass "
    "metabolism optical respirometry nekton microplastics textile fibers ionian sea "
    "oceanographic cruise sampling laboratory filtration ftir spectroscopy statistics "
    "bioinformatics next generation sequencing ngs de novo rna assembly bash genome "
    "curation python r data analysis environmental dna edna metabarcoding metagenomics "
    "marine genomics biogeochemistry ocean modeling scientific diving scuba instructor "
    "water quality ecotoxicology marine conservation coastal biodiversity"
)

_STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "are", "was", "were",
    "have", "has", "will", "your", "our", "you", "not", "but", "all", "can",
    "more", "into", "about", "work", "job", "position", "role", "team",
}


def _tokenize(text: str) -> list[str]:
    return [
        w for w in re.findall(r"[a-z]{3,}", text.lower())
        if w not in _STOPWORDS
    ]


_CV_VEC = Counter(_tokenize(CV_REFERENCE_TEXT))
_CV_NORM = math.sqrt(sum(v * v for v in _CV_VEC.values())) or 1.0


def cv_cosine_similarity(text: str) -> float:
    """Compute lightweight cosine similarity (0.0 - 1.0) between a job and the CV."""
    vec = Counter(_tokenize(text))
    if not vec:
        return 0.0
    dot = sum(vec[k] * _CV_VEC[k] for k in vec.keys() & _CV_VEC.keys())
    norm = math.sqrt(sum(v * v for v in vec.values())) or 1.0
    return dot / (norm * _CV_NORM)


def compute_score_and_tier(
    title_lower: str,
    body_lower: str,
) -> tuple[int, str | None, list[str]]:
    """Return (score 0-100, tier 'core'|'related'|None, matched_keywords)."""
    title_core = find_matches(title_lower, CORE_KEYWORDS)
    body_core = find_matches(body_lower, CORE_KEYWORDS)
    title_rel = find_matches(title_lower, RELATED_KEYWORDS)
    body_rel = find_matches(body_lower, RELATED_KEYWORDS)
    tech_hits = find_matches(f"{title_lower} {body_lower}", TECH_BONUS_KEYWORDS)

    score = 0
    score += min(60, len(set(title_core)) * 40)
    score += min(35, len(set(body_core)) * 14)
    score += min(30, len(set(title_rel)) * 20)
    score += min(20, len(set(body_rel)) * 8)

    has_domain = bool(title_core or body_core or title_rel or body_rel)
    if has_domain:
        score += min(18, len(set(tech_hits)) * 5)
        sim = cv_cosine_similarity(f"{title_lower} {body_lower}")
        score += min(22, int(round(sim * 95)))

    score = min(100, score)

    if title_core or body_core:
        tier = "core"
        matched = sorted(set(title_core + body_core + tech_hits))[:6]
    elif title_rel or body_rel:
        tier = "related"
        matched = sorted(set(title_rel + body_rel + tech_hits))[:6]
    else:
        tier = None
        matched = []

    return score, tier, matched


def extract_deadline(text: str) -> str:
    """Extract application deadline if explicitly mentioned in text."""
    patterns = [
        r"(?:deadline|closing date|apply by|application deadline|close date)[:\s]+(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})",
        r"(?:deadline|closing date|apply by|application deadline)[:\s]+(\d{4}-\d{2}-\d{2})",
        r"(?:deadline|closing date|apply by|application deadline)[:\s]+(\d{1,2}/\d{1,2}/\d{4})",
    ]
    for pat in patterns:
        m = re.search(pat, text, flags=re.IGNORECASE)
        if m:
            return parse_date(m.group(1))
    return ""


def detect_profiles(text_lower: str) -> list[str]:
    """Tag job with matching CV tracks: marine, lab, bioinfo."""
    tracks: list[str] = []
    if any(k in text_lower for k in ("oceanograph", "marine biolog", "marine ecolog", "carbon cycle", "zooplankton", "plankton", "ocean model", "biogeochem", "scientific div", "research cruise", "coastal")):
        tracks.append("marine")
    if any(k in text_lower for k in ("microplastic", "ftir", "pollution", "ecotoxicolog", "water quality", "laboratory", "contaminant", "analytical", "marine litter", "filtration")):
        tracks.append("lab")
    if any(k in text_lower for k in ("bioinformatic", "edna", "environmental dna", "metagenom", "metabarcod", "genomic", "ngs", "transcriptom", "molecular ecolog", "rna", "sequencing")):
        tracks.append("bioinfo")
    return tracks or ["marine"]


def classify_job(
    raw_job: dict[str, Any],
    *,
    deep_text: str = "",
    force_europe: bool = False,
) -> dict[str, Any] | None:
    title = clean_text(raw_job.get("title"))
    org = clean_text(raw_job.get("organization")) or "Not specified"
    location = clean_text(raw_job.get("location"))
    description = clean_text(raw_job.get("description"))
    url = (raw_job.get("url") or "").strip()
    source = raw_job.get("source", "Unknown")

    if not title or len(title) < 6 or not url or not url.startswith("http"):
        return None

    title_lower = title.lower()
    if is_blacklisted_title(title_lower):
        return None

    body_text = f"{org} {description} {deep_text}".strip()
    body_lower = body_text.lower()

    score, tier, matched = compute_score_and_tier(title_lower, body_lower)
    if not tier or score < MIN_RELEVANCE_SCORE:
        return None

    country, is_eu = detect_country(location, f"{title} {body_text}", force_europe=force_europe)
    if not is_eu:
        return None

    role_hay = f"{title} {description[:500]} {deep_text[:500]}".lower()
    if find_matches(role_hay, INTERNSHIP_KEYWORDS):
        role_type = "internship"
    elif find_matches(role_hay, PHD_POSTDOC_KEYWORDS):
        role_type = "phd_postdoc"
    else:
        role_type = "job"

    uid_seed = url.lower().split("?")[0].rstrip("/")
    job_id = hashlib.sha256(uid_seed.encode("utf-8")).hexdigest()[:12]

    summary_src = description if len(description) >= 40 else (deep_text or description)
    summary = (summary_src[:240] + "…") if len(summary_src) > 240 else summary_src
    full_for_meta = f"{title} {description} {deep_text}"
    deadline = extract_deadline(full_for_meta)
    today_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    if deadline and deadline < today_iso:
        return None

    return {
        "id": job_id,
        "title": title,
        "organization": org,
        "location": location or country,
        "country": country,
        "role_type": role_type,
        "tier": tier,
        "score": score,
        "profiles": detect_profiles(f"{title_lower} {body_lower}"),
        "deadline": deadline,
        "matched_keywords": matched,
        "source": source,
        "published_at": parse_date(raw_job.get("published_at")),
        "url": url,
        "summary": summary,
    }


# ---------------------------------------------------------------------------
# HTTP Client & Generic Fetchers
# ---------------------------------------------------------------------------
def make_client() -> httpx.Client:
    return httpx.Client(
        headers={"User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.9"},
        timeout=HTTP_TIMEOUT,
        follow_redirects=True,
    )


def fetch_rss_source(
    name: str,
    urls: list[str],
    *,
    force_europe: bool = False,
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    with make_client() as client:
        for feed_url in urls:
            try:
                resp = client.get(feed_url)
                resp.raise_for_status()
                parsed = feedparser.parse(resp.text)
                for entry in parsed.entries:
                    title = entry.get("title", "")
                    link = entry.get("link", "")
                    summary = entry.get("summary", "") or entry.get("description", "")
                    published = entry.get("published") or entry.get("updated") or ""
                    author = entry.get("author", "")
                    location = ""
                    if " - " in title:
                        parts = title.rsplit(" - ", 1)
                        if len(parts[1]) < 45:
                            location = parts[1]
                    results.append(
                        {
                            "title": title,
                            "organization": author or name,
                            "location": location,
                            "description": summary,
                            "url": link,
                            "published_at": published,
                            "source": name,
                            "_force_europe": force_europe,
                        }
                    )
            except Exception as exc:
                logger.warning("[%s] RSS error (%s): %s", name, feed_url, exc)
    return results


def fetch_url_text(url: str, source_name: str = "") -> tuple[str, int]:
    """Fetch URL using Chrome TLS impersonation (curl_cffi) with httpx fallback."""
    if curl_requests is not None:
        try:
            resp = curl_requests.get(
                url,
                impersonate="chrome",
                headers={"Accept-Language": "en-US,en;q=0.9"},
                timeout=HTTP_TIMEOUT,
                allow_redirects=True,
            )
            if source_name:
                log_source(source_name, f"[Stage 1 curl_cffi] {resp.status_code} {url}")
            if resp.status_code >= 400 and source_name:
                SOURCE_NOTES[source_name] = f"HTTP {resp.status_code}"
            return (resp.text if resp.status_code < 400 else ""), resp.status_code
        except Exception as exc:
            if source_name:
                SOURCE_NOTES[source_name] = type(exc).__name__
                log_source(source_name, f"[Stage 1 curl_cffi] ERROR {type(exc).__name__}: {exc}")
            return "", 0
    try:
        with make_client() as client:
            resp = client.get(url)
            if source_name:
                log_source(source_name, f"[Stage 1 httpx] {resp.status_code} {url}")
            if resp.status_code >= 400 and source_name:
                SOURCE_NOTES[source_name] = f"HTTP {resp.status_code}"
            return (resp.text if resp.status_code < 400 else ""), resp.status_code
    except Exception as exc:
        if source_name:
            SOURCE_NOTES[source_name] = type(exc).__name__
            log_source(source_name, f"[Stage 1 httpx] ERROR {type(exc).__name__}: {exc}")
        return "", 0


def extract_jsonld_jobs(
    soup: BeautifulSoup,
    page_url: str,
    name: str,
    country: str,
    force_europe: bool = True,
) -> list[dict[str, Any]]:
    """Extract structured Schema.org JobPosting JSON-LD embedded for Google Jobs."""
    found: list[dict[str, Any]] = []
    for script in soup.select('script[type="application/ld+json"]'):
        raw_txt = script.string or script.get_text()
        if not raw_txt or "JobPosting" not in raw_txt:
            continue
        try:
            data = json.loads(raw_txt)
        except Exception:
            continue
        nodes = data if isinstance(data, list) else [data]
        expanded: list[dict[str, Any]] = []
        for n in nodes:
            if isinstance(n, dict) and "@graph" in n and isinstance(n["@graph"], list):
                expanded.extend(x for x in n["@graph"] if isinstance(x, dict))
            elif isinstance(n, dict):
                expanded.append(n)
        for item in expanded:
            if item.get("@type") != "JobPosting":
                continue
            title = clean_text(item.get("title"))
            if not title:
                continue
            org_obj = item.get("hiringOrganization")
            org = clean_text(org_obj.get("name")) if isinstance(org_obj, dict) else name
            loc_obj = item.get("jobLocation")
            loc = country
            if isinstance(loc_obj, list) and loc_obj:
                loc_obj = loc_obj[0]
            if isinstance(loc_obj, dict):
                addr = loc_obj.get("address") or {}
                if isinstance(addr, dict):
                    loc = clean_text(
                        f"{addr.get('addressLocality', '')} {addr.get('addressCountry', '')}"
                    ) or country
            url = item.get("url") or page_url
            found.append(
                {
                    "title": title,
                    "organization": org or name,
                    "location": loc,
                    "description": clean_text(item.get("description")),
                    "url": urljoin(page_url, str(url)),
                    "published_at": str(item.get("datePosted") or ""),
                    "source": name,
                    "_force_europe": force_europe,
                }
            )
    return found


def extract_links_from_html(
    html: str,
    page_url: str,
    name: str,
    country: str,
    href_must_contain: tuple[str, ...] = (),
    force_europe: bool = True,
) -> list[dict[str, Any]]:
    """Parse rendered or static HTML: first structured JSON-LD JobPosting, then clean links."""
    soup = BeautifulSoup(html, "lxml")
    results = extract_jsonld_jobs(soup, page_url, name, country, force_europe)
    seen_hrefs: set[str] = {r["url"] for r in results}

    skip_words = (
        "cookie", "privacy", "login", "sign in", "read more", "apply now",
        "contact us", "about us", "skip to", "imprint", "sitemap",
        "accessibility", "terms of use", "subscribe", "newsletter",
        "facebook", "twitter", "linkedin", "instagram", "youtube",
    )
    ats_tokens = (
        "job", "vacan", "career", "position", "opportunit", "phd", "postdoc",
        "call", "bando", "concors", "offre", "stelle", "empleo", "bolsa",
        "varbi", "jobbnorge", "greenhouse", "lever", "workday", "recruitee",
        "smartrecruiters", "teamtailor", "personio", "bamboohr", "successfactors",
        "apply", "recruit", ".pdf",
    )
    non_job_url_tokens = (
        "/science/", "/labs", "/news/", "/publications",
        "/people/", "/staff/", "/department", "/projects/", "/events/",
        "/blog/", "/press/", "/wiki/", "/about-us/history", "/contact",
        "/imprint", "/privacy", "/cookie", "/sitemap",
    )
    role_title_words = (
        "phd", "ph.d", "doctoral", "postdoc", "post-doc", "intern", "internship",
        "trainee", "fellow", "researcher", "scientist", "assistant", "technician",
        "analyst", "engineer", "professor", "lecturer", "consultant", "specialist",
        "officer", "coordinator", "position", "vacancy", "job", "bando", "assegno",
        "chercheur", "ingénieur", "stagiaire", "doctorant", "stelle", "mitarbeiter",
    )
    for chrome in soup.select("nav, header, footer, script, style"):
        chrome.decompose()
    for a in soup.select("a[href]"):
        href = (a.get("href") or "").strip()
        if not href or href.startswith("#") or href.startswith("mailto:") or href.startswith("javascript:"):
            continue
        h_low = href.lower()
        has_job_url = (
            (href_must_contain and any(tok in h_low for tok in href_must_contain))
            or any(tok in h_low for tok in ats_tokens)
        )
        if any(bad in h_low for bad in non_job_url_tokens) and not has_job_url:
            continue
        title = clean_text(a.get_text(" ", strip=True))
        if len(title) < 12 or len(title) > 180:
            continue
        t_low = title.lower()
        if any(skip in t_low for skip in skip_words):
            continue
        has_role_word = any(rw in t_low for rw in role_title_words)
        if not (has_job_url or has_role_word):
            continue
        full_url = urljoin(page_url, href)
        if full_url in seen_hrefs:
            continue
        seen_hrefs.add(full_url)
        parent_text = clean_text(a.parent.get_text(" ", strip=True)) if a.parent else title
        results.append(
            {
                "title": title,
                "organization": name,
                "location": country,
                "description": parent_text,
                "url": full_url,
                "published_at": "",
                "source": name,
                "_force_europe": force_europe,
            }
        )
    return results


def fetch_html_portal(
    name: str,
    urls: list[str],
    *,
    country: str,
    href_must_contain: tuple[str, ...] = (),
    force_europe: bool = True,
) -> list[dict[str, Any]]:
    """Stage 1: Fast Chrome-TLS HTML fetch; queues JS-empty pages for Playwright."""
    results: list[dict[str, Any]] = []
    for page_url in urls:
        html, status = fetch_url_text(page_url, source_name=name)
        if html:
            found = extract_links_from_html(
                html, page_url, name, country, href_must_contain, force_europe
            )
            results.extend(found)
        if not results and status in (200, 403, 0):
            PLAYWRIGHT_QUEUE.append(
                {
                    "name": name,
                    "url": page_url,
                    "country": country,
                    "href_must_contain": href_must_contain,
                    "force_europe": force_europe,
                }
            )
    return results


def run_playwright_fallback(source_stats: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """Stage 2: Render JS-heavy portals with headless Chromium via Playwright."""
    if sync_playwright is None or not PLAYWRIGHT_QUEUE:
        return []
    # Deduplicate by source name and cap to keep GitHub Actions fast (~2-3 min)
    seen_names: set[str] = set()
    queue: list[dict[str, Any]] = []
    for item in PLAYWRIGHT_QUEUE:
        if item["name"] not in seen_names:
            seen_names.add(item["name"])
            queue.append(item)

    logger.info("Running Playwright Chromium fallback on %d JS/blocked portals…", len(queue))
    pw_results: list[dict[str, Any]] = []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(
                user_agent=USER_AGENT,
                locale="en-US",
                viewport={"width": 1280, "height": 900},
            )
            for item in queue:
                name = item["name"]
                url = item["url"]
                page = context.new_page()
                try:
                    resp = page.goto(url, wait_until="domcontentloaded", timeout=12000)
                    page.wait_for_timeout(1500)
                    st = resp.status if resp else 0
                    log_source(name, f"[Stage 2 Playwright] HTTP {st} {url}")
                    if resp and resp.status >= 400:
                        SOURCE_NOTES[name] = f"HTTP {resp.status}"
                        continue
                    html = page.content()
                    found = extract_links_from_html(
                        html,
                        url,
                        name,
                        item["country"],
                        item["href_must_contain"],
                        item["force_europe"],
                    )
                    log_source(name, f"[Stage 2 Playwright] Extracted {len(found)} candidate links")
                    if found:
                        for it in found:
                            it["_task_name"] = name
                        pw_results.extend(found)
                        SOURCE_NOTES[name] = "Playwright OK"
                        for s_key in source_stats:
                            if s_key == name or s_key.split(" (")[0].strip() == name:
                                source_stats[s_key]["raw"] += len(found)
                                for it in found:
                                    it["_task_name"] = s_key
                                break
                    elif name not in SOURCE_NOTES:
                        SOURCE_NOTES[name] = "0 links (JS/empty)"
                except Exception as exc:
                    SOURCE_NOTES[name] = f"PW:{type(exc).__name__}"
                    log_source(name, f"[Stage 2 Playwright] ERROR {type(exc).__name__}: {str(exc)[:120]}")
                finally:
                    page.close()
            browser.close()
    except Exception as exc:
        logger.warning("Playwright fallback failed: %s", exc)
    logger.info("Playwright fallback recovered %d raw items", len(pw_results))
    return pw_results


# ---------------------------------------------------------------------------
# Dedicated Source Fetchers
# ---------------------------------------------------------------------------
def fetch_earthworks() -> list[dict[str, Any]]:
    urls = ["https://www.earthworks-jobs.com/"]
    return fetch_html_portal(
        "EarthWorks-Jobs",
        urls,
        country="",
        href_must_contain=("/ocean/", "/marine/", "/climat/", "/enviro/", "/geoscience/", ".html"),
        force_europe=False,
    )


def fetch_euraxess() -> list[dict[str, Any]]:
    """Fetch EURAXESS & MSCA jobs via numeric /jobs/<id> links + Chrome TLS."""
    queries = [
        "oceanography",
        "marine+biology",
        "carbon+cycle",
        "ocean+modeling",
        "biogeochemistry",
        "microplastics",
        "marine+bioinformatics",
        "msca+marine",
        "msca+ocean",
        "zooplankton",
    ]
    results: list[dict[str, Any]] = []
    seen_urls: set[str] = set()

    for q in queries:
        url = f"https://euraxess.ec.europa.eu/jobs/search?keywords={q}"
        html, status = fetch_url_text(url, source_name="EURAXESS & MSCA")
        if not html:
            continue
        soup = BeautifulSoup(html, "lxml")
        q_clean = q.replace("+", " ")
        found_on_page = 0

        for a in soup.select("a[href]"):
            href = (a.get("href") or "").strip()
            if not re.search(r"/jobs/\d+", href):
                continue
            full_url = urljoin("https://euraxess.ec.europa.eu", href).split("?")[0]
            if full_url in seen_urls:
                continue

            title = clean_text(a.get_text(" ", strip=True))
            card = a.find_parent(["article", "li", "div"])
            if len(title) < 10 and card:
                h = card.select_one("h2, h3, h4, .ecl-content-block__title")
                if h:
                    title = clean_text(h.get_text(" ", strip=True))
            if len(title) < 10 or title.lower() in ("view offer", "read more", "see more", "apply"):
                continue

            seen_urls.add(full_url)
            card_text = clean_text(card.get_text(" ", strip=True)) if card else title
            # Extract organization if EURAXESS shows it, otherwise fallback
            org = "EURAXESS Institution"
            if card:
                org_el = card.select_one(".ecl-content-block__secondary-meta-label, .field--name-field-organisation, .organisation")
                if org_el:
                    org = clean_text(org_el.get_text(" ", strip=True)) or org

            results.append(
                {
                    "title": title,
                    "organization": org,
                    "location": card_text[:250],
                    "description": f"{card_text} (Matched EURAXESS query: {q_clean})",
                    "url": full_url,
                    "published_at": "",
                    "source": "EURAXESS",
                    "_force_europe": True,
                }
            )
            found_on_page += 1
        log_source("EURAXESS & MSCA", f"Query '{q_clean}': extracted {found_on_page} numeric /jobs/<id> listings")

    return results


def fetch_wiseoceans() -> list[dict[str, Any]]:
    url = "https://www.wiseoceans.com/jobs/"
    results: list[dict[str, Any]] = []
    with make_client() as client:
        try:
            resp = client.get(url)
            resp.raise_for_status()
            soup = BeautifulSoup(resp.text, "lxml")
            for item in soup.select("article, .job_listing, li.job_listing"):
                link_el = item.select_one("a[href]")
                if not link_el:
                    continue
                title_el = item.select_one("h2, h3, .position")
                title = clean_text(title_el.get_text(" ", strip=True) if title_el else link_el.get_text(" ", strip=True))
                loc_el = item.select_one(".location")
                org_el = item.select_one(".company, .organization")
                results.append(
                    {
                        "title": title,
                        "organization": clean_text(org_el.get_text(" ", strip=True)) if org_el else "WiseOceans",
                        "location": clean_text(loc_el.get_text(" ", strip=True)) if loc_el else "",
                        "description": clean_text(item.get_text(" ", strip=True)),
                        "url": urljoin(url, link_el.get("href", "")),
                        "published_at": "",
                        "source": "WiseOceans",
                    }
                )
        except Exception as exc:
            logger.warning("[WiseOceans] Error: %s", exc)
    return results


def fetch_arbeitnow() -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    with make_client() as client:
        for page in (1, 2, 3):
            try:
                resp = client.get(f"https://www.arbeitnow.com/api/job-board-api?page={page}")
                resp.raise_for_status()
                for item in resp.json().get("data", []):
                    ts = item.get("created_at")
                    pub = (
                        datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%d")
                        if isinstance(ts, (int, float))
                        else ""
                    )
                    results.append(
                        {
                            "title": item.get("title", ""),
                            "organization": item.get("company_name", ""),
                            "location": item.get("location", "Europe"),
                            "description": item.get("description", ""),
                            "url": item.get("url", ""),
                            "published_at": pub,
                            "source": "Arbeitnow",
                            "_force_europe": True,
                        }
                    )
            except Exception as exc:
                logger.warning("[Arbeitnow] Error (page %s): %s", page, exc)
    return results


def fetch_remotive() -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    with make_client() as client:
        for term in ("ocean", "marine", "climate", "environmental", "geospatial"):
            try:
                resp = client.get("https://remotive.com/api/remote-jobs", params={"search": term})
                if resp.status_code != 200:
                    continue
                for item in resp.json().get("jobs", []):
                    results.append(
                        {
                            "title": item.get("title", ""),
                            "organization": item.get("company_name", ""),
                            "location": item.get("candidate_required_location", "Europe"),
                            "description": item.get("description", ""),
                            "url": item.get("url", ""),
                            "published_at": item.get("publication_date", ""),
                            "source": "Remotive",
                        }
                    )
            except Exception as exc:
                logger.warning("[Remotive] Error (%s): %s", term, exc)
    return results


def fetch_adzuna() -> list[dict[str, Any]]:
    app_id = os.getenv("ADZUNA_APP_ID", "").strip()
    app_key = os.getenv("ADZUNA_APP_KEY", "").strip()
    if not app_id or not app_key:
        return []

    countries = ["gb", "de", "fr", "it", "es", "nl", "be", "at", "ch", "pl"]
    queries = ["oceanography", "marine biology", "carbon cycle", "ocean modeling"]
    results: list[dict[str, Any]] = []

    with make_client() as client:
        for cc in countries:
            for q in queries:
                try:
                    resp = client.get(
                        f"https://api.adzuna.com/v1/api/jobs/{cc}/search/1",
                        params={
                            "app_id": app_id,
                            "app_key": app_key,
                            "what": q,
                            "results_per_page": 20,
                            "content-type": "application/json",
                        },
                    )
                    if resp.status_code != 200:
                        continue
                    for item in resp.json().get("results", []):
                        results.append(
                            {
                                "title": item.get("title", ""),
                                "organization": (item.get("company") or {}).get("display_name", ""),
                                "location": (item.get("location") or {}).get("display_name", cc.upper()),
                                "description": item.get("description", ""),
                                "url": item.get("redirect_url", ""),
                                "published_at": item.get("created", ""),
                                "source": "Adzuna",
                                "_force_europe": True,
                            }
                        )
                except Exception as exc:
                    logger.warning("[Adzuna] Error (%s/%s): %s", cc, q, exc)
    return results


def load_previous_first_seen() -> dict[str, str]:
    if not OUTPUT_PATH.exists():
        return {}
    try:
        prev = json.loads(OUTPUT_PATH.read_text(encoding="utf-8"))
        return {
            j["id"]: j.get("first_seen_at") or prev.get("updated_at", "")
            for j in prev.get("jobs", [])
            if j.get("id")
        }
    except Exception:
        return {}


# ---------------------------------------------------------------------------
# Main orchestrator
# ---------------------------------------------------------------------------
def run_all_sources() -> dict[str, Any]:
    SOURCE_NOTES.clear()
    SOURCE_LOGS.clear()
    PLAYWRIGHT_QUEUE.clear()
    tasks = {
        # --- Verified Working European University & Science Portals ---
        "EURAXESS & MSCA": fetch_euraxess,
        "EuroScienceJobs": lambda: fetch_html_portal(
            "EuroScienceJobs",
            [
                "https://www.eurosciencejobs.com/jobs/environmental",
                "https://www.eurosciencejobs.com/jobs/earth_science",
                "https://www.eurosciencejobs.com/jobs/biology",
                "https://www.eurosciencejobs.com/jobs/bioinformatics",
                "https://www.eurosciencejobs.com/jobs/chemistry",
                "https://www.eurosciencejobs.com/jobs/physics",
            ],
            country="Europe",
            href_must_contain=("/job_display/",),
        ),
        "Nature Careers": lambda: fetch_rss_source(
            "Nature Careers",
            [
                "https://www.nature.com/naturecareers/jobsrss/?Keywords=oceanography",
                "https://www.nature.com/naturecareers/jobsrss/?Keywords=marine+biology",
                "https://www.nature.com/naturecareers/jobsrss/?Keywords=carbon+cycle",
                "https://www.nature.com/naturecareers/jobsrss/?Keywords=climate+modeling",
                "https://www.nature.com/naturecareers/jobsrss/?Keywords=microplastics",
                "https://www.nature.com/naturecareers/jobsrss/?Keywords=biogeochemistry",
                "https://www.nature.com/naturecareers/jobsrss/?Keywords=bioinformatics",
            ],
        ),
        "Science Careers": lambda: fetch_rss_source(
            "Science Careers",
            [
                "https://jobs.sciencecareers.org/jobsrss/?Keywords=oceanography",
                "https://jobs.sciencecareers.org/jobsrss/?Keywords=marine+biology",
                "https://jobs.sciencecareers.org/jobsrss/?Keywords=carbon+cycle",
                "https://jobs.sciencecareers.org/jobsrss/?Keywords=bioinformatics",
                "https://jobs.sciencecareers.org/jobsrss/?Keywords=climate",
            ],
        ),
        "AcademicTransfer (NL)": lambda: fetch_html_portal(
            "AcademicTransfer",
            [
                "https://www.academictransfer.com/en/jobs/?q=oceanography",
                "https://www.academictransfer.com/en/jobs/?q=marine",
                "https://www.academictransfer.com/en/jobs/?q=climate",
                "https://www.academictransfer.com/en/jobs/?q=carbon",
                "https://www.academictransfer.com/en/jobs/?q=microplastics",
            ],
            country="Netherlands",
            href_must_contain=("/en/jobs/",),
        ),
        "EMBO": lambda: fetch_html_portal(
            "EMBO",
            ["https://www.embo.org/jobs/"],
            country="Europe",
            href_must_contain=("/jobs/", "job"),
        ),
        "FEMS": lambda: fetch_html_portal(
            "FEMS",
            ["https://fems-microbiology.org/opportunities/"],
            country="Europe",
            href_must_contain=("opportunit", "job", "phd", "fellow"),
        ),
        "ASLO": lambda: fetch_html_portal(
            "ASLO",
            ["https://www.aslo.org/opportunities-in-aslo/"],
            country="",
            href_must_contain=("job", "opportunit"),
            force_europe=False,
        ),
        "EGU": lambda: fetch_html_portal(
            "EGU",
            ["https://www.egu.eu/jobs/"],
            country="Europe",
            href_must_contain=("/jobs/",),
            force_europe=False,
        ),
        "Bioinformatics.org": lambda: fetch_html_portal(
            "Bioinformatics.org",
            ["https://www.bioinformatics.org/jobs/"],
            country="",
            href_must_contain=("job", "view"),
            force_europe=False,
        ),
        "Eurobrussels": lambda: fetch_html_portal(
            "Eurobrussels",
            ["https://www.eurobrussels.com/jobs/environment_and_energy"],
            country="Belgium",
            href_must_contain=("/job_display/",),
        ),
        "Environmentjob.co.uk": lambda: fetch_html_portal(
            "Environmentjob",
            ["https://www.environmentjob.co.uk/jobs?q=marine"],
            country="United Kingdom",
            href_must_contain=("/jobs/",),
        ),
        "GreenJobs (UK/EU)": lambda: fetch_html_portal(
            "GreenJobs",
            ["https://www.greenjobs.co.uk/browse-jobs/marine-jobs/"],
            country="United Kingdom",
            href_must_contain=("/job/",),
        ),
        "SEVENSEAS Media": lambda: fetch_html_portal(
            "SEVENSEAS Media",
            ["https://sevenseasmedia.org/ocean-jobs/"],
            country="",
            href_must_contain=("job", "opportunit"),
            force_europe=False,
        ),
        "EarthWorks-Jobs": fetch_earthworks,
        "ConservationCareers": lambda: fetch_html_portal(
            "ConservationCareers",
            ["https://www.conservation-careers.com/conservation-jobs/"],
            country="",
            href_must_contain=("/job/",),
            force_europe=False,
        ),
        # --- Verified Working Belgium ---
        "VLIZ (Belgium)": lambda: fetch_html_portal(
            "VLIZ",
            ["https://www.vliz.be/en/vacancies"],
            country="Belgium",
            href_must_contain=("vacanc", "job"),
        ),
        "UGent (Belgium)": lambda: fetch_html_portal(
            "UGent",
            ["https://jobs.ugent.be/"],
            country="Belgium",
            href_must_contain=("vacanc", "job"),
        ),
        "VUB (Belgium)": lambda: fetch_html_portal(
            "VUB",
            ["https://jobs.vub.be/"],
            country="Belgium",
            href_must_contain=("/job/", "vacanc"),
        ),
        "VIB (Belgium)": lambda: fetch_html_portal(
            "VIB",
            ["https://jobs.vib.be/"],
            country="Belgium",
            href_must_contain=("/job/", "vacanc"),
        ),
        "KU Leuven (Belgium)": lambda: fetch_html_portal(
            "KU Leuven",
            ["https://www.kuleuven.be/personeel/jobsite/jobs?q=marine+OR+environment+OR+bioinformatics"],
            country="Belgium",
            href_must_contain=("/jobsite/jobs/",),
        ),
        "VITO (Belgium)": lambda: fetch_html_portal(
            "VITO",
            ["https://vito.be/en/jobs"],
            country="Belgium",
            href_must_contain=("/jobs/", "vacanc"),
        ),
        "Jan De Nul (BE)": lambda: fetch_html_portal(
            "Jan De Nul",
            ["https://jobs.jandenul.com/"],
            country="Belgium",
            href_must_contain=("vacanc", "job"),
        ),
        # --- Verified Working France, Spain & Italy ---
        "Institut Pasteur (FR)": lambda: fetch_html_portal(
            "Institut Pasteur",
            ["https://research.pasteur.fr/en/jobs/"],
            country="France",
            href_must_contain=("/job/",),
        ),
        "ICM-CSIC (Spain)": lambda: fetch_html_portal(
            "ICM-CSIC",
            ["https://www.icm.csic.es/en/calls"],
            country="Spain",
            href_must_contain=("job", "offer", "position", "call"),
        ),
        "CRG Barcelona (ES)": lambda: fetch_html_portal(
            "CRG Barcelona",
            ["https://www.crg.eu/en/content/careers/job-opportunities"],
            country="Spain",
            href_must_contain=("job", "position", "recruitment"),
        ),
        "AZTI (Spain)": lambda: fetch_html_portal(
            "AZTI",
            ["https://www.azti.es/en/work-with-us/"],
            country="Spain",
            href_must_contain=("job", "offer", "position", "empleo"),
        ),
        "ULPGC / ECOAQUA (ES)": lambda: fetch_html_portal(
            "ULPGC ECOAQUA",
            ["https://ecoaqua.ulpgc.es/en/job-offers"],
            country="Spain",
            href_must_contain=("job", "offer", "call", "phd"),
        ),
        "IIM-CSIC Vigo (ES)": lambda: fetch_html_portal(
            "IIM-CSIC",
            ["https://www.iim.csic.es/en/employment"],
            country="Spain",
            href_must_contain=("employ", "job", "call", "offer"),
        ),
        "IQUA Robotics (ES)": lambda: fetch_html_portal(
            "IQUA Robotics",
            ["https://iquarobotics.com/work-with-us/"],
            country="Spain",
            href_must_contain=("job", "career", "position"),
        ),
        "CMCC (Italy)": lambda: fetch_html_portal(
            "CMCC",
            ["https://www.cmcc.it/careers"],
            country="Italy",
            href_must_contain=("/jobs/", "/careers/", "position", "fellow", "research"),
        ),
        "OGS (Italy)": lambda: fetch_html_portal(
            "OGS",
            ["https://www.ogs.it/en/concorsi", "https://www.ogs.it/it/concorsi"],
            country="Italy",
            href_must_contain=("concors", "bando", "call", "job"),
        ),
        "ISPRA (Italy)": lambda: fetch_html_portal(
            "ISPRA",
            ["https://www.isprambiente.gov.it/it/amministrazione-trasparente/bandi-di-concorso"],
            country="Italy",
            href_must_contain=("bando", "concorso", "avviso"),
        ),
        "EFSA (EU Microplastics)": lambda: fetch_html_portal(
            "EFSA",
            ["https://careers.efsa.europa.eu/jobs"],
            country="Italy",
            href_must_contain=("/jobs/", "vacanc"),
        ),
        # --- Verified Working Germany, Netherlands, Nordics, UK & Ireland ---
        "AWI (Germany)": lambda: fetch_html_portal(
            "AWI",
            ["https://www.awi.de/en/work-study/jobs.html"],
            country="Germany",
            href_must_contain=("job", "career", "stellenausschreibung", "detail"),
        ),
        "Hereon (Germany)": lambda: fetch_html_portal(
            "Hereon",
            ["https://www.hereon.de/career/vacancies/index.php.en"],
            country="Germany",
            href_must_contain=("vacanc", "job", "career", "detail"),
        ),
        "EUMETSAT": lambda: fetch_html_portal(
            "EUMETSAT",
            ["https://www.eumetsat.int/careers"],
            country="Germany",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "Wageningen WUR (NL)": lambda: fetch_html_portal(
            "Wageningen Marine Research",
            ["https://www.wur.nl/en/jobs.htm?q=marine"],
            country="Netherlands",
            href_must_contain=("/vacancy/",),
        ),
        "Deltares (Netherlands)": lambda: fetch_html_portal(
            "Deltares",
            ["https://www.deltares.nl/en/working-at-deltares"],
            country="Netherlands",
            href_must_contain=("vacanc", "job"),
        ),
        "The Ocean Cleanup": lambda: fetch_html_portal(
            "The Ocean Cleanup",
            ["https://theoceancleanup.com/careers/"],
            country="Netherlands",
            href_must_contain=("job", "career", "position", "greenhouse"),
        ),
        "Haskoning (NL)": lambda: fetch_html_portal(
            "Haskoning",
            ["https://www.haskoning.com/en/careers/environmental-consultants"],
            country="Netherlands",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "NTNU (Norway)": lambda: fetch_html_portal(
            "NTNU",
            ["https://www.ntnu.edu/vacancies"],
            country="Norway",
            href_must_contain=("jobbnorge", "vacan", "job"),
        ),
        "IMR / HI (Norway)": lambda: fetch_html_portal(
            "IMR Norway",
            ["https://www.hi.no/en/hi/about-us/vacancies"],
            country="Norway",
            href_must_contain=("vacanc", "job", "jobbnorge"),
        ),
        "UiT Tromsø (NO)": lambda: fetch_html_portal(
            "UiT Tromsø",
            ["https://en.uit.no/om/ledigestillinger"],
            country="Norway",
            href_must_contain=("jobbnorge", "stilling", "job"),
        ),
        "Nortek (Norway)": lambda: fetch_html_portal(
            "Nortek",
            ["https://www.nortekgroup.com/company/careers"],
            country="Norway",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "SciLifeLab (SE)": lambda: fetch_html_portal(
            "SciLifeLab",
            ["https://www.scilifelab.se/careers/"],
            country="Sweden",
            href_must_contain=("job", "career", "position", "vacanc"),
        ),
        "Stockholm Univ. (SE)": lambda: fetch_html_portal(
            "Stockholm University",
            ["https://www.su.se/english/about-the-university/work-at-su/available-jobs"],
            country="Sweden",
            href_must_contain=("job", "varbi", "vacanc"),
        ),
        "Univ. Gothenburg Ocean (SE)": lambda: fetch_html_portal(
            "University of Gothenburg",
            ["https://www.gu.se/en/ocean/vacancies"],
            country="Sweden",
            href_must_contain=("vacanc", "job", "varbi"),
        ),
        "DTU Aqua (Denmark)": lambda: fetch_html_portal(
            "DTU Aqua",
            ["https://www.aqua.dtu.dk/english/about/vacant-positions"],
            country="Denmark",
            href_must_contain=("job", "vacan", "position", "career"),
        ),
        "Aarhus University (DK)": lambda: fetch_html_portal(
            "Aarhus University",
            ["https://international.au.dk/about/profile/vacant-positions"],
            country="Denmark",
            href_must_contain=("vacan", "job", "position"),
        ),
        "Univ. of Copenhagen (DK)": lambda: fetch_html_portal(
            "Univ. of Copenhagen",
            ["https://employment.ku.dk/all-vacancies/"],
            country="Denmark",
            href_must_contain=("vacan", "job", "show-vacancy"),
        ),
        "EEA (EU Agency)": lambda: fetch_html_portal(
            "EEA",
            ["https://www.eea.europa.eu/en/about/careers"],
            country="Denmark",
            href_must_contain=("job", "vacanc", "career"),
        ),
        "DHI": lambda: fetch_html_portal(
            "DHI",
            ["https://www.dhigroup.com/careers"],
            country="Denmark",
            href_must_contain=("job", "career", "position"),
            force_europe=False,
        ),
        "Univ. of Helsinki (FI)": lambda: fetch_html_portal(
            "University of Helsinki",
            ["https://jobs.helsinki.fi/search/?q=marine+OR+ocean+OR+ecology"],
            country="Finland",
            href_must_contain=("/job/",),
        ),
        "Univ. of Turku (FI)": lambda: fetch_html_portal(
            "Univ. of Turku",
            ["https://www.utu.fi/en/university/come-work-with-us/open-vacancies"],
            country="Finland",
            href_must_contain=("vacanc", "job", "rekry"),
        ),
        "BAS (UK)": lambda: fetch_html_portal(
            "BAS",
            ["https://www.bas.ac.uk/jobs/vacancies/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "JNCC (UK)": lambda: fetch_html_portal(
            "JNCC",
            ["https://jncc.gov.uk/about-jncc/careers/"],
            country="United Kingdom",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "NOC (UK)": lambda: fetch_html_portal(
            "NOC",
            ["https://noc.ac.uk/careers"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job", "career"),
        ),
        "Cefas (UK)": lambda: fetch_html_portal(
            "Cefas",
            ["https://www.cefas.co.uk/about-us/careers/"],
            country="United Kingdom",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "Wellcome Sanger (UK)": lambda: fetch_html_portal(
            "Wellcome Sanger",
            ["https://www.sanger.ac.uk/about/careers/"],
            country="United Kingdom",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "Univ. of Southampton (UK)": lambda: fetch_html_portal(
            "Univ. of Southampton",
            ["https://jobs.soton.ac.uk/vacancies.aspx"],
            country="United Kingdom",
            href_must_contain=("vacancy", "job"),
        ),
        "Univ. of East Anglia (UK)": lambda: fetch_html_portal(
            "Univ. of East Anglia",
            ["https://vacancies.uea.ac.uk/vacancies/vacancy-search-results.aspx"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "Gardline (UK)": lambda: fetch_html_portal(
            "Gardline",
            ["https://gardline.com/careers"],
            country="United Kingdom",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "Ocean Infinity": lambda: fetch_html_portal(
            "Ocean Infinity",
            ["https://oceaninfinity.com/careers/"],
            country="United Kingdom",
            href_must_contain=("job", "career", "lever", "greenhouse"),
            force_europe=False,
        ),
        "Sonardyne (UK)": lambda: fetch_html_portal(
            "Sonardyne",
            ["https://www.sonardyne.com/about-us/join-sonardyne/"],
            country="United Kingdom",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "Univ. of Galway (IE)": lambda: fetch_html_portal(
            "University of Galway",
            ["https://www.universityofgalway.ie/about-us/jobs/"],
            country="Ireland",
            href_must_contain=("job", "vacanc", "research"),
        ),
        "UCC Cork (Ireland)": lambda: fetch_html_portal(
            "Univ. College Cork",
            ["https://www.ucc.ie/en/hr/vacancies/"],
            country="Ireland",
            href_must_contain=("vacanc", "job"),
        ),
        "UCD Dublin (Ireland)": lambda: fetch_html_portal(
            "Univ. College Dublin",
            ["https://www.ucd.ie/workatucd/jobs/"],
            country="Ireland",
            href_must_contain=("job", "vacanc"),
        ),
        # --- EU Agencies, NGOs & Public APIs ---
        "ESA (Earth Observation)": lambda: fetch_html_portal(
            "ESA",
            ["https://jobs.esa.int/search/?q=ocean"],
            country="Europe",
            href_must_contain=("/job/",),
        ),
        "ECMWF": lambda: fetch_html_portal(
            "ECMWF",
            ["https://jobs.ecmwf.int/"],
            country="Europe",
            href_must_contain=("/job/", "vacanc"),
        ),
        "ELIXIR Europe": lambda: fetch_html_portal(
            "ELIXIR",
            ["https://elixir-europe.org/about-us/vacancies"],
            country="Europe",
            href_must_contain=("vacanc", "job"),
        ),
        "Oceana Europe": lambda: fetch_html_portal(
            "Oceana Europe",
            ["https://europe.oceana.org/employment-opportunities/"],
            country="Europe",
            href_must_contain=("career", "job", "position", "employ"),
        ),
        "Fugro": lambda: fetch_html_portal(
            "Fugro",
            ["https://www.fugro.com/careers"],
            country="Europe",
            href_must_contain=("vacanc", "job", "career"),
            force_europe=False,
        ),
        # --- Microplastics / FTIR Labs & Environmental Consultancy ---
        "Eurofins (UK/EU)": lambda: fetch_html_portal(
            "Eurofins",
            ["https://careers.eurofins.com/uk/"],
            country="United Kingdom",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "Bureau Veritas": lambda: fetch_html_portal(
            "Bureau Veritas",
            ["https://careers.bureauveritas.com/"],
            country="Europe",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        "Intertek": lambda: fetch_html_portal(
            "Intertek",
            ["https://www.intertek.com/careers/"],
            country="Europe",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        "ALS Global": lambda: fetch_html_portal(
            "ALS Global",
            ["https://www.alsglobal.com/en/careers"],
            country="Europe",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        "ERM": lambda: fetch_html_portal(
            "ERM",
            ["https://www.erm.com/careers/"],
            country="United Kingdom",
            href_must_contain=("job", "career", "workday"),
            force_europe=False,
        ),
        "Mott MacDonald": lambda: fetch_html_portal(
            "Mott MacDonald",
            ["https://www.mottmac.com/careers"],
            country="United Kingdom",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        "RSK Group": lambda: fetch_html_portal(
            "RSK Group",
            ["https://rskgroup.com/careers/"],
            country="United Kingdom",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "Boskalis (NL)": lambda: fetch_html_portal(
            "Boskalis",
            ["https://careers.boskalis.com/vacancies"],
            country="Netherlands",
            href_must_contain=("vacanc", "job"),
        ),
        "Subsea7": lambda: fetch_html_portal(
            "Subsea7",
            ["https://careers.subsea7.com/"],
            country="Europe",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        # --- Bioinformatics, Genomics & Sequencing ---
        "EMBL-EBI (UK)": lambda: fetch_html_portal(
            "EMBL-EBI",
            ["https://www.ebi.ac.uk/careers/"],
            country="United Kingdom",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "Oxford Nanopore (UK)": lambda: fetch_html_portal(
            "Oxford Nanopore",
            ["https://nanoporetech.com/about/careers"],
            country="United Kingdom",
            href_must_contain=("job", "career", "greenhouse"),
        ),
        "Bioinformatics BCN (ES)": lambda: fetch_html_portal(
            "Bioinformatics Barcelona",
            ["https://bioinformaticsbarcelona.eu/jobs/"],
            country="Spain",
            href_must_contain=("/job/",),
        ),
        # --- Additional European Marine Universities & Aquatic Research ---
        "Univ. of Plymouth (UK)": lambda: fetch_html_portal(
            "Univ. of Plymouth",
            ["https://www.plymouth.ac.uk/about-us/jobs"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Bangor University (UK)": lambda: fetch_html_portal(
            "Bangor University",
            ["https://jobs.bangor.ac.uk/"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Univ. of Aberdeen (UK)": lambda: fetch_html_portal(
            "Univ. of Aberdeen",
            ["https://www.abdnjobs.co.uk/"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Univ. of St Andrews (UK)": lambda: fetch_html_portal(
            "Univ. of St Andrews",
            ["https://www.vacancies.st-andrews.ac.uk/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Bristol (UK)": lambda: fetch_html_portal(
            "Univ. of Bristol",
            ["https://www.bristol.ac.uk/jobs/"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Aalto University (FI)": lambda: fetch_html_portal(
            "Aalto University",
            ["https://www.aalto.fi/en/open-positions"],
            country="Finland",
            href_must_contain=("position", "job", "workday"),
        ),
        "Archipelagos (Greece)": lambda: fetch_html_portal(
            "Archipelagos Institute",
            ["https://archipelago.gr/get-involved/placements-and-internships/"],
            country="Greece",
            href_must_contain=("intern", "placement", "research", "apply"),
        ),
        "ETH Zurich (CH)": lambda: fetch_html_portal(
            "ETH Zurich",
            ["https://jobs.ethz.ch/"],
            country="Switzerland",
            href_must_contain=("/job/", "view"),
        ),
        "Eawag Aquatic (CH)": lambda: fetch_html_portal(
            "Eawag",
            ["https://apply.refline.ch/673277/search.html"],
            country="Switzerland",
            href_must_contain=("refline", "pub", "job"),
        ),
        "TU Delft (NL)": lambda: fetch_html_portal(
            "TU Delft",
            ["https://www.tudelft.nl/en/about-tu-delft/working-at-tu-delft/search-jobs"],
            country="Netherlands",
            href_must_contain=("vacanc", "job"),
        ),
        "Utrecht University (NL)": lambda: fetch_html_portal(
            "Utrecht University",
            ["https://www.uu.nl/en/organisation/working-at-utrecht-university/jobs"],
            country="Netherlands",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Groningen (NL)": lambda: fetch_html_portal(
            "Univ. of Groningen",
            ["https://www.rug.nl/about-ug/work-with-us/job-opportunities/"],
            country="Netherlands",
            href_must_contain=("job", "vacanc"),
        ),
        "Leiden University (NL)": lambda: fetch_html_portal(
            "Leiden University",
            ["https://www.universiteitleiden.nl/en/vacancies"],
            country="Netherlands",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Hamburg (DE)": lambda: fetch_html_portal(
            "Univ. of Hamburg",
            ["https://www.uni-hamburg.de/en/stellenangebote.html"],
            country="Germany",
            href_must_contain=("stelle", "job", "vacanc"),
        ),
        "Univ. of Oldenburg (DE)": lambda: fetch_html_portal(
            "Univ. of Oldenburg",
            ["https://uol.de/en/jobs"],
            country="Germany",
            href_must_contain=("stelle", "job", "vacanc"),
        ),
        "Univ. of Bologna (IT)": lambda: fetch_html_portal(
            "Univ. of Bologna",
            ["https://bandi.unibo.it/"],
            country="Italy",
            href_must_contain=("bando", "assegni", "ricerca", "call"),
        ),
        # --- Top Switzerland, Austria, Germany, UK, Italy & Portugal Universities ---
        "Univ. of Basel (CH)": lambda: fetch_html_portal(
            "Univ. of Basel",
            ["https://jobs.unibas.ch/"],
            country="Switzerland",
            href_must_contain=("job", "offene-stellen", "view"),
        ),
        "PSI Switzerland": lambda: fetch_html_portal(
            "PSI Switzerland",
            ["https://www.psi.ch/en/pa/job-opportunities"],
            country="Switzerland",
            href_must_contain=("job", "position", "vacanc"),
        ),
        "WSL Environmental (CH)": lambda: fetch_html_portal(
            "WSL Switzerland",
            ["https://apply.refline.ch/273855/search.html"],
            country="Switzerland",
            href_must_contain=("refline", "pub", "job"),
        ),
        "Univ. of Vienna (AT)": lambda: fetch_html_portal(
            "Univ. of Vienna",
            ["https://jobs.univie.ac.at/"],
            country="Austria",
            href_must_contain=("/job/", "stelle"),
        ),
        "TU Munich (DE)": lambda: fetch_html_portal(
            "TU Munich",
            ["https://portal.mytum.de/jobs/wissenschaftler"],
            country="Germany",
            href_must_contain=("job", "wissenschaftler", "stelle"),
        ),
        "Univ. of Göttingen (DE)": lambda: fetch_html_portal(
            "Univ. of Göttingen",
            ["https://www.uni-goettingen.de/en/305402.html"],
            country="Germany",
            href_must_contain=("stelle", "job", "obid"),
        ),
        "Univ. of Freiburg (DE)": lambda: fetch_html_portal(
            "Univ. of Freiburg",
            ["https://uni-freiburg.de/stellenangebote/"],
            country="Germany",
            href_must_contain=("stelle", "job"),
        ),
        "GFZ Potsdam (DE)": lambda: fetch_html_portal(
            "GFZ Potsdam",
            ["https://www.gfz-potsdam.de/en/career/job-offers"],
            country="Germany",
            href_must_contain=("job", "offer", "stelle"),
        ),
        "Univ. of Cambridge (UK)": lambda: fetch_html_portal(
            "Univ. of Cambridge",
            ["https://www.jobs.cam.ac.uk/job/?category=7"],
            country="United Kingdom",
            href_must_contain=("/job/",),
        ),
        "Imperial College (UK)": lambda: fetch_html_portal(
            "Imperial College",
            ["https://www.imperial.ac.uk/jobs/"],
            country="United Kingdom",
            href_must_contain=("/jobs/", "vacanc"),
        ),
        "Univ. of York (UK)": lambda: fetch_html_portal(
            "Univ. of York",
            ["https://jobs.york.ac.uk/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Leeds (UK)": lambda: fetch_html_portal(
            "Univ. of Leeds",
            ["https://jobs.leeds.ac.uk/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Manchester (UK)": lambda: fetch_html_portal(
            "Univ. of Manchester",
            ["https://www.jobs.manchester.ac.uk/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        # --- Live-Verified 200 OK EU Research Networks, PhD Portals & Universities (25) ---
        "AcademicJobsOnline": lambda: fetch_html_portal(
            "AcademicJobsOnline",
            ["https://academicjobsonline.org/ajo/jobs"],
            country="Europe",
            href_must_contain=("/ajo/jobs/",),
            force_europe=False,
        ),
        "TimesHigherEd EU": lambda: fetch_html_portal(
            "THEunijobs",
            ["https://www.timeshighereducation.com/unijobs/listings/europe/"],
            country="Europe",
            href_must_contain=("/unijobs/listing/",),
        ),
        "UCLouvain (BE)": lambda: fetch_html_portal(
            "UCLouvain",
            ["https://jobs.uclouvain.be/"],
            country="Belgium",
            href_must_contain=("job", "offre", "vacanc"),
        ),
        "UAntwerp (BE)": lambda: fetch_html_portal(
            "UAntwerp",
            ["https://www.uantwerpen.be/en/jobs/vacancies/"],
            country="Belgium",
            href_must_contain=("vacanc", "job"),
        ),
        "UNamur (BE)": lambda: fetch_html_portal(
            "UNamur",
            ["https://jobs.unamur.be/"],
            country="Belgium",
            href_must_contain=("job", "offre", "vacanc"),
        ),
        "INRAE (France)": lambda: fetch_html_portal(
            "INRAE",
            ["https://jobs.inrae.fr/en"],
            country="France",
            href_must_contain=("job", "offre", "concours", "cdd"),
        ),
        "Univ. Montpellier (FR)": lambda: fetch_html_portal(
            "Univ. Montpellier",
            ["https://www.umontpellier.fr/en/universite/travailler-a-lum"],
            country="France",
            href_must_contain=("offre", "emploi", "job", "recrut"),
        ),
        "Max Planck Society (DE)": lambda: fetch_html_portal(
            "Max Planck Society",
            ["https://www.mpg.de/jobboard"],
            country="Germany",
            href_must_contain=("job", "stelle", "mpg.de/"),
        ),
        "Helmholtz Assoc (DE)": lambda: fetch_html_portal(
            "Helmholtz Association",
            ["https://www.helmholtz.de/en/career/job-vacancies/"],
            country="Germany",
            href_must_contain=("job", "vacanc", "stelle"),
        ),
        "Leibniz Assoc (DE)": lambda: fetch_html_portal(
            "Leibniz Association",
            ["https://www.leibniz-gemeinschaft.de/en/careers/jobs"],
            country="Germany",
            href_must_contain=("job", "stelle", "vacanc"),
        ),
        "Univ. of Bonn (DE)": lambda: fetch_html_portal(
            "Univ. of Bonn",
            ["https://www.uni-bonn.de/en/university/working-at-the-university/job-opportunities"],
            country="Germany",
            href_must_contain=("job", "stelle", "vacanc"),
        ),
        "Univ. of Cologne (DE)": lambda: fetch_html_portal(
            "Univ. of Cologne",
            ["https://jobportal.uni-koeln.de/"],
            country="Germany",
            href_must_contain=("job", "stelle", "vacanc"),
        ),
        "Univ. of Innsbruck (AT)": lambda: fetch_html_portal(
            "Univ. of Innsbruck",
            ["https://lfuonline.uibk.ac.at/public/karriereportal.home"],
            country="Austria",
            href_must_contain=("karriere", "stelle", "job"),
        ),
        "ISTA Austria": lambda: fetch_html_portal(
            "ISTA Austria",
            ["https://ista.ac.at/en/jobs/"],
            country="Austria",
            href_must_contain=("job", "position", "vacanc"),
        ),
        "Univ. of Glasgow (UK)": lambda: fetch_html_portal(
            "Univ. of Glasgow",
            ["https://www.gla.ac.uk/explore/jobs/"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Univ. of Newcastle (UK)": lambda: fetch_html_portal(
            "Univ. of Newcastle",
            ["https://jobs.ncl.ac.uk/"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Univ. of Swansea (UK)": lambda: fetch_html_portal(
            "Univ. of Swansea",
            ["https://www.swansea.ac.uk/jobs-at-swansea/"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Univ. of Sheffield (UK)": lambda: fetch_html_portal(
            "Univ. of Sheffield",
            ["https://www.sheffield.ac.uk/jobs"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Nord University (NO)": lambda: fetch_html_portal(
            "Nord University",
            ["https://www.nord.no/en/about/vacancies"],
            country="Norway",
            href_must_contain=("jobbnorge", "vacanc", "job"),
        ),
        "NMBU Norway": lambda: fetch_html_portal(
            "NMBU Norway",
            ["https://www.nmbu.no/en/about/vacancies"],
            country="Norway",
            href_must_contain=("jobbnorge", "vacanc", "job"),
        ),
        "Univ. of Iceland": lambda: fetch_html_portal(
            "Univ. of Iceland",
            ["https://english.hi.is/vacancies"],
            country="Iceland",
            href_must_contain=("vacanc", "job", "starf"),
        ),
        "Univ. of Pisa (IT)": lambda: fetch_html_portal(
            "Univ. of Pisa",
            ["https://bandi.unipi.it/"],
            country="Italy",
            href_must_contain=("bando", "assegni", "ricerca", "concors"),
        ),
        "Univ. of Genoa (IT)": lambda: fetch_html_portal(
            "Univ. of Genoa",
            ["https://concorsi.unige.it/"],
            country="Italy",
            href_must_contain=("concors", "bando", "assegni"),
        ),
        # --- Live-Verified 200 OK Batch 2: 32 EU Marine & Research Universities ---
        "Univ. Nantes (FR)": lambda: fetch_html_portal(
            "Univ. Nantes",
            ["https://www.univ-nantes.fr/universite/recrutement"],
            country="France",
            href_must_contain=("offre", "emploi", "job", "recrut"),
        ),
        "Univ. La Rochelle (FR)": lambda: fetch_html_portal(
            "Univ. La Rochelle",
            ["https://www.univ-larochelle.fr/luniversite/recrutement/"],
            country="France",
            href_must_contain=("offre", "emploi", "job", "recrut"),
        ),
        "Univ. Lille (FR)": lambda: fetch_html_portal(
            "Univ. Lille",
            ["https://www.univ-lille.fr/universite/travailler-a-luniversite"],
            country="France",
            href_must_contain=("offre", "emploi", "job", "recrut"),
        ),
        "Univ. Rennes (FR)": lambda: fetch_html_portal(
            "Univ. Rennes",
            ["https://www.univ-rennes.fr/travailler-luniversite-de-rennes"],
            country="France",
            href_must_contain=("offre", "emploi", "job", "recrut"),
        ),
        "Univ. Toulouse III (FR)": lambda: fetch_html_portal(
            "Univ. Toulouse III",
            ["https://www.univ-tlse3.fr/recrutement"],
            country="France",
            href_must_contain=("offre", "emploi", "job", "recrut"),
        ),
        "Univ. Perpignan (FR)": lambda: fetch_html_portal(
            "Univ. Perpignan",
            ["https://www.univ-perp.fr/recrutement"],
            country="France",
            href_must_contain=("offre", "emploi", "job", "recrut"),
        ),
        "Univ. Florence (IT)": lambda: fetch_html_portal(
            "Univ. Florence",
            ["https://www.unifi.it/it/ateneo/lavora-con-noi"],
            country="Italy",
            href_must_contain=("concors", "bando", "assegni", "lavoro"),
        ),
        "Univ. Messina (IT)": lambda: fetch_html_portal(
            "Univ. Messina",
            ["https://www.unime.it/bandi-e-concorsi"],
            country="Italy",
            href_must_contain=("bando", "concors", "assegni"),
        ),
        "Univ. Basque Country (ES)": lambda: fetch_html_portal(
            "Univ. Basque Country",
            ["https://www.ehu.eus/en/web/enplegua"],
            country="Spain",
            href_must_contain=("enplegu", "empleo", "convocator", "job"),
        ),
        "NOVA Lisbon (PT)": lambda: fetch_html_portal(
            "NOVA Lisbon",
            ["https://www.unl.pt/en/nova/recruitment"],
            country="Portugal",
            href_must_contain=("recruit", "concurso", "bolsa", "job"),
        ),
        "Univ. of Birmingham (UK)": lambda: fetch_html_portal(
            "Univ. of Birmingham",
            ["https://www.birmingham.ac.uk/staff/jobs/index.aspx"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Univ. of Durham (UK)": lambda: fetch_html_portal(
            "Univ. of Durham",
            ["https://www.durham.ac.uk/jobs/"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Univ. of Hull (UK)": lambda: fetch_html_portal(
            "Univ. of Hull",
            ["https://jobs.hull.ac.uk/"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Univ. of Essex (UK)": lambda: fetch_html_portal(
            "Univ. of Essex",
            ["https://www.essex.ac.uk/jobs"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Univ. of Stirling (UK)": lambda: fetch_html_portal(
            "Univ. of Stirling",
            ["https://www.stir.ac.uk/about/work-at-stirling/"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Trinity College Dublin (IE)": lambda: fetch_html_portal(
            "Trinity College Dublin",
            ["https://www.tcd.ie/hr/vacancies/"],
            country="Ireland",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Greifswald (DE)": lambda: fetch_html_portal(
            "Univ. of Greifswald",
            ["https://www.uni-greifswald.de/en/university/information/jobs/"],
            country="Germany",
            href_must_contain=("stelle", "job", "vacanc"),
        ),
        "Radboud Univ (NL)": lambda: fetch_html_portal(
            "Radboud University",
            ["https://www.ru.nl/en/working-at/job-opportunities"],
            country="Netherlands",
            href_must_contain=("vacanc", "job"),
        ),
        "VU Amsterdam (NL)": lambda: fetch_html_portal(
            "VU Amsterdam",
            ["https://workingat.vu.nl/vacancies"],
            country="Netherlands",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Twente (NL)": lambda: fetch_html_portal(
            "Univ. of Twente",
            ["https://www.utwente.nl/en/organization/careers/"],
            country="Netherlands",
            href_must_contain=("vacanc", "job"),
        ),
        "Empa Switzerland (CH)": lambda: fetch_html_portal(
            "Empa Switzerland",
            ["https://apply.refline.ch/673276/search.html"],
            country="Switzerland",
            href_must_contain=("refline", "pub", "job"),
        ),
        "Umeå University (SE)": lambda: fetch_html_portal(
            "Umeå University",
            ["https://www.umu.se/en/work-with-us/open-positions/"],
            country="Sweden",
            href_must_contain=("position", "job", "varbi"),
        ),
        "Åbo Akademi (FI)": lambda: fetch_html_portal(
            "Åbo Akademi",
            ["https://www.abo.fi/en/about-abo-akademi-university/come-work-with-us/"],
            country="Finland",
            href_must_contain=("job", "vacanc", "rekry"),
        ),
        "Univ. of Eastern Finland": lambda: fetch_html_portal(
            "Univ. of Eastern Finland",
            ["https://www.uef.fi/en/open-positions"],
            country="Finland",
            href_must_contain=("position", "job", "rekry"),
        ),
        "Charles Univ Prague (CZ)": lambda: fetch_html_portal(
            "Charles University",
            ["https://cuni.cz/UKEN-109.html"],
            country="Europe",
            href_must_contain=("job", "vacanc", "position", "cuni"),
        ),
        # --- Live-Verified 200 OK Batch 3: 28 EU Universities & Research Centers ---
        "Univ. Pau UPPA (FR)": lambda: fetch_html_portal(
            "Univ. Pau UPPA",
            ["https://organisation.univ-pau.fr/fr/recrutement.html"],
            country="France",
            href_must_contain=("offre", "emploi", "job", "recrut"),
        ),
        "Univ. Corsica (FR)": lambda: fetch_html_portal(
            "Univ. Corsica",
            ["https://www.universita.corsica/fr/universite/recrutement/"],
            country="France",
            href_must_contain=("offre", "emploi", "job", "recrut"),
        ),
        "Univ. Lyon 1 (FR)": lambda: fetch_html_portal(
            "Univ. Lyon 1",
            ["https://www.univ-lyon1.fr/universite/travailler-a-lyon-1"],
            country="France",
            href_must_contain=("offre", "emploi", "job", "recrut"),
        ),
        "CEA France": lambda: fetch_html_portal(
            "CEA France",
            ["https://www.emploi.cea.fr/accueil.aspx"],
            country="France",
            href_must_contain=("offre", "emploi", "job"),
        ),
        "FU Berlin (DE)": lambda: fetch_html_portal(
            "FU Berlin",
            ["https://www.fu-berlin.de/universitaet/beruf-karriere/jobs/"],
            country="Germany",
            href_must_contain=("stelle", "job"),
        ),
        "Natural History Museum (UK)": lambda: fetch_html_portal(
            "Natural History Museum",
            ["https://www.nhm.ac.uk/about-us/careers.html"],
            country="United Kingdom",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "Queen's Univ Belfast (UK)": lambda: fetch_html_portal(
            "Queen's Univ Belfast",
            ["https://www.qub.ac.uk/sites/QUBJobVacancies/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "King's College (UK)": lambda: fetch_html_portal(
            "King's College London",
            ["https://www.kcl.ac.uk/jobs"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Univ. of Sussex (UK)": lambda: fetch_html_portal(
            "Univ. of Sussex",
            ["https://www.sussex.ac.uk/about/jobs"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc"),
        ),
        "Univ. of Lancaster (UK)": lambda: fetch_html_portal(
            "Univ. of Lancaster",
            ["https://hr-jobs.lancs.ac.uk/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Bath (UK)": lambda: fetch_html_portal(
            "Univ. of Bath",
            ["https://www.bath.ac.uk/jobs/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Strathclyde (UK)": lambda: fetch_html_portal(
            "Univ. of Strathclyde",
            ["https://www.strath.ac.uk/workwithus/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Surrey (UK)": lambda: fetch_html_portal(
            "Univ. of Surrey",
            ["https://jobs.surrey.ac.uk/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Jyväskylä (FI)": lambda: fetch_html_portal(
            "Univ. of Jyväskylä",
            ["https://www.jyu.fi/en/about-us/work-with-us"],
            country="Finland",
            href_must_contain=("job", "vacanc", "rekry"),
        ),
        "Roskilde Univ (DK)": lambda: fetch_html_portal(
            "Roskilde University",
            ["https://ruc.dk/en/vacant-positions-roskilde-university"],
            country="Denmark",
            href_must_contain=("vacan", "job", "position"),
        ),
        "Aalborg Univ (DK)": lambda: fetch_html_portal(
            "Aalborg University",
            ["https://www.stillinger.aau.dk/"],
            country="Denmark",
            href_must_contain=("stilling", "job", "vacanc"),
        ),
        "Örebro Univ (SE)": lambda: fetch_html_portal(
            "Örebro University",
            ["https://www.oru.se/english/working-at-orebro-university/jobs-and-vacancies/"],
            country="Sweden",
            href_must_contain=("job", "vacanc", "varbi"),
        ),
        "Univ. Siena (IT)": lambda: fetch_html_portal(
            "Univ. Siena",
            ["https://www.unisi.it/ateneo/concorsi-gare-e-appalti"],
            country="Italy",
            href_must_contain=("concors", "bando", "assegni"),
        ),
        "Univ. Malaga (ES)": lambda: fetch_html_portal(
            "Univ. Malaga",
            ["https://www.uma.es/servicio-de-investigacion/info/128945/contratos-de-personal-investigador/"],
            country="Spain",
            href_must_contain=("contrato", "convocator", "empleo"),
        ),
        "Masaryk Univ (CZ)": lambda: fetch_html_portal(
            "Masaryk University",
            ["https://www.muni.cz/en/about-us/careers/vacancies"],
            country="Europe",
            href_must_contain=("vacanc", "job"),
        ),
        "Eötvös Loránd Univ (HU)": lambda: fetch_html_portal(
            "Eötvös Loránd Univ",
            ["https://www.elte.hu/en/career"],
            country="Europe",
            href_must_contain=("career", "job", "call"),
        ),
        # --- Live-Verified 200 OK Batch 4: CV-Matched Genomics, Climate, Water & Conservation (11) ---
        "Earlham Genomics (UK)": lambda: fetch_html_portal(
            "Earlham Institute",
            ["https://www.earlham.ac.uk/careers"],
            country="United Kingdom",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "Francis Crick (UK)": lambda: fetch_html_portal(
            "Francis Crick Institute",
            ["https://www.crick.ac.uk/careers-study/vacancies"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job", "career"),
        ),
        "Kew Gardens Bio (UK)": lambda: fetch_html_portal(
            "Kew Gardens",
            ["https://careers.kew.org/"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc", "career"),
        ),
        "CIRAD Agroecology (FR)": lambda: fetch_html_portal(
            "CIRAD",
            ["https://recrutement.cirad.fr/"],
            country="France",
            href_must_contain=("offre", "job", "recrut"),
        ),
        "BC3 Climate (ES)": lambda: fetch_html_portal(
            "BC3 Climate Change",
            ["https://www.bc3research.org/en/careers/"],
            country="Spain",
            href_must_contain=("career", "job", "call", "position"),
        ),
        "Champalimaud (PT)": lambda: fetch_html_portal(
            "Champalimaud",
            ["https://fchampalimaud.org/careers"],
            country="Portugal",
            href_must_contain=("career", "job", "position"),
        ),
        "IVL Swedish Env (SE)": lambda: fetch_html_portal(
            "IVL Sweden",
            ["https://www.ivl.se/english/ivl/career.html"],
            country="Sweden",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "Teagasc Ireland (IE)": lambda: fetch_html_portal(
            "Teagasc Ireland",
            ["https://www.teagasc.ie/about/opportunities/current-vacancies/"],
            country="Ireland",
            href_must_contain=("vacanc", "job", "opportunit"),
        ),
        "IUCN Conservation": lambda: fetch_html_portal(
            "IUCN",
            ["https://hrms.iucn.org/iresy/index.cfm?event=vac.showOpenList"],
            country="Switzerland",
            href_must_contain=("vac", "job"),
            force_europe=False,
        ),
        "FAO Fisheries & Ocean": lambda: fetch_html_portal(
            "FAO",
            ["https://jobs.fao.org/careersection/fao_external/jobsearch.ftl"],
            country="Italy",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        "Mercator Ocean Intl (FR)": lambda: fetch_html_portal(
            "Mercator Ocean",
            ["https://www.mercator-ocean.eu/en/careers/"],
            country="France",
            href_must_contain=("career", "job", "offer", "mercator"),
        ),
        "HELCOM Baltic Sea (FI)": lambda: fetch_html_portal(
            "HELCOM",
            ["https://helcom.fi/about-us/vacancies/"],
            country="Finland",
            href_must_contain=("vacanc", "job", "call"),
        ),
        "Blue Ventures Marine (UK)": lambda: fetch_html_portal(
            "Blue Ventures",
            ["https://blueventures.org/about/careers/"],
            country="United Kingdom",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "OceanCare (CH)": lambda: fetch_html_portal(
            "OceanCare",
            ["https://www.oceancare.org/en/about-us/jobs/"],
            country="Switzerland",
            href_must_contain=("job", "career", "vacanc"),
        ),
        # --- Live-Verified 200 OK Batch 5: 18 EU Marine Tech, Biotech, Consultancy & UN ---
        "UNESCO IOC Ocean (FR)": lambda: fetch_html_portal(
            "UNESCO IOC",
            ["https://careers.unesco.org/"],
            country="France",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "Kongsberg Maritime (NO)": lambda: fetch_html_portal(
            "Kongsberg Maritime",
            ["https://www.kongsberg.com/careers/"],
            country="Norway",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "Exail Subsea (FR)": lambda: fetch_html_portal(
            "Exail",
            ["https://www.exail.com/careers"],
            country="France",
            href_must_contain=("job", "career", "offre"),
        ),
        "Valeport Ocean (UK)": lambda: fetch_html_portal(
            "Valeport",
            ["https://www.valeport.co.uk/about-us/careers/"],
            country="United Kingdom",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "Ørsted Offshore (DK)": lambda: fetch_html_portal(
            "Ørsted",
            ["https://orsted.com/en/careers/vacancies-list"],
            country="Denmark",
            href_must_contain=("job", "vacanc", "career"),
        ),
        "Vattenfall Offshore (SE)": lambda: fetch_html_portal(
            "Vattenfall",
            ["https://careers.vattenfall.com/"],
            country="Sweden",
            href_must_contain=("job", "vacanc", "career"),
        ),
        "Equinor (NO)": lambda: fetch_html_portal(
            "Equinor",
            ["https://www.equinor.com/careers"],
            country="Norway",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "SBM Offshore (NL)": lambda: fetch_html_portal(
            "SBM Offshore",
            ["https://careers.sbmoffshore.com/"],
            country="Netherlands",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "Novonesis Biotech (DK)": lambda: fetch_html_portal(
            "Novonesis",
            ["https://www.novonesis.com/en/careers"],
            country="Denmark",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "Xylem Water (EU)": lambda: fetch_html_portal(
            "Xylem",
            ["https://www.xylem.com/en-us/careers/"],
            country="Europe",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        "Agilent Analytical (EU)": lambda: fetch_html_portal(
            "Agilent",
            ["https://careers.agilent.com/"],
            country="Europe",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        "Thermo Fisher Bio (EU)": lambda: fetch_html_portal(
            "Thermo Fisher",
            ["https://jobs.thermofisher.com/"],
            country="Europe",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        "Arup Climate & Water (UK)": lambda: fetch_html_portal(
            "Arup",
            ["https://jobs.arup.com/"],
            country="United Kingdom",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        "Stantec Env (UK/EU)": lambda: fetch_html_portal(
            "Stantec",
            ["https://stantec.jobs/"],
            country="United Kingdom",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        "Anthesis Sustainability (UK)": lambda: fetch_html_portal(
            "Anthesis",
            ["https://www.anthesisgroup.com/careers/"],
            country="United Kingdom",
            href_must_contain=("job", "career", "vacanc"),
        ),
        "WWF UK": lambda: fetch_html_portal(
            "WWF UK",
            ["https://www.wwf.org.uk/jobs"],
            country="United Kingdom",
            href_must_contain=("job", "vacanc", "career"),
        ),
        "Univ. Verona (IT)": lambda: fetch_html_portal(
            "Univ. Verona",
            ["https://www.univr.it/it/concorsi"],
            country="Italy",
            href_must_contain=("concors", "bando", "assegni"),
        ),
        # --- Live-Verified 200 OK Batch 6: 19 EU Research Agencies & Universities ---
        "TNO Netherlands (NL)": lambda: fetch_html_portal(
            "TNO Netherlands",
            ["https://www.tno.nl/en/careers/"],
            country="Netherlands",
            href_must_contain=("career", "vacanc", "job"),
        ),
        "DLR Earth Obs (DE)": lambda: fetch_html_portal(
            "DLR Germany",
            ["https://www.dlr.de/en/careers/jobs"],
            country="Germany",
            href_must_contain=("job", "career", "stelle"),
        ),
        "FZ Jülich (DE)": lambda: fetch_html_portal(
            "FZ Jülich",
            ["https://www.fz-juelich.de/en/careers/jobs"],
            country="Germany",
            href_must_contain=("job", "career", "stelle"),
        ),
        "Fraunhofer Society (DE)": lambda: fetch_html_portal(
            "Fraunhofer",
            ["https://jobs.fraunhofer.de/"],
            country="Germany",
            href_must_contain=("job", "stelle", "vacanc"),
        ),
        "DTU Denmark (All)": lambda: fetch_html_portal(
            "DTU Denmark",
            ["https://www.dtu.dk/english/about/job-and-career/vacant-positions"],
            country="Denmark",
            href_must_contain=("job", "vacan", "position", "career"),
        ),
        "Univ. of Liverpool (UK)": lambda: fetch_html_portal(
            "Univ. of Liverpool",
            ["https://www.liverpool.ac.uk/working/jobvacancies/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "Queen Mary London (UK)": lambda: fetch_html_portal(
            "Queen Mary London",
            ["https://www.qmul.ac.uk/jobs/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "Royal Holloway (UK)": lambda: fetch_html_portal(
            "Royal Holloway",
            ["https://jobs.royalholloway.ac.uk/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Kent (UK)": lambda: fetch_html_portal(
            "Univ. of Kent",
            ["https://jobs.kent.ac.uk/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "DCU Dublin (IE)": lambda: fetch_html_portal(
            "DCU Dublin",
            ["https://www.dcu.ie/hr/vacancies-current-vacancies-external-applicants"],
            country="Ireland",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Augsburg (DE)": lambda: fetch_html_portal(
            "Univ. of Augsburg",
            ["https://www.uni-augsburg.de/en/jobs-und-karriere/stellenangebote/"],
            country="Germany",
            href_must_contain=("stelle", "job", "vacanc"),
        ),
        "TU Berlin (DE)": lambda: fetch_html_portal(
            "TU Berlin",
            ["https://www.jobs.tu-berlin.de/en/"],
            country="Germany",
            href_must_contain=("job", "stelle", "vacanc"),
        ),
        "TU Braunschweig (DE)": lambda: fetch_html_portal(
            "TU Braunschweig",
            ["https://www.tu-braunschweig.de/en/vacancies"],
            country="Germany",
            href_must_contain=("vacanc", "stelle", "job"),
        ),
        "Univ. of Bochum RUB (DE)": lambda: fetch_html_portal(
            "Univ. of Bochum",
            ["https://jobs.ruhr-uni-bochum.de/"],
            country="Germany",
            href_must_contain=("job", "stelle", "vacanc"),
        ),
        "Univ. Duisburg-Essen (DE)": lambda: fetch_html_portal(
            "Univ. Duisburg-Essen",
            ["https://www.uni-due.de/karriere/"],
            country="Germany",
            href_must_contain=("stelle", "job", "karriere"),
        ),
        "TU Wien (AT)": lambda: fetch_html_portal(
            "TU Wien",
            ["https://jobs.tuwien.ac.at/"],
            country="Austria",
            href_must_contain=("job", "stelle", "vacanc"),
        ),
        "Univ. Ferrara (IT)": lambda: fetch_html_portal(
            "Univ. Ferrara",
            ["https://www.unife.it/it/ateneo/concorsi"],
            country="Italy",
            href_must_contain=("concors", "bando", "assegni"),
        ),
        # --- Live-Verified 200 OK Batch 7: 10 EU Biotech, FTIR, Water, Space & BE Biodiversity ---
        "Novogene Europe (UK/NL)": lambda: fetch_html_portal(
            "Novogene Europe",
            ["https://www.novogene.com/eu-en/about-us/careers/"],
            country="United Kingdom",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "Natuurpunt Biodiversity (BE)": lambda: fetch_html_portal(
            "Natuurpunt Belgium",
            ["https://www.natuurpunt.be/vacatures"],
            country="Belgium",
            href_must_contain=("vacat", "job"),
        ),
        "DKFZ Bioinfo (DE)": lambda: fetch_html_portal(
            "DKFZ Heidelberg",
            ["https://jobs.dkfz.de/"],
            country="Germany",
            href_must_contain=("job", "stelle", "vacanc"),
        ),
        "FMI Basel Bio (CH)": lambda: fetch_html_portal(
            "FMI Basel",
            ["https://www.fmi.ch/education-careers/positions/"],
            country="Switzerland",
            href_must_contain=("position", "job", "career"),
        ),
        "Seqera Labs Nextflow (ES)": lambda: fetch_html_portal(
            "Seqera Labs",
            ["https://seqera.io/careers/"],
            country="Spain",
            href_must_contain=("career", "job", "ashby", "greenhouse"),
        ),
        "Revvity / PerkinElmer (EU)": lambda: fetch_html_portal(
            "Revvity",
            ["https://jobs.revvity.com/"],
            country="Europe",
            href_must_contain=("job", "career"),
            force_europe=False,
        ),
        "Mowi Aquaculture (NO)": lambda: fetch_html_portal(
            "Mowi",
            ["https://mowi.com/people/vacancies/"],
            country="Norway",
            href_must_contain=("vacanc", "job"),
        ),
        "CNES Space & Ocean (FR)": lambda: fetch_html_portal(
            "CNES France",
            ["https://cnes.fr/en/careers"],
            country="France",
            href_must_contain=("career", "job", "offre"),
        ),
        "Saur Water (FR)": lambda: fetch_html_portal(
            "Saur Water",
            ["https://www.saur.com/en/join-us/"],
            country="France",
            href_must_contain=("job", "offre", "join"),
        ),
        "Waternet (NL)": lambda: fetch_html_portal(
            "Waternet",
            ["https://www.werkenbijwaternet.nl/vacatures"],
            country="Netherlands",
            href_must_contain=("vacat", "job"),
        ),
        # --- Live-Verified 200 OK Batch 8: 17 High-Volume Varbi SE, UK Env/Bio & DE/FR/IT ---
        "Lund Univ Varbi (SE)": lambda: fetch_html_portal(
            "Lund University",
            ["https://lu.varbi.com/en/"],
            country="Sweden",
            href_must_contain=("what:job", "job", "varbi"),
        ),
        "Uppsala Univ Varbi (SE)": lambda: fetch_html_portal(
            "Uppsala University",
            ["https://uu.varbi.com/en/"],
            country="Sweden",
            href_must_contain=("what:job", "job", "varbi"),
        ),
        "KTH Stockholm Varbi (SE)": lambda: fetch_html_portal(
            "KTH Stockholm",
            ["https://kth.varbi.com/en/"],
            country="Sweden",
            href_must_contain=("what:job", "job", "varbi"),
        ),
        "Karolinska Varbi (SE)": lambda: fetch_html_portal(
            "Karolinska Institutet",
            ["https://ki.varbi.com/en/"],
            country="Sweden",
            href_must_contain=("what:job", "job", "varbi"),
        ),
        "Stockholm Univ Varbi (SE)": lambda: fetch_html_portal(
            "Stockholm University",
            ["https://su.varbi.com/en/"],
            country="Sweden",
            href_must_contain=("what:job", "job", "varbi"),
        ),
        "Environment Agency (UK)": lambda: fetch_html_portal(
            "Environment Agency UK",
            ["https://environmentagencyjobs.tal.net/vx/lang-en-GB/mobile-0/appcentre-1/brand-2/candidate/jobboard/vacancy/1/adv/"],
            country="United Kingdom",
            href_must_contain=("vacancy", "job"),
        ),
        "Quadram Genomics (UK)": lambda: fetch_html_portal(
            "Quadram Institute",
            ["https://quadram.ac.uk/vacancies/"],
            country="United Kingdom",
            href_must_contain=("vacanc", "job"),
        ),
        "James Hutton Env (UK)": lambda: fetch_html_portal(
            "James Hutton Institute",
            ["https://www.hutton.ac.uk/careers"],
            country="United Kingdom",
            href_must_contain=("career", "job", "vacanc"),
        ),
        "IGB Aquatic Ecology (DE)": lambda: fetch_html_portal(
            "Leibniz-IGB Berlin",
            ["https://www.igb-berlin.de/en/jobs"],
            country="Germany",
            href_must_contain=("job", "stelle", "vacanc"),
        ),
        "Univ. of Bayreuth (DE)": lambda: fetch_html_portal(
            "Univ. of Bayreuth",
            ["https://www.uni-bayreuth.de/en/career"],
            country="Germany",
            href_must_contain=("job", "stelle", "career"),
        ),
        "Univ. of Konstanz (DE)": lambda: fetch_html_portal(
            "Univ. of Konstanz",
            ["https://stellen.uni-konstanz.de/"],
            country="Germany",
            href_must_contain=("stelle", "job"),
        ),
        "Univ. of Hannover LUH (DE)": lambda: fetch_html_portal(
            "Univ. of Hannover",
            ["https://www.uni-hannover.de/en/jobs/"],
            country="Germany",
            href_must_contain=("stelle", "job"),
        ),
        "Univ. of Kassel (DE)": lambda: fetch_html_portal(
            "Univ. of Kassel",
            ["https://stellen.uni-kassel.de/"],
            country="Germany",
            href_must_contain=("stelle", "job"),
        ),
        "Univ. of Hohenheim (DE)": lambda: fetch_html_portal(
            "Univ. of Hohenheim",
            ["https://www.uni-hohenheim.de/en/job-openings"],
            country="Germany",
            href_must_contain=("stelle", "job"),
        ),
        "TU Dresden (DE)": lambda: fetch_html_portal(
            "TU Dresden",
            ["https://tu-dresden.de/stellenausschreibung"],
            country="Germany",
            href_must_contain=("stelle", "job"),
        ),
        "Univ. of Strasbourg (FR)": lambda: fetch_html_portal(
            "Univ. of Strasbourg",
            ["https://emploi.unistra.fr/"],
            country="France",
            href_must_contain=("offre", "emploi", "job"),
        ),
        "Erasmus MC Genomics (NL)": lambda: fetch_html_portal(
            "Erasmus MC",
            ["https://www.werkenbijerasmusmc.nl/en/vacancies"],
            country="Netherlands",
            href_must_contain=("vacanc", "job"),
        ),
        "Univ. of Milan (IT)": lambda: fetch_html_portal(
            "Univ. of Milan",
            ["https://www.unimi.it/it/ateneo/lavora-con-noi"],
            country="Italy",
            href_must_contain=("concors", "bando", "assegni", "lavora"),
        ),
        "Arbeitnow": fetch_arbeitnow,
        "Remotive": fetch_remotive,
    }

    raw_items: list[dict[str, Any]] = []
    source_stats: dict[str, dict[str, Any]] = {}

    with ThreadPoolExecutor(max_workers=14) as pool:
        future_map = {pool.submit(fn): name for name, fn in tasks.items()}
        for fut in as_completed(future_map):
            name = future_map[fut]
            try:
                items = fut.result()
                for it in items:
                    it["_task_name"] = name
                raw_items.extend(items)
                source_stats[name] = {"raw": len(items), "kept": 0, "status": "ok"}
                logger.info("[%s] Fetched %d raw items", name, len(items))
            except Exception as exc:
                logger.error("[%s] Failed: %s", name, exc)
                source_stats[name] = {"raw": 0, "kept": 0, "status": "error"}

    # Stage 2: Playwright headless Chromium fallback for JS-heavy / blocked portals
    pw_items = run_playwright_fallback(source_stats)
    if pw_items:
        raw_items.extend(pw_items)

    # Attach diagnostic notes and logs to source_stats (match exact or base name)
    for s_name, s_info in source_stats.items():
        base_name = s_name.split(" (")[0].strip()
        note = SOURCE_NOTES.get(s_name) or SOURCE_NOTES.get(base_name)
        logs = SOURCE_LOGS.get(s_name) or SOURCE_LOGS.get(base_name)
        if note:
            s_info["note"] = note
        if logs:
            s_info["logs"] = logs[-6:]

    # Pass 1: Fast classification + collect candidates that need deep page inspection
    prev_first_seen = load_previous_first_seen()
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    seen_ids: set[str] = set()
    seen_title_org: set[str] = set()
    jobs: list[dict[str, Any]] = []
    deep_candidates: list[dict[str, Any]] = []

    for raw in raw_items:
        title = clean_text(raw.get("title"))
        url = (raw.get("url") or "").strip()
        if not title or not url or not url.startswith("http"):
            continue
        if is_blacklisted_title(title.lower()):
            continue

        classified = classify_job(raw, force_europe=bool(raw.get("_force_europe")))
        if classified:
            title_org_key = re.sub(r"\W+", "", f"{classified['title']}{classified['organization']}".lower())
            if classified["id"] in seen_ids or title_org_key in seen_title_org:
                continue
            seen_ids.add(classified["id"])
            seen_title_org.add(title_org_key)
            classified["first_seen_at"] = prev_first_seen.get(classified["id"], now_iso)
            jobs.append(classified)
            task_key = raw.get("_task_name") or classified["source"]
            if task_key in source_stats:
                source_stats[task_key]["kept"] += 1
        elif is_generic_scientific_title(title.lower()) and len(deep_candidates) < MAX_DEEP_CHECKS:
            deep_candidates.append(raw)

    # Pass 2: Deep-check application pages for generic scientific titles
    if deep_candidates:
        logger.info("Deep-checking %d generic scientific listings…", len(deep_candidates))
        with ThreadPoolExecutor(max_workers=8) as pool:
            deep_futs = {pool.submit(fetch_page_text, r["url"]): r for r in deep_candidates}
            for fut in as_completed(deep_futs):
                raw = deep_futs[fut]
                page_text = fut.result()
                if not page_text:
                    continue
                classified = classify_job(
                    raw,
                    deep_text=page_text,
                    force_europe=bool(raw.get("_force_europe")),
                )
                if not classified:
                    continue
                title_org_key = re.sub(r"\W+", "", f"{classified['title']}{classified['organization']}".lower())
                if classified["id"] in seen_ids or title_org_key in seen_title_org:
                    continue
                seen_ids.add(classified["id"])
                seen_title_org.add(title_org_key)
                classified["first_seen_at"] = prev_first_seen.get(classified["id"], now_iso)
                jobs.append(classified)
                task_key = raw.get("_task_name") or classified["source"]
                if task_key in source_stats:
                    source_stats[task_key]["kept"] += 1

    # Sort: newest first, then highest relevance score
    jobs.sort(key=lambda j: (j["published_at"], j.get("score", 0)), reverse=True)

    payload = {
        "updated_at": now_iso,
        "schedule_utc_hours": [6, 18],
        "total_count": len(jobs),
        "core_count": sum(1 for j in jobs if j["tier"] == "core"),
        "related_count": sum(1 for j in jobs if j["tier"] == "related"),
        "source_stats": source_stats,
        "jobs": jobs,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    logger.info(
        "Saved %d jobs (%d core, %d related) from %d sources to %s",
        payload["total_count"],
        payload["core_count"],
        payload["related_count"],
        len(tasks),
        OUTPUT_PATH,
    )
    return payload


if __name__ == "__main__":
    run_all_sources()
