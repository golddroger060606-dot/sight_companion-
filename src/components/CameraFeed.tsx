import React, { useEffect, useRef, useState } from 'react';
import {
  EyeOff,
  AlertTriangle,
  ShieldCheck,
  Wifi,
  Settings,
  Cpu,
  Gauge,
  Battery,
  Radio,
} from 'lucide-react';
import type {
  HazardDetection,
  TrackedObject,
  DetectorMetrics,
  UltrasonicReading,
} from '../types/sightCompanion';
import { CameraSource, CameraStatus, CameraState } from '../services/camera/types';
import { EspCamSource } from '../services/camera/EspCamSource';
import { DeviceCamera } from '../services/camera/DeviceCamera';
import { CameraDiscovery } from '../services/camera/CameraDiscovery';
import { CameraPairingModal, ConnectionMethod } from './CameraPairingModal';
import { speechArbiter } from '../services/audioService';
import { localVisionEngine } from '../services/localVisionEngine';
import { formatSpokenDistance } from '../services/distanceEstimator';

interface CameraFeedProps {
  isActive: boolean;
  activeHazards: HazardDetection[];
  trackedObjects: TrackedObject[];
  detectorMetrics: DetectorMetrics;
  ultrasonicReading: UltrasonicReading | null;
  onRegisterSnapshotGetter: (getter: () => string) => void;
  onCameraStatusChange?: (
    status: CameraStatus,
    sourceType: 'esp32' | 'dev_device',
    host: string
  ) => void;
  isSearchingObject?: string | null;
  isPairingOpen?: boolean;
  onTogglePairing?: (open: boolean) => void;
}

function formatBackendLabel(backend: DetectorMetrics['backend']): string {
  switch (backend) {
    case 'webgpu':
      return 'WebGPU';
    case 'wasm-simd-threaded':
      return 'WASM SIMD+Threads';
    case 'wasm-simd':
      return 'WASM SIMD';
    case 'error':
      return 'Model Error';
    default:
      return 'Loading Model…';
  }
}

export const CameraFeed: React.FC<CameraFeedProps> = ({
  isActive,
  activeHazards,
  trackedObjects,
  detectorMetrics,
  ultrasonicReading,
  onRegisterSnapshotGetter,
  onCameraStatusChange,
  isSearchingObject,
  isPairingOpen: externalIsPairingOpen,
  onTogglePairing: externalOnTogglePairing,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraSourceType, setCameraSourceType] = useState<'esp32' | 'dev_device'>('esp32');
  const [cameraState, setCameraState] = useState<CameraState>('stopped');
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>({
    state: 'stopped',
    fps: 0,
    lastFrameAgeMs: 9999,
    resolution: '640x480',
  });
  const [localIsPairingOpen, setLocalIsPairingOpen] = useState(false);
  const isPairingOpen = externalIsPairingOpen ?? localIsPairingOpen;
  const setIsPairingOpen = externalOnTogglePairing ?? setLocalIsPairingOpen;
  const [espHost, setEspHost] = useState<string>(() => CameraDiscovery.getLastKnownHost() || '192.168.4.1');
  const [captureMethod, setCaptureMethod] = useState<ConnectionMethod>('poll');

  const sourceRef = useRef<CameraSource | null>(null);
  const renderLoopRef = useRef<number | null>(null);
  const onStatusChangeRef = useRef(onCameraStatusChange);

  useEffect(() => {
    onStatusChangeRef.current = onCameraStatusChange;
  }, [onCameraStatusChange]);

  // Initialize camera source
  useEffect(() => {
    const src =
      cameraSourceType === 'esp32'
        ? new EspCamSource(espHost, captureMethod)
        : new DeviceCamera();
    sourceRef.current = src;

    src.onStateChange = (state) => {
      setCameraState(state);
      const latestStatus = { ...src.status(), state };
      setCameraStatus(latestStatus);
      const activeHost = cameraSourceType === 'esp32' ? espHost : 'phone-local';
      onStatusChangeRef.current?.(latestStatus, cameraSourceType, activeHost);
    };

    return () => {
      void src.stop();
    };
  }, [cameraSourceType, espHost, captureMethod]);

  // Handle active state changes & local YOLOv8n worker startup
  useEffect(() => {
    const src = sourceRef.current;
    if (!src) return;

    if (isActive) {
      void localVisionEngine.ensureStarted();
      src.start().catch((e) => console.error('Failed to start camera source:', e));
    } else {
      void src.stop();
      const stoppedStatus: CameraStatus = {
        state: 'stopped',
        fps: 0,
        lastFrameAgeMs: 9999,
        resolution: '0x0',
      };
      const activeHost = cameraSourceType === 'esp32' ? espHost : 'phone-local';
      setCameraState('stopped');
      setCameraStatus(stoppedStatus);
      onStatusChangeRef.current?.(stoppedStatus, cameraSourceType, activeHost);
    }

    return () => {
      void src.stop();
    };
  }, [isActive, cameraSourceType, espHost, captureMethod]);

  // Render loop, newest-frame-only detector submission & periodic health reporting
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isActive) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let stopped = false;
    let lastStatusPush = 0;

    const render = () => {
      if (stopped) return;
      const src = sourceRef.current;
      if (src) {
        const frame = src.getFrame();
        const status = src.status();
        const now = performance.now();

        if (now - lastStatusPush >= 300) {
          lastStatusPush = now;
          setCameraStatus(status);
          const activeHost = cameraSourceType === 'esp32' ? espHost : 'phone-local';
          onStatusChangeRef.current?.(status, cameraSourceType, activeHost);
        }

        if (frame) {
          if (canvas.width !== frame.width || canvas.height !== frame.height) {
            canvas.width = frame.width;
            canvas.height = frame.height;
          }
          ctx.drawImage(frame, 0, 0);

          // Submit newest fresh frame to local YOLOv8n worker only when fresh (< 1.5s)
          if (status.lastFrameAgeMs < 1500) {
            void localVisionEngine.submitFrame(frame);
          }
        } else {
          ctx.fillStyle = '#0f0f11';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#d4d4d8';
          ctx.font = '14px system-ui';
          ctx.fillText(
            cameraSourceType === 'esp32'
              ? `Connecting to SightCam (${espHost})…`
              : 'Waiting for phone camera frame…',
            20,
            40
          );
        }
      }

      renderLoopRef.current = requestAnimationFrame(render);
    };

    renderLoopRef.current = requestAnimationFrame(render);
    return () => {
      stopped = true;
      if (renderLoopRef.current) cancelAnimationFrame(renderLoopRef.current);
    };
  }, [isActive, cameraSourceType, espHost]);

  // Register on-demand JPEG snapshot getter (used ONLY for optional Gemini "describe the scene")
  useEffect(() => {
    onRegisterSnapshotGetter(() => {
      if (canvasRef.current && isActive && cameraStatus.lastFrameAgeMs < 3000) {
        try {
          return canvasRef.current.toDataURL('image/jpeg', 0.7);
        } catch {
          return '';
        }
      }
      return '';
    });
  }, [onRegisterSnapshotGetter, isActive, cameraStatus.lastFrameAgeMs]);

  const isFrameFresh = cameraState === 'connected' && cameraStatus.lastFrameAgeMs < 1500;
  const isDetectorHealthy = detectorMetrics.modelLoaded && detectorMetrics.backend !== 'error';
  const isVisionHealthy = isActive && isFrameFresh && isDetectorHealthy;
  const isLowBattery =
    typeof cameraStatus.battery === 'number' && cameraStatus.battery <= 20;
  const isWeakWifi =
    typeof cameraStatus.rssi === 'number' && cameraStatus.rssi <= -75;

  const topHazard = activeHazards[0];

  return (
    <div className="space-y-3">
      <div
        className="relative w-full aspect-video rounded-xl overflow-hidden flex items-center justify-center shadow-2xl"
        style={{ background: '#0a0a0b', border: '1px solid var(--border)' }}
      >
        <canvas
          ref={canvasRef}
          width={640}
          height={480}
          aria-label="Live camera feed with local obstacle detection overlays"
          className={`w-full h-full object-cover ${isActive ? 'block' : 'hidden'}`}
        />

        {/* Inactive state */}
        {!isActive && (
          <div className="flex flex-col items-center justify-center gap-3 text-center p-8">
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center"
              style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
            >
              <EyeOff className="w-7 h-7" style={{ color: 'var(--text-secondary)' }} aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Camera Standby
              </p>
              <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                Tap &quot;Start&quot; or say &quot;start&quot; to begin local obstacle detection
              </p>
            </div>
          </div>
        )}

        {/* Active overlay */}
        {isActive && (
          <div className="absolute inset-0 pointer-events-none">
            {/* Top telemetry bar */}
            <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium"
                  style={{
                    background: 'rgba(0,0,0,0.85)',
                    color: '#fafafa',
                    border: '1px solid rgba(255,255,255,0.12)',
                  }}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isFrameFresh
                        ? 'bg-green-400 animate-pulse'
                        : cameraState === 'stale' || cameraState === 'connecting'
                        ? 'bg-yellow-400 animate-pulse'
                        : 'bg-red-500'
                    }`}
                    aria-hidden="true"
                  />
                  {cameraSourceType === 'esp32' ? `ESP32 (${espHost})` : 'Phone Cam'} · {cameraStatus.fps} cam fps
                </span>

                <span
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium"
                  style={{
                    background: 'rgba(0,0,0,0.85)',
                    color: detectorMetrics.backend === 'error' ? '#f87171' : '#4ade80',
                    border: '1px solid rgba(255,255,255,0.12)',
                  }}
                >
                  <Cpu className="w-3 h-3" aria-hidden="true" />
                  {formatBackendLabel(detectorMetrics.backend)}
                </span>

                <span
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium"
                  style={{
                    background: 'rgba(0,0,0,0.85)',
                    color: detectorMetrics.reducedPerformanceMode ? '#fbbf24' : '#e4e4e7',
                    border: `1px solid ${
                      detectorMetrics.reducedPerformanceMode
                        ? 'rgba(251,191,36,0.5)'
                        : 'rgba(255,255,255,0.12)'
                    }`,
                  }}
                >
                  <Gauge className="w-3 h-3" aria-hidden="true" />
                  {detectorMetrics.fps.toFixed(1)} det FPS · {detectorMetrics.inputSize}px
                  {detectorMetrics.reducedPerformanceMode && ' (Reduced)'}
                </span>

                {typeof cameraStatus.battery === 'number' && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold"
                    style={{
                      background: 'rgba(0,0,0,0.85)',
                      color: isLowBattery ? '#f87171' : '#4ade80',
                      border: `1px solid ${isLowBattery ? 'rgba(239,68,68,0.5)' : 'rgba(255,255,255,0.12)'}`,
                    }}
                  >
                    <Battery className="w-3 h-3" aria-hidden="true" />
                    {cameraStatus.battery}%
                  </span>
                )}

                {typeof cameraStatus.rssi === 'number' && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold"
                    style={{
                      background: 'rgba(0,0,0,0.85)',
                      color: isWeakWifi ? '#fbbf24' : '#60a5fa',
                      border: `1px solid ${isWeakWifi ? 'rgba(251,191,36,0.5)' : 'rgba(255,255,255,0.12)'}`,
                    }}
                  >
                    <Wifi className="w-3 h-3" aria-hidden="true" />
                    {cameraStatus.rssi} dBm
                  </span>
                )}

                {ultrasonicReading && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold"
                    style={{
                      background: 'rgba(0,0,0,0.85)',
                      color: '#38bdf8',
                      border: '1px solid rgba(56,189,248,0.4)',
                    }}
                  >
                    <Radio className="w-3 h-3" aria-hidden="true" />
                    US {ultrasonicReading.distanceMeters.toFixed(2)}m
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 pointer-events-auto">
                <button
                  type="button"
                  onClick={() => setIsPairingOpen(true)}
                  className="flex items-center gap-1.5 min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-all"
                  style={{
                    background: 'rgba(0,0,0,0.85)',
                    border: '1px solid rgba(255,255,255,0.16)',
                    color: '#facc15',
                  }}
                  aria-label="Open camera pairing and connection settings"
                >
                  <Settings className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Pairing</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = cameraSourceType === 'esp32' ? 'dev_device' : 'esp32';
                    setCameraSourceType(next);
                    if (next === 'dev_device') {
                      speechArbiter.speak('Switching to phone camera.', {
                        priority: 'important',
                        bypassCooldown: true,
                      });
                    } else {
                      speechArbiter.speak('Switching to SightCam external camera.', {
                        priority: 'important',
                        bypassCooldown: true,
                      });
                    }
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-all"
                  style={{
                    background: 'rgba(0,0,0,0.85)',
                    border: '1px solid rgba(255,255,255,0.16)',
                    color: '#fafafa',
                  }}
                  aria-label={
                    cameraSourceType === 'esp32'
                      ? 'Switch to built-in phone camera'
                      : 'Switch to ESP32 external camera'
                  }
                >
                  {cameraSourceType === 'esp32' ? 'Use Phone Cam' : 'Use SightCam'}
                </button>
              </div>
            </div>

            {/* Tracked Object Bounding Boxes (only shown when vision is healthy) */}
            {isVisionHealthy && (
              <div className="absolute inset-0">
                {trackedObjects.map((trk) => {
                  const isCrit = trk.severity === 'critical';
                  const isImp = trk.severity === 'important';
                  const borderColor = isCrit ? '#ef4444' : isImp ? '#facc15' : '#38bdf8';
                  const bgColor = isCrit
                    ? 'rgba(239,68,68,0.94)'
                    : isImp
                    ? 'rgba(250,204,21,0.94)'
                    : 'rgba(56,189,248,0.94)';
                  const textColor = isCrit ? '#fff' : '#000';

                  return (
                    <div
                      key={trk.trackId}
                      style={{
                        position: 'absolute',
                        left: `${trk.bbox.x * 100}%`,
                        top: `${trk.bbox.y * 100}%`,
                        width: `${trk.bbox.width * 100}%`,
                        height: `${trk.bbox.height * 100}%`,
                        border: `2px solid ${borderColor}`,
                        borderRadius: 8,
                      }}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          top: -24,
                          left: 0,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '2px 6px',
                          borderRadius: 6,
                          fontSize: 10,
                          fontWeight: 700,
                          whiteSpace: 'nowrap',
                          background: bgColor,
                          color: textColor,
                        }}
                      >
                        {isCrit && <AlertTriangle className="w-3 h-3" aria-hidden="true" />}
                        #{trk.numericId} {trk.label} {Math.round(trk.confidence * 100)}% ·{' '}
                        {formatSpokenDistance(trk.distanceMeters)} · {trk.direction} {trk.clockPosition}o&apos;c
                        {trk.isApproaching ? ' · APPROACHING' : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Bottom honest status bar (shown only when attention is needed) */}
            {!isVisionHealthy || topHazard ? (
              <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
                <div
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold"
                  style={{
                    background: !isVisionHealthy ? 'rgba(127,29,29,0.92)' : 'rgba(0,0,0,0.85)',
                    border: `1px solid ${!isVisionHealthy ? 'rgba(239,68,68,0.6)' : 'rgba(255,255,255,0.12)'}`,
                    color: '#fafafa',
                  }}
                >
                  <span
                    className="w-2 h-2 rounded-full animate-pulse"
                    style={{
                      background: !isVisionHealthy
                        ? '#ef4444'
                        : topHazard?.severity === 'critical'
                        ? '#ef4444'
                        : topHazard
                        ? '#facc15'
                        : '#4ade80',
                    }}
                    aria-hidden="true"
                  />
                  {!isVisionHealthy
                    ? 'Camera or model unavailable — stop and use your cane'
                    : topHazard?.message}
                </div>

                {isSearchingObject && (
                  <div
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
                    style={{ background: 'rgba(250,204,21,0.95)', color: '#000' }}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    Finding locally: {isSearchingObject}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Tracked Obstacles Table (only when vision is healthy and objects exist) */}
      {isVisionHealthy && trackedObjects.length > 0 && (
        <div
          className="rounded-xl p-3 space-y-2"
          style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
              Tracked Obstacles ({trackedObjects.length})
            </span>
            <span style={{ color: 'var(--text-secondary)' }}>
              {detectorMetrics.inferenceMs.toFixed(0)}ms inference · {detectorMetrics.framesDropped} dropped
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {trackedObjects.slice(0, 6).map((trk) => (
              <div
                key={trk.trackId}
                className="flex items-center justify-between px-3 py-2 rounded-lg text-xs"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--text-primary)' }}>
                    <span>#{trk.numericId}</span>
                    <span className="capitalize">{trk.label}</span>
                    <span style={{ color: 'var(--text-secondary)' }}>{Math.round(trk.confidence * 100)}%</span>
                    {trk.isApproaching && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                        style={{ background: 'rgba(239,68,68,0.2)', color: '#fca5a5' }}
                      >
                        APPROACHING
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {trk.direction} ({trk.clockPosition} o&apos;clock) · {formatSpokenDistance(trk.distanceMeters)}
                    {trk.distanceSource !== 'bbox_estimate' ? ` [${trk.distanceSource}]` : ''}
                  </p>
                </div>
                <span
                  className="badge shrink-0"
                  style={
                    trk.severity === 'critical'
                      ? { background: 'rgba(239,68,68,0.18)', color: '#fca5a5' }
                      : trk.severity === 'important'
                      ? { background: 'rgba(250,204,21,0.18)', color: 'var(--accent)' }
                      : { background: 'rgba(56,189,248,0.18)', color: '#7dd3fc' }
                  }
                >
                  {trk.severity}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <CameraPairingModal
        isOpen={isPairingOpen}
        onClose={() => setIsPairingOpen(false)}
        onCameraConnected={(host, method) => {
          setEspHost(host);
          setCaptureMethod(method);
          setCameraSourceType('esp32');
          setIsPairingOpen(false);
        }}
      />
    </div>
  );
};
