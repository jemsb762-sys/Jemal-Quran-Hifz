# Jemal Quran — Vercel + Nabr AI Live

## What changed
- The static PWA files are at the project root, so Vercel serves the app from `/`.
- `api/nabr.ts` is a Vercel Node.js WebSocket Function at `/api/nabr`.
- `hifz.js` connects to `/api/nabr` and still sends MessagePack binary audio frames.
- The Qurani.ai API key is read only by the server from `NABR_API_KEY`.
- The existing `server.js` / `render.yaml` deployment can still be used separately; this Vercel package does not depend on the standalone server.

## Deploy to Vercel
1. Upload this folder to a Git repository, or import the extracted folder into a new Vercel project.
2. In Vercel, set the project Root Directory to this folder (the folder containing `package.json`, `index.html`, and `api/`).
3. Use the **Other** framework preset. No build command is needed; install command can be `npm install`.
4. `vercel.json` explicitly enables **Fluid Compute**. Vercel WebSocket Functions require it.
5. In **Project → Settings → Environment Variables**, add:
   - `NABR_API_KEY` — your private Qurani.ai API key.
   - `APP_ACCESS_CODE` — a separate long, private password of your choice.
   Apply them to Production and Preview as needed, then redeploy after changing variables.
6. Deploy. Open the HTTPS deployment and open Hifz → Nabr AI Live. No API key or access code is requested in the app.

## Important operational notes
- This WebSocket endpoint is `/api/nabr`; it is not `/nabr`.
- Vercel WebSocket connections are tied to a Function instance and close when the Function reaches its maximum duration. The Hifz client should start a new Nabr session if a connection is closed; very long recitation sessions may need to be restarted.
- If Qurani.ai rejects the upstream connection, the client close reason and Vercel Function logs now include the upstream HTTP status/error. Verify `NABR_API_KEY` is the exact active key and that its account has an active Nabr subscription/credits.
- Do not add real `.env` files, API keys, or access codes to GitHub or the ZIP.
- The Qurani.ai API key stays server-side in `NABR_API_KEY`; the app does not ask users to enter it. This no-login endpoint can be used by anyone who knows its URL, so monitor usage and provider costs.

## Local note
This Vercel Function uses the Vercel WebSocket runtime and is intended to be tested on Vercel. The original `server.js` remains available for a standalone Node host such as Render.
