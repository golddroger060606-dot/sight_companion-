import React, { useEffect, useRef, useState } from 'react';
import {
  Ruler,
  RotateCcw,
  CheckCircle,
  Radio,
  Sliders,
  Camera,
  Send,
  Trash2,
  AlertTriangle,
  ChevronRight,
  Play,
  StopCircle,
} from 'lucide-react';
import {
  CALIBRATABLE_CLASSES,
  distanceCalibrationStore,
  DistanceCalibrationStore,
  formatSpokenDistance,
  type DistanceCalibrationConfig,
} from '../services/distanceEstimator';
import { ultrasonicSensorBridge } from '../services/ultrasonicSensor';
import { speechArbiter } from '../services/audioService';
import type { TrackedObject, UltrasonicReading } from '../types/sightCompanion';

interface CalibrationScreenProps {
  trackedObjects: TrackedObject[];
  isCameraActive: boolean;
  onStartCamera: () => void;
}

const GUIDED_DISTANCES_M = [1, 2, 4];

export const CalibrationScreen: React.FC<CalibrationScreenProps> = ({
  trackedObjects,
  isCameraActive,
  onStartCamera,
}) => {
  const [config, setConfig] = useState<DistanceCalibrationConfig>(() =>
    distanceCalibrationStore.getConfig()
  );
  const [profileId, setProfileId] = useState<string>(distanceCalibrationStore.getProfileId());
  const [profiles, setProfiles] = useState<string[]>(DistanceCalibrationStore.listProfileIds());

  const [ultrasonic, setUltrasonic] = useState<UltrasonicReading | null>(() =>
    ultrasonicSensorBridge.getFreshReading()
  );

  const [selectedTrackId, setSelectedTrackId] = useState<string>('');
  const [knownDistanceStr, setKnownDistanceStr] = useState<string>('2.0');
  const [simulatedUsStr, setSimulatedUsStr] = useState<string>('1.4');
  const [calibrationToast, setCalibrationToast] = useState<string | null>(null);

  // Guided calibration state
  const [guidedStep, setGuidedStep] = useState<number | null>(null); // index into GUIDED_DISTANCES_M, null = not started
  const [guidedSpoken, setGuidedSpoken] = useState<boolean>(false);

  useEffect(() => {
    const unsubCfg = distanceCalibrationStore.subscribe(setConfig);
    const unsubUs = ultrasonicSensorBridge.subscribe(setUltrasonic);
    return () => {
      unsubCfg();
      unsubUs();
    };
  }, []);

  useEffect(() => {
    setProfiles(DistanceCalibrationStore.listProfileIds());
  }, []);

  useEffect(() => {
    if (trackedObjects.length > 0 && !trackedObjects.some((t) => t.trackId === selectedTrackId)) {
      setSelectedTrackId(trackedObjects[0].trackId);
    }
  }, [trackedObjects, selectedTrackId]);

  const selectedTrack = trackedObjects.find((t) => t.trackId === selectedTrackId) ?? trackedObjects[0];

  const showToast = (msg: string, ms = 4500) => {
    setCalibrationToast(msg);
    setTimeout(() => setCalibrationToast(null), ms);
  };

  const handleSwitchProfile = () => {
    distanceCalibrationStore.setProfile(profileId);
    setProfiles(DistanceCalibrationStore.listProfileIds());
    showToast(`Calibration profile switched to ${profileId}.`);
  };

  const handleCalibrateFromDetection = () => {
    if (!selectedTrack) return;
    const knownDist = parseFloat(knownDistanceStr);
    if (!Number.isFinite(knownDist) || knownDist < 0.3 || knownDist > 20) {
      showToast('Enter a valid distance between 0.3 and 20 metres.', 3500);
      return;
    }
    const newFocal = distanceCalibrationStore.calibrateFromDetection(
      selectedTrack.label,
      selectedTrack.bbox.height,
      knownDist
    );
    const spokenDist = formatSpokenDistance(knownDist);
    const msg = `Calibrated on ${selectedTrack.label} at ${spokenDist} (focal factor ${newFocal.toFixed(2)}).`;
    showToast(msg);
    speechArbiter.speak(`Distance calibrated using ${selectedTrack.label}, ${spokenDist}.`, {
      priority: 'confirm',
      bypassCooldown: true,
    });
  };

  const handlePushTestUltrasonic = () => {
    const dist = parseFloat(simulatedUsStr);
    if (!Number.isFinite(dist) || dist <= 0.05 || dist > 15) return;
    ultrasonicSensorBridge.ingestReading({
      distanceMeters: dist,
      timestamp: Date.now(),
      sensorId: 'camera-module-us-sim',
      beamAngleDeg: 15,
      confidence: 0.98,
      valid: true,
    });
  };

  // ---- Guided calibration: 1 m, 2 m, 4 m per camera and mount ----
  const guidedDistance = guidedStep != null ? GUIDED_DISTANCES_M[guidedStep] : null;
  const nextStep = guidedStep != null && guidedStep + 1 < GUIDED_DISTANCES_M.length ? guidedStep + 1 : null;
  const distanceStr = guidedDistance != null ? String(guidedDistance) : knownDistanceStr;

  const startGuidedCalibration = () => {
    setGuidedStep(0);
    setGuidedSpoken(false);
  };

  const speakGuidedPrompt = () => {
    if (guidedStep == null || guidedSpoken) return;
    const d = GUIDED_DISTANCES_M[guidedStep];
    const more = nextStep != null ? ` After that, ${GUIDED_DISTANCES_M[nextStep]} metres.` : '';
    speechArbiter.speak(
      `Calibration step ${guidedStep + 1} of ${GUIDED_DISTANCES_M.length}. Place a reference object ${d} metres straight ahead, then tap Calibrate.${more}`,
      { priority: 'important', bypassCooldown: true }
    );
    setGuidedSpoken(true);
  };

  const handleGuidedCalibrate = () => {
    if (!selectedTrack || guidedStep == null) return;
    const d = GUIDED_DISTANCES_M[guidedStep];
    const newFocal = distanceCalibrationStore.calibrateFromDetection(
      selectedTrack.label,
      selectedTrack.bbox.height,
      d
    );
    const spokenDist = formatSpokenDistance(d);
    showToast(`Guided calibration: ${selectedTrack.label} at ${spokenDist} (focal ${newFocal.toFixed(2)}).`);
    speechArbiter.speak(`Calibrated at ${spokenDist}.`, {
      priority: 'confirm',
      bypassCooldown: true,
    });
    if (nextStep != null) {
      setGuidedStep(nextStep);
      setGuidedSpoken(false);
      setTimeout(speakGuidedPrompt, 1200);
    } else {
      setGuidedStep(null);
      speechArbiter.speak(
        `Guided calibration complete for profile ${profileId}. Focal factor ${newFocal.toFixed(2)} saved.`,
        { priority: 'confirm', bypassCooldown: true }
      );
      showToast(`Guided calibration complete for profile ${profileId}.`);
    }
  };

  const approxVerticalFovDeg = Math.round(
    (2 * Math.atan(0.5 / Math.max(0.25, config.focalLengthNorm)) * 180) / Math.PI
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ background: 'rgba(250,204,21,0.1)', border: '1px solid rgba(250,204,21,0.2)' }}
          >
            <Ruler className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          </div>
          <div>
            <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              Distance Calibration & Reference Sizes
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Tune bounding-box distance estimation per camera lens & object class. Calibration is saved
              per camera and mount profile.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            distanceCalibrationStore.reset();
            showToast('Calibration reset to defaults.');
          }}
          className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-xs"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Defaults
        </button>
      </div>

      {calibrationToast && (
        <div
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium slide-up"
          style={{ background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.25)', color: '#4ade80' }}
        >
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{calibrationToast}</span>
        </div>
      )}

      {/* Profile selection */}
      <div
        className="rounded-xl p-4 space-y-4"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              Camera &amp; mount profile
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Calibration (focal length and reference heights) is saved per profile, e.g.
              {`esp32-front`} or {`phone-rear`}.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="calib-profile" className="text-[11px] uppercase font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Profile
            </label>
            <select
              id="calib-profile"
              value={profileId}
              onChange={(e) => setProfileId(e.target.value)}
              className="input-field w-full px-3 py-2 text-xs"
            >
              {profiles.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
              <option value="__new__">New profile…</option>
            </select>
          </div>
          {profileId === '__new__' && (
            <div>
              <label htmlFor="calib-new-profile" className="text-[11px] uppercase font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                New profile id (camera-mount)
              </label>
              <input
                id="calib-new-profile"
                value={profileId}
                onChange={(e) => setProfileId(e.target.value)}
                placeholder="e.g. esp32-front"
                className="input-field w-full px-3 py-2 text-xs"
              />
            </div>
          )}
          <div className="flex items-end">
            <button
              type="button"
              disabled={profileId === distanceCalibrationStore.getProfileId() || profileId === '__new__'}
              onClick={handleSwitchProfile}
              className="btn-primary w-full py-2 px-3 text-xs disabled:opacity-40"
            >
              Switch profile
            </button>
          </div>
        </div>
        <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          Active profile: <strong>{distanceCalibrationStore.getProfileId()}</strong> · last calibrated{' '}
          {config.lastCalibratedAt ? new Date(config.lastCalibratedAt).toLocaleString() : 'never'}
          {config.lastCalibrationNote && ` — ${config.lastCalibrationNote}`}
        </p>
      </div>

      {/* Guided calibration: 1 m / 2 m / 4 m */}
      <div
        className="rounded-xl p-4 space-y-4"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
              <AlertTriangle className="w-3.5 h-3.5" style={{ color: '#fbbf24' }} />
              Guided calibration (experimental)
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Spoken step by step: place a known object at 1 m, 2 m, then 4 m and calibrate at each
              distance. Saved to the active profile.
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          {GUIDED_DISTANCES_M.map((d) => (
            <button
              key={d}
              type="button"
              disabled={!isCameraActive || trackedObjects.length === 0}
              className={`px-3 py-2 rounded-lg text-xs font-semibold transition-all border ${
                guidedStep != null && GUIDED_DISTANCES_M[guidedStep] === d
                  ? 'bg-yellow-400 text-black border-transparent'
                  : guidedStep == null
                  ? 'border bg-transparent'
                  : 'border bg-transparent opacity-50'
              }`}
            >
              {d} m
            </button>
          ))}
        </div>

        {!isCameraActive && (
          <button
            type="button"
            onClick={onStartCamera}
            className="btn-primary flex items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <Camera className="w-3.5 h-3.5" />
            Start Camera
          </button>
        )}

        {guidedStep == null ? (
          <div className="flex items-end">
            <button
              type="button"
              disabled={!isCameraActive || trackedObjects.length === 0}
              onClick={startGuidedCalibration}
              className="btn-primary w-auto py-2 px-4 text-xs disabled:opacity-40"
            >
              <Play className="w-3.5 h-3.5" /> Start guided calibration
            </button>
          </div>
        ) : (
          <>
            <div className="pt-1 border-t" style={{ borderColor: 'var(--border)' }}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Step {guidedStep + 1} of {GUIDED_DISTANCES_M.length}
                </span>
                <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Place object {guidedDistance} m ahead
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span style={{ color: 'var(--text-secondary)' }}>
                  In view: {selectedTrack ? `${selectedTrack.label} · ${formatSpokenDistance(selectedTrack.distanceMeters)}` : 'none'}
                </span>
                <button
                  type="button"
                  onClick={speakGuidedPrompt}
                  className="btn-ghost flex items-center gap-1 px-2 py-1 text-[11px]"
                >
                  <Play className="w-3 h-3" /> Repeat prompt
                </button>
              </div>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                disabled={!selectedTrack}
                onClick={handleGuidedCalibrate}
                className="btn-primary w-full py-2 px-4 text-xs disabled:opacity-40"
              >
                <StopCircle className="w-3.5 h-3.5" /> Calibrate at {guidedDistance} m
              </button>
            </div>
          </>
        )}
      </div>

      {/* One-Tap Live Calibration */}
      <div
        className="rounded-xl p-4 space-y-4"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
              1. Calibrate Using a Live Detected Object
            </h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Stand a known distance from a reference object (e.g. a person or chair) and tap Calibrate
            </p>
          </div>
          {!isCameraActive && (
            <button
              type="button"
              onClick={onStartCamera}
              className="btn-primary flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <Camera className="w-3.5 h-3.5" />
              Start Camera
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="calib-detected-object" className="text-[11px] uppercase font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Detected Object
            </label>
            <select
              id="calib-detected-object"
              value={selectedTrack?.trackId ?? ''}
              onChange={(e) => setSelectedTrackId(e.target.value)}
              disabled={trackedObjects.length === 0}
              className="input-field w-full px-3 py-2 text-xs"
            >
              {trackedObjects.length === 0 ? (
                <option value="">No object in view yet</option>
              ) : (
                trackedObjects.map((t) => (
                  <option key={t.trackId} value={t.trackId}>
                    #{t.numericId} {t.label} ({Math.round(t.bbox.height * 100)}% h · {formatSpokenDistance(t.distanceMeters)})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="calib-known-distance" className="text-[11px] uppercase font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }}>
              Actual Known Distance (metres)
            </label>
            <input
              id="calib-known-distance"
              type="number"
              min="0.3"
              max="20"
              step="0.1"
              value={distanceStr}
              onChange={(e) => setKnownDistanceStr(e.target.value)}
              className="input-field w-full px-3 py-2 text-xs"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              disabled={!selectedTrack || guidedStep != null}
              onClick={handleCalibrateFromDetection}
              className="btn-primary w-full py-2 px-3 text-xs disabled:opacity-40"
            >
              Calibrate from Live Box
            </button>
          </div>
        </div>

        {/* Focal Factor Slider */}
        <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="calib-focal-slider" className="flex items-center gap-1.5 font-medium" style={{ color: 'var(--text-secondary)' }}>
              <Sliders className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
              Camera Focal Factor: <strong style={{ color: 'var(--text-primary)' }}>{config.focalLengthNorm.toFixed(2)}</strong>
            </label>
            <span style={{ color: 'var(--text-secondary)' }}>
              Approx. vertical FOV: {approxVerticalFovDeg}°
            </span>
          </div>
          <input
            id="calib-focal-slider"
            type="range"
            min="0.30"
            max="2.50"
            step="0.02"
            value={config.focalLengthNorm}
            onChange={(e) => distanceCalibrationStore.setFocalLengthNorm(parseFloat(e.target.value), 'Manual focal adjustment')}
            className="w-full min-h-[44px] accent-yellow-400"
          />
          {config.lastCalibrationNote && (
            <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Last calibration: {config.lastCalibrationNote}
            </p>
          )}
        </div>
      </div>

      {/* Per-Class Reference Sizes */}
      <div
        className="rounded-xl p-4 space-y-3"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
      >
        <div>
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
            2. Per-Class Reference Heights (metres)
          </h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Used to estimate distance from bounding-box height: distance ≈ (refHeight × focalFactor) / boxHeight
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {CALIBRATABLE_CLASSES.map((cls) => {
            const ref = distanceCalibrationStore.getReferenceSize(cls);
            return (
              <div
                key={cls}
                className="p-2.5 rounded-lg space-y-1.5"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium capitalize" style={{ color: 'var(--text-primary)' }}>
                    {cls}
                  </span>
                  <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>m</span>
                </div>
                <input
                  type="number"
                  min="0.05"
                  max="6.0"
                  step="0.05"
                  value={ref.heightM}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (Number.isFinite(val) && val > 0.05) {
                      distanceCalibrationStore.setClassHeightOverride(cls, val);
                    }
                  }}
                  className="input-field w-full px-2 py-1 text-xs"
                  aria-label={`${cls} reference height in metres`}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Ultrasonic Sensor Fusion Interface */}
      <div
        className="rounded-xl p-4 space-y-3"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4" style={{ color: ultrasonic ? '#4ade80' : 'var(--text-muted)' }} />
            <div>
              <h3 className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                3. Camera-Module Ultrasonic Sensor Interface
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Ready for external telemetry via `ultrasonicSensorBridge.ingestReading()` or `parseRawPacket()`
              </p>
            </div>
          </div>

          <span
            className="badge"
            style={
              ultrasonic
                ? { background: 'rgba(34,197,94,0.12)', color: '#4ade80', border: '1px solid rgba(34,197,94,0.25)' }
                : { background: 'var(--bg-elevated)', color: 'var(--text-muted)', border: '1px solid var(--border)' }
            }
          >
            {ultrasonic ? `${ultrasonic.distanceMeters.toFixed(2)} m` : 'No Signal'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            min="0.1"
            max="10"
            step="0.1"
            value={simulatedUsStr}
            onChange={(e) => setSimulatedUsStr(e.target.value)}
            className="input-field w-32 px-3 py-1.5 text-xs"
            aria-label="Test ultrasonic distance in metres"
          />
          <button
            type="button"
            onClick={handlePushTestUltrasonic}
            className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <Send className="w-3.5 h-3.5" />
            Inject Test Reading (m)
          </button>
          {ultrasonic && (
            <button
              type="button"
              onClick={() => ultrasonicSensorBridge.clearReading()}
              className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
