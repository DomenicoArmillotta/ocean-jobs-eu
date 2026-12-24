"""
OceanJobs EU — Automated European Oceanography, Marine Biology, Carbon Cycle
& Ocean Modeling job/internship aggregator.

Fetches from RSS feeds, public JSON APIs, and clean scientific job boards,
deduplicates, classifies (Core vs Related, Internship vs PhD/Postdoc vs Job,
European country), and writes docs/data/jobs.json for GitHub Pages.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

import feedparser
import httpx
from bs4 import BeautifulSoup

from config import (
    CORE_KEYWORDS,
    EUROPE_COUNTRIES,
    INTERNSHIP_KEYWORDS,
    NON_EUROPE_INDICATORS,
    PHD_POSTDOC_KEYWORDS,
    RELATED_KEYWORDS,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("oceanjobs")

OUTPUT_PATH = Path(__file__).parent / "docs" / "data" / "jobs.json"
USER_AGENT = (
    "Mozilla/5.0 (compatible; OceanJobsEU-Aggregator/1.0; "
    "+https://github.com/ocean-jobs-eu)"
)
HTTP_TIMEOUT = 20.0


# ---------------------------------------------------------------------------
# Helpers: text normalization, date parsing, classification
# ---------------------------------------------------------------------------
def clean_text(text: str | None) -> str:
    if not text:
        return ""
    if "<" in text and ">" in text:
        text = BeautifulSoup(text, "lxml").get_text(" ", strip=True)
    return re.sub(r"\s+", " ", text).strip()


def parse_date(raw: str | None) -> str:
    """Return ISO-8601 UTC date string (YYYY-MM-DD) or today if unparseable."""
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
        # Word-boundary aware match for short acronyms like 'auv' or 'eu'
        if len(kw) <= 4:
            if re.search(rf"\b{re.escape(kw)}\b", text_lower):
                found.append(kw)
        elif kw in text_lower:
            found.append(kw)
    return found


def detect_country(location: str, full_text: str) -> tuple[str, bool]:
    """Return (country_name, is_europe)."""
    loc_lower = location.lower()
    text_lower = f"{loc_lower} {full_text[:600].lower()}"

    # Check explicit non-EU in location first
    for non_eu in NON_EUROPE_INDICATORS:
        if re.search(rf"\b{re.escape(non_eu)}\b", loc_lower):
            return ("Outside Europe", False)

    # Check location field against European countries
    for country, aliases in EUROPE_COUNTRIES.items():
        for alias in aliases:
            if len(alias) <= 2:
                if re.search(rf"\b{re.escape(alias)}\b", loc_lower):
                    return (country, True)
            elif re.search(rf"\b{re.escape(alias)}\b", loc_lower):
                return (country, True)

    # Fallback: check full text if location was empty/generic
    if not loc_lower or loc_lower in ("various", "remote", "tbd", "not specified"):
        for non_eu in NON_EUROPE_INDICATORS:
            if re.search(rf"\b{re.escape(non_eu)}\b", text_lower):
                return ("Outside Europe", False)
        for country, aliases in EUROPE_COUNTRIES.items():
            for alias in aliases:
                if len(alias) > 2 and re.search(rf"\b{re.escape(alias)}\b", text_lower):
                    return (country, True)

    # If location is explicitly given but didn't match Europe, mark unknown
    return ("Europe / Unspecified", True) if not loc_lower else (location[:40], False)


def classify_job(raw_job: dict[str, Any], force_europe: bool = False) -> dict[str, Any] | None:
    """Classify a raw job dict. Returns enriched dict or None if irrelevant."""
    title = clean_text(raw_job.get("title"))
    org = clean_text(raw_job.get("organization")) or "Not specified"
    location = clean_text(raw_job.get("location"))
    description = clean_text(raw_job.get("description"))
    url = (raw_job.get("url") or "").strip()
    source = raw_job.get("source", "Unknown")

    if not title or not url:
        return None

    combined_lower = f"{title} {org} {description}".lower()

    core_hits = find_matches(combined_lower, CORE_KEYWORDS)
    related_hits = find_matches(combined_lower, RELATED_KEYWORDS)

    # If source is already a dedicated marine/ocean board, allow core/related or default related
    if core_hits:
        tier = "core"
        matched = sorted(set(core_hits + related_hits))[:6]
    elif related_hits:
        tier = "related"
        matched = sorted(set(related_hits))[:6]
    elif raw_job.get("always_marine"):
        tier = "related"
        matched = ["marine science"]
    else:
        return None

    country, is_eu = detect_country(location, f"{title} {org} {description}")
    if force_europe and not is_eu and country != "Outside Europe":
        is_eu = True
        if not location:
            country = "Europe"
    if not is_eu:
        return None

    # Role type classification
    title_desc_lower = f"{title} {description[:500]}".lower()
    if find_matches(title_desc_lower, INTERNSHIP_KEYWORDS):
        role_type = "internship"
    elif find_matches(title_desc_lower, PHD_POSTDOC_KEYWORDS):
        role_type = "phd_postdoc"
    else:
        role_type = "job"

    # Stable unique ID
    uid_seed = f"{url.lower().split('?')[0]}"
    job_id = hashlib.sha256(uid_seed.encode("utf-8")).hexdigest()[:12]

    return {
        "id": job_id,
        "title": title,
        "organization": org,
        "location": location or country,
        "country": country,
        "role_type": role_type,
        "tier": tier,
        "matched_keywords": matched,
        "source": source,
        "published_at": parse_date(raw_job.get("published_at")),
        "url": url,
        "summary": (description[:240] + "…") if len(description) > 240 else description,
    }


# ---------------------------------------------------------------------------
# Fetchers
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
    always_marine: bool = False,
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
                            "always_marine": always_marine,
                            "_force_europe": force_europe,
                        }
                    )
            except Exception as exc:
                logger.warning("[%s] RSS error (%s): %s", name, feed_url, exc)
    return results


def fetch_earthworks() -> list[dict[str, Any]]:
    """EarthWorks-Jobs: Oceanography & Marine Science listings."""
    urls = [
        "https://www.earthworks-jobs.com/ocean.html",
        "https://www.earthworks-jobs.com/marine.html",
        "https://www.earthworks-jobs.com/climat.html",
    ]
    results: list[dict[str, Any]] = []
    with make_client() as client:
        for page_url in urls:
            try:
                resp = client.get(page_url)
                resp.raise_for_status()
                soup = BeautifulSoup(resp.text, "lxml")
                for a in soup.select("a[href]"):
                    href = a.get("href", "")
                    text = clean_text(a.get_text(" ", strip=True))
                    if not text or len(text) < 12:
                        continue
                    if any(
                        seg in href
                        for seg in ("/ocean/", "/marine/", "/climat/", "/enviro/", "/geoscience/")
                    ) and href.endswith(".html"):
                        full_url = urljoin(page_url, href)
                        parent_text = clean_text(a.parent.get_text(" ", strip=True)) if a.parent else text
                        results.append(
                            {
                                "title": text,
                                "organization": "EarthWorks-Jobs",
                                "location": parent_text,
                                "description": parent_text,
                                "url": full_url,
                                "published_at": "",
                                "source": "EarthWorks-Jobs",
                                "always_marine": "ocean" in page_url or "marine" in page_url,
                            }
                        )
            except Exception as exc:
                logger.warning("[EarthWorks-Jobs] Error (%s): %s", page_url, exc)
    return results


def fetch_euraxess() -> list[dict[str, Any]]:
    """EURAXESS: Official EU researcher, PhD, postdoc & internship portal."""
    queries = ["oceanography", "marine+biology", "carbon+cycle", "ocean+modeling", "biogeochemistry"]
    results: list[dict[str, Any]] = []
    with make_client() as client:
        for q in queries:
            url = f"https://euraxess.ec.europa.eu/jobs/search?keywords={q}"
            try:
                resp = client.get(url)
                resp.raise_for_status()
                soup = BeautifulSoup(resp.text, "lxml")
                for card in soup.select("article, .ecl-content-item, .views-row"):
                    link_el = card.select_one("h2 a, h3 a, a[href*='/jobs/']")
                    if not link_el:
                        continue
                    href = link_el.get("href", "")
                    if "/jobs/search" in href or not href:
                        continue
                    title = clean_text(link_el.get_text(" ", strip=True))
                    card_text = clean_text(card.get_text(" ", strip=True))
                    full_url = urljoin("https://euraxess.ec.europa.eu", href)
                    results.append(
                        {
                            "title": title,
                            "organization": "EURAXESS Institution",
                            "location": card_text[:200],
                            "description": card_text,
                            "url": full_url,
                            "published_at": "",
                            "source": "EURAXESS",
                            "_force_europe": True,
                        }
                    )
            except Exception as exc:
                logger.warning("[EURAXESS] Error (%s): %s", q, exc)
    return results


def fetch_wiseoceans() -> list[dict[str, Any]]:
    """WiseOceans: Dedicated marine biology & conservation jobs."""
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
                        "always_marine": True,
                    }
                )
        except Exception as exc:
            logger.warning("[WiseOceans] Error: %s", exc)
    return results


def fetch_arbeitnow() -> list[dict[str, Any]]:
    """Arbeitnow free public European jobs API (no key required)."""
    results: list[dict[str, Any]] = []
    with make_client() as client:
        for page in (1, 2, 3):
            try:
                resp = client.get(f"https://www.arbeitnow.com/api/job-board-api?page={page}")
                resp.raise_for_status()
                data = resp.json().get("data", [])
                for item in data:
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


def fetch_adzuna() -> list[dict[str, Any]]:
    """Optional Adzuna API (free tier) if ADZUNA_APP_ID & ADZUNA_APP_KEY are set."""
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


# ---------------------------------------------------------------------------
# Main orchestrator
# ---------------------------------------------------------------------------
def run_all_sources() -> dict[str, Any]:
    tasks = {
        "EarthWorks-Jobs": fetch_earthworks,
        "EURAXESS": fetch_euraxess,
        "WiseOceans": fetch_wiseoceans,
        "Jobs.ac.uk": lambda: fetch_rss_source(
            "Jobs.ac.uk",
            [
                "https://www.jobs.ac.uk/jobs/marine-sciences/?format=rss",
                "https://www.jobs.ac.uk/jobs/earth-and-environmental-sciences/?format=rss",
            ],
            force_europe=True,
        ),
        "Nature Careers": lambda: fetch_rss_source(
            "Nature Careers",
            [
                "https://www.nature.com/naturecareers/jobsrss/?Keywords=oceanography",
                "https://www.nature.com/naturecareers/jobsrss/?Keywords=marine+biology",
                "https://www.nature.com/naturecareers/jobsrss/?Keywords=carbon+cycle",
            ],
        ),
        "Arbeitnow": fetch_arbeitnow,
        "Adzuna": fetch_adzuna,
    }

    raw_items: list[dict[str, Any]] = []
    source_stats: dict[str, dict[str, Any]] = {}

    with ThreadPoolExecutor(max_workers=6) as pool:
        future_map = {pool.submit(fn): name for name, fn in tasks.items()}
        for fut in as_completed(future_map):
            name = future_map[fut]
            try:
                items = fut.result()
                raw_items.extend(items)
                source_stats[name] = {"raw": len(items), "kept": 0, "status": "ok"}
                logger.info("[%s] Fetched %d raw items", name, len(items))
            except Exception as exc:
                logger.error("[%s] Failed: %s", name, exc)
                source_stats[name] = {"raw": 0, "kept": 0, "status": "error"}

    # Deduplicate and classify
    seen_ids: set[str] = set()
    seen_title_org: set[str] = set()
    jobs: list[dict[str, Any]] = []

    for raw in raw_items:
        classified = classify_job(raw, force_europe=bool(raw.get("_force_europe")))
        if not classified:
            continue
        title_org_key = re.sub(r"\W+", "", f"{classified['title']}{classified['organization']}".lower())
        if classified["id"] in seen_ids or title_org_key in seen_title_org:
            continue
        seen_ids.add(classified["id"])
        seen_title_org.add(title_org_key)
        jobs.append(classified)
        src = classified["source"]
        if src in source_stats:
            source_stats[src]["kept"] += 1

    # Sort: newest first, then core before related
    jobs.sort(key=lambda j: (j["published_at"], 1 if j["tier"] == "core" else 0), reverse=True)

    payload = {
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total_count": len(jobs),
        "core_count": sum(1 for j in jobs if j["tier"] == "core"),
        "related_count": sum(1 for j in jobs if j["tier"] == "related"),
        "source_stats": source_stats,
        "jobs": jobs,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    logger.info(
        "Saved %d jobs (%d core, %d related) to %s",
        payload["total_count"],
        payload["core_count"],
        payload["related_count"],
        OUTPUT_PATH,
    )
    return payload


if __name__ == "__main__":
    run_all_sources()
