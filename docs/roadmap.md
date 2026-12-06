# Roadmap: Deferred / Removed Features

The following features were removed from the codebase during the Phase 1
cleanup to keep the first release focused on the core safety loop
(camera -> on-device YOLOv8n -> speech/haptics -> navigation -> emergency).
They are preserved here so the ideas are not lost and can be reintroduced
deliberately later.

## Removed in Phase 1
- **Meta Glasses HUD / Simulator**: `MetaGlassesHud` component, the
  `DeviceStatus` "meta_glasses" source toggle, touchpad gesture handlers
  (single / double / long-press), and the Meta smart-glasses onboarding text.
  The app now targets the ESP32-CAM (primary) and phone/USB camera (testing)
  sources only. A real Meta glasses bridge can be added later behind the
  existing source-agnostic camera classes.
- **Caregiver Dashboard**: `CaregiverDashboard` component and the
  `CaregiverLog` activity feed. Remote caregiver monitoring, check-in pings,
  and the safety telemetry log were removed. The emergency SOS flow (with
  countdown and cancel) is intentionally kept.
- **Agent Task Panel**: `AgentTaskPanel` component plus the in-app task list
  and confirm/cancel handlers. Multi-step background task tracking was
  removed. The NLU planner may still return `order_food` / `book_ride` /
  `create_task` intents; without the task panel these now fall through to the
  spoken chat response instead of creating a task.

## Still deferred (never shipped)
- **Food Ordering**: Integrated delivery service searching and checkout.
- **Bookings**: Hotel and transport reservation management.

## Deferred Types (for reference when reintroducing)

```typescript
export type FoodOrderStage = 'SEARCH' | 'SELECT' | 'CHECKOUT' | 'USER_PAYMENT_PROMPT' | 'CONFIRMATION';

export type BookingStage = 'SEARCH' | 'SELECT' | 'PREPARE_BOOKING' | 'USER_CONFIRMATION_PROMPT' | 'CONFIRMATION';

export interface DeviceStatus {
  activeSource: 'camera' | 'meta_glasses';
  isGlassesConnected: boolean;
  glassesModel: string;
  batteryLevel: number;
  temperatureState: 'normal' | 'warm' | 'hot';
  fps: number;
  streamResolution: string;
  connectionQuality: 'excellent' | 'good' | 'degraded' | 'offline';
}

export interface CaregiverLog {
  id: string;
  timestamp: number;
  eventType: 'hazard' | 'emergency' | 'task' | 'location_update' | 'check_in';
  title: string;
  severity?: 'critical' | 'warning' | 'info';
  locationName: string;
  lat: number;
  lng: number;
  details: string;
}
```