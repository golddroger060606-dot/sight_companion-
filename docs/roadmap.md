# Roadmap: Deferred Features

The following features have been deferred and hidden from the primary user interface but are preserved here for future implementation.

## Feature List
- **Food Ordering**: Integrated delivery service searching and checkout.
- **Bookings**: Hotel and transport reservation management.
- **Caregiver Dashboard**: Remote monitoring and activity logs for caregivers.
- **Agent Task Panel**: Detailed breakdown of multi-step background tasks.
- **Meta Glasses Simulator**: Specialized integration for hardware-specific vision streaming.

## Deferred Types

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
