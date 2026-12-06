# Sight Companion

Sight Companion is an assistive vision and real-time navigation application designed to support blind and low-vision travelers with spatial awareness, object recognition, hazard alerts, and emergency support.

It is an **assistive aid, not a replacement for a cane or guide dog.** It cannot detect stairs, curbs, walls, glass doors or holes, and it never decides when it is safe to cross a road. Spoken output never claims a path is clear.

## Features

- **On-Device Hazard Detection & Spatial Audio**: Runs YOLOv8n locally on the phone and delivers directional alerts with per-object cooldowns. Works with no network and no API keys.
- **Optional Online Scene Description**: On an explicit user request, when online, a server-side function returns a short factual description. If unavailable, the app says so and local detection continues.
- **Real-Time GPS Navigation**: Step-by-step turn guidance optimized for accessibility.
- **Emergency SOS & Caregiver Alerts**: Quick-trigger emergency mode with countdown safety and location broadcasting.
- **Safety Watchdog**: Speaks a camera-lost warning immediately and repeats every 10 s, announces recovery, and warns on low battery / weak Wi-Fi with cooldowns.

## Tech Stack

- **React 19 & Vite**
- **Tailwind CSS & Motion**
- **TypeScript**
- **ONNX Runtime Web (YOLOv8n)** for local detection
- **Google GenAI SDK** — server-side only, via `/api` serverless functions

## API keys (server-side only)

The Gemini key is **never** shipped to the client. It is read from the server
environment variable `GEMINI_API_KEY` inside the `/api` serverless functions:

- `/api/describe` — optional scene description (`gemini-3.8-flash`)
- `/api/nlu` — open-ended conversational fallback (`gemini-3.8-flash`)
- `/api/maps` — Google Maps grounded place search (`gemini-3.8-flash`)

The client only calls these when online and, for scene description, only on a
user request. **The app works fully with no Gemini key at all** — core
detection, speech, and commands use the local fallback. See `.env.example`.

> Note: `gemini-2.0-flash` was shut down on 2026-06-01; the functions use the
> current `gemini-3.8-flash` model.

## Development

```bash
npm install
npm run dev      # Vite dev server on :3000
npm run build    # production build
npm run lint     # tsc --noEmit typecheck
npm test         # run unit tests (vitest)
```

The `/api` functions run on Vercel (or `vercel dev`). Under plain `vite dev`
they are not served, so the optional online features report as unavailable and
the app continues with local detection.