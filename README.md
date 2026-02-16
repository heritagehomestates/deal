# Deal Gates (offline-capable)

## What it does
- Mobile-first deal evaluator using a 7-gate framework.
- Partner Mode locks assumptions and forces structured inputs.
- Admin Mode unlocks assumptions and allows decision override (with required reason).
- Saves deals to localStorage.
- Works offline after first load (service worker caches static assets).

## Run locally
From this folder:

```bash
node server.js
```

Open:
- http://localhost:5173

## Tests

```bash
node tests.js
```

## Notes
- Profit is labeled as an estimate.
- Gate 1 ARV confidence is user-provided (no comps fetching).
