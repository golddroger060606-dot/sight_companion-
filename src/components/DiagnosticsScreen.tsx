import React, { useEffect, useState } from 'react';
import {
  Activity,
  Camera,
  Cpu,
  Gauge,
  Clock,
  Wifi,
  Battery,
  Volume2,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Info,
  Trash2,
  Lock,
  ShieldCheck,
  Radio,
  Server,
} from 'lucide-react';
import type { CameraStatus, CameraState } from '../services/camera/types';
import type { DetectorMetrics } from '../types/sightCompanion';
import type { SafetyWatchdogSnapshot } from '../services/safetyWatchdog';
import { speechArbiter } from '../services/audioService';
import {
  diagnosticsService,
  type DiagnosticLogEntry,
  type DiagnosticEntryLevel,
} from '../services/diagnosticsService';

interface DiagnosticsScreenProps {
  isCameraActive: boolean;
  cameraStatus: CameraStatus;
  cameraSourceType: 'esp32' | 'dev_device';
  cameraHost: string;
  detectorMetrics: DetectorMetrics;
  safetySnapshot: SafetyWatchdogSnapshot;
  isOnline?: boolean;
  keepVideoOnDevice?: boolean;
  keepAudioOnDevice?: boolean;
  speechLatencyMs?: number | null;
}

function formatStateBadge(state: CameraState): { bg: string; color: string; border: string } {
  switch (state) {
    case 'connected':
      return { bg: 'rgba(34,197,94,0.12)', color: '#4ade80', border: 'rgba(34,197,94,0.3)' };
    case 'connecting':
    case 'stale':
      return { bg: 'rgba(250,204,21,0.12)', color: '#facc15', border: 'rgba(250,204,21,0.3)' };
    case 'lost':
    case 'error':
      return { bg: 'rgba(239,68,68,0.14)', color: '#f87171', border: 'rgba(239,68,68,0.35)' };
    case 'stopped':
    default:
      return { bg: 'var(--bg-elevated)', color: 'var(--text-secondary)', border: 'var(--border)' };
  }
}

function formatBackendLabel(backend: DetectorMetrics['backend']): string {
  switch (backend) {
    case 'webgpu':
      return 'WebGPU (On-Device GPU)';
    case 'wasm-simd-threaded':
      return 'WASM SIMD + Multithread (On-Device CPU)';
    case 'wasm-simd':
      return 'WASM SIMD (On-Device CPU)';
    case 'error':
      return 'Model Error';
    case 'initializing':
    default:
      return 'Initializing Model…';
  }
}

function levelStyles(level: DiagnosticEntryLevel): {
  icon: React.ElementType;
  color: string;
  bg: string;
  border: string;
  label: string;
} {
  switch (level) {
    case 'error':
      return {
        icon: AlertTriangle,
        color: '#f87171',
        bg: 'rgba(239,68,68,0.12)',
        border: 'rgba(239,68,68,0.3)',
        label: 'ERROR',
      };
    case 'warning':
      return {
        icon: ShieldAlert,
        color: '#fbbf24',
        bg: 'rgba(251,191,36,0.10)',
        border: 'rgba(251,191,36,0.3)',
        label: 'WARN',
      };
    case 'success':
      return {
        icon: CheckCircle2,
        color: '#4ade80',
        bg: 'rgba(34,197,94,0.10)',
        border: 'rgba(34,197,94,0.25)',
        label: 'OK',
      };
    case 'info':
    default:
      return {
        icon: Info,
        color: '#60a5fa',
        bg: 'rgba(96,165,250,0.10)',
        border: 'rgba(96,165,250,0.25)',
        label: 'INFO',
      };
  }
}

export const DiagnosticsScreen: React.FC<DiagnosticsScreenProps> = ({
  isCameraActive,
  cameraStatus,
  cameraSourceType,
  cameraHost,
  detectorMetrics,
  safetySnapshot,
  isOnline = true,
  keepVideoOnDevice = true,
  keepAudioOnDevice = true,
  speechLatencyMs = undefined,
}) => {
  const [logEntries, setLogEntries] = useState<DiagnosticLogEntry[]>(() =>
    diagnosticsService.getEntries()
  );
  const [testToast, setTestToast] = useState<string | null>(null);
  const [preflight, setPreflight] = useState<{
    running: boolean;
    summary: string | null;
    checks: Array<{ id: string; label: string; pass: boolean | null; detail: string }>;
    serverKeys: { GEMINI_API_KEY: string; GOOGLE_MAPS_API_KEY: string } | null;
  }>({
    running: false,
    summary: null,
    checks: [],
    serverKeys: null,
  });

  useEffect(() => {
    const unsub = diagnosticsService.subscribe(setLogEntries);
    return () => unsub();
  }, []);

  const handleTestSpeech = () => {
    const ok = diagnosticsService.runSpeechTest();
    setTestToast(ok ? 'Test speech spoken.' : 'Test speech muted.');
    setTimeout(() => setTestToast(null), 3000);
  };

  const handleTestAlert = () => {
    diagnosticsService.runAlertTest();
    setTestToast('Test critical alert triggered.');
    setTimeout(() => setTestToast(null), 3000);
  };

  async function runPreFlight(): Promise<void> {
    setPreflight({ running: true, summary: null, checks: [], serverKeys: null });

    const checks: Array<{ id: string; label: string; pass: boolean | null; detail: string }> = [];

    const push = (id: string, label: string, pass: boolean | null, detail: string) => {
      checks.push({ id, label, pass, detail });
    };

    // 1. Secure context (HTTPS / localhost) — geolocation & speech require it.
    push('secure-context', 'Secure context (HTTPS)', Boolean(window.isSecureContext),
      window.isSecureContext ? 'Secure context active.' : 'Not secure — geolocation may be blocked. Use HTTPS (Vercel) or the Android app.');

    // 2. Geolocation permission.
    try {
      const geo = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      const denied = geo.state === 'denied';
      push('geolocation', 'Geolocation permission', !denied,
        denied ? 'Location is blocked. Open app/device settings and allow location.' :
          `Location: ${geo.state}.`);
    } catch {
      push('geolocation', 'Geolocation permission', null, 'Permission API not available.');
    }

    // 3. Microphone permission.
    try {
      const mic = await navigator.permissions.query({ name: 'microphone' as PermissionName });
      const denied = mic.state === 'denied';
      push('microphone', 'Microphone permission', !denied,
        denied ? 'Microphone is blocked. Open app/device settings and allow microphone.' :
          `Microphone: ${mic.state}.`);
    } catch {
      push('microphone', 'Microphone permission', null, 'Permission API not available.');
    }

    // 4. Speech synthesis.
    push('speech-synthesis', 'Text-to-speech', 'speechSynthesis' in window,
      'speechSynthesis' in window ? 'TTS available.' : 'TTS not supported — spoken guidance unavailable.');

    // 5. Speech recognition.
    const hasRecognition = typeof (window as any).SpeechRecognition !== 'undefined' ||
      typeof (window as any).webkitSpeechRecognition !== 'undefined';
    push('speech-recognition', 'Voice commands (speech recognition)', hasRecognition,
      hasRecognition ? 'Speech recognition available.' : 'Speech recognition not supported — use tap controls.');

    // 6. Compass / orientation.
    const hasCompass = typeof (window as any).DeviceOrientationEvent !== 'undefined';
    push('compass', 'Compass / orientation', hasCompass,
      hasCompass ? 'Compass sensor available (iOS requires a user gesture).' :
        'Compass not available — heading-dependent guidance disabled.');

    // 7. Online.
    push('online', 'Internet connection', Boolean(navigator.onLine),
      navigator.onLine ? 'Online.' : 'Offline — online Gemini features unavailable; local detection still works.');

    // 8. Client must not hold a provider key for geocoding/routing.
    const clientMapsKey = (import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY;
    push('no-client-key', 'No provider key in client bundle', !clientMapsKey,
      !clientMapsKey ? 'Client holds no Google Maps key for geocoding/routing.' :
        'Client holds a map-tile key only (must be referrer/package restricted).');

    // 9. Server-side keys via /api/preflight (informational; shown set / not set + last 4).
    let serverKeys: { GEMINI_API_KEY: string; GOOGLE_MAPS_API_KEY: string } | null = null;
    try {
      const resp = await fetch('/api/preflight', { signal: AbortSignal.timeout(8000) });
      if (resp.ok) {
        const data = await resp.json();
        serverKeys = data.serverKeys || null;
      }
    } catch {
      // server endpoint unavailable in local dev; not a client failure.
    }
    setPreflight((prev) => ({ ...prev, serverKeys }));

    const critical = checks.filter((c) =>
      ['secure-context', 'geolocation', 'speech-synthesis'].includes(c.id)
    );
    const firstProblem = critical.find((c) => c.pass === false);
    let summary: string;
    if (firstProblem) {
      summary = firstProblem.detail;
    } else if (critical.every((c) => c.pass === true)) {
      summary = 'Navigation ready.';
    } else {
      summary = 'Pre-flight incomplete — review the checks above.';
    }

    setPreflight((prev) => ({ ...prev, running: false, summary, checks }));

    // Speak the one-line summary.
    try {
      speechArbiter.speak(summary, { priority: 'important', bypassCooldown: true });
    } catch { }
  }

  const stateBadge = formatStateBadge(cameraStatus.state);
  const errorEntries = logEntries.filter((e) => e.level === 'error');
  const selfTest = safetySnapshot.selfTest;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ background: 'rgba(250,204,21,0.1)', border: '1px solid rgba(250,204,21,0.2)' }}
          >
            <Activity className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          </div>
          <div>
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              System Diagnostics &amp; Telemetry
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Live camera, on-device perception model, safety watchdog &amp; audio checks
            </p>
          </div>
        </div>

        {testToast && (
          <span
            className="badge slide-up"
            style={{
              background: 'rgba(34,197,94,0.12)',
              color: '#4ade80',
              border: '1px solid rgba(34,197,94,0.3)',
            }}
            role="status"
            aria-live="polite"
          >
            <CheckCircle2 className="w-3 h-3" />
            {testToast}
          </span>
        )}
      </div>

      {/* Top Summary Cards: Camera & Detector */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Camera Telemetry Card */}
        <div
          className="rounded-xl p-4 space-y-3"
          style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
          role="region"
          aria-label="Camera Telemetry"
        >
          <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border)' }}>
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-primary)' }}>
                Camera Feed Status
              </h3>
            </div>
            <span
              className="badge text-[10px]"
              style={{ background: stateBadge.bg, color: stateBadge.color, border: `1px solid ${stateBadge.border}` }}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${isCameraActive ? 'animate-pulse' : ''}`}
                style={{ background: stateBadge.color }}
              />
              {cameraStatus.state.toUpperCase()}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
              <span className="text-[10px] uppercase font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--text-muted)' }}>
                <Server className="w-3 h-3" /> Host / Source
              </span>
              <span className="font-mono font-semibold block truncate" style={{ color: 'var(--text-primary)' }}>
                {cameraSourceType === 'esp32' ? cameraHost || '192.168.4.1' : 'Phone Local Cam'}
              </span>
              <span className="text-[10px] block mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {cameraSourceType === 'esp32' ? 'ESP32-CAM (SightCam)' : 'Built-in Phone Camera'}
              </span>
            </div>

            <div className="p-2.5 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
              <span className="text-[10px] uppercase font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--text-muted)' }}>
                <Gauge className="w-3 h-3" /> Camera FPS
              </span>
              <span className="text-sm font-bold block" style={{ color: '#4ade80' }}>
                {cameraStatus.fps} <span className="text-[10px] font-normal">fps</span>
              </span>
              <span className="text-[10px] block mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Resolution: {cameraStatus.resolution || '0x0'}
              </span>
            </div>

            <div className="p-2.5 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
              <span className="text-[10px] uppercase font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--text-muted)' }}>
                <Clock className="w-3 h-3" /> Frame Age
              </span>
              <span
                className="text-sm font-bold block"
                style={{
                  color:
                    !isCameraActive || cameraStatus.lastFrameAgeMs >= 3000
                      ? '#f87171'
                      : cameraStatus.lastFrameAgeMs >= 1500
                      ? '#fbbf24'
                      : '#4ade80',
                }}
              >
                {isCameraActive ? `${cameraStatus.lastFrameAgeMs} ms` : 'Standby'}
              </span>
              <span className="text-[10px] block mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {isCameraActive
                  ? cameraStatus.lastFrameAgeMs < 1500
                    ? 'Fresh (< 1.5s threshold)'
                    : 'Stale / Lost (> 1.5s)'
                  : 'Tap Start to stream frames'}
              </span>
            </div>

            <div className="p-2.5 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
              <span className="text-[10px] uppercase font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--text-muted)' }}>
                <Wifi className="w-3 h-3" /> Wi-Fi RSSI
              </span>
              <span
                className="text-sm font-bold block"
                style={{
                  color:
                    typeof cameraStatus.rssi === 'number'
                      ? cameraStatus.rssi <= -75
                        ? '#fbbf24'
                        : '#60a5fa'
                      : 'var(--text-secondary)',
                }}
              >
                {typeof cameraStatus.rssi === 'number' ? `${cameraStatus.rssi} dBm` : 'N/A (Local)'}
              </span>
              <span className="text-[10px] block mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {typeof cameraStatus.rssi === 'number'
                  ? cameraStatus.rssi <= -75
                    ? 'Weak signal (<= -75 dBm)'
                    : 'Signal healthy'
                  : 'Wi-Fi telemetry from ESP32 /status'}
              </span>
            </div>

            <div className="p-2.5 rounded-lg col-span-2 flex items-center justify-between" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
              <span className="text-[10px] uppercase font-medium flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                <Battery className="w-3.5 h-3.5" /> Camera Battery
              </span>
              <span
                className="text-xs font-bold"
                style={{
                  color:
                    typeof cameraStatus.battery === 'number'
                      ? cameraStatus.battery <= 20
                        ? '#f87171'
                        : '#4ade80'
                      : 'var(--text-secondary)',
                }}
              >
                {typeof cameraStatus.battery === 'number'
                  ? `${cameraStatus.battery}%${safetySnapshot.lowBatteryWarning ? ' (LOW BATTERY)' : ''}`
                  : 'N/A (Wired / Phone)'}
              </span>
            </div>
          </div>
        </div>

        {/* Local Detector & Model Card */}
        <div
          className="rounded-xl p-4 space-y-3"
          style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
          role="region"
          aria-label="Local AI Detector Telemetry"
        >
          <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--border)' }}>
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-primary)' }}>
                On-Device AI Detector (YOLOv8n)
              </h3>
            </div>
            <span
              className="badge text-[10px]"
              style={
                detectorMetrics.backend === 'error'
                  ? { background: 'rgba(239,68,68,0.14)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }
                  : detectorMetrics.modelLoaded
                  ? { background: 'rgba(34,197,94,0.12)', color: '#4ade80', border: '1px solid rgba(34,197,94,0.3)' }
                  : { background: 'var(--bg-elevated)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }
              }
            >
              {detectorMetrics.modelLoaded ? 'MODEL READY' : detectorMetrics.backend === 'error' ? 'ERROR' : 'IDLE / LOADING'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
              <span className="text-[10px] uppercase font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--text-muted)' }}>
                <Gauge className="w-3 h-3" /> Detector FPS
              </span>
              <span className="text-sm font-bold block" style={{ color: detectorMetrics.reducedPerformanceMode ? '#fbbf24' : '#4ade80' }}>
                {detectorMetrics.fps.toFixed(1)} <span className="text-[10px] font-normal">fps</span>
              </span>
              <span className="text-[10px] block mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Inference: {detectorMetrics.inferenceMs.toFixed(0)} ms
              </span>
            </div>

            <div className="p-2.5 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
              <span className="text-[10px] uppercase font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--text-muted)' }}>
                <Cpu className="w-3 h-3" /> Execution Backend
              </span>
              <span className="text-xs font-semibold block truncate" style={{ color: 'var(--text-primary)' }}>
                {formatBackendLabel(detectorMetrics.backend)}
              </span>
              <span className="text-[10px] block mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Input: {detectorMetrics.inputSize}px (Model: {detectorMetrics.modelInputSize}px)
              </span>
            </div>

            <div className="p-2.5 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
              <span className="text-[10px] uppercase font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--text-muted)' }}>
                <Activity className="w-3 h-3" /> Processed / Dropped
              </span>
              <span className="text-xs font-bold block" style={{ color: 'var(--text-primary)' }}>
                {detectorMetrics.framesProcessed} <span className="text-[10px] font-normal">processed</span> · {detectorMetrics.framesDropped} <span className="text-[10px] font-normal">dropped</span>
              </span>
              <span className="text-[10px] block mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {detectorMetrics.isDynamicInput ? 'Dynamic input tensor' : 'Fixed 640x640 tensor'}
              </span>
            </div>

            <div className="p-2.5 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
              <span className="text-[10px] uppercase font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--text-muted)' }}>
                <ShieldCheck className="w-3 h-3" /> Model Status Message
              </span>
              <span className="text-[11px] font-medium block leading-snug" style={{ color: detectorMetrics.reducedPerformanceMode ? '#fbbf24' : 'var(--text-primary)' }}>
                {detectorMetrics.statusMessage || 'Idle'}
              </span>
              {detectorMetrics.reducedPerformanceMode && (
                <span className="text-[10px] block mt-0.5 text-yellow-400">Adaptive reduced mode active</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Audio & Alert Self-Test and Startup Self-Test Card */}
      <div
        className="rounded-xl p-4 space-y-4"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        role="region"
        aria-label="Audio and Alert Tests and Startup Self-Test"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
              <Radio className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              Audio &amp; Safety Alert Verification
            </h3>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Verify on-device speech synthesis, earcon tones, and haptic vibration patterns
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTestSpeech}
              className="btn-primary flex items-center gap-2 px-4 py-2.5 text-xs font-semibold"
              aria-label="Test speech synthesis output"
            >
              <Volume2 className="w-4 h-4" />
              Test Speech
            </button>
            <button
              type="button"
              onClick={handleTestAlert}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all"
              style={{
                background: 'rgba(239,68,68,0.15)',
                border: '1px solid rgba(239,68,68,0.4)',
                color: '#f87171',
              }}
              aria-label="Test critical hazard alert"
            >
              <ShieldAlert className="w-4 h-4" />
              Test Alert
            </button>
            </div>
          </div>

          {/* Detection-to-speech latency readout */}
          <div
            className="pt-3 border-t grid grid-cols-2 gap-2"
            style={{ borderColor: 'var(--border)' }}
          >
            <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-[11px]">
              <Clock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <div className="min-w-0">
                <p className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                  Detection-to-speech latency
                </p>
                <p className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                  Frame to speech start; target under 700 ms
                </p>
              </div>
            </div>
            <div
              className="flex items-end gap-1 px-2.5 py-2 rounded-lg text-[11px]"
              style={{
                background: speechLatencyMs == null ? 'var(--bg-elevated)' : 'rgba(34,197,94,0.08)',
                border: `1px solid ${speechLatencyMs == null ? 'var(--border)' : 'rgba(34,197,94,0.25)'}`,
              }}
            >
              <span
                className="font-semibold"
                style={{
                  color:
                    speechLatencyMs == null
                      ? 'var(--text-secondary)'
                      : speechLatencyMs > 700
                      ? '#f87171'
                      : '#4ade80',
                }}
              >
                {speechLatencyMs == null ? 'n/a' : `${speechLatencyMs} ms`}
              </span>
              {speechLatencyMs == null ? null : (
                <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                  last spoken alert
                </span>
              )}
            </div>
          </div>

        {/* Startup Self-Test Checklist */}
        <div className="pt-3 border-t grid grid-cols-2 sm:grid-cols-4 gap-2" style={{ borderColor: 'var(--border)' }}>
          {[
            { label: 'Speech Synthesizer', ok: selfTest.speechWorking, pendingText: 'Tap Test Speech' },
            { label: 'Camera Discovered', ok: selfTest.cameraFound, pendingText: 'Pair / Start Camera' },
            { label: 'Video Frame Stream', ok: selfTest.frameReceived, pendingText: 'Waiting for Frame' },
            { label: 'YOLOv8n Model Ready', ok: selfTest.modelLoaded, pendingText: 'Initializing Model' },
          ].map((item) => (
            <div
              key={item.label}
              className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-[11px]"
              style={{
                background: item.ok ? 'rgba(34,197,94,0.08)' : 'var(--bg-elevated)',
                border: `1px solid ${item.ok ? 'rgba(34,197,94,0.25)' : 'var(--border)'}`,
              }}
            >
              {item.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-green-400" />
              ) : (
                <Clock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
              )}
              <div className="min-w-0">
                <p className="font-semibold truncate" style={{ color: item.ok ? '#4ade80' : 'var(--text-secondary)' }}>
                  {item.label}
                </p>
                {!item.ok && (
                  <p className="text-[10px] truncate" style={{ color: 'var(--text-muted)' }}>
                    {item.pendingText}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Privacy & Security Posture Card */}
      <div
        className="rounded-xl p-4 space-y-2.5"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        role="region"
        aria-label="Privacy and Security Status"
      >
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-green-400" />
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            On-Device Privacy &amp; Key Security
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
          <div
            className="flex items-center gap-1.5"
            style={{ color: keepVideoOnDevice ? '#4ade80' : '#fbbf24' }}
          >
            {keepVideoOnDevice ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Info className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              Video {keepVideoOnDevice ? 'kept on phone (Local YOLOv8n)' : 'online scene description enabled'}
            </span>
          </div>
          <div
            className="flex items-center gap-1.5"
            style={{ color: keepAudioOnDevice ? '#4ade80' : '#fbbf24' }}
          >
            {keepAudioOnDevice ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Info className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              Audio {keepAudioOnDevice ? 'kept on phone (Local synthesis)' : 'cloud speech enabled'}
            </span>
          </div>
          <div className="flex items-center gap-1.5" style={{ color: '#4ade80' }}>
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>No secret keys in bundle (Maps key restricted by referrer/package)</span>
          </div>
        </div>
      </div>

      {/* Pre-flight checks */}
      <div
        className="rounded-xl p-4 space-y-3"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        role="region"
        aria-label="Pre-flight checks"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
              <ShieldCheck className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              Pre-flight Checks
            </h3>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {preflight.summary ? preflight.summary : 'Run checks before navigating outdoors.'}
            </p>
          </div>
          <button
            type="button"
            disabled={preflight.running}
            onClick={runPreFlight}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-bold transition-all
              ${preflight.running
                ? 'opacity-60 cursor-not-allowed'
                : 'btn-primary'}`}
            aria-label="Run pre-flight safety checks"
          >
            <Activity className={`w-4 h-4 ${preflight.running ? 'animate-pulse' : ''}`} />
            {preflight.running ? 'Checking…' : 'Run Pre-flight'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {preflight.checks.map((c) => {
            const passed = c.pass === true;
            const failed = c.pass === false;
            return (
              <div
                key={c.id}
                className="flex items-start gap-2 p-2.5 rounded-lg text-[11px] leading-snug"
                style={{
                  background: passed
                    ? 'rgba(34,197,94,0.08)'
                    : failed
                    ? 'rgba(239,68,68,0.10)'
                    : 'var(--bg-elevated)',
                  border: `1px solid ${passed ? 'rgba(34,197,94,0.25)' : failed ? 'rgba(239,68,68,0.3)' : 'var(--border)'}`,
                }}
              >
                <div
                  className="shrink-0"
                  style={{ color: passed ? '#4ade80' : failed ? '#f87171' : 'var(--text-muted)' }}
                >
                  {passed ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : failed ? (
                    <AlertTriangle className="w-4 h-4" />
                  ) : (
                    <Clock className="w-4 h-4" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                    {c.label}
                  </p>
                  <p className="text-[10px] truncate" style={{ color: 'var(--text-secondary)' }}>
                    {c.detail}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {preflight.serverKeys && (
          <div className="border-t pt-2.5" style={{ borderColor: 'var(--border)' }}>
            <p className="text-[10px] uppercase font-medium tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>
              Server-side keys (Vercel) — shown as set / not set, last 4 only
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="p-2 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
                <span className="text-[10px] block mb-0.5" style={{ color: 'var(--text-muted)' }}>GEMINI_API_KEY</span>
                <span className="font-mono" style={{ color: 'var(--text-primary)' }}>{preflight.serverKeys.GEMINI_API_KEY}</span>
              </div>
              <div className="p-2 rounded-lg" style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
                <span className="text-[10px] block mb-0.5" style={{ color: 'var(--text-muted)' }}>GOOGLE_MAPS_API_KEY</span>
                <span className="font-mono" style={{ color: 'var(--text-primary)' }}>{preflight.serverKeys.GOOGLE_MAPS_API_KEY}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Last Errors & Diagnostic Event Log */}
      <div
        className="rounded-xl p-4 space-y-3"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
        role="region"
        aria-label="Recent Errors and Diagnostic Log"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className="w-4 h-4"
              style={{ color: errorEntries.length > 0 ? '#f87171' : 'var(--text-muted)' }}
            />
            <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              Last Errors &amp; Events
            </h3>
            {errorEntries.length > 0 ? (
              <span
                className="badge text-[10px]"
                style={{ background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.3)' }}
              >
                {errorEntries.length} Error{errorEntries.length > 1 ? 's' : ''}
              </span>
            ) : (
              <span
                className="badge text-[10px]"
                style={{ background: 'rgba(34,197,94,0.10)', color: '#4ade80', border: '1px solid rgba(34,197,94,0.25)' }}
              >
                No Errors
              </span>
            )}
          </div>

          {logEntries.length > 0 && (
            <button
              type="button"
              onClick={() => diagnosticsService.clearEntries()}
              className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
              aria-label="Clear diagnostic log"
            >
              <Trash2 className="w-3 h-3" />
              Clear Log
            </button>
          )}
        </div>

        {logEntries.length === 0 ? (
          <div
            className="flex items-center gap-2.5 p-3.5 rounded-lg text-xs"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}
          >
            <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0" />
            <span>No recent errors or warnings recorded. All monitored subsystems nominal.</span>
          </div>
        ) : (
          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            {logEntries.map((entry) => {
              const style = levelStyles(entry.level);
              const Icon = style.icon;
              return (
                <div
                  key={entry.id}
                  className="flex items-start gap-2.5 p-2.5 rounded-lg text-xs"
                  style={{ background: style.bg, border: `1px solid ${style.border}` }}
                >
                  <Icon className="w-4 h-4 shrink-0 mt-0.5" style={{ color: style.color }} />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </span>
                      <span className="text-[9px] font-bold uppercase tracking-wider" style={{ color: style.color }}>
                        [{style.label}] {entry.source}
                      </span>
                    </div>
                    <p className="mt-0.5 leading-snug break-words" style={{ color: 'var(--text-primary)' }}>
                      {entry.message}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};