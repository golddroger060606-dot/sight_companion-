import React, { useState, useEffect } from 'react';
import { Wifi, Camera, RefreshCw, Check, ShieldCheck, AlertTriangle, Radio } from 'lucide-react';
import { speechArbiter } from '../services/audioService';
import { EspCamSource, CaptureMethod } from '../services/camera/EspCamSource';
import { CameraDiscovery } from '../services/camera/CameraDiscovery';
import { ConnectionMode, CameraState } from '../services/camera/types';

interface CameraPairingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCameraConnected: (sourceHost: string, mode: ConnectionMethod) => void;
}

export type ConnectionMethod = 'poll' | 'stream';

export const CameraPairingModal: React.FC<CameraPairingModalProps> = ({
  isOpen,
  onClose,
  onCameraConnected,
}) => {
  const [step, setStep] = useState<number>(1);
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>('Phone hotspot');
  const [captureMethod, setCaptureMethod] = useState<ConnectionMethod>('poll');
  const [manualHost, setManualHost] = useState<string>('192.168.4.1');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanStatusMsg, setScanStatusMsg] = useState<string>('');
  const [connectedHost, setConnectedHost] = useState<string | null>(null);
  const [cameraBattery, setCameraBattery] = useState<number | null>(null);
  const [cameraRssi, setCameraRssi] = useState<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (step === 1) {
        speechArbiter.speak(
          'First run camera pairing flow. Step 1: Ensure your SightCam ESP32 camera is powered on and connected to your phone hotspot.',
          { priority: 'important', bypassCooldown: true }
        );
      } else if (step === 2) {
        speechArbiter.speak(
          'Step 2: Manual entry for sighted helper. Please enter the camera IP address if it was not found automatically.',
          { priority: 'important', bypassCooldown: true }
        );
      } else if (step === 3) {
        speechArbiter.speak(
          'Step 3: Pairing successful. You are ready to start the vision stream.',
          { priority: 'important', bypassCooldown: true }
        );
      }
    }
  }, [isOpen, step]);

  const handleStartDiscovery = async () => {
    setIsScanning(true);
    setScanStatusMsg('Searching for camera on local network...');
    speechArbiter.speak('Scanning network for SightCam device.', { priority: 'info', bypassCooldown: true });

    const foundHost = await CameraDiscovery.discoverCamera((msg) => {
      setScanStatusMsg(msg);
    });

    setIsScanning(false);
    if (foundHost) {
      setConnectedHost(foundHost);
      setManualHost(foundHost);
      speechArbiter.speak(`Camera successfully discovered at IP ${foundHost}. Pairing complete.`, {
        priority: 'confirm',
        bypassCooldown: true,
      });
      setStep(3);
    } else {
      setScanStatusMsg('Camera not found automatically.');
      speechArbiter.speak(
        'Camera not found. Check that the camera is on and connected to your phone\'s hotspot. Please use manual entry for sighted helper.',
        { priority: 'critical', bypassCooldown: true }
      );
      setStep(2); // Helper manual entry screen
    }
  };

  const handleManualConnect = async () => {
    setIsScanning(true);
    setScanStatusMsg(`Testing connection to ${manualHost}...`);
    try {
      const res = await fetch(`http://${manualHost}/status`, { signal: AbortSignal.timeout(2000) });
      if (res.ok) {
        const data = await res.json();
        if (data && data.device === 'sightcam') {
          CameraDiscovery.saveHost(manualHost);
          setConnectedHost(manualHost);
          setCameraBattery(data.battery);
          setCameraRssi(data.rssi);
          setIsScanning(false);
          speechArbiter.speak('Manual camera connection verified successfully.', { priority: 'confirm', bypassCooldown: true });
          setStep(3);
          return;
        }
      }
      throw new Error('Invalid device signature');
    } catch (e) {
      setIsScanning(false);
      setScanStatusMsg('Connection failed. Verify IP address and CORS headers.');
      speechArbiter.speak('Connection failed. Please check IP address.', { priority: 'important', bypassCooldown: true });
    }
  };

  const handleFinishPairing = () => {
    if (connectedHost) {
      onCameraConnected(connectedHost, captureMethod);
    }
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      role="region"
      aria-label="Camera Pairing and Settings"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(9,9,11,0.92)', backdropFilter: 'blur(16px)' }}
    >
      <div
        className="w-full max-w-lg rounded-2xl p-6 md:p-8 flex flex-col justify-between"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border)',
          boxShadow: '0 0 50px rgba(0,0,0,0.9)',
        }}
      >
        <div>
          <div className="flex items-center justify-between pb-3 mb-6 border-b" style={{ borderColor: 'var(--border)' }}>
            <div className="flex items-center gap-2">
              <Camera className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                ESP32-CAM Pairing · Step {step} of 3
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-xs px-2.5 py-1 rounded-lg"
              style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
            >
              Close
            </button>
          </div>

          {step === 1 && (
            <div className="space-y-4 slide-up">
              <h2 className="text-xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                Pair ESP32 SightCam
              </h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Blind users cannot enter IP addresses. SightCompanion automatically scans your phone hotspot subnet to discover the camera instantly.
              </p>

              <div
                className="p-4 rounded-xl space-y-3"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
              >
                <div>
                  <label className="text-[10px] uppercase font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>
                    Connection Mode (Helper Settings)
                  </label>
                  <select
                    value={connectionMode}
                    onChange={(e) => setConnectionMode(e.target.value as ConnectionMode)}
                    className="w-full px-3 py-2 rounded-lg text-xs outline-none"
                    style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
                  >
                    <option value="Phone hotspot">Phone hotspot (Default Recommended)</option>
                    <option value="Camera Wi-Fi">Camera Wi-Fi (Direct AP Mode 192.168.4.1)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] uppercase font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>
                    Capture Transport Method
                  </label>
                  <select
                    value={captureMethod}
                    onChange={(e) => setCaptureMethod(e.target.value as ConnectionMethod)}
                    className="w-full px-3 py-2 rounded-lg text-xs outline-none"
                    style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
                  >
                    <option value="poll">HTTP Poll /capture (Most Reliable, 8-10 fps)</option>
                    <option value="stream">Multipart MJPEG Stream :81/stream</option>
                  </select>
                </div>
              </div>

              {isScanning && (
                <div className="flex items-center gap-3 p-3 rounded-xl" style={{ background: 'rgba(250,204,21,0.08)', border: '1px solid rgba(250,204,21,0.2)' }}>
                  <RefreshCw className="w-4 h-4 animate-spin text-yellow-400" />
                  <span className="text-xs font-medium text-yellow-400">{scanStatusMsg}</span>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 slide-up">
              <h2 className="text-xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                Sighted Helper Manual IP Entry
              </h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Automatic scan completed. If your router assigned a custom IP to the ESP32-CAM, enter it below for pairing.
              </p>

              <div
                className="p-4 rounded-xl space-y-3"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
              >
                <div>
                  <label className="text-[10px] uppercase font-medium block mb-1" style={{ color: 'var(--text-muted)' }}>
                    Camera IP Host / Address
                  </label>
                  <input
                    type="text"
                    value={manualHost}
                    onChange={(e) => setManualHost(e.target.value)}
                    placeholder="192.168.4.1 or 192.168.x.x"
                    className="w-full px-3 py-2 rounded-lg text-xs outline-none font-mono"
                    style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
                  />
                </div>
                {scanStatusMsg && (
                  <p className="text-xs text-red-400">{scanStatusMsg}</p>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 slide-up">
              <h2 className="text-xl font-bold tracking-tight flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                <ShieldCheck className="w-6 h-6 text-green-400" />
                Camera Paired Successfully
              </h2>
              <div
                className="p-4 rounded-xl space-y-2 text-xs"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
              >
                <div className="flex justify-between" style={{ color: 'var(--text-secondary)' }}>
                  <span>Connected Host:</span>
                  <span className="font-mono font-semibold" style={{ color: 'var(--text-primary)' }}>{connectedHost}</span>
                </div>
                <div className="flex justify-between" style={{ color: 'var(--text-secondary)' }}>
                  <span>Connection Mode:</span>
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{connectionMode}</span>
                </div>
                <div className="flex justify-between" style={{ color: 'var(--text-secondary)' }}>
                  <span>Capture Method:</span>
                  <span className="font-semibold uppercase" style={{ color: 'var(--text-primary)' }}>{captureMethod}</span>
                </div>
                {cameraBattery !== null && (
                  <div className="flex justify-between" style={{ color: 'var(--text-secondary)' }}>
                    <span>Camera Battery:</span>
                    <span className="font-semibold text-green-400">{cameraBattery}%</span>
                  </div>
                )}
                {cameraRssi !== null && (
                  <div className="flex justify-between" style={{ color: 'var(--text-secondary)' }}>
                    <span>Wi-Fi Signal (RSSI):</span>
                    <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{cameraRssi} dBm</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="pt-6 flex gap-3">
          {step === 1 && (
            <>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="btn-ghost flex-1 py-3 text-xs font-semibold"
              >
                Manual Entry (Helper)
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={handleStartDiscovery}
                className="btn-primary flex-1 py-3 text-xs font-semibold flex items-center justify-center gap-2"
              >
                <Wifi className="w-4 h-4" />
                Start Auto-Scan
              </button>
            </>
          )}

          {step === 2 && (
            <>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="btn-ghost flex-1 py-3 text-xs font-semibold"
              >
                Back
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={handleManualConnect}
                className="btn-primary flex-1 py-3 text-xs font-semibold flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4" />
                Connect Host
              </button>
            </>
          )}

          {step === 3 && (
            <button
              type="button"
              onClick={handleFinishPairing}
              className="btn-primary w-full py-3.5 text-sm font-semibold flex items-center justify-center gap-2"
            >
              Start Vision Stream
              <Check className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
