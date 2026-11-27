import React from 'react';
import { Glasses, BatteryCharging, Thermometer, Wifi, Volume2, ShieldAlert, Radio } from 'lucide-react';
import { DeviceStatus } from '../types/sightCompanion';

interface MetaGlassesHudProps {
  deviceStatus: DeviceStatus;
  onToggleDeviceSource: () => void;
  onSimulateTap: (type: 'single' | 'double' | 'long') => void;
  lastSpokenText: string;
}

export const MetaGlassesHud: React.FC<MetaGlassesHudProps> = ({
  deviceStatus,
  onToggleDeviceSource,
  onSimulateTap,
  lastSpokenText,
}) => {
  const isGlasses = deviceStatus.activeSource === 'meta_glasses';

  const stats = [
    {
      icon: BatteryCharging,
      label: 'Battery',
      value: `${deviceStatus.batteryLevel}%`,
      color: deviceStatus.batteryLevel > 20 ? '#4ade80' : '#f87171',
    },
    {
      icon: Thermometer,
      label: 'Thermal',
      value: deviceStatus.temperatureState,
      color: deviceStatus.temperatureState === 'normal' ? '#4ade80' : '#fb923c',
    },
    {
      icon: Wifi,
      label: 'Link',
      value: deviceStatus.connectionQuality,
      color: '#60a5fa',
    },
    {
      icon: Volume2,
      label: 'FPS',
      value: `${deviceStatus.fps} fps`,
      color: 'var(--accent)',
    },
  ];

  return (
    <div
      className="rounded-xl p-4 space-y-4"
      style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-accent)' }}
          >
            <Glasses className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                {isGlasses ? 'Meta Smart Glasses' : 'Phone Camera'}
              </h3>
              <span
                className="text-xs px-2 py-0.5 rounded-full"
                style={{
                  background: deviceStatus.isGlassesConnected
                    ? 'rgba(74,222,128,0.1)'
                    : 'var(--bg-elevated)',
                  color: deviceStatus.isGlassesConnected ? '#4ade80' : 'var(--text-muted)',
                  border: `1px solid ${deviceStatus.isGlassesConnected ? 'rgba(74,222,128,0.2)' : 'var(--border)'}`,
                }}
              >
                {deviceStatus.isGlassesConnected ? 'Ray-Ban Meta' : 'Standby'}
              </span>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Bone conduction audio · Wearables bridge
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleDeviceSource}
          className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all btn-ghost"
        >
          {isGlasses ? 'Use Phone' : 'Use Glasses'}
        </button>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {stats.map(({ icon: Icon, label, value, color }) => (
          <div
            key={label}
            className="flex items-center gap-2 px-3 py-2 rounded-lg"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" style={{ color }} />
            <div className="min-w-0">
              <p className="text-[10px] font-medium uppercase" style={{ color: 'var(--text-muted)' }}>{label}</p>
              <p className="text-xs font-semibold truncate capitalize" style={{ color: 'var(--text-primary)' }}>{value}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Gesture Controls */}
      <div>
        <p className="text-xs font-medium mb-2 flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
          <Radio className="w-3 h-3" />
          Touchpad gestures
        </p>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => onSimulateTap('single')}
            className="p-3 rounded-xl text-left transition-all"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--border-accent)'; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--border)'; }}
          >
            <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>Single tap</p>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>Listen / Wake</p>
          </button>

          <button
            type="button"
            onClick={() => onSimulateTap('double')}
            className="p-3 rounded-xl text-left transition-all"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--border-accent)'; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.borderColor = 'var(--border)'; }}
          >
            <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>Double tap</p>
            <p className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>Repeat last cue</p>
          </button>

          <button
            type="button"
            onClick={() => onSimulateTap('long')}
            className="p-3 rounded-xl text-left transition-all"
            style={{
              background: 'rgba(239,68,68,0.05)',
              border: '1px solid rgba(239,68,68,0.2)',
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = 'rgba(239,68,68,0.1)';
              (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(239,68,68,0.35)';
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = 'rgba(239,68,68,0.05)';
              (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(239,68,68,0.2)';
            }}
          >
            <p className="text-xs font-semibold flex items-center gap-1" style={{ color: '#f87171' }}>
              <ShieldAlert className="w-3 h-3" />
              Long press
            </p>
            <p className="text-[11px] mt-0.5" style={{ color: 'rgba(248,113,113,0.7)' }}>5-sec SOS</p>
          </button>
        </div>
      </div>
    </div>
  );
};
