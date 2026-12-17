# Model configuration (model slot)

Sight Companion runs detection entirely on-device with a YOLOv8n ONNX model
(`public/models/yolov8n.onnx`) inside `src/workers/yoloDetector.worker.ts`.
The detector is behind a fixed input/output contract, so swapping the model
file is the primary migration step.

To go further — replacing yolov8n with a custom-trained model (e.g. potholes,
open drains, poles, steps, auto-rickshaws, cattle, speed breakers) — edit
`public/model-config.json` instead of touching code.

## Config file: `public/model-config.json`

A JSON file served from the app origin. On startup
(`src/services/modelConfig.ts`) it is fetched with cache-busting. If the file
is missing, invalid, or unparseable, the app falls back silently to the
embedded YOLOv8n COCO-80 defaults and records a diagnostic.

### Top-level fields

| Field | Type | Required | Description |
|---|---|---|---|
| `model.name` | string | no | Display name of the model (diagnostics only) |
| `model.inputSize` | number | no | Tensor input size, e.g. 640 |
| `model.labels[]` | string | yes | Ordered class-id → label list. The index of a label is its class id. The app never claims detection of any class absent from this list. |
| `classes.vehicle[]` | string | no | Labels treated as vehicles (earlier announcement, vehicle TTC rules) |
| `classes.person[]` | string | no | Labels treated as persons (person TTC rules) |
| `referenceSizes` | object | no | Real-world reference dimensions per class, keyed by label: `{ "heightM": number, "widthM": number }`. Used for bounding-box distance estimation: `distance ≈ (refHeight × focalFactor) / boxHeight`. Classes without an entry fall back to a generic default. |
| `userSpeed.defaultMps` | number | no | Default walking speed when GPS/step speed is unknown (m/s) |
| `userSpeed.minMps` / `userSpeed.maxMps` | number | no | Clamp bounds for walking speed (default 0.5 / 2.0 m/s) |
| `severity.*` | object | no | Time-to-contact severity thresholds (seconds and metres) |
| `hysteresis.*` | object | no | Alert hysteresis parameters |
| `freeSpace.*` | object | no | Experimental free-space layer settings |
| `vehicleAnnounceMaxDistanceM` | number | no | Max range (m) from which vehicles are announced |

### Severity thresholds

Warnings are based on time-to-contact (TTC = distance / closing speed), not
distance alone. Closing speed = user walking speed + object approach rate.

| Key | Default | Meaning |
|---|---|---|
| `severity.personObstacleAheadCriticalTtcSec` | 3 | Person/obstacle ahead: critical if TTC ≤ this |
| `severity.personObstacleAheadImportantTtcSec` | 6 | Person/obstacle ahead: important if TTC ≤ this |
| `severity.vehicleAheadCriticalTtcSec` | 6 | Vehicle ahead: critical if TTC ≤ this |
| `severity.vehicleAheadImportantTtcSec` | 10 | Vehicle ahead: important if TTC ≤ this |
| `severity.obstacleAheadMinDistanceCriticalM` | 1.5 | Any obstacle ahead closer than this is always critical |
| `severity.flankCriticalM` | 0.9 | Left/right obstacle closer than this is critical |
| `severity.flankApproachingCriticalM` | 1.5 | Left/right obstacle closer than this is critical when approaching |
| `severity.flankImportantM` | 1.8 | Left/right obstacle closer than this is important |

### Hysteresis (alerts neither flicker nor arrive late)

| Key | Default | Meaning |
|---|---|---|
| `hysteresis.escalationHoldFrames` | 2 | A raw severity must hold in at least this many of the last `historyFrameCount` frames before escalating |
| `hysteresis.historyFrameCount` | 3 | Size of the raw-severity history window (frames) |
| `hysteresis.minHoldMs` | 1000 | Minimum time a severity is held before it may drop |

### Free-space (experimental, off by default)

| Key | Default | Meaning |
|---|---|---|
| `freeSpace.enabledByDefault` | false | Master switch; off by default |
| `freeSpace.centralMinX` / `freeSpace.centralMaxX` | 0.33 / 0.67 | Normalised x-range of the central corridor band |
| `freeSpace.importantTtcSec` | 6 | TTC below which "Something ahead, about X metres" is spoken |

### Example

```json
{
  "model": { "name": "yolov8n-custom", "inputSize": 640 },
  "labels": [
    "person", "car", "truck", "bus", "motorcycle", "bicycle",
    "pothole", "open drain", "pole", "step", "auto-rickshaw", "cattle", "speed breaker"
  ],
  "classes": { "vehicle": ["car", "truck", "bus", "motorcycle", "bicycle", "auto-rickshaw"], "person": ["person", "cattle"] },
  "referenceSizes": {
    "person": { "heightM": 1.7, "widthM": 0.5 },
    "car": { "heightM": 1.5, "widthM": 1.85 },
    "pothole": { "heightM": 0.1, "widthM": 0.5 },
    "pole": { "heightM": 3.0, "widthM": 0.2 }
  },
  "userSpeed": { "defaultMps": 1.0, "minMps": 0.5, "maxMps": 2.0 },
  "severity": {
    "personObstacleAheadCriticalTtcSec": 3,
    "personObstacleAheadImportantTtcSec": 6,
    "vehicleAheadCriticalTtcSec": 6,
    "vehicleAheadImportantTtcSec": 10,
    "obstacleAheadMinDistanceCriticalM": 1.5,
    "flankCriticalM": 0.9,
    "flankApproachingCriticalM": 1.5,
    "flankImportantM": 1.8
  },
  "hysteresis": { "escalationHoldFrames": 2, "historyFrameCount": 3, "minHoldMs": 1000 },
  "freeSpace": { "enabledByDefault": false, "centralMinX": 0.33, "centralMaxX": 0.67, "importantTtcSec": 6 },
  "vehicleAnnounceMaxDistanceM": 15
}
```

## Honesty rules

- The app only announces labels present in `model.labels`. It never claims
  detection of a class the loaded model does not include.
- The free-space layer never says the path is clear: `null` (unobserved) is
  deliberately not reported as clear, because monocular boxes cannot detect
  glass doors, thin poles, holes, or drop-offs.
- The ultrasonic bridge remains the preferred central-beam distance when a
  fresh reading is available.

## Tests

- `src/services/__tests__/objectTracker.test.ts` — TTC-based severity,
  escalation hysteresis (2 of 3 frames), 1 s drop lock, tracker ID stability.
- `src/eval/replayHarness.test.ts` — replay tool on a ground-truth CSV
  (`scripts/gt_sample.csv`) reporting time to first warning, warning lead time,
  false alerts per minute, missed hazards, and FPS. All replay results are
  synthetic simulations; no real camera or video was available to verify them.
