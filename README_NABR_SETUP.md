# Jemal Quran — Nabr AI Live

For **Vercel deployment**, follow [`README_VERCEL_NABR.md`](./README_VERCEL_NABR.md). The Vercel package now uses a Vercel Node.js WebSocket Function at `/api/nabr` (Fluid Compute required).

For a **standalone Node.js host** such as Render or Railway, the original `server.js` and `render.yaml` are retained. Set `NABR_API_KEY` and `(no app access code required)` as private environment variables and run `npm install` followed by `npm start`.

Never put a real API key or access code in browser JavaScript, GitHub, or a public ZIP. See `.env.example` for variable names only.
