export type HazardSeverity = 'critical' | 'important' | 'info' | 'confirm';

export type AlertPriority = 'Critical' | 'Important' | 'Ambient';

export interface HazardDetection {
  id: string;
  trackId?: string;
  label: string;
  category: 'obstacle' | 'vehicle' | 'person' | 'stairs' | 'curb' | 'door' | 'crossing' | 'hazard' | 'item';
  severity: HazardSeverity;
  distanceMeters: number;
  distanceSource?: DistanceSource;
  direction: 'left' | 'ahead' | 'right' | 'step_up' | 'step_down';
  clockPosition?: number;
  action: 'stop' | 'wait' | 'turn_left' | 'turn_right' | 'continue' | 'step_up' | 'step_down' | 'caution';
  message: string;
  confidence: number;
  timestamp: number;
  deltaMeters?: number;
  isApproaching?: boolean;
  boundingBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

export type VisionDirection = 'left' | 'ahead' | 'right';

export type DistanceSource = 'bbox_estimate' | 'ultrasonic' | 'fused';

export type ExecutionBackend = 'webgpu' | 'wasm-simd-threaded' | 'wasm-simd' | 'initializing' | 'error';

export interface NormalizedBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RawYoloDetection {
  classId: number;
  label: string;
  confidence: number;
  bbox: NormalizedBoundingBox;
}

export interface TrackedObject {
  trackId: string;
  numericId: number;
  classId: number;
  label: string;
  confidence: number;
  bbox: NormalizedBoundingBox;
  direction: VisionDirection;
  clockPosition: number;
  distanceMeters: number;
  distanceSource: DistanceSource;
  isApproaching: boolean;
  approachRateMps: number;
  severity: 'critical' | 'important' | 'info';
  framesTracked: number;
  lastSeenAt: number;
}

export interface DetectorMetrics {
  fps: number;
  inferenceMs: number;
  backend: ExecutionBackend;
  inputSize: number;
  modelInputSize: number;
  reducedPerformanceMode: boolean;
  isDynamicInput: boolean;
  framesProcessed: number;
  framesDropped: number;
  modelLoaded: boolean;
  statusMessage: string;
}

export interface UltrasonicReading {
  distanceMeters: number;
  timestamp: number;
  sensorId?: string;
  beamAngleDeg?: number;
  confidence?: number;
  valid?: boolean;
}

export type AssistantVoiceState = 'IDLE_LISTENING' | 'LISTENING' | 'EXECUTING';

export type FoodOrderStage = string;
export type BookingStage = string;

export interface ChatMessage {
  id: string;
  sender: 'user' | 'gemini';
  text: string;
  timestamp: number;
  actionTaken?: string;
}

export interface VoiceCommandLog {
  id: string;
  timestamp: number;
  transcript: string;
  intent: string;
  confidence: number;
  status: 'processing' | 'executed' | 'cancelled' | 'failed';
  feedbackMessage?: string;
}

export type TaskStatus = 'planned' | 'awaiting_confirmation' | 'running' | 'done' | 'failed' | 'cancelled';

export interface AgentTask {
  id: string;
  intent: string;
  title: string;
  description: string;
  status: TaskStatus;
  stage?: FoodOrderStage | BookingStage | string;
  requiresConfirmation: boolean;
  confirmationDetails?: {
    summary: string;
    itemDetails?: string;
    subtotal?: number;
    tax?: number;
    deliveryOrBookingFee?: number;
    amount?: number;
    currency?: string;
    recipientOrVendor?: string;
    timeEstimate?: string;
    actionRequired: string;
    promptSpokenText?: string;
  };
  backendVerificationPayload?: {
    statusCode: number;
    transactionId: string;
    status: 'SUCCESS' | 'FAILED';
    verifiedAt: number;
  };
  steps: {
    seq: number;
    tool: string;
    status: 'pending' | 'running' | 'done' | 'failed';
    detail: string;
  }[];
  createdAt: number;
  completedAt?: number;
}

export interface EmergencyState {
  isActive: boolean;
  triggeredAt: number | null;
  cancelCountdown: number;
  reason: string;
  coordinates: { lat: number; lng: number } | null;
  contactsNotified: string[];
  caregiverStreamActive: boolean;
}

export interface UserPreferences {
  userName: string;
  visualCondition: 'total_blindness' | 'low_vision' | 'tunnel_vision' | 'legally_blind';
  emergencyContact: {
    name: string;
    phone: string;
    relationship: string;
  };
  preferredWakeWord: string;
  verbosity: 'minimal' | 'standard' | 'detailed';
  speechRate: number;
  units: 'meters' | 'steps' | 'feet';
  voicePin: string;
  theme: 'high-contrast-yellow' | 'high-contrast-white' | 'dark' | 'light';
  autoDescribeInterval: number;
  spatialAudio: boolean;
  hapticFeedback: boolean;
  keepVideoOnDevice: boolean;
  keepAudioOnDevice: boolean;
  safetyAgreed: boolean;
}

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

export interface PrimaryUserSession {
  isRecognized: boolean;
  confidence: number;
  recognizedAt: number | null;
  hasAnnouncedRecognition: boolean;
  lastAnnouncementTimestamp: number | null;
  slidingWindowExpiry: number;
  userId: string;
  userName: string;
}

export interface DetectedItemState {
  label: string;
  category: string;
  lastDistance: number;
  lastDirection: string;
  lastSpokenTime: number;
  lastSpokenDistance: number;
  lastDangerLevel: string;
}
