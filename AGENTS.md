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
