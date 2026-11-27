import React, { useState } from 'react';
import {
  CheckCircle,
  XCircle,
  ShoppingBag,
  Navigation,
  KeyRound,
  Clock,
  Sparkles,
  Receipt,
  CheckCheck,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { AgentTask } from '../types/sightCompanion';

interface AgentTaskModalProps {
  tasks: AgentTask[];
  onConfirmTask: (taskId: string, voicePinProvided?: string) => void;
  onCancelTask: (taskId: string) => void;
  onCreateSampleTask: (sampleType: 'lunch' | 'ride' | 'find_keys' | 'reminder') => void;
}

export const AgentTaskPanel: React.FC<AgentTaskModalProps> = ({
  tasks,
  onConfirmTask,
  onCancelTask,
  onCreateSampleTask,
}) => {
  const [pinInputs, setPinInputs] = useState<Record<string, string>>({});
  const [expandedTasks, setExpandedTasks] = useState<Record<string, boolean>>({});

  const pendingConfirmTasks = tasks.filter((t) => t.status === 'awaiting_confirmation');
  const otherTasks = tasks.filter((t) => t.status !== 'awaiting_confirmation');

  const toggleExpanded = (taskId: string) => {
    setExpandedTasks((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  };

  const statusColor = (status: string) => {
    if (status === 'done') return { bg: 'rgba(34,197,94,0.1)', color: '#4ade80', border: 'rgba(34,197,94,0.2)' };
    if (status === 'running') return { bg: 'rgba(250,204,21,0.1)', color: 'var(--accent)', border: 'rgba(250,204,21,0.2)' };
    if (status === 'cancelled') return { bg: 'rgba(113,113,122,0.1)', color: '#71717a', border: 'rgba(113,113,122,0.2)' };
    return { bg: 'var(--bg-elevated)', color: 'var(--text-muted)', border: 'var(--border)' };
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Tasks & Orders
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onCreateSampleTask('lunch')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all btn-ghost"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            Order Lunch
          </button>
          <button
            type="button"
            onClick={() => onCreateSampleTask('ride')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all btn-ghost"
          >
            <Navigation className="w-3.5 h-3.5" />
            Book Ride
          </button>
        </div>
      </div>

      {/* Pending Confirmation Tasks */}
      {pendingConfirmTasks.length > 0 && (
        <div className="space-y-3">
          <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Awaiting authorization
          </p>
          {pendingConfirmTasks.map((task) => (
            <div
              key={task.id}
              className="rounded-xl p-4 space-y-4"
              style={{
                background: 'var(--bg-card)',
                border: '1px solid rgba(250,204,21,0.3)',
                boxShadow: '0 0 20px rgba(250,204,21,0.06)',
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {task.title}
                  </h3>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {task.description}
                  </p>
                </div>
                <span
                  className="badge shrink-0"
                  style={{ background: 'rgba(250,204,21,0.1)', color: 'var(--accent)', border: '1px solid rgba(250,204,21,0.25)' }}
                >
                  Stage 4
                </span>
              </div>

              {task.confirmationDetails && (
                <div
                  className="rounded-lg p-3 space-y-3"
                  style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
                >
                  <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    {task.confirmationDetails.promptSpokenText || task.confirmationDetails.summary}
                  </p>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {task.confirmationDetails.subtotal !== undefined && (
                      <div className="rounded-lg p-2.5" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
                        <p className="text-[10px] uppercase font-medium mb-1" style={{ color: 'var(--text-muted)' }}>Subtotal</p>
                        <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>${task.confirmationDetails.subtotal.toFixed(2)}</p>
                      </div>
                    )}
                    {task.confirmationDetails.tax !== undefined && (
                      <div className="rounded-lg p-2.5" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
                        <p className="text-[10px] uppercase font-medium mb-1" style={{ color: 'var(--text-muted)' }}>Tax</p>
                        <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>${task.confirmationDetails.tax.toFixed(2)}</p>
                      </div>
                    )}
                    {task.confirmationDetails.deliveryOrBookingFee !== undefined && (
                      <div className="rounded-lg p-2.5" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
                        <p className="text-[10px] uppercase font-medium mb-1" style={{ color: 'var(--text-muted)' }}>Fee</p>
                        <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>${task.confirmationDetails.deliveryOrBookingFee.toFixed(2)}</p>
                      </div>
                    )}
                    {task.confirmationDetails.amount !== undefined && (
                      <div className="rounded-lg p-2.5" style={{ background: 'rgba(250,204,21,0.08)', border: '1px solid rgba(250,204,21,0.2)' }}>
                        <p className="text-[10px] uppercase font-medium mb-1" style={{ color: 'var(--accent)' }}>Total</p>
                        <p className="text-sm font-bold" style={{ color: 'var(--accent)' }}>${task.confirmationDetails.amount.toFixed(2)}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div
                  className="flex items-center gap-2 flex-1 px-3 py-2 rounded-lg"
                  style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
                >
                  <KeyRound className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <input
                    type="password"
                    maxLength={4}
                    placeholder="Voice PIN (optional)"
                    value={pinInputs[task.id] || ''}
                    onChange={(e) => setPinInputs((prev) => ({ ...prev, [task.id]: e.target.value }))}
                    className="bg-transparent text-sm font-mono w-full outline-none"
                    style={{ color: 'var(--text-primary)' }}
                    aria-label="Voice PIN"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onConfirmTask(task.id, pinInputs[task.id])}
                    className="btn-primary flex-1 sm:flex-initial px-4 py-2 text-sm font-semibold flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle className="w-4 h-4" />
                    Authorize
                  </button>
                  <button
                    type="button"
                    onClick={() => onCancelTask(task.id)}
                    className="px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 transition-all"
                    style={{
                      background: 'rgba(239,68,68,0.08)',
                      border: '1px solid rgba(239,68,68,0.2)',
                      color: '#f87171',
                    }}
                  >
                    <XCircle className="w-4 h-4" />
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Task History */}
      <div className="space-y-2">
        <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
          Execution history
        </p>

        {otherTasks.length === 0 && (
          <div
            className="rounded-xl p-6 text-center"
            style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
          >
            <Clock className="w-8 h-8 mx-auto mb-2" style={{ color: 'var(--text-muted)' }} />
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              No completed tasks yet. Voice "order lunch" or "book a ride" to get started.
            </p>
          </div>
        )}

        {otherTasks.map((t) => {
          const sc = statusColor(t.status);
          const isExpanded = expandedTasks[t.id];
          return (
            <div
              key={t.id}
              className="rounded-xl overflow-hidden"
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
            >
              <button
                type="button"
                onClick={() => toggleExpanded(t.id)}
                className="w-full flex items-center justify-between p-3.5 text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div>
                    <p className="text-sm font-medium truncate" style={{ color: 'var(--text-primary)' }}>{t.title}</p>
                    <p className="text-xs truncate" style={{ color: 'var(--text-muted)' }}>{t.description}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 ml-3">
                  {t.backendVerificationPayload && (
                    <span
                      className="badge hidden sm:flex"
                      style={{ background: 'rgba(34,197,94,0.1)', color: '#4ade80', border: '1px solid rgba(34,197,94,0.2)' }}
                    >
                      <CheckCheck className="w-3 h-3" />
                      Verified
                    </span>
                  )}
                  <span
                    className="badge"
                    style={{ background: sc.bg, color: sc.color, border: `1px solid ${sc.border}` }}
                  >
                    {t.status}
                  </span>
                  {isExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                  )}
                </div>
              </button>

              {isExpanded && (
                <div
                  className="px-3.5 pb-3.5 space-y-3 border-t"
                  style={{ borderColor: 'var(--border)' }}
                >
                  {t.backendVerificationPayload && (
                    <div
                      className="flex items-center justify-between px-3 py-2 rounded-lg mt-3"
                      style={{ background: 'rgba(34,197,94,0.06)', border: '1px solid rgba(34,197,94,0.15)' }}
                    >
                      <div className="flex items-center gap-2 font-mono text-xs" style={{ color: '#4ade80' }}>
                        <Receipt className="w-3.5 h-3.5" />
                        TxID: {t.backendVerificationPayload.transactionId}
                      </div>
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {new Date(t.backendVerificationPayload.verifiedAt).toLocaleTimeString()}
                      </span>
                    </div>
                  )}

                  {t.steps && t.steps.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-medium uppercase" style={{ color: 'var(--text-muted)' }}>
                        Execution steps
                      </p>
                      {t.steps.map((st) => {
                        const sc2 = statusColor(st.status);
                        return (
                          <div
                            key={st.seq}
                            className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg"
                            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0"
                                style={{ background: 'var(--bg-card)', color: 'var(--text-secondary)' }}
                              >
                                {st.seq}
                              </span>
                              <span className="text-xs truncate" style={{ color: 'var(--text-secondary)' }}>
                                {st.detail}
                              </span>
                            </div>
                            <span
                              className="text-[10px] font-semibold shrink-0"
                              style={{ color: sc2.color }}
                            >
                              {st.status}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
