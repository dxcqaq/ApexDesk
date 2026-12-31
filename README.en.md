<div align="center">

<img src="src-tauri/icons/128x128@2x.png" alt="ApexDesk Logo" width="84" height="84" />

# ApexDesk

**Real-Time Apex Legends Ranked Stats, Top 750 Predator Leaderboard & Live Squad Scout for Windows**

*Built with Rust · Tauri 2 · React · TypeScript (Strict) · SQLite*

<p>
  <a href="README.md">简体中文</a> ·
  <a href="README.en.md"><strong>English</strong></a>
</p>

<p>
  <img src="https://img.shields.io/badge/Version-0.5.0-e63946?style=flat-square" alt="Version 0.5.0" />
  <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078d4?style=flat-square" alt="Windows x64" />
  <img src="https://img.shields.io/badge/Stack-Rust%20%2B%20Tauri%202%20%2B%20React-111319?style=flat-square" alt="Rust + Tauri 2 + React" />
  <img src="https://img.shields.io/badge/Tests-36%20FE%20%2B%2045%20Rust%20Passing-34d399?style=flat-square" alt="Tests Passing" />
</p>

</div>

---

<p align="center">
  <img src="docs/screenshots/01-live-dashboard.png" alt="ApexDesk v0.5.0 Live Esports Command Center" width="100%" />
</p>

## Overview

**ApexDesk** is a fast, native Windows 10/11 desktop client for Apex Legends ranked players. Designed with a calm **Obsidian Editorial** dark aesthetic, it unifies real-time telemetry from the **Apex Legends Status (ALS) Official API** and **ApexRanked** inside one lightweight Rust + Tauri 2 window:

- **Zero Game Intrusion**: No in-game overlay, no memory/process inspection, no EA account login required. Everything runs strictly over documented HTTPS endpoints and your optional local personal API key.
- **Ready Out of the Box**: Browse the live Top 750 Predator Leaderboard, scout active Predator lobbies & confirmed 2/3-stack squads, inspect grind sessions, import match snippets manually, and export anonymous `1200×675` PNG share cards without configuring a key — or add a free personal ALS API key to unlock instant EA ID / UID lookups across all platforms, official legend art & trackers, 4-queue panoramic map timers, and global server status.
- **Data Honesty & Privacy First**: Missing fields are never fabricated, unknown random teammates are never guessed, and your personal API key stays strictly inside your local Windows `%APPDATA%` directory.

---

## Key Features

| Module | Highlights |
| --- | --- |
| **Live Esports Command Center** | Real-time `#750` Predator RP cutoffs across PC / PS4 / Xbox / Switch (with one-click PC `#750` gatekeeper lookup), unobstructed 3.2:1 panoramic map rotation cards with live countdowns, Top 10 PC Predator feed, live squad count, and instant recent-query recall. |
| **Top 750 Predator Leaderboard** | Full 15-page leaderboard across PC, PlayStation, and Xbox with Top-3 podium cards, inline **`Live Squad`** indicators, and a one-click **Active Squads / In-Match Only** filter. Clicking any player immediately opens their unified cross-linked profile. |
| **Live Squad Scout & Local Squad Memory** | Connects to live Predator lobby telemetry grouped by confirmed `squad_group` stacks (2-stacks, 3-stacks, and solo players in-match) with click-to-profile on every teammate. Automatically records confirmed stacks into local SQLite (Schema v3) so recently observed squadmates remain visible even after players go offline. |
| **Dual-Source Unified Player Profile** | Automatically cross-links ALS `/bridge` and ApexRanked via `player_uid` (handling Steam display name vs. EA Origin ID differences) into a clean 2-column editorial layout across three tabs: **Overview & Matches**, **Sessions & Badges**, and **All-Legends Gallery** — featuring a segmented Solo/Duo/Trio distribution bar, visual grind session cards with gain-rate bars, legend efficiency bars, split finishes, cosmetic rarities, badges, and full-body unclipped legend portraits. |
| **Smart Local History Recall** | Unified command-bar search that surfaces previously queried accounts on focus, matches any substring instantaneously at 0ms (e.g., typing `B` immediately highlights and recalls `AAAAB`), pairs with debounced online autocomplete, and supports full `↑`/`↓`/`Enter`/`Esc` keyboard navigation. |
| **Local Timezone & Full Localization** | Automatically converts `PST`/`PDT`/`UTC` timestamps into your local Windows timezone, with comprehensive Simplified Chinese translations for trackers (`BR Kills`, seasonal stats), 29 weapon masteries, badges, rarities, party modes, and server regions. |
| **4-Queue Map Rotation & Server Status** | Panoramic official map artwork and exact UTC-backed countdowns for BR Ranked, BR Pubs, LTM/Mixtape, and Wildcard (automatically halting at expiry without guessing), paired with live Origin, EA, Crossplay, and console server latency/status monitoring. |
| **Anonymous Share Cards & Manual Import** | One-click plain-text copy and local `1200×675` PNG share card export (anonymous by default — stripping UIDs, teammates, and local paths), plus safe manual paste-import with preview before persistence. |

---

## How to Get a Free ALS API Key (and What It Unlocks)

ApexDesk never ships a shared key and never transmits your key to any third party. You can obtain your own **free personal ALS API key** in ~2 minutes without linking your EA password:

### Setup in 3 Steps

1. **Open the Official Developer Portal**: Visit [https://portal.apexlegendsapi.com/](https://portal.apexlegendsapi.com/) and sign up / sign in for free using email or Discord.
2. **Copy Your API Key**: Open the **My API Access** page and copy your generated 32-character hexadecimal API key.
3. **Save Locally in ApexDesk**:
   - Open ApexDesk → **Settings → ALS Official API Key (Local Only)** → paste your key and click **Save Locally** (Settings also includes a direct button to open the official portal).
   - Your key is stored exclusively in `%APPDATA%\com.dxcqaq.apexdesk\als-api.key` (or supplied at runtime via `APEXDESK_ALS_API_KEY`; see [.env.example](.env.example)) and is **never written to Git, logs, frontend bundles, or compiled binaries**.

### Feature & Data Comparison

| Capability / Data Scope | Without API Key (Out of the Box) | With Free ALS API Key |
| --- | :---: | :---: |
| Live Top 750 Predator Leaderboard (PC / PS4 / Xbox), click-to-profile, live squad tags & filters | Included | Included |
| Live Predator Lobbies & confirmed 2/3-stack squadmates + local observed squad memory | Included | Included |
| Leaderboard player 7D ranked match history, RP curve, grind sessions, Solo/Duo/Trio & split finishes | Included | Included |
| Manual ranked card paste-import + plain-text & `1200×675` anonymous PNG share card export | Included | Included |
| **Any-player real-time lookup by EA ID or numeric UID across PC / PS4 / Xbox / Switch** | Limited numeric UID SSR | **Full Support** |
| **Official EA avatar, panoramic legend banner, full-body portrait cutout, club tag, level/prestige & ban status** | — | **Full Support** |
| **All-Legends tracker gallery (with global percentiles), cosmetic rarities, account & weapon mastery badges** | — | **Full Support** |
| **Expanded career totals (kills, damage, wins, games, headshots, revives, executions, shield damage, K/D)** | — | **Full Support** |
| **Live `#750` Predator RP cutoffs across all 4 platforms + one-click gatekeeper lookup** | — | **Full Support** |
| **4-queue official HD panoramic map rotation timers (Ranked / Pubs / LTM / Wildcard)** | Basic Ranked/Pubs | **Full 4-Queue HD Art** |
| **Live EA / Origin / Crossplay / Console global server status & latency monitor** | — | **Full Support** |

> **Transparency Note on Teammates**: EA's public API does not disclose random historical teammates from standard ranked games. ApexDesk only displays verified squadmate data from two real sources: (1) confirmed `squad_group` stacks currently in live tracked ranked lobbies via `apexranked.com/api/lobbies`, and (2) previously observed stacks cached locally in SQLite. Unknown historical teammates are never fabricated.

---

## Security & Privacy Architecture

- **Strict Credential Isolation**: Personal API keys live solely in `%APPDATA%\com.dxcqaq.apexdesk\als-api.key` (with automatic Windows UTF-8 BOM stripping). Only a masked suffix (`••••••••xxxx`) is ever returned to the UI. Rust's HTTP guard enforces that the `Authorization` header is **only** attached when targeting `https://api.mozambiquehe.re`, with built-in 550ms rate pacing and automatic redaction of 24+ hex tokens, cookies, and file paths in error messages.
- **Hardened CSP & Allowlisted Navigation**: Tauri CSP restricts image origins to verified official CDNs; external links are validated against a strict Rust allowlist to prevent URL injection.
- **Resilient Local Storage**: SQLite (`%APPDATA%\com.dxcqaq.apexdesk\apexdesk.sqlite`) runs transactional migrations (v1 → v4) with WAL mode, `busy_timeout`, and full query indexes, automatically falling back to read-safe in-memory mode if a database file is unreadable or from a newer schema.
- **Clean Git Hygiene**: [.gitignore](.gitignore) blocks `.env`, `*.key`, `*.sqlite`, `*.exe`, `*.msi`, `/dist/`, and `/src-tauri/target/`.

---

## Architecture & Directory Layout

```text
ApexDesk/
├── src/                         # React 18 + TypeScript (Strict) frontend
│   ├── api/                     # Tauri IPC client, types, local timezone & Chinese localization
│   ├── components/              # SafeImage, HD vector icons, RankEmblem, RpTimeline, MatchDrawer
│   ├── features/                # dashboard / leaderboard / lobbies / profile / rotation / history / settings / import / share
│   ├── styles/                  # Obsidian Editorial design system (theme.css / layout.css)
│   └── test/                    # Vitest + Testing Library acceptance test suite
├── src-tauri/                   # Rust + Tauri 2 desktop backend
│   ├── src/
│   │   ├── key_store.rs         # Local AppData API key store (UTF-8 BOM stripping & masked status)
│   │   ├── providers/           # ALS Official API, ApexRanked leaderboard/lobbies/search, maps & import
│   │   ├── service.rs           # Bidirectional cross-linking, multi-name squad matching, TTL caching
│   │   ├── store.rs             # SQLite persistence & Schema v3 observed squad memory
│   │   ├── domain.rs / metrics.rs / error.rs / commands.rs
│   └── icons/                   # 4× supersampled multi-resolution Windows icons (16–256px)
├── docs/                        # Provider matrix, design docs, progress log & high-DPI screenshot
└── samples/ & scripts/          # Regression fixture dataset & verification script
```

---

## Development & Build Guide (Windows 10/11 x64)

### Prerequisites

1. **Node.js 18 LTS+** & `npm`
2. **Rust stable** & **Cargo** (`x86_64-pc-windows-msvc`)
3. **Visual Studio 2022 Build Tools** ("Desktop development with C++" + Windows 10/11 SDK)
4. **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11; bundled installers include `downloadBootstrapper`)

### Verify, Run & Package

```powershell
# 1. Install locked frontend dependencies
npm ci

# 2. Verify regression fixtures
node scripts/verify-samples.mjs

# 3. Frontend typecheck, tests (36 tests) & production build
npm run typecheck
npm test
npm run build

# 4. Rust formatting, strict Clippy (0 warnings) & unit tests (45 tests)
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# 5. Launch desktop app in dev mode
npm run tauri dev

# 6. Build Windows x64 portable executable & installers (NSIS / MSI)
npm run tauri build
```

Release artifacts are generated locally (ignored by Git):
- Portable executable: `src-tauri/target/release/apexdesk.exe`
- NSIS installer: `src-tauri/target/release/bundle/nsis/ApexDesk_0.5.0_x64-setup.exe`
- MSI installer: `src-tauri/target/release/bundle/msi/ApexDesk_0.5.0_x64_en-US.msi`

---

## Disclaimer

ApexDesk is an independent open-source community project and is not affiliated with, endorsed by, or sponsored by Electronic Arts (EA) or Respawn Entertainment. All game assets, legend artwork, map imagery, rank emblems, and trademarks belong to their respective owners.
