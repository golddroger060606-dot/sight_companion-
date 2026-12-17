# Emergency (SOS) behavior — web app vs Android app

## Honest design

Sight Companion never claims an emergency action completed unless it has been
confirmed. The app cannot silently call anyone and cannot silently send an SMS.
When the user triggers SOS (header SOS button, or "help me" by voice):

1. A 5-second spoken cancel countdown runs ("SOS in N seconds. Say cancel to
   stop."). Tapping Cancel or saying "Cancel" aborts before anything is opened.
2. After the countdown, the phone dialer is opened prefilled with the user's
   country emergency number. The app speaks: **"Opening the phone dialer. Press
   the green call button."** The user must press the green call button
   themselves — the app never places the call.
3. An SMS/share message with a Google Maps link to the current device location
   is prepared and the share sheet (or an `sms:` link) is opened. The app speaks
   what was opened — never that the message was sent. The user must tap Send
   themselves.

Emergency contacts and the emergency number are entered in Settings, stored on
the device only (localStorage), and require explicit consent. The default
emergency number is 112 (India).

## What a web app can and cannot do

| Action | Web app (Vite / PWA / phone browser) | Android app (Capacitor WebView) |
|---|---|---|
| Read current location (Geolocation API) | Yes, with user permission | Yes, with user permission |
| Open phone dialer via `tel:` link | Yes — but may navigate the current tab away or be ignored by desktop browsers; on mobile it typically opens the dialer | Yes via `tel:` link, but the Capacitor phone-call plugin is more reliable |
| Silently place a call without user interaction | **No** — not possible | **No** — Android requires the user to press the call button |
| Open share sheet (Web Share API) | Only if the browser supports it (Android Chrome/WebView usually does) | Yes via Web Share or Capacitor share plugin |
| Open SMS draft via `sms:` link | Yes — may navigate the tab away | Yes via `sms:` link or Capacitor SMS plugin |
| Silently send an SMS | **No** — not possible | **No** — Android requires user confirmation per SMS |
| Run in the background after the user leaves the app | **No** | Limited — Android background restrictions apply |
| Confirm a message was delivered | **No** | Only if a server-side SMS provider returns a delivery receipt |

## Server-side automated alerts (optional, later)

Automated alerts via an SMS provider may be added server-side only, only with
explicit user consent, and the app may say "sent" only after the provider
confirms delivery. Until then, the app speaks only what it has actually opened.

## Never say

Do not speak, display, or log as completed: "alert dispatched", "calling",
"sharing live location", "message sent", "contacts notified", or any variant
claiming the call or SMS went out, unless a real delivery confirmation exists.

## What needs a real device

- Whether `window.open('tel:...', '_blank')` opens the dialer without navigating
  the tab away on the target Android WebView — verify on the actual phone.
- Web Share API availability and `sms:` link handling on the target WebView.
- Geolocation permission prompt behavior and location accuracy outdoors.
- Speech synthesis volume and clarity through the phone speaker/headset.
- Capacitor phone-call / SMS plugins (if added for the Android build) behave as
  described here; the current web build uses `tel:` / `sms:` links only.
