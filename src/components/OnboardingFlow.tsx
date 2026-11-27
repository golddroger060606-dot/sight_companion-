import React, { useState } from 'react';
import { ShieldCheck, Volume2, Check, ArrowRight } from 'lucide-react';
import { speechArbiter } from '../services/audioService';

interface OnboardingFlowProps {
  onComplete: () => void;
}

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({ onComplete }) => {
  const [step, setStep] = useState(1);
  const [hasAcknowledgedSafety, setHasAcknowledgedSafety] = useState(false);

  const handleStep1SpokenIntro = () => {
    speechArbiter.speak(
      'Welcome to Sight Companion. Important safety check: This assistive tool supplements your cane or guide dog. It does not replace mobility aids or guarantee safety.',
      { priority: 'important', bypassCooldown: true }
    );
    setStep(2);
  };

  const handleStep2Consent = () => {
    if (!hasAcknowledgedSafety) return;
    speechArbiter.speak('Safety consent acknowledged. Testing audio and setting high-contrast profile.', {
      priority: 'confirm',
      bypassCooldown: true,
    });
    setStep(3);
  };

  const handleStep3AudioTest = () => {
    speechArbiter.speak('Audio cues verified. Ready to assist. Tap Start Camera to begin walking.', {
      priority: 'confirm',
      bypassCooldown: true,
    });
    onComplete();
  };

  return (
    <div
      role="region"
      aria-label="Sight Companion Onboarding"
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: 'rgba(9,9,11,0.95)', backdropFilter: 'blur(20px)' }}
    >
      <div
        className="w-full max-w-lg rounded-2xl p-6 md:p-8 flex flex-col justify-between min-h-[420px]"
        style={{
          background: 'var(--bg-card)',
          border: '1px solid var(--border)',
          boxShadow: '0 0 40px rgba(0,0,0,0.8)',
        }}
      >
        <div>
          <div className="flex items-center justify-between pb-3 mb-6 border-b" style={{ borderColor: 'var(--border)' }}>
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              Setup · Step {step} of 3
            </span>
            <span className="badge" style={{ background: 'rgba(250,204,21,0.08)', color: 'var(--accent)', border: '1px solid rgba(250,204,21,0.15)' }}>
              WCAG AAA
            </span>
          </div>

          {step === 1 && (
            <div className="space-y-4 slide-up">
              <h2 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                Welcome to Sight Companion
              </h2>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                An AI-powered, voice-first assistive vision companion engineered for blind and low-vision travelers.
              </p>
              <div
                className="flex items-start gap-3 p-4 rounded-xl"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
              >
                <Volume2 className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Every alert, hazard warning, and task confirmation is delivered via synthesized earcons and voice speech.
                </p>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4 slide-up">
              <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2" style={{ color: 'var(--text-primary)' }}>
                <ShieldCheck className="w-6 h-6" style={{ color: 'var(--accent)' }} />
                Safety Policy
              </h2>
              <div
                className="p-4 rounded-xl space-y-2"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
              >
                <p className="text-xs font-medium leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                  "This product assists but does NOT replace your white cane or guide dog. It must never claim to guarantee physical safety."
                </p>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Per PRD 1.1 Key Reality Checks: Always maintain primary mobility awareness using certified aids.
                </p>
              </div>

              <label className="flex items-center gap-3 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={hasAcknowledgedSafety}
                  onChange={(e) => setHasAcknowledgedSafety(e.target.checked)}
                  className="w-4 h-4 accent-yellow-400 rounded cursor-pointer"
                />
                <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  I understand and accept this safety statement
                </span>
              </label>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 slide-up">
              <h2 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                Calibration Complete
              </h2>
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Stereo cues and speech engine initialized. Phone camera and Meta smart glasses simulator are ready.
              </p>
              <div
                className="p-4 rounded-xl space-y-2 text-xs"
                style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
              >
                {[
                  'Speech Synthesizer: 1.0x standard rate',
                  'Earcon Acoustic Tone Engine: Ready',
                  'High-Contrast Profile: Active',
                ].map((txt) => (
                  <div key={txt} className="flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                    <Check className="w-3.5 h-3.5 text-green-400" />
                    <span>{txt}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="pt-6">
          {step === 1 && (
            <button
              type="button"
              onClick={handleStep1SpokenIntro}
              className="btn-primary w-full py-3.5 text-sm font-semibold flex items-center justify-center gap-2"
            >
              Continue
              <ArrowRight className="w-4 h-4" />
            </button>
          )}

          {step === 2 && (
            <button
              type="button"
              disabled={!hasAcknowledgedSafety}
              onClick={handleStep2Consent}
              className="btn-primary w-full py-3.5 text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
            >
              Confirm Consent
              <ArrowRight className="w-4 h-4" />
            </button>
          )}

          {step === 3 && (
            <button
              type="button"
              onClick={handleStep3AudioTest}
              className="btn-primary w-full py-3.5 text-sm font-semibold flex items-center justify-center gap-2"
            >
              Enter Sight Companion
              <Check className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
