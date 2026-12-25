"""
OceanJobs EU — Minimal Python Backend (Flask).

Serves the web interface from docs/ and stores all Saved / Hidden / Mini-CRM
state in a single local JSON file (docs/data/crm.json) shared across all devices.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory

BASE_DIR = Path(__file__).parent
DOCS_DIR = BASE_DIR / "docs"
CRM_PATH = DOCS_DIR / "data" / "crm.json"

app = Flask(__name__, static_folder=str(DOCS_DIR), static_url_path="")
_crm_lock = threading.Lock()
_scrape_running = False


def read_crm() -> dict:
    if not CRM_PATH.exists():
        return {"saved": [], "hidden": [], "seen": [], "crm": {}, "spont": {}}
    try:
        return json.loads(CRM_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {"saved": [], "hidden": [], "seen": [], "crm": {}, "spont": {}}


def write_crm(payload: dict) -> None:
    CRM_PATH.parent.mkdir(parents=True, exist_ok=True)
    with _crm_lock:
        CRM_PATH.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )


@app.route("/")
def index():
    return send_from_directory(DOCS_DIR, "index.html")


@app.route("/api/crm", methods=["GET"])
def get_crm():
    return jsonify(read_crm())


@app.route("/api/crm", methods=["POST"])
def save_crm():
    data = request.get_json(silent=True) or {}
    payload = {
        "saved": list(data.get("saved", [])),
        "hidden": list(data.get("hidden", [])),
        "seen": list(data.get("seen", [])),
        "crm": dict(data.get("crm", {})),
        "spont": dict(data.get("spont", {})),
    }
    write_crm(payload)
    return jsonify({"ok": True})


@app.route("/api/scrape", methods=["POST"])
def trigger_scrape():
    global _scrape_running
    if _scrape_running:
        return jsonify({"status": "already_running"}), 202

    def _run():
        global _scrape_running
        _scrape_running = True
        try:
            import scraper
            scraper.run_all_sources()
        finally:
            _scrape_running = False

    threading.Thread(target=_run, daemon=True).start()
    return jsonify({"status": "started"}), 202


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=False)
