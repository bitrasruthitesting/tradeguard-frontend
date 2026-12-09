# SAHI Trade Guardian frontend

React + Vite trader-facing dashboard for prioritized risk alerts, live positions, P&L, order activity, discipline prompts, paper replay, and a guarded NIFTY live strategy plan. Live order submission is controlled by the backend/VPS and requires a separate daily confirmation.

## Local setup

1. Start the [backend](../backend/README.md).
2. Run `npm install`, then `npm run dev`.
3. To use a non-default backend URL, set `VITE_API_URL` in a local `.env` file.

When the backend is not configured, the dashboard shows sample preview data. Preview data is illustrative and is not market information. A read-only preview never submits orders. The live-plan controls are available only when the backend has explicitly enabled live orders and the user supplies the private arm key configured on that backend.
