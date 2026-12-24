# OceanJobs EU

Aggregatore automatico gratuito (GitHub Actions + GitHub Pages) di **tirocini, PhD/Postdoc e offerte di lavoro in tutta Europa** per:

- **Core:** Oceanografia, Biologia Marina, Ciclo del Carbonio / Biogeochimica, Modellistica Oceanica (NEMO, ROMS, MITgcm, CMEMS).
- **Campi affini (attivabili con un flag nell'interfaccia):** Climate Modeling, Earth System, Remote Sensing, Coastal Engineering, Fisheries, Marine Policy, Blue Economy, Environmental Data Science.

## Come pubblicarlo gratis su GitHub (5 minuti)

1. Crea un nuovo repository **pubblico** su GitHub chiamato `ocean-jobs-eu`.
2. Carica questa cartella sul repository:
   ```bash
   git init
   git add .
   git commit -m "Initial commit: OceanJobs EU"
   git branch -M main
   git remote add origin https://github.com/TUO_USERNAME/ocean-jobs-eu.git
   git push -u origin main
   ```
3. **Attiva GitHub Pages:**
   - Vai su **Settings → Pages**.
   - In *Build and deployment → Source*, scegli **Deploy from a branch**.
   - Seleziona branch **`main`** e cartella **`/docs`**, poi clicca **Save**.
   - Dopo 1–2 minuti il tuo sito sarà online su `https://TUO_USERNAME.github.io/ocean-jobs-eu/`.
4. **Avvia la prima raccolta automatica:**
   - Vai nella tab **Actions** del repository → clicca **Scrape Ocean Jobs EU** → **Run workflow**.
   - Da quel momento si aggiornerà automaticamente 2 volte al giorno (06:00 e 18:00 UTC).

## Opzionale: aggiungere Adzuna API (gratuita)
Per aumentare ancora di più le offerte aziendali europee:
1. Registrati gratis su [developer.adzuna.com](https://developer.adzuna.com/).
2. Su GitHub vai su **Settings → Secrets and variables → Actions → New repository secret** e aggiungi:
   - `ADZUNA_APP_ID`
   - `ADZUNA_APP_KEY`

## Test in locale
```bash
pip install -r requirements.txt
python scraper.py
python -m http.server 8000 --directory docs
```
Poi apri `http://localhost:8000` nel browser.
