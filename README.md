# DoseCue — Smart Pillbox & Medication Companion

DoseCue is an installable, offline-first Progressive Web App (PWA) built purely with **HTML, CSS, and vanilla JavaScript**. No build tools, no frameworks, and zero paid services required.

## Key Features

- **7-Compartment Smart Pillbox Interface** — 7-segment style digital display, distinct color-coded LED indicators (`C1`–`C7`), single-lid unlock guidance, and wrong-compartment audio/visual warnings.
- **Double-Dose Prevention** — Confirmed doses stay locked and warn if tapped again on the same day.
- **Multilingual Voice & Gentle Chimes** — Free Web Audio chimes and Web Speech API voice prompts in **English**, **Hindi**, and **Kannada** with adjustable volume and vibration feedback.
- **Snooze & Missed-Dose Escalation** — Configurable snooze timer (default 10 min, max 2 snoozes) and automatic family alert after unconfirmed timeout (default 15 min).
- **Family Dashboard & Alerts** — Live status overview, open missed-dose & 7-day refill alerts, quick caregiver call link, and 7-day SVG adherence chart with pattern insights.
- **Weekly Doctor Reports** — Filterable timestamped dose logs, per-medication adherence breakdown, CSV download, and print-ready PDF layout (`Print / Save PDF`).
- **Accessibility First** — Large tap targets, High-Contrast mode, and adjustable text scaling (`Standard` / `Large` / `Extra Large`).
- **Installable & Offline-First** — Full PWA support (`manifest.json` + `sw.js`) with local storage persistence so the app works reliably even without internet.
- **Optional Free Turso Cloud Sync** — Sync schedules, logs, and alerts across devices using Turso's free libSQL HTTP Pipeline API (`/v2/pipeline`) with offline change queueing.

## Project Structure

```text
├── index.html          # App shell, navigation & accessible modals
├── styles.css          # Design tokens, responsive layout, high-contrast & print CSS
├── manifest.json       # PWA manifest for installability
├── sw.js               # Offline-first service worker
├── schema.sql          # Optional standalone Turso (libSQL) schema
├── icons/              # SVG & PNG app icons (192px, 512px, maskable)
└── js/
    ├── config.js       # Compartments, defaults, localized voice prompts & SQL DDL
    ├── audio.js        # Web Audio API chimes & Web Speech API voice prompts
    ├── turso.js        # Zero-dependency Turso HTTP API bidirectional sync client
    ├── storage.js      # Offline storage, seed data, metrics & CSV/JSON export
    ├── ui.js           # Safe DOM rendering & SVG adherence chart
    └── app.js          # Scheduler loop, pillbox lockout, modals & PWA lifecycle
```

## Run Locally

PWAs require HTTP/HTTPS (not `file://`) for Service Worker registration and install prompts. Serve the folder with any static server:

```bash
# Python
python -m http.server 8080

# or Node (npx)
npx serve .
```

Then open `http://localhost:8080` in Chrome, Edge, or Safari.

## Free Hosting

Deploy the folder directly with zero build command on any free static host:

- **GitHub Pages** — Push files to a repository and enable Pages from `main`.
- **Cloudflare Pages** — Upload folder or connect repo (build command: none, output: `/`).
- **Netlify** — Drag and drop the folder at app.netlify.com/drop.

## Optional Free Turso Cloud Sync

1. Create a free account at [turso.tech](https://turso.tech) and create a database.
2. Copy your **Database URL** (`libsql://...`) and create a **Database Auth Token** scoped to that database.
3. Open **Settings → Turso Cloud Sync** inside DoseCue.
4. Paste the URL, Token, and a shared **Household / Sync ID** (use the same ID across devices).
5. Click **Save & Test Connection** — tables from [`schema.sql`](./schema.sql) are created automatically, and sync works both ways with last-write-wins conflict resolution.

> **Security note:** Because DoseCue is a pure static client app, the token you enter is stored locally in that browser only. Use a dedicated database strictly for DoseCue data.

## Hardware Bridge Note

Any Wi-Fi microcontroller (such as an ESP32) can push confirmations straight into the same `dose_logs` table via Turso's `POST /v2/pipeline` endpoint using `source = 'pillbox'` and `status = 'taken'`.

## Privacy

DoseCue runs locally by default with no camera, no microphone recording, and no third-party analytics or trackers. Only timestamped medication events leave your device if you explicitly configure Turso cloud sync.

> **Disclaimer:** DoseCue is a medication-reminder and adherence-logging aid, not a certified medical device. Always follow your physician's prescription.
