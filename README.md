# Trade Guardian UI

React + TypeScript + Vite application. It contains separate NIFTY and GOLDM paper replay panels, read-only SAHI contract selection and historical candles, paired CE/PE CSV upload, replay results/timeline, saved report journal, discipline summary, and strategy settings.

The live monitor pages are intentionally signal-disabled: they do not poll prices, track open positions, or submit, modify, or cancel orders. The UI will not claim live monitoring is active while no live worker is connected.

## Commands

- `npm run dev` — local development UI.
- `npm run typecheck` — TypeScript check.
- `npm run build` — production build.

Set `VITE_API_URL` to the backend origin when it differs from `http://localhost:4000`.
