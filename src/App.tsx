/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Eye,
  Camera,
  StopCircle,
  ShieldAlert,
  Volume2,
  VolumeX,
  HelpCircle,
  Route,
  MessageSquare,
  Mic,
  Ruler,
  Wifi,
  WifiOff,
  Contrast,
  Activity,
  Battery,
  Settings,
} from 'lucide-react';

import {
  HazardDetection,
  TrackedObject,
  DetectorMetrics,
  UltrasonicReading,
  EmergencyState,
  UserPreferences,
  ChatMessage,
  PrimaryUserSession,
  AssistantVoiceState,
} from './types/sightCompanion';

import { speechArbiter, earcons, type SpeechPriority } from './services/audioService';
import { describeSceneWithGemini, isOnlineSceneDescriptionAvailable } from './services/visionService';
import { planAssistantAction } from './services/nluPlannerService';
import { contextAwareSpeechManager } from './services/contextAwareSpeechManager';
import { resolveLocalObstaclesAnnouncement } from './services/localObstacleAnnouncement';
import { wakeWordManager } from './services/wakeWordService';
import { localVisionEngine } from './services/localVisionEngine';
import { ultrasonicSensorBridge } from './services/ultrasonicSensor';
import { formatSpokenDistance } from './services/distanceEstimator';
import { diagnosticsService } from './services/diagnosticsService';
import type { CameraStatus } from './services/camera/types';
import {
  safetyWatchdog,
  CAMERA_LOST_MESSAGE,
  type SafetyWatchdogSnapshot,
} from './services/safetyWatchdog';
import {
  initialEmergencyState,
  startEmergencyState,
  cancelEmergencyState,
  buildSosMessage,
  DEFAULT_EMERGENCY_NUMBER,
} from './services/emergencyService';

import { CameraFeed } from './components/CameraFeed';
import { CalibrationScreen } from './components/CalibrationScreen';
import { DiagnosticsScreen } from './components/DiagnosticsScreen';
import { GiantSpeechControls } from './components/GiantSpeechControls';
import { EmergencyModal } from './components/EmergencyModal';
import { OnboardingFlow } from './components/OnboardingFlow';
import { RealtimeNavigation } from './components/RealtimeNavigation';
import { GeminiChatPanel } from './components/GeminiChatPanel';
import { FirstStartScreen } from './components/FirstStartScreen';
import { SettingsScreen } from './components/SettingsScreen';

type TabId =
  | 'main'
  | 'calibration'
  | 'chat'
  | 'navigation'
  | 'diagnostics'
  | 'settings'
  | 'guide';

const NAV_ITEMS: { id: TabId; label: string; icon: React.ElementType; shortLabel: string }[] = [
  { id: 'main', label: 'Vision & Assistant', shortLabel: 'Vision', icon: Eye },
  { id: 'calibration', label: 'Calibration', shortLabel: 'Calibrate', icon: Ruler },
  { id: 'chat', label: 'Gemini Chat', shortLabel: 'Chat', icon: MessageSquare },
  { id: 'navigation', label: 'Navigation', shortLabel: 'Nav', icon: Route },
  { id: 'diagnostics', label: 'Diagnostics', shortLabel: 'Diag', icon: Activity },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
  { id: 'guide', label: 'Mobility Guide', shortLabel: 'Guide', icon: HelpCircle },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('main');

  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isPairingOpen, setIsPairingOpen] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isWakeWordActive, setIsWakeWordActive] = useState(false);
  const [wakeWordTriggered, setWakeWordTriggered] = useState(false);
  const [voiceState, setVoiceState] = useState<AssistantVoiceState>('IDLE_LISTENING');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [lastSpokenText, setLastSpokenText] = useState('');
  const [assertiveLiveText, setAssertiveLiveText] = useState('');
  const [politeLiveText, setPoliteLiveText] = useState('');
  const [isMuted, setIsMuted] = useState(false);
  const [currentVelocityKmh, setCurrentVelocityKmh] = useState<number | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [currentLocation, setCurrentLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [hasAcknowledgedFirstRun, setHasAcknowledgedFirstRun] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sight_companion_first_run_ack') === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!hasAcknowledgedFirstRun) return;
    if (!localStorage.getItem('sight_camera_last_host')) {
      setIsPairingOpen(true);
    }
  }, [hasAcknowledgedFirstRun]);

  const [activeHazards, setActiveHazards] = useState<HazardDetection[]>([]);
  const [trackedObjects, setTrackedObjects] = useState<TrackedObject[]>([]);
  const [detectorMetrics, setDetectorMetrics] = useState<DetectorMetrics>(() =>
    localVisionEngine.getMetrics()
  );
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>({
    state: 'stopped',
    fps: 0,
    lastFrameAgeMs: 9999,
    resolution: '0x0',
  });
  const [cameraSourceType, setCameraSourceType] = useState<'esp32' | 'dev_device'>('esp32');
  const [cameraHost, setCameraHost] = useState<string>(() => {
    try {
      return localStorage.getItem('sight_camera_last_host') || '192.168.4.1';
    } catch {
      return '192.168.4.1';
    }
  });
  const cameraStatusRef = useRef<CameraStatus>(cameraStatus);
  const detectorMetricsRef = useRef<DetectorMetrics>(detectorMetrics);
  const [safetySnapshot, setSafetySnapshot] = useState<SafetyWatchdogSnapshot>(() => ({
    isVisionHealthy: false,
    isLost: false,
    selfTest: safetyWatchdog.getSelfTestState(),
    lowBatteryWarning: false,
    weakWifiWarning: false,
  }));
  const [ultrasonicReading, setUltrasonicReading] = useState<UltrasonicReading | null>(() =>
    ultrasonicSensorBridge.getFreshReading()
  );
  const [searchingObject, setSearchingObject] = useState<string | null>(null);
  const [isDescribingScene, setIsDescribingScene] = useState(false);
  const snapshotGetterRef = useRef<(() => string) | null>(null);
  const hasWelcomedRef = useRef<boolean>(false);
  const [targetedNavDestination, setTargetedNavDestination] = useState<string | null>(null);

  const [preferences, setPreferences] = useState<UserPreferences>(() => {
    const defaults: UserPreferences = {
      userName: 'Alex Morgan',
      visualCondition: 'total_blindness',
      emergencyContacts: [],
      emergencyNumber: '112',
      emergencyConsent: false,
      preferredWakeWord: 'bro',
      verbosity: 'standard',
      speechRate: 1.0,
      units: 'meters',
      voicePin: '1234',
      theme: 'high-contrast-yellow',
      autoDescribeInterval: 0,
      spatialAudio: true,
      hapticFeedback: true,
      keepVideoOnDevice: true,
      keepAudioOnDevice: true,
      safetyAgreed: true,
      freeSpaceAlertsEnabled: false,
    };
    try {
      const saved = localStorage.getItem('sight_companion_preferences');
      if (saved) return { ...defaults, ...JSON.parse(saved) };
    } catch (e) {
      console.warn('Failed to load saved preferences:', e);
    }
    return defaults;
  });

  const [primaryUserSession, setPrimaryUserSession] = useState<PrimaryUserSession>({
    isRecognized: false,
    confidence: 0,
    recognizedAt: null,
    hasAnnouncedRecognition: false,
    lastAnnouncementTimestamp: null,
    slidingWindowExpiry: 0,
    userId: 'user-001',
    userName: preferences.userName,
  });

  const primaryUserSessionRef = useRef<PrimaryUserSession>(primaryUserSession);
  useEffect(() => {
    primaryUserSessionRef.current = {
      ...primaryUserSessionRef.current,
      userName: preferences.userName,
    };
  }, [preferences.userName]);

  const updatePreferences = useCallback((newPref: Partial<UserPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...newPref };
      try {
        localStorage.setItem('sight_companion_preferences', JSON.stringify(next));
      } catch (e) {
        console.warn('Failed to save preferences:', e);
      }
      if (newPref.preferredWakeWord) {
        wakeWordManager.updateWakeWord(newPref.preferredWakeWord);
      }
      if (newPref.userName) {
        primaryUserSessionRef.current = {
          ...primaryUserSessionRef.current,
          userName: newPref.userName,
        };
      }
      if (typeof newPref.freeSpaceAlertsEnabled === 'boolean') {
        localVisionEngine.setFreeSpaceEnabled(newPref.freeSpaceAlertsEnabled);
      }
      return next;
    });
  }, []);

  const [emergencyState, setEmergencyState] = useState<EmergencyState>(initialEmergencyState);

  const countdownTimerRef = useRef<NodeJS.Timeout | null>(null);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'msg-welcome',
      sender: 'gemini',
      text: 'Sight Companion online. Say your wake word or tap the microphone to begin.',
      timestamp: Date.now() - 30000,
    },
  ]);
  const [isChatProcessing, setIsChatProcessing] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', preferences.theme || 'high-contrast-yellow');
  }, [preferences.theme]);

  useEffect(() => {
    speechArbiter.setRate(preferences.speechRate);
  }, [preferences.speechRate]);

  useEffect(() => {
    localVisionEngine.setFreeSpaceEnabled(preferences.freeSpaceAlertsEnabled ?? false);
  }, [preferences.freeSpaceAlertsEnabled]);

  useEffect(() => {
    const unsub = speechArbiter.subscribe((speaking, text, priority?: SpeechPriority) => {
      setIsSpeaking(speaking);
      if (text) {
        setLastSpokenText(text);
        if (priority === 'critical') {
          setAssertiveLiveText(text);
        } else {
          setPoliteLiveText(text);
        }
      }
    });
    return () => { unsub(); };
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const unsubUs = ultrasonicSensorBridge.subscribe(setUltrasonicReading);
    const unsubMetrics = localVisionEngine.subscribeMetrics((metrics) => {
      detectorMetricsRef.current = metrics;
      setDetectorMetrics(metrics);
    });
    return () => {
      unsubUs();
      unsubMetrics();
    };
  }, []);

  // Periodic safety watchdog tick (enforces 10s repeat on camera/model loss & updates self-test)
  useEffect(() => {
    const evaluateNow = () => {
      const snap = safetyWatchdog.evaluate({
        isCameraActive,
        cameraStatus: cameraStatusRef.current,
        detectorMetrics: detectorMetricsRef.current,
      });
      setSafetySnapshot(snap);
      if (snap.isLost) {
        setActiveHazards([]);
        setTrackedObjects([]);
      }
    };

    evaluateNow();
    if (!isCameraActive) return;
    const timer = setInterval(evaluateNow, 1000);
    return () => clearInterval(timer);
  }, [isCameraActive, cameraStatus, detectorMetrics]);

  useEffect(() => {
    if (!navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const speedKmh =
          pos.coords.speed !== null && !isNaN(pos.coords.speed) ? pos.coords.speed * 3.6 : null;
        setCurrentVelocityKmh(speedKmh ?? null);
        localVisionEngine.setUserSpeedKmh(speedKmh);
        setCurrentLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 2000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  useEffect(() => {
    if (emergencyState.isActive && emergencyState.cancelCountdown > 0) {
      countdownTimerRef.current = setTimeout(() => {
        setEmergencyState((prev: EmergencyState) => ({ ...prev, cancelCountdown: prev.cancelCountdown - 1 }));
      }, 1000);
    } else if (emergencyState.isActive && emergencyState.cancelCountdown === 0) {
      if (countdownTimerRef.current) clearTimeout(countdownTimerRef.current);
    }
    return () => { if (countdownTimerRef.current) clearTimeout(countdownTimerRef.current); };
  }, [emergencyState.isActive, emergencyState.cancelCountdown]);

  const processVoiceCommand = useCallback(
    async (commandText: string) => {
      if (!commandText || !commandText.trim()) return;
      setVoiceState('EXECUTING');

      const plan = await planAssistantAction(commandText, {
        isCameraActive,
        pendingTasks: [],
        conversationHistory: chatMessages,
        userProfile: { userName: preferences.userName, visualCondition: preferences.visualCondition },
      });

      switch (plan.actionType) {
        case 'emergency':
          triggerEmergency(`Voice trigger: "${commandText}"`);
          break;
        case 'camera_start':
          setIsCameraActive(true);
          speechArbiter.speak(plan.spokenResponse, { priority: 'confirm', bypassCooldown: true });
          break;
        case 'camera_stop':
          setIsCameraActive(false);
          localVisionEngine.stop();
          safetyWatchdog.resetSession();
          speechArbiter.cancel();
          setActiveHazards([]);
          setTrackedObjects([]);
          setSearchingObject(null);
          contextAwareSpeechManager.reset();
          primaryUserSessionRef.current = { ...primaryUserSessionRef.current, isRecognized: false, hasAnnouncedRecognition: false, slidingWindowExpiry: 0 };
          setPrimaryUserSession(primaryUserSessionRef.current);
          speechArbiter.speak(plan.spokenResponse, { priority: 'important', bypassCooldown: true });
          break;
        case 'repeat':
          speechArbiter.repeat();
          break;
        case 'volume_louder':
          speechArbiter.louder();
          break;
        case 'rate_slower': {
          const nextRate = Math.max(0.7, Number((preferences.speechRate - 0.15).toFixed(2)));
          updatePreferences({ speechRate: nextRate });
          speechArbiter.setRate(nextRate);
          speechArbiter.speak(`Speaking slower, ${Math.round(nextRate * 100)} percent speed.`, {
            priority: 'important',
            rate: nextRate,
            bypassCooldown: true,
          });
          break;
        }
        case 'system_status': {
          setActiveTab('diagnostics');
          const snap = safetyWatchdog.evaluate({
            isCameraActive,
            cameraStatus: cameraStatusRef.current,
            detectorMetrics: detectorMetricsRef.current,
          });
          setSafetySnapshot(snap);
          const parts: string[] = [];
          if (!isCameraActive || !snap.isVisionHealthy) {
            parts.push('Camera not connected.');
          } else {
            parts.push('Camera connected.');
          }
          if (snap.lowBatteryWarning) {
            parts.push('Battery low.');
          }
          if (snap.weakWifiWarning) {
            parts.push('Weak signal.');
          }
          speechArbiter.speak(parts.join(' '), { priority: 'important', bypassCooldown: true });
          break;
        }
        case 'system_status_detail': {
          setActiveTab('diagnostics');
          const snap = safetyWatchdog.evaluate({
            isCameraActive,
            cameraStatus: cameraStatusRef.current,
            detectorMetrics: detectorMetricsRef.current,
          });
          setSafetySnapshot(snap);
          const st = snap.selfTest;
          const parts: string[] = [];
          if (!isCameraActive) {
            parts.push('Camera stopped.');
          } else if (!snap.isVisionHealthy) {
            parts.push(CAMERA_LOST_MESSAGE);
          } else {
            parts.push(
              `Camera connected, detector at ${detectorMetricsRef.current.fps.toFixed(1)} frames per second on ${detectorMetricsRef.current.backend}.`
            );
          }
          if (typeof cameraStatusRef.current.battery === 'number') {
            parts.push(`Camera battery ${cameraStatusRef.current.battery} percent.`);
          }
          if (typeof cameraStatusRef.current.rssi === 'number') {
            parts.push(`Wi-Fi signal ${cameraStatusRef.current.rssi} dBm.`);
          }
          parts.push(
            st.completed
              ? 'Startup self-test complete.'
              : `Self-test: speech ${st.speechWorking ? 'ready' : 'pending'}, camera ${st.cameraFound ? 'found' : 'waiting'}, frame ${st.frameReceived ? 'received' : 'waiting'}, model ${st.modelLoaded ? 'loaded' : 'loading'}.`
          );
          const full = parts.join(' ');
          speechArbiter.speak(full, { priority: 'important', bypassCooldown: true });
          diagnosticsService.recordInfo('system', `Detailed status: ${full}`);
          break;
        }
        case 'describe_scene': {
          const onlineCheck = isOnlineSceneDescriptionAvailable();
          if (!onlineCheck.available) {
            speechArbiter.speak(
              onlineCheck.reason || 'Scene description requires internet access. Local obstacle detection remains active.',
              { priority: 'important', bypassCooldown: true }
            );
            break;
          }
          if (!isCameraActive) {
            setIsCameraActive(true);
            speechArbiter.speak('Camera started. Tap Describe Scene again once live to describe surroundings.', {
              priority: 'important',
              bypassCooldown: true,
            });
            break;
          }
          const snapshot = snapshotGetterRef.current ? snapshotGetterRef.current() : '';
          setIsDescribingScene(true);
          try {
            const result = await describeSceneWithGemini(snapshot);
            speechArbiter.speak(result.spokenSummary, { priority: 'important', bypassCooldown: true });
          } finally {
            setIsDescribingScene(false);
          }
          break;
        }
        case 'local_obstacles_summary': {
          if (!isCameraActive) {
            speechArbiter.speak('Camera is stopped. Tap Start or say start to begin.', {
              priority: 'important',
              bypassCooldown: true,
            });
            break;
          }
          const snap = safetyWatchdog.evaluate({
            isCameraActive,
            cameraStatus: cameraStatusRef.current,
            detectorMetrics: detectorMetricsRef.current,
          });
          const currentTracks = localVisionEngine.getLatestTracks();
          const announcement = resolveLocalObstaclesAnnouncement({
            isVisionHealthy: snap.isVisionHealthy,
            tracks: currentTracks,
          });
          speechArbiter.speak(announcement.text, {
            priority: announcement.priority,
            bypassCooldown: true,
          });
          break;
        }
        case 'find_object': {
          const item = plan.targetItem || 'chair';
          setSearchingObject(item);
          setIsCameraActive(true);
          contextAwareSpeechManager.setActiveGoal(item);
          const snap = safetyWatchdog.evaluate({
            isCameraActive: true,
            cameraStatus: cameraStatusRef.current,
            detectorMetrics: detectorMetricsRef.current,
          });
          const matches = snap.isVisionHealthy
            ? localVisionEngine
                .getLatestTracks()
                .filter((t) => t.label.toLowerCase().includes(item.toLowerCase()))
            : [];
          const summary =
            matches.length > 0
              ? `${matches[0].label} ${matches[0].direction} at ${matches[0].clockPosition} o'clock, ${formatSpokenDistance(matches[0].distanceMeters)}.`
              : `Scanning locally for ${item}.`;
          speechArbiter.speak(summary, { priority: 'confirm', bypassCooldown: true });
          break;
        }
        case 'navigate': {
          if (plan.isAmbiguousDestination) {
            speechArbiter.speak(plan.spokenResponse, { priority: 'important', bypassCooldown: true });
          } else if (plan.targetDestination) {
            setTargetedNavDestination(plan.targetDestination);
            setActiveTab('navigation');
            speechArbiter.speak(`Setting route to ${plan.targetDestination}.`, { priority: 'confirm', bypassCooldown: true });
          }
          break;
        }
        case 'where_am_i': {
          setActiveTab('navigation');
          speechArbiter.speak('Checking current location...', { priority: 'confirm', bypassCooldown: true });
          break;
        }
        default: {
          const chatReply = plan.fullChatResponse || plan.spokenResponse;
          setChatMessages((prev) => [
            ...prev,
            { id: `user-${Date.now()}`, sender: 'user', text: commandText, timestamp: Date.now() },
            { id: `gemini-${Date.now() + 1}`, sender: 'gemini', text: chatReply, timestamp: Date.now() + 1, actionTaken: plan.actionType !== 'general_chat' ? plan.actionType : undefined },
          ]);
          speechArbiter.speak(plan.spokenResponse, { priority: 'info', bypassCooldown: true });
          break;
        }
      }
      setVoiceState('IDLE_LISTENING');
    },
    [isCameraActive, preferences.userName, preferences.visualCondition, chatMessages]
  );

  const activeUserRecognitionRef = useRef<any>(null);
  const isManualListeningRef = useRef<boolean>(false);
  const processVoiceCommandRef = useRef(processVoiceCommand);

  useEffect(() => {
    processVoiceCommandRef.current = processVoiceCommand;
  }, [processVoiceCommand]);

  useEffect(() => {
    wakeWordManager.init(preferences.preferredWakeWord || 'bro', {
      onWakeWordTriggered: () => {
        setWakeWordTriggered(true);
        setVoiceState('LISTENING');
        setIsListening(true);
        setTimeout(() => setWakeWordTriggered(false), 2500);
      },
      onCommandCaptured: (command: string) => {
        setIsListening(false);
        setVoiceState('EXECUTING');
        processVoiceCommandRef.current(command);
      },
      onListeningStateChange: (listening: boolean) => {
        setIsListening(listening);
        if (listening) {
          setVoiceState('LISTENING');
        } else {
          setVoiceState((prev) => (prev === 'LISTENING' ? 'IDLE_LISTENING' : prev));
        }
      },
      onError: (err: string) => { console.warn('Wake word notice:', err); },
    });
    wakeWordManager.setEnabled(isWakeWordActive);
    return () => wakeWordManager.stop();
  }, [isWakeWordActive, preferences.preferredWakeWord]);

  const toggleListening = () => {
    if (isListening || isManualListeningRef.current) {
      isManualListeningRef.current = false;
      if (activeUserRecognitionRef.current) {
        try { activeUserRecognitionRef.current.stop(); } catch {}
        activeUserRecognitionRef.current = null;
      }
      setIsListening(false);
      setVoiceState('IDLE_LISTENING');
      wakeWordManager.setManualListening(false);
      return;
    }

    speechArbiter.cancel();
    isManualListeningRef.current = true;
    wakeWordManager.setManualListening(true);

    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      isManualListeningRef.current = false;
      wakeWordManager.setManualListening(false);
      speechArbiter.speak('Speech recognition is not supported in this browser.', { priority: 'info', bypassCooldown: true });
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        setIsListening(true);
        setVoiceState('LISTENING');
        earcons.playInfo();
      };

      recognition.onresult = (event: any) => {
        isManualListeningRef.current = false;
        setIsListening(false);
        const transcript = event.results[0]?.[0]?.transcript || '';
        if (transcript.trim()) {
          const preferredWord = (preferences.preferredWakeWord || 'bro').trim().toLowerCase();
          const escaped = preferredWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const cleanRegex = new RegExp(`\\b(?:hey\\s+)?(?:${escaped}|bro)\\b`, 'gi');
          const cleaned = transcript.replace(cleanRegex, '').trim() || transcript;
          setVoiceState('EXECUTING');
          processVoiceCommand(cleaned);
        } else {
          setVoiceState('IDLE_LISTENING');
        }
      };

      recognition.onerror = (e: any) => {
        console.warn('Manual speech recognition error:', e.error);
        isManualListeningRef.current = false;
        setIsListening(false);
        setVoiceState('IDLE_LISTENING');
        wakeWordManager.setManualListening(false);
      };

      recognition.onend = () => {
        isManualListeningRef.current = false;
        setIsListening(false);
        activeUserRecognitionRef.current = null;
        wakeWordManager.setManualListening(false);
      };

      activeUserRecognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
        console.warn('Manual speech recognition start exception:', err);
        isManualListeningRef.current = false;
        setIsListening(false);
        setVoiceState('IDLE_LISTENING');
        wakeWordManager.setManualListening(false);
    }
  };

  const speechEvalStateRef = useRef({
    speechRate: preferences.speechRate,
    isUserInteracting: false,
    userVelocityKmh: currentVelocityKmh,
  });
  const lastFreeSpaceWarningRef = useRef<{ time: number; distance: number } | null>(null);

  useEffect(() => {
    speechEvalStateRef.current = {
      speechRate: preferences.speechRate,
      isUserInteracting: isListening || isSpeaking || voiceState === 'EXECUTING',
      userVelocityKmh: currentVelocityKmh,
    };
  }, [preferences.speechRate, isListening, isSpeaking, voiceState, currentVelocityKmh]);

  useEffect(() => {
    if (!isCameraActive) {
      localVisionEngine.stop();
      setActiveHazards([]);
      setTrackedObjects([]);
      return;
    }

    const unsubDetections = localVisionEngine.subscribeDetections(({ tracks, hazards }) => {
      setTrackedObjects(tracks);
      setActiveHazards(hazards);

      if (hazards.length > 0) {
        const evalState = speechEvalStateRef.current;
        contextAwareSpeechManager.evaluateAndSpeak(hazards, {
          speechRate: evalState.speechRate,
          isUserInteracting: evalState.isUserInteracting,
          userVelocityKmh: evalState.userVelocityKmh,
        });
      }

      // Experimental free-space / unknown-obstacle layer (off by default).
      // Warns about anything in the central corridor even when the class is
      // unknown; never claims the path is clear. Fresh ultrasonic readings
      // are preferred as the central-beam distance.
      if (localVisionEngine.getFreeSpaceEnabled() && safetySnapshot.isVisionHealthy) {
        const freeSpace = localVisionEngine.getLatestFreeSpace();
        const config = localVisionEngine.getModelConfig();
        const userSpeedMps = localVisionEngine.getUserSpeedMps();
        if (freeSpace && freeSpace.aheadM != null) {
          let centralDist = freeSpace.aheadM;
          const us = ultrasonicSensorBridge.getFreshReading();
          if (us && us.valid !== false) {
            centralDist = us.distanceMeters;
          }
          const ttc = centralDist / Math.max(0.1, userSpeedMps);
          const now = Date.now();
          const due =
            !lastFreeSpaceWarningRef.current ||
            now - lastFreeSpaceWarningRef.current.time >= 4000 ||
            Math.abs(centralDist - lastFreeSpaceWarningRef.current.distance) >= 0.5;
          if (ttc <= config.freeSpace.importantTtcSec && due) {
            lastFreeSpaceWarningRef.current = { time: now, distance: centralDist };
            const spoken = `Something ahead, ${formatSpokenDistance(centralDist)}.`;
            speechArbiter.speak(spoken, { priority: 'important', bypassCooldown: true });
            diagnosticsService.recordInfo(
              'audio',
              `Free-space alert (experimental): ${spoken} (TTC ${ttc.toFixed(1)} s)`
            );
          }
        }
      }
    });

    return () => {
      unsubDetections();
    };
  }, [isCameraActive]);

  const triggerEmergency = (reason: string) => {
    setEmergencyState(startEmergencyState(reason, currentLocation ?? null));
  };

  const cancelEmergency = () => {
    if (countdownTimerRef.current) clearTimeout(countdownTimerRef.current);
    setEmergencyState(cancelEmergencyState(emergencyState));
    speechArbiter.speak('Emergency call cancelled.', { priority: 'confirm', bypassCooldown: true });
  };

  const smsPreparedRef = useRef<boolean>(false);

  const openPhoneDialer = useCallback((number: string) => {
    if (typeof window === 'undefined') return;
    const url = `tel:${encodeURIComponent(number)}`;
    try {
      const opened = window.open(url, '_blank');
      if (!opened) {
        window.location.href = url;
      }
    } catch {
      try {
        window.location.href = url;
      } catch {}
    }
  }, []);

  const shareSosMessage = useCallback((message: string): 'share sheet' | 'sms draft' | 'none' => {
    if (typeof window === 'undefined') return 'none';
    const share = (navigator as { share?: (data: { title: string; text: string }) => Promise<void> }).share;
    if (share) {
      try {
        share({ title: 'SOS — Sight Companion', text: message });
        return 'share sheet';
      } catch {
        // fall through to sms: link
      }
    }
    try {
      window.location.href = `sms:?body=${encodeURIComponent(message)}`;
      return 'sms draft';
    } catch {
      return 'none';
    }
  }, []);

  // Honest SOS orchestration: countdown -> phone dialer -> SMS/share draft.
  // Nothing is ever claimed as sent or dispatched.
  useEffect(() => {
    if (!emergencyState.isActive) {
      smsPreparedRef.current = false;
      return;
    }

    // Countdown reached zero: open the phone dialer.
    if (emergencyState.status === 'countdown' && emergencyState.cancelCountdown === 0) {
      setEmergencyState((prev) => ({ ...prev, status: 'dialerOpened' }));
      return;
    }

    if (emergencyState.status === 'dialerOpened') {
      const number = preferences.emergencyNumber || DEFAULT_EMERGENCY_NUMBER;
      speechArbiter.speak(
        'Opening the phone dialer. Press the green call button.',
        { priority: 'critical', bypassCooldown: true },
      );
      openPhoneDialer(number);
      const timer = setTimeout(() => {
        setEmergencyState((prev) => ({ ...prev, status: 'smsPrepared' }));
      }, 2000);
      return () => clearTimeout(timer);
    }

    if (emergencyState.status === 'smsPrepared' && !smsPreparedRef.current) {
      smsPreparedRef.current = true;
      const message = buildSosMessage({
        coordinates: emergencyState.coordinates,
        contacts: preferences.emergencyContacts,
        userName: preferences.userName,
      });
      const opened = shareSosMessage(message);
      speechArbiter.speak(
        `Opened ${opened} with your location message. It has not been sent — you must send it yourself.`,
        { priority: 'critical', bypassCooldown: true },
      );
      return;
    }
  }, [
    emergencyState.isActive,
    emergencyState.status,
    emergencyState.cancelCountdown,
    emergencyState.coordinates,
    preferences.emergencyNumber,
    preferences.emergencyContacts,
    preferences.userName,
    openPhoneDialer,
    shareSosMessage,
  ]);

  const toggleMute = () => {
    const nextMute = !isMuted;
    setIsMuted(nextMute);
    speechArbiter.setMute(nextMute);
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'var(--bg-base)', color: 'var(--text-primary)' }}>
      {hasAcknowledgedFirstRun ? null : (
        <FirstStartScreen
          onComplete={() => setHasAcknowledgedFirstRun(true)}
          hasAcknowledgedFirstRun={hasAcknowledgedFirstRun}
          setHasAcknowledgedFirstRun={setHasAcknowledgedFirstRun}
        />
      )}
      {/* Top Header Bar */}
      <header
        className="sticky top-0 z-30 flex items-center justify-between px-5 py-3 border-b"
        style={{ background: 'rgba(9,9,11,0.9)', backdropFilter: 'blur(16px)', borderColor: 'var(--border)' }}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center"
            style={{ background: 'var(--accent)' }}
          >
            <Eye className="w-4 h-4 text-black" />
          </div>
          <div>
            <h1 className="text-sm font-bold leading-none" style={{ color: 'var(--text-primary)' }}>
              Sight Companion
            </h1>
            <p className="text-xs leading-none mt-0.5" style={{ color: 'var(--text-muted)' }}>
              AI Assistive Vision
            </p>
          </div>
        </div>

        {/* Accessibility live regions mirroring spoken output */}
        <div className="hidden md:flex items-center gap-2">
          {assertiveLiveText && (
            <span
              className="badge"
              style={{
                background: 'rgba(239,68,68,0.15)',
                color: '#f87171',
                border: '1px solid rgba(239,68,68,0.3)',
              }}
            >
              Critical: {assertiveLiveText}
            </span>
          )}
          {politeLiveText && (
            <span
              className="badge"
              style={{
                background: 'rgba(34,197,94,0.1)',
                color: '#4ade80',
                border: '1px solid rgba(34,197,94,0.2)',
              }}
            >
              Polite: {politeLiveText}
            </span>
          )}
        </div>

        {/* Status indicators */}
        <div className="hidden md:flex items-center gap-2">
          {isSpeaking && (
            <span
              className="badge slide-up"
              style={{ background: 'rgba(250,204,21,0.1)', color: 'var(--accent)', border: '1px solid rgba(250,204,21,0.2)' }}
            >
              <Volume2 className="w-3 h-3" />
              Speaking
            </span>
          )}
          {isListening && (
            <span
              className="badge slide-up"
              style={{ background: 'rgba(34,197,94,0.1)', color: '#4ade80', border: '1px solid rgba(34,197,94,0.2)' }}
            >
              <Mic className="w-3 h-3 animate-pulse" />
              Listening
            </span>
          )}
          {isCameraActive && (
            <span
              className="badge"
              style={{ background: 'rgba(239,68,68,0.1)', color: '#f87171', border: '1px solid rgba(239,68,68,0.2)' }}
            >
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              Camera Live
            </span>
          )}
        </div>

        {/* Header actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleMute}
            className="w-9 h-9 rounded-xl flex items-center justify-center transition-all"
            style={{
              background: isMuted ? 'rgba(239,68,68,0.1)' : 'var(--bg-elevated)',
              border: `1px solid ${isMuted ? 'rgba(239,68,68,0.3)' : 'var(--border)'}`,
              color: isMuted ? '#f87171' : 'var(--text-secondary)',
            }}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => triggerEmergency('Direct header SOS tap')}
            className="w-10 h-10 flex items-center justify-center rounded-xl font-semibold transition-all"
            style={{
              background: 'rgba(239,68,68,0.15)',
              border: '1px solid rgba(239,68,68,0.3)',
              color: '#f87171',
            }}
            aria-label="SOS emergency call"
          >
            <ShieldAlert className="w-5 h-5" />
            <span className="text-xs font-bold">SOS</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar Navigation - Desktop */}
        <aside
          className="hidden md:flex flex-col w-52 border-r shrink-0 p-3 gap-1"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border)' }}
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`nav-tab ${isActive ? 'active' : ''}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1">{item.label}</span>
              </button>
            );
          })}

          <div className="mt-auto pt-3 border-t" style={{ borderColor: 'var(--border)' }}>
            <div className="px-3 py-2 rounded-xl" style={{ background: 'var(--bg-elevated)' }}>
              <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Signed in as</p>
              <p className="text-xs font-bold truncate" style={{ color: 'var(--text-primary)' }}>{preferences.userName}</p>
            </div>
          </div>
        </aside>

        {/* Bottom Nav - Mobile */}
        <nav
          className="md:hidden fixed bottom-0 left-0 right-0 z-20 flex items-center border-t px-2 py-2 gap-1"
          style={{ background: 'rgba(9,9,11,0.95)', backdropFilter: 'blur(16px)', borderColor: 'var(--border)' }}
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className="flex-1 flex flex-col items-center gap-1 py-1.5 rounded-xl transition-all relative"
                style={{
                  color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                  background: isActive ? 'rgba(250,204,21,0.08)' : 'transparent',
                }}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[10px] font-semibold">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>

        {/* Main Content Area */}
        <main className="flex-1 overflow-y-auto pb-20 md:pb-6">
          <div className="max-w-4xl mx-auto p-4 md:p-6 space-y-5">

            {/* Tab 1: Vision & Assistant */}
            {activeTab === 'main' && (
              <div className="space-y-5 slide-up">
                <GiantSpeechControls
                  isListening={isListening}
                  isSpeaking={isSpeaking}
                  lastSpokenText={lastSpokenText}
                  userName={preferences.userName}
                  wakeWord={preferences.preferredWakeWord || 'Bro'}
                  isWakeWordActive={isWakeWordActive}
                  wakeWordTriggered={wakeWordTriggered}
                  voiceState={voiceState}
                  onToggleWakeWord={() => setIsWakeWordActive((prev) => !prev)}
                  onToggleListen={toggleListening}
                  onRepeatSpoken={() => speechArbiter.repeat()}
                  onQuickCommand={(cmd) => processVoiceCommand(cmd)}
                  theme={preferences.theme}
                />

                {/* Camera Section */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Camera className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                      <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                        Local AI Vision (YOLOv8n On-Device)
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = !isCameraActive;
                          setIsCameraActive(next);
                          if (!next) {
                            localVisionEngine.stop();
                            contextAwareSpeechManager.reset();
                            primaryUserSessionRef.current = { ...primaryUserSessionRef.current, isRecognized: false, hasAnnouncedRecognition: false, slidingWindowExpiry: 0 };
                            setPrimaryUserSession(primaryUserSessionRef.current);
                            setActiveHazards([]);
                            setTrackedObjects([]);
                            setSearchingObject(null);
                          }
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all"
                        style={
                          isCameraActive
                            ? { background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#f87171' }
                            : { background: 'var(--accent)', border: '1px solid transparent', color: '#000' }
                        }
                      >
                        {isCameraActive ? <><StopCircle className="w-3.5 h-3.5" /> Stop</> : <><Camera className="w-3.5 h-3.5" /> Start</>}
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveTab('calibration')}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all btn-ghost"
                      >
                        <Ruler className="w-3.5 h-3.5" />
                        Calibrate
                      </button>

                      <button
                        type="button"
                        disabled={!isOnline || isDescribingScene}
                        onClick={() => processVoiceCommand('Describe the scene')}
                        title={
                          isOnline
                            ? 'Optional Gemini scene description (never used for obstacle warnings)'
                            : 'Offline — online Gemini scene description unavailable'
                        }
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all btn-ghost disabled:opacity-40"
                      >
                        {isOnline ? <Wifi className="w-3.5 h-3.5 text-green-400" /> : <WifiOff className="w-3.5 h-3.5 text-zinc-500" />}
                        {isDescribingScene ? 'Describing…' : 'Describe Scene (Online AI)'}
                      </button>
                    </div>
                  </div>

                  {/* Compact camera status chip (replaces paragraph-style status after Start) */}
                  <div
                    role="status"
                    aria-live="polite"
                    aria-label="Camera status"
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border"
                    style={{
                      borderColor: 'var(--border)',
                      background:
                        isCameraActive && cameraStatus.state === 'connected'
                          ? 'rgba(34,197,94,0.12)'
                          : 'rgba(239,68,68,0.12)',
                      color:
                        isCameraActive && cameraStatus.state === 'connected'
                          ? '#4ade80'
                          : '#f87171',
                      fontSize: '16px',
                      fontWeight: 600,
                    }}
                  >
                    {isCameraActive && cameraStatus.state === 'connected' ? (
                      <>
                        <span
                          className="w-2 h-2 rounded-full bg-green-500"
                          style={{ boxShadow: '0 0 0 1px rgba(255,255,255,0.4)' }}
                          aria-hidden="true"
                        />
                        Camera: Connected
                      </>
                    ) : (
                      <>
                        <span className="w-2 h-2 rounded-full bg-red-500" aria-hidden="true" />
                        Not connected
                      </>
                    )}
                    {typeof cameraStatus.battery === 'number' && cameraStatus.battery <= 20 && (
                      <Battery
                        className="w-3 h-3"
                        style={{ color: 'currentColor', marginLeft: '2px' }}
                        aria-hidden="true"
                      />
                    )}
                  </div>

                  <CameraFeed
                    isActive={isCameraActive}
                    activeHazards={activeHazards}
                    trackedObjects={trackedObjects}
                    detectorMetrics={detectorMetrics}
                    ultrasonicReading={ultrasonicReading}
                    onRegisterSnapshotGetter={(getter) => {
                      snapshotGetterRef.current = getter;
                    }}
                    onCameraStatusChange={(status, sourceType, host) => {
                      const prevState = cameraStatusRef.current.state;
                      cameraStatusRef.current = status;
                      setCameraStatus(status);
                      setCameraSourceType(sourceType);
                      if (host) setCameraHost(host);

                      if (status.state !== prevState) {
                        if (status.state === 'error') {
                          diagnosticsService.recordError(
                            'camera',
                            `Camera source error${host ? ` at ${host}` : ''}.`
                          );
                        } else if (status.state === 'lost') {
                          diagnosticsService.recordError(
                            'camera',
                            `Camera connection lost${host ? ` (${host})` : ''} — frame age ${status.lastFrameAgeMs}ms.`
                          );
                        } else if (status.state === 'stale') {
                          diagnosticsService.recordWarning(
                            'camera',
                            `Camera frames stale${host ? ` (${host})` : ''} — frame age ${status.lastFrameAgeMs}ms.`
                          );
                        } else if (status.state === 'connected') {
                          diagnosticsService.recordSuccess(
                            'camera',
                            `Camera connected${host ? ` at ${host}` : ''} (${status.resolution}, ${status.fps} fps).`
                          );
                        }
                      }
                    }}
                    isSearchingObject={searchingObject}
                    isPairingOpen={isPairingOpen}
                    onTogglePairing={(open) => setIsPairingOpen(open)}
                  />
                </div>
              </div>
            )}

            {/* Tab: Distance Calibration */}
            {activeTab === 'calibration' && (
              <div className="slide-up">
                <CalibrationScreen
                  trackedObjects={trackedObjects}
                  isCameraActive={isCameraActive}
                  onStartCamera={() => setIsCameraActive(true)}
                />
              </div>
            )}

            {/* Tab 2: Gemini Chat */}
            {activeTab === 'chat' && (
              <div className="slide-up">
                <GeminiChatPanel
                  messages={chatMessages}
                  isProcessing={isChatProcessing}
                  onSendMessage={async (text) => {
                    setIsChatProcessing(true);
                    await processVoiceCommand(text);
                    setIsChatProcessing(false);
                  }}
                  onClearHistory={() => setChatMessages([])}
                />
              </div>
            )}

            {/* Tab 3: Navigation */}
            {activeTab === 'navigation' && (
              <div className="slide-up">
                <RealtimeNavigation
                  onSpeakInstruction={(instr) => speechArbiter.speak(instr, { priority: 'important', bypassCooldown: true })}
                  units={preferences.units}
                  targetDestination={targetedNavDestination}
                  autoStart={true}
                />
              </div>
            )}

            {/* Tab 4: Diagnostics */}
            {activeTab === 'diagnostics' && (
              <div className="slide-up">
                <DiagnosticsScreen
                  isCameraActive={isCameraActive}
                  cameraStatus={cameraStatus}
                  cameraSourceType={cameraSourceType}
                  cameraHost={cameraHost}
                  detectorMetrics={detectorMetrics}
                  safetySnapshot={safetySnapshot}
                  isOnline={isOnline}
                  keepVideoOnDevice={preferences.keepVideoOnDevice ?? true}
                  keepAudioOnDevice={preferences.keepAudioOnDevice ?? true}
                  speechLatencyMs={contextAwareSpeechManager.getLastSpeechLatencyMs() ?? undefined}
                />
              </div>
            )}

            {/* Tab 7: Guide */}
            {activeTab === 'guide' && (
              <div className="slide-up">
                <OnboardingFlow onComplete={() => setActiveTab('main')} />
              </div>
            )}

            {/* Tab: Settings */}
            {activeTab === 'settings' && (
              <div className="slide-up">
                <SettingsScreen preferences={preferences} onUpdatePreferences={updatePreferences} />
              </div>
            )}
          </div>
        </main>
      </div>

      <EmergencyModal
        emergencyState={emergencyState}
        onCancelEmergency={cancelEmergency}
      />
    </div>
  );
}
