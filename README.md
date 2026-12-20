# Torn War Report

A free, open-source, **client-only** Ranked War report and payout calculator for **any** [Torn](https://www.torn.com) faction.

Extracted and stripped down from [rosharan-palanaeum](https://github.com/epeat96/rosharan-palanaeum) into a static site with **zero backend, zero database server, and zero API key storage on any third-party server**.

## Features & Design Goals

- **Works for any Torn faction:** Connect with a Limited Access API key (with Faction API access) — requests go directly from your browser to `https://api.torn.com/v2/...` using `Authorization: ApiKey <key>`.
- **Opt-in local browser storage (IndexedDB):** Optionally cache fetched wars, reports, and custom scoring presets in your browser with explicit permission and one-click local data clearing. API keys stay in memory / `sessionStorage` by default.
- **Complete Ranked War breakdown:**
  - Internal war hits (won, lost, interrupted) — works even while a war is still in progress
  - Valid external chain hits (chain groups that hit a war bonus) vs. other outside hits
  - Hits received (including stealthed enemy war attacks)
  - Friendly (defensive) & enemy (offensive) revives via `/v2/faction/revivesFull`
  - War assists (separating verified assists from interrupted/outside assists)
  - Defensive hospitalizations, share tiers, local payout calculator, charts, accolades, and CSV export

## Tech Stack

- **Static site:** Astro (`output: 'static'`) + React 19 + TypeScript
- **UI & Charts:** Tailwind CSS 4 + DaisyUI 5 + Recharts
- **Hosting:** Any static host (GitHub Pages, Cloudflare Pages, Netlify) at $0/mo

## Development

```bash
npm install
npm run dev      # Start local dev server at http://localhost:4321
npm run check    # Type-check Astro & TypeScript
npm test         # Run unit tests
npm run build    # Build static site into dist/
npm run verify   # Run check + test + build
```

## Project Layout

```text
src/
  layouts/BaseLayout.astro          Static page shell
  pages/index.astro                 Main entry page
  components/war/                   Tables, charts, KPI tiles, financial breakdown UI
  components/ui/                    Shared icon primitives
  lib/
    warMetrics.ts                   Attack, revive, loss & share-tier calculations
    warConfig.ts                    Default scoring weights, tiers & rank floors
    import-mappers.ts               Torn API v2 attack & revive row mappers
    torn-pagination.ts              Safe Torn API cursor validation helpers
    payout-calculation.ts           Ordered payout & share allocation math
    payout-financial-*.ts           Financial input & breakdown helpers
    csv-war-report.ts               CSV export builder
    accolades.ts                    Victory / defeat war accolades
tests/                              Pure unit tests for metrics, pagination, CSV, payouts & charts
```

## Disclaimer

This tool is an independent, fan-made utility for Torn. Your API key is never transmitted to or stored by any server other than Torn's official API (`api.torn.com`).
