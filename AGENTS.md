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

## What's New / Release Notes Policy

Every new feature, user-facing change, or notable fix must have an entry in `src/lib/changelog.ts` (rendered on `/whats-new` and surfaced via the once-per-version release toast).

- Multiple accumulated changes may be batched into a single release entry, **but every deploy must include at least one new entry** in `CHANGELOG_RELEASES` (with a bumped semver version when publishing a new edition so `APP_VERSION` advances cleanly).
- Keep entries written in clear user-facing language with accurate categories (`new`, `updated`, `fixed`, or `migration`) and newest-first ordering.
