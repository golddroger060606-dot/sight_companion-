# Decisions

Architecture and policy decisions are recorded here as lightweight ADRs so the
reasoning is not lost. Newest first.

## ADR-001: Object detector licensing (Ultralytics YOLOv8)

**Status:** Accepted (provisional — must be re-confirmed before any public or
network distribution)

**Context:** The app runs object detection on-device with a YOLOv8n ONNX model
(`public/models/yolov8n.onnx`) loaded by `onnxruntime-web`. Ultralytics YOLOv8
(and the Ultralytics runtime/weights) are licensed under **AGPL-3.0**. AGPL-3.0
is a strong copyleft license: if the software is distributed, or even offered
over a network, the corresponding complete source (including any modifications)
must generally be made available under AGPL-3.0. For a safety-critical assistive
app that may be shipped to users or hosted, this is a significant obligation.

**Options considered:**
1. **Comply with AGPL-3.0** — keep YOLOv8n, publish complete corresponding
   source and model provenance under AGPL-3.0.
2. **Buy a commercial Ultralytics license** — removes the copyleft obligation
   but adds cost.
3. **Switch to an Apache-2.0 / MIT-licensed detector** — e.g. an Apache-2.0
   model such as YOLOX, or another permissively licensed ONNX detector, so the
   app can be distributed under its own terms.

**Decision:** For the current development phase we keep **YOLOv8n under
AGPL-3.0** and **comply**: the model file and its Ultralytics origin are kept
in-repo, and any distributed build must offer the corresponding source under
AGPL-3.0. Before any public launch or hosted/network release, we will either
(a) finalize AGPL-3.0 compliance, (b) purchase a commercial license, or
(c) replace the model with a permissively licensed (Apache-2.0/MIT) detector.
The detector is loaded behind a single worker (`src/workers/yoloDetector.worker.ts`)
and a fixed input/output contract, so swapping the model file is the primary
migration step.

**Consequences:** No legal review has been performed. This entry is an
engineering decision record, not legal advice. Re-confirm with counsel before
distribution.

---

## ADR-002: Provider API keys are server-side only (no VITE_* secrets in client)

**Status:** Accepted

**Context:** A pre-flight scan found a real Google Maps API key
(`AIzaSy...`) stored as `VITE_GOOGLE_MAPS_API_KEY` in `.env` and baked into the
production client bundle (`dist/assets/*.js`), and transmitted from the client
via `X-Goog-Api-Key` to Google Geocoding / Routes. Anything prefixed `VITE_` is
inlined into the public JavaScript by Vite and must be treated as EXPOSED.

**Decision:** The client never holds a provider key for geocoding, routing,
language understanding, or scene description. Those calls go to server-side
Vercel functions (`/api/geocode`, `/api/route`, `/api/nlu`, `/api/describe`,
`/api/preflight`) that read keys from Vercel server environment variables
(`GOOGLE_MAPS_API_KEY`, `GEMINI_API_KEY`) — never `VITE_*` — with basic per-IP
rate limiting. The only key that may legitimately stay in the client is an
optional map-tile key (`VITE_GOOGLE_MAPS_API_KEY` for the Google Map view), and
only if restricted by HTTP referrer (web) and/or Android package name + SHA-1
certificate fingerprint, and API-restricted to the Maps JavaScript API.

**Consequences:** The exposed key must be revoked in Google Cloud Console and
replaced (owner action below). `npm run preflight` fails the build if any secret
pattern or baked-in `VITE_*KEY` appears in `dist/`. `.env*` is gitignored and
`.env.example` contains names only.

**Owner action (before Stage 0):**
1. The exposed key text was removed from this document: `[REVOKED KEY REMOVED]`.
   Revoke/delete the exposed key in Google Cloud Console → APIs & Services →
   Credentials. It is already considered compromised — do not paste it anywhere
   or commit it. If the repository was pushed, purge the key from git history
   (e.g. git-filter-repo / BFG) and rotate any downstream services.
2. Create a new server-side key (restrict to Geocoding API + Routes API), set it
   as `GOOGLE_MAPS_API_KEY` in Vercel project Settings → Environment Variables
   for Production and Preview, then redeploy (env var changes apply only to new
   deployments).
3. Set `GEMINI_API_KEY` in the same Vercel server variables if online Gemini
   chat / scene description is desired (the app works fully without it).
4. Confirm to resume Stage 0.

---

## ADR-003: Walking route provider (awaiting owner decision)

**Status:** Proposed — awaiting owner choice

**Context:** The Gemini key only powers language understanding and scene
description; it does NOT provide walking routes, geocoding, or place search. The
app must not silently rely on the public OSRM demo server in production.

**Options:**
1. **Managed Google Routes API** (with `GOOGLE_MAPS_API_KEY`) — easiest ops,
   production-grade walking routes, requires a Google Cloud billing account and
   key restriction.
2. **Mapbox** (Directions API, walking profile) — requires a Mapbox account +
   access token.
3. **OpenRouteService** — requires an ORS account + API key.
4. **Self-hosted Valhalla or GraphHopper** — full data/control, self-operated
   infrastructure, no provider key needed from the client.

**Decision:** [OWNER: record the chosen provider here, e.g. "Managed Google
Routes API via GOOGLE_MAPS_API_KEY" or "Self-hosted Valhalla"]

**Next step:** Owner confirms the routing provider; then sets the required
server key/account and updates this ADR status to Accepted.
