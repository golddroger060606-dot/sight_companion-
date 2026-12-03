# ESP32-CAM Firmware Camera Contract

The ESP32-CAM firmware used in the SightCompanion device must implement the following HTTP endpoints and CORS headers to ensure robust compatibility with the web app.

## CORS Headers
All HTTP responses from the ESP32-CAM must include the header:
```http
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, OPTIONS
Access-Control-Allow-Headers: *
```

## Endpoints

### 1. Status
- **URL**: `GET http://<host>/status`
- **Response**: JSON object indicating device identity, firmware version, battery, and signal strength.
- **Example Response**:
```json
{
  "device": "sightcam",
  "fw": "1.2",
  "battery": 85,
  "rssi": -58
}
```
- Note: `battery` may be an integer (0-100) or `null`. `rssi` is signal strength in dBm.

### 2. Single Frame Capture (Primary)
- **URL**: `GET http://<host>/capture`
- **Response**: Binary JPEG image (`image/jpeg`).
- **Usage**: Polled sequentially in a loop targeting 8-10 fps for maximum reliability and frame freshness.

### 3. MJPEG Stream (Optional Secondary)
- **URL**: `GET http://<host>:81/stream`
- **Response**: Multipart MJPEG boundary stream (`multipart/x-mixed-replace`).
- **Usage**: Read via `fetch` + `ReadableStream` parsing JPEG frames.
