# Jemal Quran — Nabr AI Live Hifz

This package adds **Nabr AI live recitation checking** to the existing Jemal Quran PWA. It keeps the Qurani.ai API key on the Node server; it is not embedded in the browser files.

## What is added
- A separate **Nabr AI Live** button in the Hifz screen.
- Live microphone streaming to Nabr using the documented 16 kHz mono WAV / MessagePack protocol.
- Live memorization, skipped-word, substitution, tajweed, and phonetic feedback.
- A server-side WebSocket proxy so the Qurani.ai key is not shipped to the browser.

## Required setup
1. You need an active Nabr subscription and API key from https://qurani.ai/en/dashboard (Nabr is a subscription feature).
2. Deploy this project as a **Node Web Service** (Render, Railway, or another host that supports WebSocket upgrades). Do **not** deploy this WebSocket version as a static-only site or a Vercel serverless function; those do not provide the required persistent WebSocket upgrade proxy.
3. Set these server environment variables in the hosting dashboard:
   - `NABR_API_KEY` = your private Qurani.ai API key.
   - `APP_ACCESS_CODE` = a separate long private password you choose. This prevents strangers from using your Nabr credits.
4. Build command: `npm install`
5. Start command: `npm start`
6. Open the deployed app URL over HTTPS, open Hifz, then tap **Nabr AI Live** and enter the `APP_ACCESS_CODE` you configured. Allow microphone access.

## Local run
```bash
cp .env.example .env
# Edit .env with your real values. Do not upload .env to GitHub.
npm install
# Set variables in your shell or use a process manager that loads .env
NABR_API_KEY='your-key' APP_ACCESS_CODE='your-private-code' npm start
```

## Important
- Never put your API key in `index.html`, `hifz.js`, GitHub, or a public ZIP. Enter it only in the hosting provider's private Environment Variables. Do not send it in ChatGPT.
- In the Qurani.ai dashboard, review **Dashboard → Settings → Help improve Nabr** and turn it off if you do not want recordings used to improve the model.
- Nabr AI checks recitation in real time; it needs an internet connection and a supported modern browser with microphone permission. The existing local speech-recognition Hifz button remains available as a separate option.
- If the API key is invalid/expired or subscription credits are exhausted, Nabr will reject the connection.
