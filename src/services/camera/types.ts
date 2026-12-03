export type CameraState = 'stopped' | 'connecting' | 'connected' | 'stale' | 'lost' | 'error';

export interface CameraStatus {
  state: CameraState;
  fps: number;
  lastFrameAgeMs: number;
  resolution: string;
  battery?: number | null;
  rssi?: number | null;
}

export interface CameraSource {
  start(): Promise<void>;
  stop(): Promise<void>;
  getFrame(): ImageBitmap | null;
  status(): CameraStatus;
  onStateChange?: (state: CameraState) => void;
}

export type ConnectionMode = 'Phone hotspot' | 'Camera Wi-Fi';
