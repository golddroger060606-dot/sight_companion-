# Project Rules — Sight Companion

PROJECT: Sight Companion, an assistive web/Android app for blind and
low-vision walkers. A camera on spectacles (ESP32-CAM) streams over Wi-Fi to
the app on the user's PHONE. The phone runs YOLOv8n locally, speaks guidance,
and provides outdoor navigation. No laptop is carried at runtime.

## Non-negotiable rules

1. Safety and honesty over features. Never fabricate results. If the camera,
   detector, GPS or route is unavailable, SAY SO aloud. Never say a path is
   clear or safe.
2. Audio and haptics are the primary interface; screens are secondary.
3. Hazard alerts always outrank navigation and chatter.
4. No secret API keys in the client bundle (anything `VITE_` is public).
5. The app is an aid, not a replacement for a cane or guide dog. It cannot
   detect stairs, curbs, walls, glass doors or holes, and it never decides when
   it is safe to cross a road.
6. Work one phase at a time. After each phase report: what changed, how you
   verified it (commands run, tests passed), and exactly what you could NOT
   verify on a real phone or camera. Do not claim device behavior you did not
   test.
7. Camera sources: ESP32-CAM (primary), USB webcam / phone camera (testing
   only, with a spoken warning). Everything downstream is source-agnostic.
8. Keep: HazardDetection types, priority speech arbiter, user preferences,
   safety watchdog, camera source classes, YOLO worker. Remove the rest as
   directed.