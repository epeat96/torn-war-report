## Development

This is a **100% static client-only** Astro + React application (`output: 'static'`). Do not introduce server routes, databases, or server-side API key handling.

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

Verify changes before committing:

```
npm run verify
```

## Plain-English Copy Policy

Write all user-facing text (pages, buttons, tooltips, help notes, error messages, and What's New entries) in **plain, everyday 5th-grade English** wherever possible.

- **No unnecessary technical jargon in the UI:** Avoid words normal Torn players do not need to know, such as `IndexedDB`, `localStorage`, `sessionStorage`, `client-only`, `static`, `API v1/v2`, `deflate`, `Base41`, `Alphanumeric`, `columnar binary`, `M3`, `QR v40-L`, `23,648-bit`, `WAI-ARIA`, `payload`, `codec`, `URL hash/fragment`, `hydration`, `sanitized`, or `semver`.
- **Say what it does in plain words:** e.g. say *"saved in this browser"* instead of *"cached in IndexedDB"*, *"stays only until you close this tab"* instead of *"kept in sessionStorage"*, *"runs right in your browser with no outside server"* instead of *"100% static client-only architecture"*, and *"Share Link"* instead of *"Compressed #data URL payload"*.
- **Keep familiar Torn game words and common file types:** Terms Torn players use every day (`Ranked War`, `War ID`, `Xanax`, `Chain`, `Respect`, `Retaliation`, `Armory`, `Vault`, `TCT`) and common file names (`PDF`, `PNG`, `.mp4`, `Excel`, `CSV`) are fine.
- **UTC -> TCT:** Always display and refer to times as **TCT** (Torn City Time), never `UTC`. They are the same timezone, and Torn players are familiar with `TCT` rather than `UTC`.

## What's New / Release Notes Policy

Every new feature, user-facing change, or notable fix must have an entry in `src/lib/changelog.ts` (rendered on `/whats-new` and surfaced via the once-per-version release toast).

- Multiple accumulated changes may be batched into a single release entry, **but every deploy must include at least one new entry** in `CHANGELOG_RELEASES` (with a bumped semver version when publishing a new edition so `APP_VERSION` advances cleanly).
- Keep entries written in plain, friendly user-facing English (following the Plain-English Copy Policy above) with accurate categories (`new`, `updated`, `fixed`, or `migration`) and newest-first ordering.
