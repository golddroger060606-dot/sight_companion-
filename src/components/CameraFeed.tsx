import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, EyeOff, AlertTriangle, ShieldCheck, UserCheck } from 'lucide-react';
import { HazardDetection } from '../types/sightCompanion';

interface CameraFeedProps {
  isActive: boolean;
  onSnapshotReady: (base64: string) => void;
  activeHazards: HazardDetection[];
  theme: 'high-contrast-yellow' | 'high-contrast-white' | 'dark' | 'light';
  isSearchingObject?: string | null;
  userName?: string;
}

export const CameraFeed: React.FC<CameraFeedProps> = ({
  isActive,
  onSnapshotReady,
  activeHazards,
  theme,
  isSearchingObject,
  userName = 'Alex Morgan',
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isSimulatedStream, setIsSimulatedStream] = useState(false);
  const animationFrameRef = useRef<number | null>(null);

  useEffect(() => {
    let mediaStream: MediaStream | null = null;

    if (!isActive) {
      if (videoRef.current?.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach((track) => track.stop());
        videoRef.current.srcObject = null;
      }
      return;
    }

    async function startCamera() {
      try {
        setIsSimulatedStream(false);
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        mediaStream = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      } catch {
        setIsSimulatedStream(true);
      }
    }

    startCamera();
    return () => { if (mediaStream) mediaStream.getTracks().forEach((t) => t.stop()); };
  }, [isActive, facingMode]);

  useEffect(() => {
    if (!isActive) return;
    const initialTimer = setTimeout(() => captureCurrentFrame(), 300);
    const interval = setInterval(() => captureCurrentFrame(), 3000);
    return () => { clearTimeout(initialTimer); clearInterval(interval); };
  }, [isActive, isSimulatedStream]);

  useEffect(() => {
    if (!isSimulatedStream || !isActive) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let frame = 0;
    const renderSim = () => {
      frame++;
      ctx.fillStyle = '#0f0f11';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = '#27272a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(canvas.width * 0.2, canvas.height);
      ctx.lineTo(canvas.width * 0.45, canvas.height * 0.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(canvas.width * 0.8, canvas.height);
      ctx.lineTo(canvas.width * 0.55, canvas.height * 0.4);
      ctx.stroke();

      if (isSearchingObject) {
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(canvas.width * 0.4, canvas.height * 0.55, 60, 30);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 11px system-ui';
        ctx.fillText(isSearchingObject, canvas.width * 0.4 + 4, canvas.height * 0.55 + 20);
      }

      animationFrameRef.current = requestAnimationFrame(renderSim);
    };

    renderSim();
    return () => { if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current); };
  }, [isSimulatedStream, isActive, isSearchingObject]);

  const captureCurrentFrame = () => {
    try {
      if (isSimulatedStream && canvasRef.current) {
        onSnapshotReady(canvasRef.current.toDataURL('image/jpeg', 0.6));
        return;
      }
      if (videoRef.current && videoRef.current.videoWidth > 0) {
        const offscreen = document.createElement('canvas');
        const w = Math.min(512, videoRef.current.videoWidth);
        const h = Math.round((w / videoRef.current.videoWidth) * videoRef.current.videoHeight);
        offscreen.width = w;
        offscreen.height = h;
        const ctx = offscreen.getContext('2d');
        if (ctx) {
          ctx.drawImage(videoRef.current, 0, 0, w, h);
          onSnapshotReady(offscreen.toDataURL('image/jpeg', 0.6));
        }
      }
    } catch (e) {
      console.error('Snapshot capture error:', e);
    }
  };

  return (
    <div
      className="relative w-full aspect-video rounded-xl overflow-hidden flex items-center justify-center"
      style={{ background: '#0a0a0b', border: '1px solid var(--border)' }}
    >
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={`w-full h-full object-cover ${isSimulatedStream || !isActive ? 'hidden' : 'block'}`}
      />

      <canvas
        ref={canvasRef}
        width={640}
        height={360}
        className={`w-full h-full object-cover ${isSimulatedStream && isActive ? 'block' : 'hidden'}`}
      />

      {/* Inactive state */}
      {!isActive && (
        <div className="flex flex-col items-center justify-center gap-3 text-center p-8">
          <div
            className="w-16 h-16 rounded-2xl flex items-center justify-center"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
          >
            <EyeOff className="w-7 h-7" style={{ color: 'var(--text-muted)' }} />
          </div>
          <div>
            <p className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>Camera Standby</p>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Tap "Start" or say "start camera" to begin hazard detection
            </p>
          </div>
        </div>
      )}

      {/* Active overlay */}
      {isActive && (
        <div className="absolute inset-0 pointer-events-none">
          {/* Top bar */}
          <div className="absolute top-3 left-3 right-3 flex items-center justify-between">
            <span
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium"
              style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)', color: '#fafafa', border: '1px solid rgba(255,255,255,0.08)' }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
              LIVE {isSimulatedStream ? 'SIM' : facingMode === 'environment' ? 'REAR' : 'FRONT'}
            </span>

            <div className="flex items-center gap-2">
              <div
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium pointer-events-auto"
                style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.08)' }}
              >
                <UserCheck className="w-3.5 h-3.5 text-green-400" />
                <span className="text-green-400">{userName}</span>
                <span className="text-zinc-500">·</span>
                <span className="text-zinc-300">
                  {activeHazards.length > 0 ? activeHazards[0].message : 'Clear'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setFacingMode((p) => (p === 'environment' ? 'user' : 'environment'))}
                className="p-1.5 rounded-lg transition-all pointer-events-auto"
                style={{
                  background: 'rgba(0,0,0,0.75)',
                  backdropFilter: 'blur(8px)',
                  border: '1px solid rgba(255,255,255,0.08)',
                  color: '#a1a1aa',
                }}
                aria-label="Flip camera"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Hazard bounding boxes */}
          <div className="absolute inset-0">
            {activeHazards.map((hazard) => {
              const bbox = hazard.boundingBox || { x: 25, y: 35, width: 50, height: 35 };
              const isCrit = hazard.severity === 'critical';
              return (
                <div
                  key={hazard.id}
                  style={{
                    position: 'absolute',
                    left: `${bbox.x}%`,
                    top: `${bbox.y}%`,
                    width: `${bbox.width}%`,
                    height: `${bbox.height}%`,
                    border: `2px solid ${isCrit ? '#ef4444' : '#facc15'}`,
                    borderRadius: 8,
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      top: -26,
                      left: 0,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '2px 6px',
                      borderRadius: 6,
                      fontSize: 10,
                      fontWeight: 600,
                      background: isCrit ? 'rgba(239,68,68,0.9)' : 'rgba(250,204,21,0.9)',
                      color: isCrit ? '#fff' : '#000',
                    }}
                  >
                    {isCrit && <AlertTriangle className="w-3 h-3" />}
                    {hazard.label} · {hazard.distanceMeters}m
                    {hazard.clockPosition && ` @ ${hazard.clockPosition}o'c`}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom guidance bar */}
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between">
            <div
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium"
              style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.08)', color: '#fafafa' }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
              {activeHazards.length > 0 && activeHazards[0].action === 'stop'
                ? 'Stop — check footing'
                : activeHazards.length > 0 && activeHazards[0].action === 'turn_left'
                ? 'Shift left'
                : activeHazards.length > 0 && activeHazards[0].action === 'turn_right'
                ? 'Shift right'
                : 'Straight ahead — clear'}
            </div>

            {isSearchingObject && (
              <div
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
                style={{ background: 'rgba(250,204,21,0.9)', color: '#000' }}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Searching: {isSearchingObject}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
