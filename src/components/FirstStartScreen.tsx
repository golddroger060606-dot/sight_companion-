import React, { useEffect, useRef, useState } from 'react';
import { speechArbiter } from '../services/audioService';
import { earcons } from '../services/audioService';
import { FIRST_RUN_DISCLAIMER_TEXT } from '../services/safetyWatchdog';

const WELCOME_TEXT =
  'Welcome to Sight Companion. Tap anywhere or press Space to start.';

const START_SCREEN_DELAY_MS = 300;

export const FirstStartScreen: React.FC<{
  onComplete: () => void;
  hasAcknowledgedFirstRun: boolean;
  setHasAcknowledgedFirstRun: (value: boolean) => void;
}> = ({ onComplete, hasAcknowledgedFirstRun, setHasAcknowledgedFirstRun }) => {
  const [isActive, setIsActive] = useState(true);
  const tapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isActive) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        event.preventDefault();
        setIsActive(false);
        setTimeout(() => {
          earcons.playConfirm();
          speechArbiter.unlock();
          speechArbiter.speak(FIRST_RUN_DISCLAIMER_TEXT, {
            priority: 'important',
            bypassCooldown: true,
          });
          setHasAcknowledgedFirstRun(true);
          onComplete();
        }, START_SCREEN_DELAY_MS);
      }
    };

    const handleTouchStart = () => {
      setIsActive(false);
      setTimeout(() => {
        earcons.playConfirm();
        speechArbiter.unlock();
        speechArbiter.speak(FIRST_RUN_DISCLAIMER_TEXT, {
          priority: 'important',
          bypassCooldown: true,
        });
        setHasAcknowledgedFirstRun(true);
        onComplete();
      }, START_SCREEN_DELAY_MS);
    };

    document.addEventListener('keydown', handleKeyDown);
    tapRef.current?.addEventListener('touchstart', handleTouchStart);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      tapRef.current?.removeEventListener('touchstart', handleTouchStart);
    };
  }, [isActive]);

  if (!isActive) return null;

  return (
    <div
      ref={tapRef}
      role="dialog"
      aria-modal="true"
      aria-label="Sight Companion start screen"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        background: 'rgba(9,9,11,0.98)',
        backdropFilter: 'blur(20px)',
      }}
    >
      <div
        className="text-center"
        style={{
          maxWidth: '90vw',
          maxHeight: '90vh',
          display: 'inline-flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          className="w-64 h-64 rounded-3xl flex items-center justify-center mb-6"
          style={{
            background: 'var(--bg-elevated)',
            border: '2px solid var(--border-accent)',
          }}
        >
          <span
            className="w-32 h-32 text-6xl font-bold"
            style={{ color: 'var(--accent)' }}
          >
            Sight Companion
          </span>
        </div>

        <h2 className="text-2xl font-bold tracking-tight mb-4" style={{ color: 'var(--text-primary)' }}>
          Tap anywhere or press Space to start
        </h2>

        <p className="text-lg leading-relaxed mb-8" style={{ color: 'var(--text-secondary)' }}>
          {WELCOME_TEXT}
        </p>
      </div>
    </div>
  );
};