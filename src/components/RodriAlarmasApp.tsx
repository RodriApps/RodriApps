import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, MotionConfig } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  BellOff,
  Camera,
  CameraOff,
  Delete,
  Flame,
  KeyRound,
  Lock,
  LogOut,
  Maximize2,
  Radio,
  RefreshCw,
  ScanEye,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Timer,
  Trash2,
  UserCheck,
  Video,
  Volume2,
  Waves,
  Wifi,
  X,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogleAccount,
  signOutGoogleAccount,
} from '../lib/firebase';
import { alarmAudio, type AlarmType } from '../utils/alarmAudio';

interface RodriAlarmasAppProps {
  onBack: () => void;
}

interface AlarmEvent {
  id: string;
  timestamp: string;
  kind: 'fire' | 'assault' | 'earthquake' | 'motion' | 'scan' | 'silenced' | 'error';
  source: 'IA Cámara' | 'Botón Directo' | 'Sismos VE' | 'Sensor Extra' | 'Armado' | 'Sistema';
  message: string;
}

interface AnalysisResponse {
  fireDetected: boolean;
  assaultDetected: boolean;
  confidence: number;
  reason: string;
  error?: string;
}

interface VenezuelaQuake {
  id: string;
  magnitude: number;
  place: string;
  depthKm: number;
  timeMs: number;
  source: 'USGS' | 'EMSC';
  url?: string;
}

interface QuakesApiResponse {
  quakes: VenezuelaQuake[];
  updatedAt: number;
  error?: string;
}

type DeviceRole = 'principal' | 'sensor';

interface StationState {
  bypassPrincipal: boolean;
  activeAlertType: 'none' | AlarmType;
  activeAlertSource: string;
  activeAlertReason: string;
  activeAlertId: string;
  armMode: 'idle' | 'counting' | 'armed' | 'entry_delay';
  armSensitivity: number;
  remoteAiWatch: boolean;
}

interface RemoteSensorItem {
  id: string;
  name: string;
  watching: boolean;
  status: 'online' | 'paused' | 'alert';
  lastObservation: string;
  updatedAtMs: number;
}

interface LiveSensorPresence {
  id: string;
  name: string;
  cameraActive: boolean;
  watching: boolean;
  motionPct: number;
  facingMode: 'environment' | 'user';
  updatedAt: number;
}

const LOCAL_SAMPLE_W = 120;
const LOCAL_SAMPLE_H = 68;
const MOTION_THRESHOLD = 0.045;
const FLAME_THRESHOLD = 0.025;
const GEMINI_COOLDOWN_MS = 15_000;
const RECENT_QUAKE_WINDOW_MS = 30 * 60 * 1000;
const ARM_PIN_CODE = '9628';
const ENTRY_DELAY_SECONDS = 7;

function getStableDeviceId(): string {
  const key = 'rodri_alarmas_device_id';
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing && /^[a-zA-Z0-9_-]{4,64}$/.test(existing)) {
      return existing;
    }
    const created = `dev-${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(key, created);
    return created;
  } catch {
    return `dev-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function formatNow(): string {
  return new Date().toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatQuakeTime(timeMs: number): string {
  return new Date(timeMs).toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sanitizeText(value: string, maxLen: number, fallback: string): string {
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed || fallback;
}

const DEFAULT_STATION_STATE: StationState = {
  bypassPrincipal: false,
  activeAlertType: 'none',
  activeAlertSource: '',
  activeAlertReason: '',
  activeAlertId: '',
  armMode: 'idle',
  armSensitivity: 70,
  remoteAiWatch: false,
};

export function RodriAlarmasApp({ onBack }: RodriAlarmasAppProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevLumaRef = useRef<Uint8Array | null>(null);
  const motionPrevLumaRef = useRef<Uint8Array | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequestIdRef = useRef<number>(0);
  const cameraStartPromiseRef = useRef<Promise<boolean> | null>(null);
  const cameraStartModeRef = useRef<'environment' | 'user' | null>(null);
  const sensorSyncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const localWatchTimerRef = useRef<number | null>(null);
  const armTimerRef = useRef<number | null>(null);
  const entryTimerRef = useRef<number | null>(null);
  const entryFallbackTimerRef = useRef<number | null>(null);
  const motionWatchTimerRef = useRef<number | null>(null);
  const entryOriginRef = useRef<'local' | 'remote'>('local');
  const pinInputRef = useRef<HTMLInputElement | null>(null);
  const isAnalyzingRef = useRef(false);
  const lastAiCallAtRef = useRef<number>(0);

  const quakePollTimerRef = useRef<number | null>(null);
  const seenQuakeIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedQuakesOnceRef = useRef(false);

  const [deviceId] = useState<string>(() => getStableDeviceId());

  // Firebase Auth & Sync State
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [stationReady, setStationReady] = useState(false);
  const [fatalFirestoreError, setFatalFirestoreError] = useState<Error | null>(null);

  const [deviceRole, setDeviceRole] = useState<DeviceRole>('principal');
  const [sensorName, setSensorName] = useState<string>(() => `Sensor ${deviceId.slice(-4)}`);
  const [muteLocalInSensorMode, setMuteLocalInSensorMode] = useState<boolean>(true);
  const [remoteSensors, setRemoteSensors] = useState<RemoteSensorItem[]>([]);
  const [stationState, setStationState] = useState<StationState>(DEFAULT_STATION_STATE);
  const lastProcessedRemoteAlertIdRef = useRef<string>('');
  const ownSentAlertIdsRef = useRef<Set<string>>(new Set());
  const wasStationAlertActiveRef = useRef<boolean>(false);
  const lastStationArmModeRef = useRef<StationState['armMode'] | null>(null);
  const lastStationAiWatchRef = useRef<boolean | null>(null);
  const lastStationSensitivityRef = useRef<number | null>(null);
  const lastPrincipalMirroredArmModeRef = useRef<StationState['armMode'] | null>(null);

  // Camera & AI Sensors State
  const [cameraActive, setCameraActive] = useState(false);
  const [aiSensorsActive, setAiSensorsActive] = useState(false);
  const [ultraSaverMode, setUltraSaverMode] = useState(true);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  const [activeAlarm, setActiveAlarm] = useState<AlarmType | null>(null);
  const activeAlarmRef = useRef<AlarmType | null>(null);
  const [alarmOrigin, setAlarmOrigin] = useState<string | null>(null);
  const [volume, setVolume] = useState<number>(75);

  // Armar (10s exit delay + motion sensitivity + 7s entry delay with PIN 9628)
  const [armState, setArmState] = useState<'idle' | 'counting' | 'armed' | 'entry_delay'>('idle');
  const armStateRef = useRef<'idle' | 'counting' | 'armed' | 'entry_delay'>('idle');
  const [armCountdown, setArmCountdown] = useState<number>(10);
  const [entryCountdown, setEntryCountdown] = useState<number>(ENTRY_DELAY_SECONDS);
  const [pinInput, setPinInput] = useState<string>('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [motionSensitivity, setMotionSensitivity] = useState<number>(70);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [aiCallsCount, setAiCallsCount] = useState(0);
  const [savedCallsCount, setSavedCallsCount] = useState(0);
  const [lastMotionPct, setLastMotionPct] = useState<number>(0);
  const [lastObservation, setLastObservation] = useState<string>(
    'Modo Ultra-Ahorro listo: solo consulta a Gemini si detecta movimiento real o fuego.'
  );
  const [lastConfidence, setLastConfidence] = useState<number | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  // Venezuela Seismic State
  const [seismicMonitorActive, setSeismicMonitorActive] = useState(true);
  const [quakes, setQuakes] = useState<VenezuelaQuake[]>([]);
  const [quakesLoading, setQuakesLoading] = useState(false);
  const [quakesError, setQuakesError] = useState<string | null>(null);
  const [seismicAdvisory, setSeismicAdvisory] = useState<string | null>(null);

  const [events, setEvents] = useState<AlarmEvent[]>([]);

  // Live WebSocket Camera Relay (Extra Sensors -> Principal CCTV View)
  const cameraWsRef = useRef<WebSocket | null>(null);
  const wsAuthedRef = useRef(false);
  const wsReconnectTimerRef = useRef<number | null>(null);
  const streamCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamTimerRef = useRef<number | null>(null);
  const feedImgRefs = useRef<Record<string, HTMLImageElement | null>>({});
  const focusedFeedImgRef = useRef<HTMLImageElement | null>(null);
  const latestFramesRef = useRef<Record<string, string>>({});
  const [wsConnected, setWsConnected] = useState(false);
  const [remoteWatchersCount, setRemoteWatchersCount] = useState(0);
  const [sensorFocusedByPrincipal, setSensorFocusedByPrincipal] = useState(false);
  const [liveSensorPresence, setLiveSensorPresence] = useState<Record<string, LiveSensorPresence>>({});
  const [hasFrameMap, setHasFrameMap] = useState<Record<string, boolean>>({});
  const [focusedSensorId, setFocusedSensorId] = useState<string | null>(null);

  const deviceRoleRef = useRef<DeviceRole>(deviceRole);
  const cameraActiveRef = useRef(cameraActive);
  const aiSensorsActiveRef = useRef(aiSensorsActive);
  const sensorNameRef = useRef(sensorName);
  const facingModeRef = useRef(facingMode);
  const lastMotionPctRef = useRef(lastMotionPct);
  const focusedSensorIdRef = useRef<string | null>(focusedSensorId);
  const firebaseUserRef = useRef<User | null>(firebaseUser);
  const wsCommandHandlerRef = useRef<(action: string) => void>(() => {});

  const isBypassed = deviceRole === 'principal' && stationState.bypassPrincipal;
  const motionThresholdPct = Math.max(2, Math.round(31 - motionSensitivity * 0.3));

  useEffect(() => {
    firebaseUserRef.current = firebaseUser;
  }, [firebaseUser]);

  useEffect(() => {
    activeAlarmRef.current = activeAlarm;
  }, [activeAlarm]);

  useEffect(() => {
    armStateRef.current = armState;
  }, [armState]);

  useEffect(() => {
    deviceRoleRef.current = deviceRole;
  }, [deviceRole]);

  useEffect(() => {
    cameraActiveRef.current = cameraActive;
  }, [cameraActive]);

  useEffect(() => {
    aiSensorsActiveRef.current = aiSensorsActive;
  }, [aiSensorsActive]);

  useEffect(() => {
    sensorNameRef.current = sensorName;
  }, [sensorName]);

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  useEffect(() => {
    lastMotionPctRef.current = lastMotionPct;
  }, [lastMotionPct]);

  useEffect(() => {
    focusedSensorIdRef.current = focusedSensorId;
  }, [focusedSensorId]);

  if (fatalFirestoreError) {
    throw fatalFirestoreError;
  }

  const pushEvent = useCallback(
    (
      kind: AlarmEvent['kind'],
      source: AlarmEvent['source'],
      message: string
    ) => {
      setEvents((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: formatNow(),
          kind,
          source,
          message,
        },
        ...prev.slice(0, 14),
      ]);
    },
    []
  );

  const reportFirestoreError = useCallback(
    (error: unknown, operationType: OperationType, path: string | null) => {
      try {
        handleFirestoreError(error, operationType, path);
      } catch (wrapped) {
        const err = wrapped instanceof Error ? wrapped : new Error(String(wrapped));
        const msg = error instanceof Error ? error.message : String(error);
        if (
          msg.toLowerCase().includes('permission') ||
          msg.toLowerCase().includes('insufficient')
        ) {
          setFatalFirestoreError(err);
        } else {
          setApiError('Error de sincronización con Firebase. Verifica tu conexión.');
          pushEvent('error', 'Sistema', 'No se pudo sincronizar con Firebase.');
        }
      }
    },
    [pushEvent]
  );

  const stopCameraStream = useCallback(() => {
    cameraRequestIdRef.current += 1;
    cameraStartPromiseRef.current = null;
    cameraStartModeRef.current = null;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    prevLumaRef.current = null;
    motionPrevLumaRef.current = null;
    setLastMotionPct(0);
    setCameraActive(false);
  }, []);

  const startCameraStream = useCallback(
    async (mode: 'environment' | 'user') => {
      if (cameraStartPromiseRef.current && cameraStartModeRef.current === mode) {
        return cameraStartPromiseRef.current;
      }

      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Tu navegador no permite acceso a la cámara.');
        return false;
      }

      stopCameraStream();
      const requestId = ++cameraRequestIdRef.current;
      cameraStartModeRef.current = mode;

      const startTask = (async () => {
        try {
          let stream: MediaStream;
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: mode }, width: { ideal: 640 }, height: { ideal: 360 } },
              audio: false,
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          }

          if (cameraRequestIdRef.current !== requestId) {
            for (const track of stream.getTracks()) {
              track.stop();
            }
            return false;
          }

          streamRef.current = stream;
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            try {
              await videoRef.current.play();
            } catch {
              // AutoPlay attribute handles playback once metadata loads
            }
          }
          prevLumaRef.current = null;
          motionPrevLumaRef.current = null;
          setCameraActive(true);
          return true;
        } catch (err) {
          if (cameraRequestIdRef.current !== requestId) {
            return false;
          }
          const msg =
            err instanceof Error && err.name === 'NotAllowedError'
              ? 'Permiso de cámara denegado. Habilita la cámara para usar los sensores IA.'
              : 'No se pudo iniciar la cámara del dispositivo.';
          setCameraError(msg);
          pushEvent('error', 'Sistema', msg);
          return false;
        } finally {
          if (cameraRequestIdRef.current === requestId) {
            cameraStartPromiseRef.current = null;
            cameraStartModeRef.current = null;
          }
        }
      })();

      cameraStartPromiseRef.current = startTask;
      return startTask;
    },
    [pushEvent, stopCameraStream]
  );

  /**
   * Sync sensor status doc to Firestore when in Extra Sensor mode (serialized, targeted write).
   */
  const syncRemoteSensorDoc = useCallback(
    (
      watching: boolean,
      status: 'online' | 'paused' | 'alert',
      observation: string,
      forceSensor = false
    ) => {
      const uid = firebaseUser?.uid;
      if (!uid || !stationReady || (!forceSensor && deviceRole !== 'sensor')) {
        return Promise.resolve();
      }

      const sensorPath = `alarmStations/${uid}/sensors/${deviceId}`;
      const sensorRef = doc(db, 'alarmStations', uid, 'sensors', deviceId);
      const safeName = sanitizeText(sensorName, 40, 'Sensor Extra');
      const safeObs = sanitizeText(observation, 200, 'En espera');

      const nextTask = sensorSyncQueueRef.current.then(async () => {
        try {
          const snap = await getDoc(sensorRef);
          if (!snap.exists()) {
            await setDoc(sensorRef, {
              ownerId: uid,
              stationId: uid,
              name: safeName,
              watching,
              status,
              lastObservation: safeObs,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            await updateDoc(sensorRef, {
              watching,
              status,
              lastObservation: safeObs,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (error) {
          reportFirestoreError(error, OperationType.WRITE, sensorPath);
        }
      });

      sensorSyncQueueRef.current = nextTask.catch(() => undefined);
      return nextTask;
    },
    [deviceId, deviceRole, firebaseUser?.uid, reportFirestoreError, sensorName, stationReady]
  );

  /**
   * Broadcasts an active emergency alert to the station in Firestore so the Principal horn rings.
   */
  const broadcastStationAlert = useCallback(
    async (type: AlarmType, sourceLabel: string, reasonText: string) => {
      const uid = firebaseUser?.uid;
      if (!uid || !stationReady) return;

      const alertId = `alert-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const safeSource = sanitizeText(sourceLabel, 40, 'Sensor');
      const safeReason = sanitizeText(reasonText, 200, 'Emergencia detectada');

      ownSentAlertIdsRef.current.add(alertId);

      const batch = writeBatch(db);
      const alertRef = doc(db, 'alarmStations', uid, 'alerts', alertId);
      const stationRef = doc(db, 'alarmStations', uid);

      batch.set(alertRef, {
        ownerId: uid,
        stationId: uid,
        sensorId: deviceId,
        sensorName: safeSource,
        type,
        reason: safeReason,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.update(stationRef, {
        activeAlertType: type,
        activeAlertSource: sanitizeText(safeSource, 80, 'Sensor'),
        activeAlertReason: safeReason,
        activeAlertId: alertId,
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        if (deviceRole === 'sensor') {
          await syncRemoteSensorDoc(aiSensorsActive || armState === 'armed', 'alert', safeReason);
        }
      } catch (error) {
        ownSentAlertIdsRef.current.delete(alertId);
        reportFirestoreError(error, OperationType.WRITE, `alarmStations/${uid}/alerts/${alertId}`);
      }
    },
    [
      aiSensorsActive,
      armState,
      deviceId,
      deviceRole,
      firebaseUser?.uid,
      reportFirestoreError,
      stationReady,
      syncRemoteSensorDoc,
    ]
  );

  const triggerAlarm = useCallback(
    (
      type: AlarmType,
      origin: AlarmEvent['source'],
      detail?: string,
      options?: { skipSound?: boolean; skipBroadcast?: boolean; customSourceLabel?: string }
    ) => {
      if (!options?.skipSound) {
        alarmAudio.unlock();
        alarmAudio.start(type);
      }
      activeAlarmRef.current = type;
      setActiveAlarm(type);
      setAlarmOrigin(options?.customSourceLabel ?? origin);

      const label =
        type === 'fire'
          ? 'Alarma de FUEGO activada'
          : type === 'assault'
            ? 'Alarma de ASALTO activada'
            : type === 'motion'
              ? 'Alarma de MOVIMIENTO (Armado) activada'
              : 'Alarma de SISMO activada';
      pushEvent(type, origin, detail ? `${label}: ${detail}` : label);

      if (!options?.skipBroadcast && firebaseUser?.uid && stationReady) {
        const sourceLabel =
          deviceRole === 'sensor' ? sensorName : options?.customSourceLabel ?? origin;
        void broadcastStationAlert(type, sourceLabel, detail ?? label);
      }
    },
    [broadcastStationAlert, deviceRole, firebaseUser?.uid, pushEvent, sensorName, stationReady]
  );

  const silenceAlarm = useCallback(async () => {
    alarmAudio.stop();

    const wasMotionAlarm =
      activeAlarm === 'motion' || stationState.activeAlertType === 'motion';
    if (wasMotionAlarm && armState !== 'idle') {
      if (entryTimerRef.current !== null) {
        window.clearTimeout(entryTimerRef.current);
        entryTimerRef.current = null;
      }
      if (entryFallbackTimerRef.current !== null) {
        window.clearTimeout(entryFallbackTimerRef.current);
        entryFallbackTimerRef.current = null;
      }
      armStateRef.current = 'idle';
      setArmState('idle');
      setArmCountdown(10);
      setEntryCountdown(ENTRY_DELAY_SECONDS);
      setPinInput('');
      setPinError(null);
      motionPrevLumaRef.current = null;
    }

    if (activeAlarm) {
      pushEvent(
        'silenced',
        'Sistema',
        activeAlarm === 'fire'
          ? 'Alarma de fuego silenciada'
          : activeAlarm === 'assault'
            ? 'Alarma de asalto silenciada'
            : activeAlarm === 'motion'
              ? 'Alarma de movimiento silenciada y protección desarmada'
              : 'Alarma sísmica silenciada'
      );
    }
    activeAlarmRef.current = null;
    setActiveAlarm(null);
    setAlarmOrigin(null);

    const uid = firebaseUser?.uid;
    if (uid && stationReady && stationState.activeAlertType !== 'none') {
      try {
        const batch = writeBatch(db);
        const stationRef = doc(db, 'alarmStations', uid);
        batch.update(stationRef, {
          activeAlertType: 'none',
          activeAlertSource: '',
          activeAlertReason: '',
          activeAlertId: '',
          ...(wasMotionAlarm ? { armMode: 'idle' } : {}),
          updatedAt: serverTimestamp(),
        });

        if (stationState.activeAlertId) {
          const alertRef = doc(db, 'alarmStations', uid, 'alerts', stationState.activeAlertId);
          const alertSnap = await getDoc(alertRef);
          if (alertSnap.exists() && alertSnap.data().status === 'active') {
            batch.update(alertRef, {
              status: 'silenced',
              updatedAt: serverTimestamp(),
            });
          }
        }

        await batch.commit();

        if (deviceRole === 'sensor') {
          const stillWatching = aiSensorsActive || (!wasMotionAlarm && armState === 'armed');
          await syncRemoteSensorDoc(
            stillWatching,
            stillWatching ? 'online' : 'paused',
            'Alarma silenciada'
          );
        }
      } catch (error) {
        reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${uid}`);
      }
    }
  }, [
    activeAlarm,
    aiSensorsActive,
    armState,
    deviceRole,
    firebaseUser?.uid,
    pushEvent,
    reportFirestoreError,
    stationReady,
    stationState,
    syncRemoteSensorDoc,
  ]);

  const analyzeCurrentFrame = useCallback(
    async (triggerReason: string) => {
      if (isAnalyzingRef.current) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || video.readyState < 2 || video.videoWidth === 0) {
        return;
      }

      isAnalyzingRef.current = true;
      lastAiCallAtRef.current = Date.now();
      setIsAnalyzing(true);
      setApiError(null);

      try {
        const targetWidth = 320;
        const aspect = video.videoHeight / video.videoWidth || 0.5625;
        canvas.width = targetWidth;
        canvas.height = Math.round(targetWidth * aspect);

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('No se pudo capturar el fotograma de video.');
        }

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.5);
        const base64 = dataUrl.split(',')[1] ?? '';

        setAiCallsCount((c) => c + 1);

        const res = await fetch('/api/alarm-analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageBase64: base64, mimeType: 'image/jpeg' }),
        });

        const data = (await res.json()) as AnalysisResponse;
        if (!res.ok) {
          throw new Error(data.error || 'Error en el servidor de análisis IA.');
        }

        setLastObservation(data.reason);
        setLastConfidence(data.confidence);

        const skipLocalSound = deviceRole === 'sensor' && muteLocalInSensorMode;

        if (data.fireDetected) {
          if (activeAlarmRef.current !== 'fire') {
            triggerAlarm('fire', deviceRole === 'sensor' ? 'Sensor Extra' : 'IA Cámara', data.reason, {
              skipSound: skipLocalSound,
              customSourceLabel: deviceRole === 'sensor' ? sensorName : 'IA Cámara',
            });
          }
        } else if (data.assaultDetected) {
          if (activeAlarmRef.current !== 'assault') {
            triggerAlarm(
              'assault',
              deviceRole === 'sensor' ? 'Sensor Extra' : 'IA Cámara',
              data.reason,
              {
                skipSound: skipLocalSound,
                customSourceLabel: deviceRole === 'sensor' ? sensorName : 'IA Cámara',
              }
            );
          }
        } else {
          pushEvent(
            'scan',
            'IA Cámara',
            `Verificación (${triggerReason}): ${data.reason} (${data.confidence}%)`
          );
          if (deviceRole === 'sensor') {
            void syncRemoteSensorDoc(true, 'online', data.reason);
          }
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Error al comunicarse con el sensor IA.';
        setApiError(message);
        pushEvent('error', 'Sistema', message);
      } finally {
        isAnalyzingRef.current = false;
        setIsAnalyzing(false);
      }
    },
    [
      deviceRole,
      muteLocalInSensorMode,
      pushEvent,
      sensorName,
      syncRemoteSensorDoc,
      triggerAlarm,
    ]
  );

  const runLocalPreFilter = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || isAnalyzingRef.current) {
      return;
    }

    if (!sampleCanvasRef.current) {
      sampleCanvasRef.current = document.createElement('canvas');
      sampleCanvasRef.current.width = LOCAL_SAMPLE_W;
      sampleCanvasRef.current.height = LOCAL_SAMPLE_H;
    }

    const sCanvas = sampleCanvasRef.current;
    const sCtx = sCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) return;

    sCtx.drawImage(video, 0, 0, LOCAL_SAMPLE_W, LOCAL_SAMPLE_H);
    const frame = sCtx.getImageData(0, 0, LOCAL_SAMPLE_W, LOCAL_SAMPLE_H).data;
    const totalPixels = LOCAL_SAMPLE_W * LOCAL_SAMPLE_H;
    const currentLuma = new Uint8Array(totalPixels);

    let changedPixels = 0;
    let flamePixels = 0;
    const prevLuma = prevLumaRef.current;

    for (let i = 0; i < totalPixels; i++) {
      const idx = i * 4;
      const r = frame[idx];
      const g = frame[idx + 1];
      const b = frame[idx + 2];

      const luma = (r * 77 + g * 150 + b * 29) >> 8;
      currentLuma[i] = luma;

      if (prevLuma && Math.abs(luma - prevLuma[i]) > 26) {
        changedPixels++;
      }

      if (r > 205 && g >= 70 && g <= 195 && b < 95 && r - b > 110) {
        flamePixels++;
      }
    }

    prevLumaRef.current = currentLuma;
    if (!prevLuma) return;

    const motionRatio = changedPixels / totalPixels;
    const flameRatio = flamePixels / totalPixels;
    setLastMotionPct(Math.round(motionRatio * 100));

    const now = Date.now();
    const cooldownOk = now - lastAiCallAtRef.current >= GEMINI_COOLDOWN_MS;

    if (!ultraSaverMode) {
      if (cooldownOk) {
        void analyzeCurrentFrame('escaneo periódico');
      }
      return;
    }

    const anomalyDetected = motionRatio >= MOTION_THRESHOLD || flameRatio >= FLAME_THRESHOLD;

    if (anomalyDetected && cooldownOk) {
      const triggerKind =
        flameRatio >= FLAME_THRESHOLD ? 'posible destello de fuego' : 'movimiento detectado';
      void analyzeCurrentFrame(triggerKind);
    } else {
      setSavedCallsCount((c) => c + 1);
      if (!anomalyDetected) {
        setLastObservation(
          `Escena estable (${Math.round(motionRatio * 100)}% cambio) · 0 cuota Gemini consumida`
        );
      }
    }
  }, [analyzeCurrentFrame, ultraSaverMode]);

  const runArmedMotionCheck = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) {
      return;
    }

    if (!sampleCanvasRef.current) {
      sampleCanvasRef.current = document.createElement('canvas');
      sampleCanvasRef.current.width = LOCAL_SAMPLE_W;
      sampleCanvasRef.current.height = LOCAL_SAMPLE_H;
    }

    const sCanvas = sampleCanvasRef.current;
    const sCtx = sCanvas.getContext('2d', { willReadFrequently: true });
    if (!sCtx) return;

    sCtx.drawImage(video, 0, 0, LOCAL_SAMPLE_W, LOCAL_SAMPLE_H);
    const frame = sCtx.getImageData(0, 0, LOCAL_SAMPLE_W, LOCAL_SAMPLE_H).data;
    const totalPixels = LOCAL_SAMPLE_W * LOCAL_SAMPLE_H;
    const currentLuma = new Uint8Array(totalPixels);

    let changedPixels = 0;
    const prevLuma = motionPrevLumaRef.current;

    for (let i = 0; i < totalPixels; i++) {
      const idx = i * 4;
      const luma = (frame[idx] * 77 + frame[idx + 1] * 150 + frame[idx + 2] * 29) >> 8;
      currentLuma[i] = luma;

      if (prevLuma && Math.abs(luma - prevLuma[i]) > 24) {
        changedPixels++;
      }
    }

    motionPrevLumaRef.current = currentLuma;
    if (!prevLuma) return;

    const motionPct = Math.round((changedPixels / totalPixels) * 100);
    setLastMotionPct(motionPct);

    if (
      armStateRef.current === 'armed' &&
      motionPct > motionThresholdPct &&
      activeAlarmRef.current !== 'motion'
    ) {
      armStateRef.current = 'entry_delay';
      entryOriginRef.current = 'local';
      setPinInput('');
      setPinError(null);
      setEntryCountdown(ENTRY_DELAY_SECONDS);
      setArmState('entry_delay');

      if (!(deviceRole === 'sensor' && muteLocalInSensorMode)) {
        alarmAudio.unlock();
        alarmAudio.playArmingBeep(false);
      }

      pushEvent(
        'scan',
        deviceRole === 'sensor' ? 'Sensor Extra' : 'Armado',
        `Movimiento detectado (${motionPct}% > ${motionThresholdPct}%): ${ENTRY_DELAY_SECONDS}s para ingresar clave.`
      );

      const uid = firebaseUser?.uid;
      if (uid && stationReady) {
        void updateDoc(doc(db, 'alarmStations', uid), {
          armMode: 'entry_delay',
          updatedAt: serverTimestamp(),
        }).catch((error) => {
          reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${uid}`);
        });
      }

      if (deviceRole === 'sensor') {
        void syncRemoteSensorDoc(
          true,
          'online',
          `Movimiento detectado: esperando clave (${ENTRY_DELAY_SECONDS}s)`
        );
      }
    }
  }, [
    deviceRole,
    firebaseUser?.uid,
    motionThresholdPct,
    muteLocalInSensorMode,
    pushEvent,
    reportFirestoreError,
    stationReady,
    syncRemoteSensorDoc,
  ]);

  const evaluateQuakeThreshold = useCallback(
    (magnitude: number, place: string, triggerSoundIfOver: boolean) => {
      if (magnitude > 1.5) {
        setSeismicAdvisory(null);
        if (triggerSoundIfOver) {
          triggerAlarm(
            'earthquake',
            'Sismos VE',
            `Sismo M ${magnitude} en ${place}`
          );
        }
      } else {
        const msg = `Es posible que vayas a sentir algunos movimientos en la estructura, Mantentga la calma, Magnitud de Movimiento ${magnitude}`;
        setSeismicAdvisory(msg);
        pushEvent('scan', 'Sismos VE', `${place} — ${msg}`);
      }
    },
    [pushEvent, triggerAlarm]
  );

  const fetchVenezuelaQuakes = useCallback(
    async (manualRefresh = false) => {
      setQuakesLoading(true);
      setQuakesError(null);

      try {
        const res = await fetch('/api/venezuela-quakes');
        const data = (await res.json()) as QuakesApiResponse;
        if (!res.ok) {
          throw new Error(data.error || 'Error al consultar sismos en Venezuela.');
        }

        const list = data.quakes ?? [];
        setQuakes(list);

        if (list.length > 0) {
          const newest = list[0];
          const isNewEvent = !seenQuakeIdsRef.current.has(newest.id);
          const isRecent = Date.now() - newest.timeMs <= RECENT_QUAKE_WINDOW_MS;

          for (const q of list) {
            seenQuakeIdsRef.current.add(q.id);
          }

          if (!hasLoadedQuakesOnceRef.current) {
            hasLoadedQuakesOnceRef.current = true;
            if (isRecent) {
              evaluateQuakeThreshold(newest.magnitude, newest.place, true);
            } else if (newest.magnitude <= 1.5) {
              evaluateQuakeThreshold(newest.magnitude, newest.place, false);
            }
          } else if (isNewEvent && isRecent) {
            evaluateQuakeThreshold(newest.magnitude, newest.place, true);
          } else if (manualRefresh) {
            pushEvent(
              'scan',
              'Sismos VE',
              `Último registro: M ${newest.magnitude} en ${newest.place}`
            );
          }
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Error consultando actividad sísmica.';
        setQuakesError(message);
      } finally {
        setQuakesLoading(false);
      }
    },
    [evaluateQuakeThreshold, pushEvent]
  );

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setStationReady(false);
        setRemoteSensors([]);
        setStationState(DEFAULT_STATION_STATE);
        lastProcessedRemoteAlertIdRef.current = '';
        ownSentAlertIdsRef.current.clear();
        wasStationAlertActiveRef.current = false;
        lastStationArmModeRef.current = null;
        lastStationAiWatchRef.current = null;
        lastStationSensitivityRef.current = null;
        lastPrincipalMirroredArmModeRef.current = null;
        latestFramesRef.current = {};
        setLiveSensorPresence({});
        setHasFrameMap({});
        setFocusedSensorId(null);
        setWsConnected(false);
        setRemoteWatchersCount(0);
        setSensorFocusedByPrincipal(false);
      }
    });
    return unsub;
  }, []);

  // Ensure AlarmStation exists once authenticated
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid) return;

    let cancelled = false;
    const ensureStation = async () => {
      const stationPath = `alarmStations/${uid}`;
      const stationRef = doc(db, 'alarmStations', uid);
      try {
        const snap = await getDoc(stationRef);
        if (!snap.exists()) {
          await setDoc(stationRef, {
            ownerId: uid,
            bypassPrincipal: false,
            activeAlertType: 'none',
            activeAlertSource: '',
            activeAlertReason: '',
            activeAlertId: '',
            armMode: 'idle',
            armSensitivity: 70,
            remoteAiWatch: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          const d = snap.data();
          if (
            d.armMode === undefined ||
            typeof d.armSensitivity !== 'number' ||
            typeof d.remoteAiWatch !== 'boolean'
          ) {
            const safeSens =
              typeof d.armSensitivity === 'number'
                ? Math.min(95, Math.max(10, Math.round(d.armSensitivity)))
                : 70;
            const safeArmMode =
              d.armMode === 'counting' || d.armMode === 'armed' || d.armMode === 'entry_delay'
                ? d.armMode
                : 'idle';
            await updateDoc(stationRef, {
              armMode: safeArmMode,
              armSensitivity: safeSens,
              remoteAiWatch: Boolean(d.remoteAiWatch),
              updatedAt: serverTimestamp(),
            });
          }
        }
        if (!cancelled) setStationReady(true);
      } catch (error) {
        if (!cancelled) {
          reportFirestoreError(error, OperationType.GET, stationPath);
        }
      }
    };

    void ensureStation();
    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser?.uid, reportFirestoreError]);

  // Live Firestore listeners (Station state + Extra Sensors list)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid || !stationReady) return;

    const stationPath = `alarmStations/${uid}`;
    const unsubStation = onSnapshot(
      doc(db, 'alarmStations', uid),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        const rawSens = typeof d.armSensitivity === 'number' ? Math.round(d.armSensitivity) : 70;
        setStationState({
          bypassPrincipal: Boolean(d.bypassPrincipal),
          activeAlertType: (d.activeAlertType as StationState['activeAlertType']) || 'none',
          activeAlertSource: typeof d.activeAlertSource === 'string' ? d.activeAlertSource : '',
          activeAlertReason: typeof d.activeAlertReason === 'string' ? d.activeAlertReason : '',
          activeAlertId: typeof d.activeAlertId === 'string' ? d.activeAlertId : '',
          armMode:
            d.armMode === 'counting' ||
            d.armMode === 'armed' ||
            d.armMode === 'entry_delay' ||
            d.armMode === 'idle'
              ? d.armMode
              : 'idle',
          armSensitivity: Math.min(95, Math.max(10, rawSens)),
          remoteAiWatch: Boolean(d.remoteAiWatch),
        });
      },
      (error) => {
        reportFirestoreError(error, OperationType.GET, stationPath);
      }
    );

    const sensorsPath = `alarmStations/${uid}/sensors`;
    const sensorsQuery = query(
      collection(db, 'alarmStations', uid, 'sensors'),
      where('ownerId', '==', uid),
      limit(20)
    );
    const unsubSensors = onSnapshot(
      sensorsQuery,
      (snap) => {
        const items: RemoteSensorItem[] = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          const ts = d.updatedAt as Timestamp | undefined;
          return {
            id: docSnap.id,
            name: typeof d.name === 'string' ? d.name : 'Sensor Extra',
            watching: Boolean(d.watching),
            status: (d.status as RemoteSensorItem['status']) || 'paused',
            lastObservation: typeof d.lastObservation === 'string' ? d.lastObservation : '',
            updatedAtMs: ts && typeof ts.toMillis === 'function' ? ts.toMillis() : Date.now(),
          };
        });
        items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        setRemoteSensors(items);
      },
      (error) => {
        reportFirestoreError(error, OperationType.LIST, sensorsPath);
      }
    );

    return () => {
      unsubStation();
      unsubSensors();
    };
  }, [authReady, firebaseUser?.uid, reportFirestoreError, stationReady]);

  // React to remote station alerts (sound horn on Principal for Extra Sensor alerts, and sync silence across devices)
  useEffect(() => {
    if (stationState.activeAlertType === 'none') {
      if (wasStationAlertActiveRef.current) {
        wasStationAlertActiveRef.current = false;
        lastProcessedRemoteAlertIdRef.current = '';
        if (activeAlarm) {
          alarmAudio.stop();
          activeAlarmRef.current = null;
          setActiveAlarm(null);
          setAlarmOrigin(null);
        }
        if (deviceRole === 'sensor') {
          const stillWatching =
            aiSensorsActive || (armState === 'armed' && stationState.armMode !== 'idle');
          void syncRemoteSensorDoc(
            stillWatching,
            stillWatching ? 'online' : 'paused',
            stillWatching
              ? armState === 'armed' && stationState.armMode !== 'idle'
                ? 'Armado: buscando movimiento'
                : 'Sensor remoto vigilando'
              : 'Alarma silenciada'
          );
        }
      }
      return;
    }

    wasStationAlertActiveRef.current = true;

    if (stationState.activeAlertType === 'motion') {
      if (entryTimerRef.current !== null) {
        window.clearTimeout(entryTimerRef.current);
        entryTimerRef.current = null;
      }
      if (entryFallbackTimerRef.current !== null) {
        window.clearTimeout(entryFallbackTimerRef.current);
        entryFallbackTimerRef.current = null;
      }
      if (armState === 'entry_delay') {
        armStateRef.current = 'armed';
        setArmState('armed');
        setEntryCountdown(ENTRY_DELAY_SECONDS);
        setPinInput('');
        setPinError(null);
      }
    }

    if (deviceRole !== 'principal') return;

    if (
      stationState.activeAlertId &&
      stationState.activeAlertId !== lastProcessedRemoteAlertIdRef.current &&
      !ownSentAlertIdsRef.current.has(stationState.activeAlertId)
    ) {
      lastProcessedRemoteAlertIdRef.current = stationState.activeAlertId;
      triggerAlarm(
        stationState.activeAlertType,
        'Sensor Extra',
        `${stationState.activeAlertSource}: ${stationState.activeAlertReason}`,
        {
          skipSound: false,
          skipBroadcast: true,
          customSourceLabel: `Sensor Extra (${stationState.activeAlertSource})`,
        }
      );
    }
  }, [
    activeAlarm,
    aiSensorsActive,
    armState,
    deviceRole,
    stationState.activeAlertId,
    stationState.activeAlertReason,
    stationState.activeAlertSource,
    stationState.activeAlertType,
    stationState.armMode,
    syncRemoteSensorDoc,
    triggerAlarm,
  ]);

  // Enforce bypass on Principal: stop Principal's own local camera, while keeping Armar and manual controls active for Extra Sensors
  useEffect(() => {
    if (isBypassed) {
      setAiSensorsActive(false);
      stopCameraStream();
    }
  }, [isBypassed, stopCameraStream]);

  // Debounce-sync motion sensitivity from Principal to Firestore so Extra Sensors use the exact threshold
  useEffect(() => {
    const uid = firebaseUser?.uid;
    const targetSens = Math.min(95, Math.max(10, Math.round(motionSensitivity)));
    if (
      deviceRole !== 'principal' ||
      !uid ||
      !stationReady ||
      targetSens === stationState.armSensitivity
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      void updateDoc(doc(db, 'alarmStations', uid), {
        armSensitivity: targetSens,
        updatedAt: serverTimestamp(),
      }).catch((error) => {
        reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${uid}`);
      });
    }, 300);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    deviceRole,
    firebaseUser?.uid,
    motionSensitivity,
    reportFirestoreError,
    stationReady,
    stationState.armSensitivity,
  ]);

  // Sync Principal state with Firestore armMode (reload recovery, remote entry_delay, and remote PIN disarm)
  useEffect(() => {
    if (deviceRole !== 'principal' || !stationReady) {
      lastPrincipalMirroredArmModeRef.current = null;
      return;
    }

    if (stationState.armMode !== lastPrincipalMirroredArmModeRef.current) {
      lastPrincipalMirroredArmModeRef.current = stationState.armMode;
      if (isBypassed && stationState.armMode === 'armed' && armState === 'idle') {
        armStateRef.current = 'armed';
        setArmCountdown(0);
        setArmState('armed');
      } else if (
        stationState.armMode === 'entry_delay' &&
        (armState === 'armed' || (isBypassed && armState === 'idle'))
      ) {
        entryOriginRef.current = 'remote';
        armStateRef.current = 'entry_delay';
        setPinInput('');
        setPinError(null);
        setEntryCountdown(ENTRY_DELAY_SECONDS);
        setArmState('entry_delay');
        alarmAudio.unlock();
        alarmAudio.playArmingBeep(false);
        pushEvent(
          'scan',
          'Armado',
          `Movimiento en Sensor Extra: ingresa clave de acceso en ${ENTRY_DELAY_SECONDS}s.`
        );
      } else if (stationState.armMode === 'idle' && armState === 'entry_delay') {
        if (entryTimerRef.current !== null) {
          window.clearTimeout(entryTimerRef.current);
          entryTimerRef.current = null;
        }
        if (entryFallbackTimerRef.current !== null) {
          window.clearTimeout(entryFallbackTimerRef.current);
          entryFallbackTimerRef.current = null;
        }
        armStateRef.current = 'idle';
        setArmState('idle');
        setArmCountdown(10);
        setEntryCountdown(ENTRY_DELAY_SECONDS);
        setPinInput('');
        setPinError(null);
        alarmAudio.playArmingBeep(true);
        pushEvent('scan', 'Armado', 'Clave correcta verificada: acceso autorizado.');
      }
    }
  }, [armState, deviceRole, isBypassed, pushEvent, stationReady, stationState.armMode]);

  // Extra Sensor: follow remote Armar, Sensitivity, and AI Watch commands issued from Principal
  useEffect(() => {
    if (deviceRole !== 'sensor' || !firebaseUser?.uid || !stationReady) {
      lastStationArmModeRef.current = null;
      lastStationAiWatchRef.current = null;
      lastStationSensitivityRef.current = null;
      return;
    }

    if (stationState.armSensitivity !== lastStationSensitivityRef.current) {
      lastStationSensitivityRef.current = stationState.armSensitivity;
      setMotionSensitivity(stationState.armSensitivity);
    }

    const prevArm = lastStationArmModeRef.current;
    if (stationState.armMode !== prevArm) {
      lastStationArmModeRef.current = stationState.armMode;

      if (stationState.armMode === 'counting') {
        void (async () => {
          let camReady = cameraActive;
          if (!camReady) {
            camReady = await startCameraStream(facingMode);
          }
          if (camReady) {
            motionPrevLumaRef.current = null;
            setArmCountdown(10);
            armStateRef.current = 'counting';
            setArmState('counting');
            pushEvent(
              'scan',
              'Armado',
              'Orden remota desde Principal: armando vigilancia en 10s...'
            );
          } else {
            void syncRemoteSensorDoc(false, 'paused', 'No se pudo iniciar cámara para Armar');
          }
        })();
      } else if (stationState.armMode === 'armed') {
        void (async () => {
          let camReady = cameraActive;
          if (!camReady) {
            camReady = await startCameraStream(facingMode);
          }
          if (camReady) {
            motionPrevLumaRef.current = null;
            setArmCountdown(0);
            armStateRef.current = 'armed';
            setArmState('armed');
            void syncRemoteSensorDoc(true, 'online', 'Armado desde Principal: buscando movimiento');
            pushEvent(
              'scan',
              'Armado',
              'Vigilancia por movimiento ARMADA desde el dispositivo principal.'
            );
          } else {
            void syncRemoteSensorDoc(false, 'paused', 'No se pudo iniciar cámara para Armar');
          }
        })();
      } else if (stationState.armMode === 'entry_delay' && armState === 'armed') {
        entryOriginRef.current = 'remote';
        armStateRef.current = 'entry_delay';
        setPinInput('');
        setPinError(null);
        setEntryCountdown(ENTRY_DELAY_SECONDS);
        setArmState('entry_delay');
      } else if (prevArm !== null && stationState.armMode === 'idle') {
        if (entryTimerRef.current !== null) {
          window.clearTimeout(entryTimerRef.current);
          entryTimerRef.current = null;
        }
        if (entryFallbackTimerRef.current !== null) {
          window.clearTimeout(entryFallbackTimerRef.current);
          entryFallbackTimerRef.current = null;
        }
        armStateRef.current = 'idle';
        setArmState('idle');
        setArmCountdown(10);
        setEntryCountdown(ENTRY_DELAY_SECONDS);
        setPinInput('');
        setPinError(null);
        motionPrevLumaRef.current = null;
        void syncRemoteSensorDoc(
          aiSensorsActive,
          aiSensorsActive ? 'online' : 'paused',
          aiSensorsActive ? 'Sensor remoto vigilando' : 'Protección desarmada desde Principal'
        );
        pushEvent('scan', 'Armado', 'Protección desarmada desde el dispositivo principal.');
      }
    }

    const prevAi = lastStationAiWatchRef.current;
    if (stationState.remoteAiWatch !== prevAi) {
      lastStationAiWatchRef.current = stationState.remoteAiWatch;

      if (stationState.remoteAiWatch) {
        void (async () => {
          let camReady = cameraActive;
          if (!camReady) {
            camReady = await startCameraStream(facingMode);
          }
          if (camReady) {
            setAiSensorsActive(true);
            void syncRemoteSensorDoc(true, 'online', 'Sensores IA activados desde Principal');
            pushEvent('scan', 'Sistema', 'Sensores IA activados desde el dispositivo principal.');
          } else {
            void syncRemoteSensorDoc(false, 'paused', 'No se pudo iniciar cámara para Sensores IA');
          }
        })();
      } else if (prevAi === true) {
        setAiSensorsActive(false);
        const armWatching = armState === 'armed';
        void syncRemoteSensorDoc(
          armWatching,
          armWatching ? 'online' : 'paused',
          armWatching ? 'Armado: buscando movimiento' : 'Sensores IA pausados desde Principal'
        );
        pushEvent('scan', 'Sistema', 'Sensores IA pausados desde el dispositivo principal.');
      }
    }
  }, [
    aiSensorsActive,
    armState,
    cameraActive,
    deviceRole,
    facingMode,
    firebaseUser?.uid,
    pushEvent,
    startCameraStream,
    stationReady,
    stationState.armMode,
    stationState.armSensitivity,
    stationState.remoteAiWatch,
    syncRemoteSensorDoc,
  ]);

  // 10-second Armar exit-delay countdown (pure state updates via setTimeout)
  useEffect(() => {
    if (armTimerRef.current !== null) {
      window.clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
    }

    if (armState !== 'counting') return;

    const muteBeeps = deviceRole === 'sensor' && muteLocalInSensorMode;

    armTimerRef.current = window.setTimeout(() => {
      armTimerRef.current = null;
      if (armCountdown <= 1) {
        motionPrevLumaRef.current = null;
        if (!muteBeeps) {
          alarmAudio.playArmingBeep(true);
        }
        setArmCountdown(0);
        armStateRef.current = 'armed';
        setArmState('armed');
        pushEvent(
          'scan',
          'Armado',
          isBypassed
            ? `Protección ARMADA desde Principal (vigilando mediante Sensor Extra, umbral >${motionThresholdPct}%).`
            : `Protección por movimiento ARMADA (umbral >${motionThresholdPct}%).`
        );
        if (deviceRole === 'principal' && firebaseUser?.uid && stationReady) {
          void updateDoc(doc(db, 'alarmStations', firebaseUser.uid), {
            armMode: 'armed',
            updatedAt: serverTimestamp(),
          }).catch((error) => {
            reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${firebaseUser.uid}`);
          });
        }
        if (deviceRole === 'sensor') {
          void syncRemoteSensorDoc(true, 'online', 'Armado: buscando movimiento');
        }
      } else {
        if (!muteBeeps) {
          alarmAudio.playArmingBeep(false);
        }
        setArmCountdown((prev) => Math.max(1, prev - 1));
      }
    }, 1000);

    return () => {
      if (armTimerRef.current !== null) {
        window.clearTimeout(armTimerRef.current);
        armTimerRef.current = null;
      }
    };
  }, [
    armCountdown,
    armState,
    deviceRole,
    firebaseUser?.uid,
    isBypassed,
    motionThresholdPct,
    muteLocalInSensorMode,
    pushEvent,
    reportFirestoreError,
    stationReady,
    syncRemoteSensorDoc,
  ]);

  // Focus PIN input automatically when entry_delay begins
  useEffect(() => {
    if (armState === 'entry_delay') {
      const id = window.setTimeout(() => {
        pinInputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [armState]);

  // 7-second Entry Delay countdown waiting for PIN 9628 before firing motion alarm
  useEffect(() => {
    if (entryTimerRef.current !== null) {
      window.clearTimeout(entryTimerRef.current);
      entryTimerRef.current = null;
    }

    if (armState !== 'entry_delay') return;

    const muteBeeps = deviceRole === 'sensor' && muteLocalInSensorMode;

    entryTimerRef.current = window.setTimeout(() => {
      entryTimerRef.current = null;
      if (entryCountdown <= 1) {
        armStateRef.current = 'armed';
        setArmState('armed');
        setEntryCountdown(ENTRY_DELAY_SECONDS);
        setPinInput('');
        setPinError(null);

        if (entryOriginRef.current === 'local') {
          const skipLocalSound = deviceRole === 'sensor' && muteLocalInSensorMode;
          triggerAlarm(
            'motion',
            deviceRole === 'sensor' ? 'Sensor Extra' : 'Armado',
            `Movimiento detectado y clave no ingresada en ${ENTRY_DELAY_SECONDS}s`,
            {
              skipSound: skipLocalSound,
              customSourceLabel:
                deviceRole === 'sensor' ? `${sensorName} (Armado)` : 'Armado (Movimiento)',
            }
          );
        } else if (deviceRole === 'principal') {
          // Remote Extra Sensor is authoritative broadcaster; fall back locally if network dropped
          if (entryFallbackTimerRef.current !== null) {
            window.clearTimeout(entryFallbackTimerRef.current);
          }
          entryFallbackTimerRef.current = window.setTimeout(() => {
            entryFallbackTimerRef.current = null;
            if (activeAlarmRef.current !== 'motion' && armStateRef.current !== 'idle') {
              triggerAlarm(
                'motion',
                'Sensor Extra',
                `Tiempo agotado (${ENTRY_DELAY_SECONDS}s) sin ingresar clave`,
                {
                  skipSound: false,
                  skipBroadcast: true,
                  customSourceLabel: 'Sensor Extra (Armado)',
                }
              );
            }
          }, 1200);
        }
      } else {
        if (!muteBeeps) {
          alarmAudio.playArmingBeep(false);
        }
        setEntryCountdown((prev) => Math.max(1, prev - 1));
      }
    }, 1000);

    return () => {
      if (entryTimerRef.current !== null) {
        window.clearTimeout(entryTimerRef.current);
        entryTimerRef.current = null;
      }
    };
  }, [
    armState,
    deviceRole,
    entryCountdown,
    muteLocalInSensorMode,
    sensorName,
    triggerAlarm,
  ]);

  // Fast local motion watcher when Armar protection is armed
  useEffect(() => {
    if (motionWatchTimerRef.current !== null) {
      window.clearInterval(motionWatchTimerRef.current);
      motionWatchTimerRef.current = null;
    }

    if (armState === 'armed' && cameraActive && !isBypassed) {
      motionPrevLumaRef.current = null;
      motionWatchTimerRef.current = window.setInterval(() => {
        runArmedMotionCheck();
      }, 400);
    }

    return () => {
      if (motionWatchTimerRef.current !== null) {
        window.clearInterval(motionWatchTimerRef.current);
        motionWatchTimerRef.current = null;
      }
    };
  }, [armState, cameraActive, isBypassed, runArmedMotionCheck]);

  // Local pre-filter timer
  useEffect(() => {
    if (localWatchTimerRef.current !== null) {
      window.clearInterval(localWatchTimerRef.current);
      localWatchTimerRef.current = null;
    }

    if (aiSensorsActive && cameraActive && !isBypassed) {
      localWatchTimerRef.current = window.setInterval(() => {
        runLocalPreFilter();
      }, 1500);
    }

    return () => {
      if (localWatchTimerRef.current !== null) {
        window.clearInterval(localWatchTimerRef.current);
        localWatchTimerRef.current = null;
      }
    };
  }, [aiSensorsActive, cameraActive, isBypassed, runLocalPreFilter]);

  // Venezuela seismic polling
  useEffect(() => {
    void fetchVenezuelaQuakes(false);

    if (quakePollTimerRef.current !== null) {
      window.clearInterval(quakePollTimerRef.current);
      quakePollTimerRef.current = null;
    }

    if (seismicMonitorActive) {
      quakePollTimerRef.current = window.setInterval(() => {
        void fetchVenezuelaQuakes(false);
      }, 45_000);
    }

    return () => {
      if (quakePollTimerRef.current !== null) {
        window.clearInterval(quakePollTimerRef.current);
        quakePollTimerRef.current = null;
      }
    };
  }, [seismicMonitorActive, fetchVenezuelaQuakes]);

  // Real-time authenticated WebSocket Camera Relay (Extra Sensors <-> Principal)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!authReady || !uid || !stationReady) {
      if (wsReconnectTimerRef.current !== null) {
        window.clearTimeout(wsReconnectTimerRef.current);
        wsReconnectTimerRef.current = null;
      }
      if (cameraWsRef.current) {
        try {
          cameraWsRef.current.close();
        } catch {
          // Ignore
        }
        cameraWsRef.current = null;
      }
      wsAuthedRef.current = false;
      setWsConnected(false);
      setRemoteWatchersCount(0);
      setSensorFocusedByPrincipal(false);
      return;
    }

    let disposed = false;

    const connectWs = () => {
      if (disposed) return;
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProto}//${window.location.host}/ws/camera-stream`;

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        wsReconnectTimerRef.current = window.setTimeout(connectWs, 2500);
        return;
      }

      cameraWsRef.current = ws;

      ws.onopen = async () => {
        if (disposed || ws.readyState !== WebSocket.OPEN) return;
        const activeUser = firebaseUserRef.current;
        if (!activeUser) return;
        try {
          const idToken = await activeUser.getIdToken();
          if (disposed || ws.readyState !== WebSocket.OPEN) return;
          ws.send(
            JSON.stringify({
              type: 'hello',
              idToken,
              deviceId,
              role: deviceRoleRef.current,
              sensorName: sensorNameRef.current,
              cameraActive: cameraActiveRef.current,
              watching: aiSensorsActiveRef.current || armStateRef.current === 'armed',
              facingMode: facingModeRef.current,
              motionPct: lastMotionPctRef.current,
            })
          );
        } catch {
          try {
            ws.close();
          } catch {
            // Ignore
          }
        }
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === 'welcome') {
          wsAuthedRef.current = true;
          setWsConnected(true);
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'status',
                role: deviceRoleRef.current,
                sensorName: sensorNameRef.current,
                cameraActive: cameraActiveRef.current,
                watching: aiSensorsActiveRef.current || armStateRef.current === 'armed',
                facingMode: facingModeRef.current,
                motionPct: lastMotionPctRef.current,
              })
            );
            if (deviceRoleRef.current === 'principal' && focusedSensorIdRef.current) {
              ws.send(
                JSON.stringify({
                  type: 'focus',
                  sensorId: focusedSensorIdRef.current,
                })
              );
            }
          }
          return;
        }

        if (msg.type === 'sensors_presence' && Array.isArray(msg.sensors)) {
          const nextMap: Record<string, LiveSensorPresence> = {};
          for (const raw of msg.sensors) {
            if (!raw || typeof raw !== 'object') continue;
            const s = raw as Record<string, unknown>;
            if (typeof s.id !== 'string') continue;
            nextMap[s.id] = {
              id: s.id,
              name: typeof s.name === 'string' ? s.name : 'Sensor Extra',
              cameraActive: Boolean(s.cameraActive),
              watching: Boolean(s.watching),
              motionPct: typeof s.motionPct === 'number' ? s.motionPct : 0,
              facingMode: s.facingMode === 'user' ? 'user' : 'environment',
              updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : Date.now(),
            };
          }
          setLiveSensorPresence(nextMap);

          // Clear stale frames for sensors that stopped their camera or disconnected
          let clearedAny = false;
          for (const existingId of Object.keys(latestFramesRef.current)) {
            const p = nextMap[existingId];
            if (!p || !p.cameraActive) {
              delete latestFramesRef.current[existingId];
              clearedAny = true;
            }
          }
          if (clearedAny) {
            setHasFrameMap((prev) => {
              const copy = { ...prev };
              for (const k of Object.keys(copy)) {
                const p = nextMap[k];
                if (!p || !p.cameraActive) {
                  delete copy[k];
                }
              }
              return copy;
            });
          }
          return;
        }

        if (msg.type === 'watchers') {
          const count = typeof msg.count === 'number' ? msg.count : 0;
          setRemoteWatchersCount(count);
          setSensorFocusedByPrincipal(Boolean(msg.focused));
          return;
        }

        if (msg.type === 'frame' && typeof msg.sensorId === 'string' && typeof msg.dataUrl === 'string') {
          const sid = msg.sensorId;
          const dataUrl = msg.dataUrl;
          latestFramesRef.current[sid] = dataUrl;

          const tileImg = feedImgRefs.current[sid];
          if (tileImg && tileImg.src !== dataUrl) {
            tileImg.src = dataUrl;
          }
          if (focusedSensorIdRef.current === sid && focusedFeedImgRef.current) {
            focusedFeedImgRef.current.src = dataUrl;
          }

          const nextMotion = typeof msg.motionPct === 'number' ? msg.motionPct : 0;
          const nextWatching = Boolean(msg.watching);
          const nextFacing = msg.facingMode === 'user' ? 'user' : 'environment';
          const nextName = typeof msg.sensorName === 'string' ? msg.sensorName : 'Sensor Extra';

          setHasFrameMap((prev) => (prev[sid] ? prev : { ...prev, [sid]: true }));
          setLiveSensorPresence((prev) => {
            const existing = prev[sid];
            if (
              existing &&
              existing.cameraActive &&
              existing.motionPct === nextMotion &&
              existing.watching === nextWatching &&
              existing.facingMode === nextFacing &&
              existing.name === nextName
            ) {
              return prev;
            }
            return {
              ...prev,
              [sid]: {
                id: sid,
                name: nextName,
                cameraActive: true,
                watching: nextWatching,
                motionPct: nextMotion,
                facingMode: nextFacing,
                updatedAt: Date.now(),
              },
            };
          });
          return;
        }

        if (msg.type === 'command' && typeof msg.action === 'string') {
          wsCommandHandlerRef.current(msg.action);
        }
      };

      ws.onclose = () => {
        if (cameraWsRef.current === ws) {
          cameraWsRef.current = null;
        }
        wsAuthedRef.current = false;
        if (!disposed) {
          setWsConnected(false);
          setRemoteWatchersCount(0);
          setSensorFocusedByPrincipal(false);
          if (wsReconnectTimerRef.current !== null) {
            window.clearTimeout(wsReconnectTimerRef.current);
          }
          wsReconnectTimerRef.current = window.setTimeout(connectWs, 2200);
        }
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      };
    };

    connectWs();

    return () => {
      disposed = true;
      wsAuthedRef.current = false;
      if (wsReconnectTimerRef.current !== null) {
        window.clearTimeout(wsReconnectTimerRef.current);
        wsReconnectTimerRef.current = null;
      }
      if (cameraWsRef.current) {
        try {
          cameraWsRef.current.close();
        } catch {
          // Ignore
        }
        cameraWsRef.current = null;
      }
      setWsConnected(false);
      setRemoteWatchersCount(0);
      setSensorFocusedByPrincipal(false);
    };
  }, [authReady, deviceId, firebaseUser?.uid, stationReady]);

  // Sync device status & Principal focus changes over WebSocket
  useEffect(() => {
    const ws = cameraWsRef.current;
    if (!ws || !wsAuthedRef.current || ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: 'status',
        role: deviceRole,
        sensorName,
        cameraActive,
        watching: aiSensorsActive || armState === 'armed',
        facingMode,
        motionPct: lastMotionPctRef.current,
      })
    );
  }, [aiSensorsActive, armState, cameraActive, deviceRole, facingMode, sensorName, wsConnected]);

  useEffect(() => {
    const ws = cameraWsRef.current;
    if (!ws || !wsAuthedRef.current || ws.readyState !== WebSocket.OPEN) return;
    if (deviceRole !== 'principal') return;
    ws.send(
      JSON.stringify({
        type: 'focus',
        sensorId: focusedSensorId,
      })
    );
  }, [deviceRole, focusedSensorId, wsConnected]);

  // Extra Sensor: stream live camera frames whenever at least one Principal dashboard is connected
  useEffect(() => {
    if (streamTimerRef.current !== null) {
      window.clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }

    if (deviceRole !== 'sensor' || !cameraActive || !wsConnected || remoteWatchersCount <= 0) {
      return;
    }

    const captureAndSend = () => {
      const ws = cameraWsRef.current;
      const video = videoRef.current;
      if (
        !ws ||
        !wsAuthedRef.current ||
        ws.readyState !== WebSocket.OPEN ||
        ws.bufferedAmount > 160_000 ||
        !video ||
        video.readyState < 2 ||
        video.videoWidth === 0
      ) {
        return;
      }

      if (!streamCanvasRef.current) {
        streamCanvasRef.current = document.createElement('canvas');
      }
      const canvas = streamCanvasRef.current;
      const maxSide = sensorFocusedByPrincipal ? 480 : 320;
      const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
      const targetWidth = Math.max(120, Math.round(video.videoWidth * scale));
      const targetHeight = Math.max(120, Math.round(video.videoHeight * scale));

      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', sensorFocusedByPrincipal ? 0.62 : 0.54);

      ws.send(
        JSON.stringify({
          type: 'frame',
          dataUrl,
          motionPct: lastMotionPctRef.current,
          watching: aiSensorsActiveRef.current || armStateRef.current === 'armed',
          facingMode: facingModeRef.current,
        })
      );
    };

    captureAndSend();
    const intervalMs = sensorFocusedByPrincipal ? 120 : 170;
    streamTimerRef.current = window.setInterval(captureAndSend, intervalMs);

    return () => {
      if (streamTimerRef.current !== null) {
        window.clearInterval(streamTimerRef.current);
        streamTimerRef.current = null;
      }
    };
  }, [cameraActive, deviceRole, remoteWatchersCount, sensorFocusedByPrincipal, wsConnected]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (localWatchTimerRef.current !== null) {
        window.clearInterval(localWatchTimerRef.current);
      }
      if (armTimerRef.current !== null) {
        window.clearTimeout(armTimerRef.current);
      }
      if (entryTimerRef.current !== null) {
        window.clearTimeout(entryTimerRef.current);
      }
      if (entryFallbackTimerRef.current !== null) {
        window.clearTimeout(entryFallbackTimerRef.current);
      }
      if (motionWatchTimerRef.current !== null) {
        window.clearInterval(motionWatchTimerRef.current);
      }
      if (quakePollTimerRef.current !== null) {
        window.clearInterval(quakePollTimerRef.current);
      }
      alarmAudio.stop();
      stopCameraStream();
    };
  }, [stopCameraStream]);

  // Close expanded sensor camera modal on Escape
  useEffect(() => {
    if (!focusedSensorId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFocusedSensorId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [focusedSensorId]);

  // Unlock Web Audio cleanly on first user interaction
  useEffect(() => {
    const unlockOnGesture = () => {
      alarmAudio.unlock();
    };
    window.addEventListener('pointerdown', unlockOnGesture, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnGesture);
    };
  }, []);

  const handleSignIn = async () => {
    alarmAudio.unlock();
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithGoogleAccount();
      pushEvent('scan', 'Sistema', 'Sesión Firebase conectada correctamente.');
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      let message = 'No se pudo iniciar sesión con Google.';
      if (raw.includes('popup-closed-by-user')) {
        message = 'Se cerró la ventana de Google antes de completar el inicio de sesión.';
      } else if (raw.includes('popup-blocked')) {
        message = 'El navegador bloqueó la ventana emergente. Permite ventanas emergentes e inténtalo de nuevo.';
      } else if (raw.includes('network-request-failed')) {
        message = 'Sin conexión de red para iniciar sesión con Google.';
      } else if (raw) {
        message = raw;
      }
      setAuthError(message);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      const uid = firebaseUser?.uid;
      if (uid && stationReady && deviceRole === 'sensor') {
        try {
          await deleteDoc(doc(db, 'alarmStations', uid, 'sensors', deviceId));
        } catch {
          // Safe ignore on sign-out cleanup
        }
      }
      if (armTimerRef.current !== null) {
        window.clearTimeout(armTimerRef.current);
        armTimerRef.current = null;
      }
      if (entryTimerRef.current !== null) {
        window.clearTimeout(entryTimerRef.current);
        entryTimerRef.current = null;
      }
      if (entryFallbackTimerRef.current !== null) {
        window.clearTimeout(entryFallbackTimerRef.current);
        entryFallbackTimerRef.current = null;
      }
      alarmAudio.stop();
      activeAlarmRef.current = null;
      setActiveAlarm(null);
      setAlarmOrigin(null);
      setAiSensorsActive(false);
      armStateRef.current = 'idle';
      setArmState('idle');
      setArmCountdown(10);
      setEntryCountdown(ENTRY_DELAY_SECONDS);
      setPinInput('');
      setPinError(null);
      stopCameraStream();
      await signOutGoogleAccount();
      setDeviceRole('principal');
      setStationState(DEFAULT_STATION_STATE);
      pushEvent('scan', 'Sistema', 'Sesión Firebase cerrada.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleBackToDirectory = () => {
    const uid = firebaseUser?.uid;
    if (uid && stationReady && deviceRole === 'sensor') {
      void updateDoc(doc(db, 'alarmStations', uid, 'sensors', deviceId), {
        watching: false,
        status: 'paused',
        lastObservation: 'Sensor desconectado',
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
    alarmAudio.stop();
    stopCameraStream();
    onBack();
  };

  const handleSwitchRole = async (nextRole: DeviceRole) => {
    alarmAudio.unlock();
    setDeviceRole(nextRole);

    if (nextRole === 'sensor') {
      setFocusedSensorId(null);
      let camReady = cameraActive;
      if (!camReady) {
        camReady = await startCameraStream(facingMode);
      }
      const isWatching = aiSensorsActive || armState === 'armed';
      await syncRemoteSensorDoc(
        isWatching,
        isWatching ? 'online' : 'paused',
        camReady ? 'Cámara lista y transmitiendo en vivo' : lastObservation,
        true
      );
      pushEvent(
        'scan',
        'Sistema',
        camReady
          ? `Este dispositivo ahora opera como Sensor Extra (${sensorName}) con cámara en vivo.`
          : `Este dispositivo ahora opera como Sensor Extra (${sensorName}).`
      );
    } else {
      const uid = firebaseUser?.uid;
      if (uid && stationReady) {
        try {
          await deleteDoc(doc(db, 'alarmStations', uid, 'sensors', deviceId));
        } catch {
          // Safe ignore if sensor doc wasn't created yet
        }
      }
      pushEvent('scan', 'Sistema', 'Este dispositivo ahora opera como Dispositivo Principal (Bocina).');
    }
  };

  const handleToggleBypassPrincipal = async () => {
    alarmAudio.unlock();
    const uid = firebaseUser?.uid;
    if (!uid || !stationReady) return;

    const nextBypass = !stationState.bypassPrincipal;
    try {
      await updateDoc(doc(db, 'alarmStations', uid), {
        bypassPrincipal: nextBypass,
        updatedAt: serverTimestamp(),
      });
      if (!nextBypass && armState !== 'idle' && !cameraActive) {
        void startCameraStream(facingMode);
      }
      pushEvent(
        'scan',
        'Sistema',
        nextBypass
          ? 'Modo Bypass activado: cámara principal omitida, solo vigilan sensores extra.'
          : 'Modo Bypass desactivado: cámara principal habilitada.'
      );
    } catch (error) {
      reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${uid}`);
    }
  };

  const handleSaveSensorName = async () => {
    const uid = firebaseUser?.uid;
    if (!uid || !stationReady || deviceRole !== 'sensor') return;
    const clean = sanitizeText(sensorName, 40, 'Sensor Extra');
    setSensorName(clean);
    try {
      const sensorRef = doc(db, 'alarmStations', uid, 'sensors', deviceId);
      const snap = await getDoc(sensorRef);
      if (snap.exists()) {
        await updateDoc(sensorRef, {
          name: clean,
          updatedAt: serverTimestamp(),
        });
      } else {
        await syncRemoteSensorDoc(aiSensorsActive, aiSensorsActive ? 'online' : 'paused', lastObservation);
      }
    } catch (error) {
      reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${uid}/sensors/${deviceId}`);
    }
  };

  const handleRemoveRemoteSensor = async (targetSensorId: string) => {
    const uid = firebaseUser?.uid;
    if (!uid || !stationReady) return;
    const path = `alarmStations/${uid}/sensors/${targetSensorId}`;
    try {
      await deleteDoc(doc(db, 'alarmStations', uid, 'sensors', targetSensorId));
      delete latestFramesRef.current[targetSensorId];
      setHasFrameMap((prev) => {
        if (!prev[targetSensorId]) return prev;
        const next = { ...prev };
        delete next[targetSensorId];
        return next;
      });
      if (focusedSensorId === targetSensorId) {
        setFocusedSensorId(null);
      }
    } catch (error) {
      reportFirestoreError(error, OperationType.DELETE, path);
    }
  };

  const handleToggleAiSensors = async () => {
    alarmAudio.unlock();

    // When Principal is in Bypass mode, control Extra Sensors' AI detection remotely via Firestore
    if (isBypassed) {
      const uid = firebaseUser?.uid;
      if (!uid || !stationReady) return;
      const nextWatch = !stationState.remoteAiWatch;
      try {
        await updateDoc(doc(db, 'alarmStations', uid), {
          remoteAiWatch: nextWatch,
          updatedAt: serverTimestamp(),
        });
        pushEvent(
          'scan',
          'Sistema',
          nextWatch
            ? 'Sensores IA activados en dispositivos Extra (Modo Bypass).'
            : 'Sensores IA pausados en dispositivos Extra.'
        );
      } catch (error) {
        reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${uid}`);
      }
      return;
    }

    if (aiSensorsActive) {
      setAiSensorsActive(false);
      if (localWatchTimerRef.current !== null) {
        window.clearInterval(localWatchTimerRef.current);
        localWatchTimerRef.current = null;
      }
      if (deviceRole === 'sensor') {
        const armWatching = armState === 'armed';
        void syncRemoteSensorDoc(
          armWatching,
          armWatching ? 'online' : 'paused',
          armWatching ? 'Armado: buscando movimiento' : 'Vigilancia pausada'
        );
      }
      pushEvent('scan', 'Sistema', 'Sensores IA pausados.');
      return;
    }

    let camReady = cameraActive;
    if (!camReady) {
      camReady = await startCameraStream(facingMode);
    }

    if (camReady) {
      setAiSensorsActive(true);
      if (deviceRole === 'sensor') {
        void syncRemoteSensorDoc(true, 'online', 'Sensor remoto vigilando en modo Ultra-Ahorro');
      }
      pushEvent(
        'scan',
        'Sistema',
        ultraSaverMode
          ? 'Sensores IA activados en Modo Ultra-Ahorro.'
          : 'Sensores IA activados.'
      );
    }
  };

  const handleFlipCamera = useCallback(async () => {
    const nextMode = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(nextMode);
    if (cameraActive) {
      await startCameraStream(nextMode);
    }
  }, [cameraActive, facingMode, startCameraStream]);

  const sendRemoteCameraCommand = useCallback(
    (targetSensorId: string, action: 'start_camera' | 'stop_camera' | 'flip_camera') => {
      const ws = cameraWsRef.current;
      if (!ws || !wsAuthedRef.current || ws.readyState !== WebSocket.OPEN) {
        pushEvent('error', 'Sistema', 'Enlace en vivo aún conectándose. Intenta en un segundo.');
        return;
      }
      ws.send(
        JSON.stringify({
          type: 'command',
          targetSensorId,
          action,
        })
      );
    },
    [pushEvent]
  );

  // Keep remote WebSocket command handler fresh for Extra Sensors
  useEffect(() => {
    wsCommandHandlerRef.current = (action: string) => {
      if (deviceRole !== 'sensor') return;
      if (action === 'start_camera') {
        void (async () => {
          const ok = await startCameraStream(facingMode);
          if (ok) {
            pushEvent('scan', 'Sensor Extra', 'Principal encendió la cámara en vivo.');
            void syncRemoteSensorDoc(
              aiSensorsActive || armState === 'armed',
              aiSensorsActive || armState === 'armed' ? 'online' : 'paused',
              'Cámara transmitiendo en vivo al Principal'
            );
          } else {
            void syncRemoteSensorDoc(
              false,
              'paused',
              'No se pudo encender cámara (permiso o dispositivo ocupado)'
            );
          }
        })();
      } else if (action === 'stop_camera') {
        if (armStateRef.current === 'entry_delay') return;
        const wasArmed = armStateRef.current !== 'idle';
        setAiSensorsActive(false);
        armStateRef.current = 'idle';
        setArmState('idle');
        setArmCountdown(10);
        stopCameraStream();
        if (wasArmed && firebaseUser?.uid && stationReady) {
          void updateDoc(doc(db, 'alarmStations', firebaseUser.uid), {
            armMode: 'idle',
            updatedAt: serverTimestamp(),
          }).catch((error) => {
            reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${firebaseUser.uid}`);
          });
        }
        void syncRemoteSensorDoc(false, 'paused', 'Cámara apagada desde Principal');
        pushEvent('scan', 'Sensor Extra', 'Principal apagó la cámara remota.');
      } else if (action === 'flip_camera') {
        void handleFlipCamera();
        pushEvent('scan', 'Sensor Extra', 'Principal cambió el lente de la cámara.');
      }
    };
  }, [
    aiSensorsActive,
    armState,
    deviceRole,
    facingMode,
    firebaseUser?.uid,
    handleFlipCamera,
    pushEvent,
    reportFirestoreError,
    startCameraStream,
    stationReady,
    stopCameraStream,
    syncRemoteSensorDoc,
  ]);

  const verifyAndDisarmWithPin = async (candidate: string) => {
    const clean = candidate.replace(/\D/g, '').slice(0, 4);
    if (clean !== ARM_PIN_CODE) {
      setPinError('Clave incorrecta. Intenta de nuevo.');
      setPinInput('');
      return;
    }

    if (entryTimerRef.current !== null) {
      window.clearTimeout(entryTimerRef.current);
      entryTimerRef.current = null;
    }
    if (entryFallbackTimerRef.current !== null) {
      window.clearTimeout(entryFallbackTimerRef.current);
      entryFallbackTimerRef.current = null;
    }

    alarmAudio.unlock();
    alarmAudio.playArmingBeep(true);
    armStateRef.current = 'idle';
    setArmState('idle');
    setArmCountdown(10);
    setEntryCountdown(ENTRY_DELAY_SECONDS);
    setPinInput('');
    setPinError(null);
    motionPrevLumaRef.current = null;

    pushEvent(
      'scan',
      'Armado',
      'Clave correcta (9628): acceso autorizado, protección desarmada sin sonar.'
    );

    const uid = firebaseUser?.uid;
    if (uid && stationReady) {
      try {
        await updateDoc(doc(db, 'alarmStations', uid), {
          armMode: 'idle',
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${uid}`);
      }
    }

    if (deviceRole === 'sensor') {
      void syncRemoteSensorDoc(
        aiSensorsActive,
        aiSensorsActive ? 'online' : 'paused',
        aiSensorsActive ? 'Sensor remoto vigilando' : 'Desarmado con clave correcta'
      );
    }
  };

  const handlePinChange = (nextRaw: string) => {
    const digits = nextRaw.replace(/\D/g, '').slice(0, 4);
    setPinInput(digits);
    if (pinError) setPinError(null);
    if (digits.length === 4) {
      void verifyAndDisarmWithPin(digits);
    }
  };

  const handleToggleArm = async () => {
    alarmAudio.unlock();
    const uid = firebaseUser?.uid;

    if (armState === 'entry_delay') {
      setPinError('Ingresa la clave de 4 dígitos para confirmar que eres tú.');
      pinInputRef.current?.focus();
      return;
    }

    if (armState !== 'idle') {
      armStateRef.current = 'idle';
      setArmState('idle');
      setArmCountdown(10);
      setEntryCountdown(ENTRY_DELAY_SECONDS);
      setPinInput('');
      setPinError(null);
      motionPrevLumaRef.current = null;

      if (deviceRole === 'principal' && uid && stationReady) {
        try {
          await updateDoc(doc(db, 'alarmStations', uid), {
            armMode: 'idle',
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${uid}`);
        }
      }

      if (deviceRole === 'sensor') {
        void syncRemoteSensorDoc(
          aiSensorsActive,
          aiSensorsActive ? 'online' : 'paused',
          aiSensorsActive ? 'Sensor remoto vigilando en modo Ultra-Ahorro' : 'Protección por movimiento desarmada'
        );
      }
      pushEvent('scan', 'Armado', 'Protección por movimiento desarmada.');
      return;
    }

    // In Bypass mode on Principal: do NOT start Principal's camera — arm from Principal so Extra Sensor detects!
    if (isBypassed) {
      setArmCountdown(10);
      armStateRef.current = 'counting';
      setArmState('counting');
      alarmAudio.playArmingBeep(false);

      if (uid && stationReady) {
        try {
          await updateDoc(doc(db, 'alarmStations', uid), {
            armMode: 'counting',
            armSensitivity: Math.min(95, Math.max(10, Math.round(motionSensitivity))),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${uid}`);
        }
      }

      pushEvent(
        'scan',
        'Armado',
        remoteSensors.length > 0
          ? 'Modo Bypass: cuenta regresiva de 10s iniciada desde Principal. El sensor extra detectará el movimiento.'
          : 'Modo Bypass: cuenta regresiva de 10s iniciada. Conecta un sensor extra para vigilar movimiento.'
      );
      return;
    }

    let camReady = cameraActive;
    if (!camReady) {
      camReady = await startCameraStream(facingMode);
    }

    if (camReady) {
      motionPrevLumaRef.current = null;
      setArmCountdown(10);
      armStateRef.current = 'counting';
      setArmState('counting');
      alarmAudio.playArmingBeep(false);

      if (deviceRole === 'principal' && uid && stationReady) {
        try {
          await updateDoc(doc(db, 'alarmStations', uid), {
            armMode: 'counting',
            armSensitivity: Math.min(95, Math.max(10, Math.round(motionSensitivity))),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${uid}`);
        }
      }

      pushEvent(
        'scan',
        'Armado',
        'Cuenta regresiva de 10 segundos iniciada antes de activar vigilancia por movimiento.'
      );
    }
  };

  const handleVolumeChange = (nextVal: number) => {
    setVolume(nextVal);
    alarmAudio.setVolume(nextVal / 100);
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
        {/* Top Console Header */}
        <header className="sticky top-0 z-40 border-b border-slate-800 bg-[#0B0F17]/95 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-4">
            <div className="flex items-center gap-4 min-w-0">
              <button
                type="button"
                onClick={handleBackToDirectory}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-700 hover:bg-slate-800 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Rodri Cloud</span>
              </button>

              <div className="min-w-0">
                <h1 className="font-display text-lg font-bold tracking-tight text-white truncate">
                  Rodri-Alarmas 2 Pro
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {activeAlarm ? (
                <button
                  type="button"
                  onClick={() => void silenceAlarm()}
                  className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-xs font-bold text-slate-950 transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <BellOff className="h-4 w-4 text-red-600" aria-hidden="true" />
                  <span>Silenciar Alarma</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleToggleAiSensors()}
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    (isBypassed ? stationState.remoteAiWatch : aiSensorsActive)
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  <ScanEye className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isBypassed
                      ? stationState.remoteAiWatch
                        ? 'Sensores Extra IA Activos'
                        : 'Activar Sensores Extra (IA)'
                      : aiSensorsActive
                        ? 'Sensores IA Activos'
                        : 'Activar Sensores IA'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
          {/* 7-Second Entry Delay PIN Verification Banner */}
          {armState === 'entry_delay' && !activeAlarm && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-8 rounded-2xl border border-amber-400/60 bg-amber-950/90 p-6 text-amber-50"
              role="alert"
              aria-live="assertive"
            >
              <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-slate-950 font-mono text-xl font-bold tabular-nums">
                    {entryCountdown}s
                  </div>
                  <div>
                    <p className="font-mono text-xs font-semibold text-amber-300">
                      MOVIMIENTO DETECTADO · VERIFICACIÓN DE ACCESO
                    </p>
                    <h2 className="mt-1 font-display text-xl font-bold tracking-tight text-white">
                      Ingresa la clave en {entryCountdown} segundos para desarmar
                    </h2>
                    <p className="mt-1 text-xs text-amber-100/90">
                      Si llegaste a casa, escribe o toca la clave de 4 dígitos antes de que
                      termine la cuenta regresiva o sonará la alarma.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col gap-3 sm:min-w-[270px]">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void verifyAndDisarmWithPin(pinInput);
                    }}
                    className="flex items-center gap-2"
                  >
                    <div className="relative flex-1">
                      <KeyRound
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-300"
                        aria-hidden="true"
                      />
                      <input
                        ref={pinInputRef}
                        type="password"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={4}
                        value={pinInput}
                        onChange={(e) => handlePinChange(e.target.value)}
                        placeholder="Clave (4 dígitos)"
                        aria-label="Clave de acceso de 4 dígitos"
                        className="w-full rounded-xl border border-amber-400/50 bg-slate-950 py-2.5 pl-9 pr-3 font-mono text-base font-bold tracking-[0.35em] text-white placeholder:tracking-normal placeholder:text-xs placeholder:font-sans placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                      />
                    </div>
                    <button
                      type="submit"
                      className="rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-300 whitespace-nowrap shrink-0"
                    >
                      Desarmar
                    </button>
                  </form>

                  {pinError && (
                    <p className="text-xs font-semibold text-rose-300">{pinError}</p>
                  )}

                  {/* Quick Tactile Keypad */}
                  <div className="grid grid-cols-6 gap-1.5">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'].map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() => handlePinChange(pinInput + digit)}
                        className="rounded-lg border border-amber-500/30 bg-slate-950/80 py-2 font-mono text-sm font-bold text-white transition-colors hover:bg-amber-500/20 active:scale-95"
                      >
                        {digit}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setPinInput((p) => p.slice(0, -1));
                        setPinError(null);
                      }}
                      title="Borrar dígito"
                      aria-label="Borrar último dígito"
                      className="col-span-2 flex items-center justify-center rounded-lg border border-amber-500/30 bg-slate-950/80 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/20 active:scale-95"
                    >
                      <Delete className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {/* Active Emergency Alert Banner */}
          {activeAlarm && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`mb-8 flex flex-col gap-4 rounded-2xl border p-6 sm:flex-row sm:items-center sm:justify-between ${
                activeAlarm === 'fire'
                  ? 'border-red-400/50 bg-red-600 text-white'
                  : activeAlarm === 'assault'
                    ? 'border-amber-300/50 bg-amber-600 text-white'
                    : activeAlarm === 'motion'
                      ? 'border-rose-300/50 bg-rose-700 text-white'
                      : 'border-indigo-300/50 bg-indigo-700 text-white'
              }`}
              role="alert"
              aria-live="assertive"
            >
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-black/20">
                  {activeAlarm === 'fire' ? (
                    <Flame className="h-7 w-7 text-white" aria-hidden="true" />
                  ) : activeAlarm === 'assault' ? (
                    <ShieldAlert className="h-7 w-7 text-white" aria-hidden="true" />
                  ) : activeAlarm === 'motion' ? (
                    <Lock className="h-7 w-7 text-white" aria-hidden="true" />
                  ) : (
                    <Activity className="h-7 w-7 text-white" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <p className="font-mono text-xs font-medium text-white/90">
                    EMERGENCIA ACTIVA · ORIGEN: {alarmOrigin?.toUpperCase()}
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-bold tracking-tight">
                    {activeAlarm === 'fire'
                      ? 'ALARMA DE FUEGO ACTIVADA'
                      : activeAlarm === 'assault'
                        ? 'ALARMA DE ASALTO ACTIVADA'
                        : activeAlarm === 'motion'
                          ? 'ALARMA DE MOVIMIENTO ACTIVADA (ARMADO)'
                          : 'ALARMA SÍSMICA ACTIVADA (VENEZUELA)'}
                  </h2>
                  <p className="mt-1 text-sm text-white/90">
                    {activeAlarm === 'fire'
                      ? 'Sonido activo: Bocina Industrial Temporal-3 (pulsos de incendio).'
                      : activeAlarm === 'assault'
                        ? 'Sonido activo: Sirena de Intrusión Yelp (barrido rápido anti-asalto).'
                        : activeAlarm === 'motion'
                          ? 'Sonido activo: Sirena Táctica de Movimiento (intrusión armada).'
                          : 'Sonido activo: Alerta Sísmica Resonante (tono grave-medio alternante).'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void silenceAlarm()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <BellOff className="h-4 w-4" aria-hidden="true" />
                <span>Silenciar y Desactivar</span>
              </button>
            </motion.div>
          )}

          {/* Low-magnitude (< 1.5) Seismic Calm Advisory */}
          {seismicAdvisory && !activeAlarm && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-8 flex flex-col gap-3 rounded-2xl border border-sky-500/40 bg-sky-950/60 p-5 text-sky-50 sm:flex-row sm:items-center sm:justify-between"
              role="status"
            >
              <div className="flex items-start gap-3.5">
                <Waves className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" aria-hidden="true" />
                <div>
                  <p className="text-xs font-medium text-sky-300">
                    Aviso Sísmico Preventivo · Venezuela (≤ 1.5)
                  </p>
                  <p className="mt-1 text-sm font-semibold text-white">
                    {seismicAdvisory}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSeismicAdvisory(null)}
                className="self-start rounded-lg border border-sky-400/30 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-900/60 sm:self-center"
              >
                Entendido
              </button>
            </motion.div>
          )}

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            {/* Left Column: AI Camera + Firebase Extra Sensors + Venezuela Seismic Monitor */}
            <section className="lg:col-span-7 flex flex-col gap-6">
              {/* Firebase Multi-Device Extra Sensors & Principal Bypass Card */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Wifi className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      <h2 className="font-display text-base font-bold tracking-tight text-white">
                        Sensores Extra en Red (Firebase)
                      </h2>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Conecta otros dispositivos como cámaras remotas con la misma cuenta de Google
                      y centraliza la bocina en el dispositivo principal.
                    </p>
                  </div>

                  {firebaseUser && (
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                        <UserCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                        <span className="max-w-[150px] truncate">{firebaseUser.email}</span>
                      </span>
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={() => void handleSignOut()}
                        title="Cerrar sesión Firebase"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-700 hover:text-white"
                      >
                        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Salir</span>
                      </button>
                    </div>
                  )}
                </div>

                {!firebaseUser ? (
                  <div className="mt-4 flex flex-col items-start justify-between gap-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4 sm:flex-row sm:items-center">
                    <div className="text-xs text-slate-300">
                      <p className="font-semibold text-white">
                        Vincula tus dispositivos en tiempo real
                      </p>
                      <p className="mt-0.5 text-slate-400">
                        Inicia sesión con Google en este dispositivo y en tu teléfono o cámara extra
                        para enlazarlos al instante.
                      </p>
                      {authError && <p className="mt-2 text-red-400">{authError}</p>}
                    </div>
                    <button
                      type="button"
                      disabled={!authReady || authBusy}
                      onClick={() => void handleSignIn()}
                      className="rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {authBusy ? 'Conectando...' : 'Conectar con Google'}
                    </button>
                  </div>
                ) : (
                  <div className="mt-5 space-y-4">
                    {/* Role Switcher: Principal vs Extra Sensor */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="inline-flex flex-wrap rounded-lg bg-slate-950 p-1 border border-slate-800">
                        <button
                          type="button"
                          onClick={() => void handleSwitchRole('principal')}
                          className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            deviceRole === 'principal'
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          Dispositivo Principal (Bocina)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSwitchRole('sensor')}
                          className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                            deviceRole === 'sensor'
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          Añadir este dispositivo como Sensor Extra
                        </button>
                      </div>

                      <span className="font-mono text-[11px] text-slate-500">
                        ID: {deviceId}
                      </span>
                    </div>

                    {deviceRole === 'principal' ? (
                      <div className="space-y-4">
                        {/* Bypass Principal Toggle */}
                        <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="text-sm font-semibold text-white">
                              Bypass cámara principal (Solo vigila sensor extra)
                            </p>
                            <p className="mt-0.5 text-xs text-slate-400">
                              Si lo activas, este dispositivo apaga su cámara para ahorrar recursos: los
                              sensores extra detectan fuego, asalto y movimiento, mientras tú activas
                              Armar y las alarmas manuales desde aquí y aquí suena la bocina.
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => void handleToggleBypassPrincipal()}
                            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                              stationState.bypassPrincipal
                                ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                                : 'border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                            }`}
                          >
                            {stationState.bypassPrincipal ? 'Bypass: ACTIVADO' : 'Bypass: Desactivado'}
                          </button>
                        </div>

                        {/* Connected Extra Sensors List */}
                        <div>
                          <div className="flex items-center justify-between text-xs text-slate-400">
                            <span>Sensores extra conectados ({remoteSensors.length})</span>
                            <span>Escuchando alertas en vivo</span>
                          </div>

                          {remoteSensors.length === 0 ? (
                            <p className="mt-2 rounded-xl border border-dashed border-slate-800 p-4 text-xs text-slate-400">
                              No hay sensores extra conectados aún. Abre Rodri-Alarmas 2 Pro en otro
                              dispositivo (o en otra pestaña) con la misma cuenta y selecciona
                              &ldquo;Añadir este dispositivo como Sensor Extra&rdquo;.
                            </p>
                          ) : (
                            <ul className="mt-2 divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-950/50">
                              {remoteSensors.map((sensor) => (
                                <li
                                  key={sensor.id}
                                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2">
                                      <Radio
                                        className={`h-3.5 w-3.5 shrink-0 ${
                                          sensor.status === 'alert'
                                            ? 'text-red-400'
                                            : sensor.watching
                                              ? 'text-emerald-400'
                                              : 'text-slate-500'
                                        }`}
                                        aria-hidden="true"
                                      />
                                      <span className="font-semibold text-white truncate">
                                        {sensor.name}
                                      </span>
                                      <span className="text-slate-500">·</span>
                                      <span
                                        className={
                                          sensor.status === 'alert'
                                            ? 'text-red-400 font-semibold'
                                            : sensor.watching
                                              ? 'text-emerald-400'
                                              : 'text-slate-400'
                                        }
                                      >
                                        {sensor.status === 'alert'
                                          ? 'ALERTA DETECTADA'
                                          : sensor.watching
                                            ? 'Vigilando'
                                            : 'En pausa'}
                                      </span>
                                    </div>
                                    <p className="mt-0.5 truncate text-[11px] text-slate-400">
                                      {sensor.lastObservation || 'Conectado a la estación'}
                                    </p>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => void handleRemoveRemoteSensor(sensor.id)}
                                    title="Quitar sensor de la lista"
                                    className="rounded-md p-1.5 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    ) : (
                      /* Extra Sensor Device Configuration */
                      <div className="space-y-3 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <label htmlFor="sensor-name-input" className="text-xs font-semibold text-emerald-200">
                            Nombre de este Sensor Extra
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              id="sensor-name-input"
                              type="text"
                              maxLength={40}
                              value={sensorName}
                              onChange={(e) => setSensorName(e.target.value)}
                              onBlur={() => void handleSaveSensorName()}
                              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                            />
                            <button
                              type="button"
                              onClick={() => void handleSaveSensorName()}
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              Guardar
                            </button>
                          </div>
                        </div>

                        <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={muteLocalInSensorMode}
                            onChange={(e) => setMuteLocalInSensorMode(e.target.checked)}
                            className="h-4 w-4 rounded accent-emerald-500"
                          />
                          <span>
                            Silenciar bocina en este sensor (solo detecta y hace sonar el dispositivo
                            principal)
                          </span>
                        </label>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-500/20 pt-2.5 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 text-emerald-200">
                            <span
                              className={`inline-block h-2 w-2 rounded-full ${
                                cameraActive && remoteWatchersCount > 0
                                  ? 'bg-emerald-400'
                                  : cameraActive
                                    ? 'bg-amber-400'
                                    : 'bg-slate-500'
                              }`}
                            />
                            {cameraActive && remoteWatchersCount > 0
                              ? 'Transmitiendo cámara en vivo al Dispositivo Principal'
                              : cameraActive
                                ? 'Cámara lista · Esperando vista desde Principal'
                                : 'Enciende la cámara abajo para transmitir al Principal'}
                          </span>
                          <span className="font-mono text-emerald-300/80">
                            {wsConnected ? 'Enlace vivo OK' : 'Conectando...'}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Principal Live Camera Wall of Connected Extra Sensors */}
              {deviceRole === 'principal' && firebaseUser && (() => {
                const seenIds = new Set<string>();
                const cameraList: Array<{
                  id: string;
                  name: string;
                  connected: boolean;
                  cameraActive: boolean;
                  watching: boolean;
                  status: RemoteSensorItem['status'];
                  lastObservation: string;
                  motionPct: number;
                  facingMode: 'environment' | 'user';
                  hasLiveVideo: boolean;
                }> = [];

                for (const s of remoteSensors) {
                  seenIds.add(s.id);
                  const live = liveSensorPresence[s.id];
                  const connected = Boolean(live);
                  const camOn = Boolean(live?.cameraActive);
                  cameraList.push({
                    id: s.id,
                    name: live?.name || s.name,
                    connected,
                    cameraActive: camOn,
                    watching: live?.watching ?? s.watching,
                    status: s.status,
                    lastObservation: s.lastObservation || 'Conectado a la estación',
                    motionPct: live?.motionPct ?? 0,
                    facingMode: live?.facingMode ?? 'environment',
                    hasLiveVideo: connected && camOn && Boolean(hasFrameMap[s.id]),
                  });
                }

                for (const live of Object.values(liveSensorPresence)) {
                  if (seenIds.has(live.id)) continue;
                  cameraList.push({
                    id: live.id,
                    name: live.name,
                    connected: true,
                    cameraActive: live.cameraActive,
                    watching: live.watching,
                    status: live.watching ? 'online' : 'paused',
                    lastObservation: live.cameraActive
                      ? 'Transmitiendo cámara en vivo'
                      : 'Cámara en espera',
                    motionPct: live.motionPct,
                    facingMode: live.facingMode,
                    hasLiveVideo: live.cameraActive && Boolean(hasFrameMap[live.id]),
                  });
                }

                const focusedCamera = focusedSensorId
                  ? cameraList.find((c) => c.id === focusedSensorId) ?? null
                  : null;

                return (
                  <>
                    <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <Video className="h-4 w-4 text-blue-400" aria-hidden="true" />
                            <h2 className="font-display text-base font-bold tracking-tight text-white">
                              Cámaras de Sensores Conectados (En Vivo)
                            </h2>
                          </div>
                          <p className="mt-1 text-xs text-slate-400">
                            Visualiza en tiempo real lo que graban tus dispositivos añadidos como
                            Sensor Extra y controla su cámara desde aquí.
                          </p>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] ${
                            wsConnected
                              ? 'border-emerald-500/35 bg-emerald-950/50 text-emerald-300'
                              : 'border-slate-700 bg-slate-800 text-slate-400'
                          }`}
                        >
                          <span
                            className={`inline-block h-1.5 w-1.5 rounded-full ${
                              wsConnected ? 'bg-emerald-400' : 'bg-slate-500'
                            }`}
                          />
                          {wsConnected ? 'STREAM EN VIVO LISTO' : 'CONECTANDO STREAM...'}
                        </span>
                      </div>

                      {cameraList.length === 0 ? (
                        <div className="mt-4 rounded-xl border border-dashed border-slate-800 bg-slate-950/50 p-5 text-center text-xs text-slate-400">
                          Cuando conectes otro teléfono o pestaña como{' '}
                          <span className="font-semibold text-slate-200">Sensor Extra</span>, su
                          cámara aparecerá aquí automáticamente como un monitor CCTV en vivo.
                        </div>
                      ) : (
                        <div
                          className={`mt-4 grid gap-4 ${
                            cameraList.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                          }`}
                        >
                          {cameraList.map((cam) => (
                            <div
                              key={cam.id}
                              className={`overflow-hidden rounded-xl border bg-slate-950 ${
                                cam.status === 'alert'
                                  ? 'border-red-500/70'
                                  : cam.hasLiveVideo
                                    ? 'border-slate-700'
                                    : 'border-slate-800'
                              }`}
                            >
                              <div className="relative aspect-video w-full bg-slate-950">
                                <img
                                  ref={(el) => {
                                    feedImgRefs.current[cam.id] = el;
                                    const cached = latestFramesRef.current[cam.id];
                                    if (el && cached && el.src !== cached) {
                                      el.src = cached;
                                    }
                                  }}
                                  alt={`Cámara en vivo de ${cam.name}`}
                                  className={`h-full w-full object-cover ${
                                    cam.hasLiveVideo ? 'block' : 'hidden'
                                  }`}
                                />

                                {!cam.hasLiveVideo && (
                                  <div className="flex h-full w-full flex-col items-center justify-center p-4 text-center">
                                    {cam.connected ? (
                                      <Camera className="h-7 w-7 text-slate-400" aria-hidden="true" />
                                    ) : (
                                      <CameraOff className="h-7 w-7 text-slate-600" aria-hidden="true" />
                                    )}
                                    <p className="mt-2 text-xs font-semibold text-slate-200">
                                      {!cam.connected
                                        ? 'Sensor sin conexión en vivo'
                                        : cam.cameraActive
                                          ? 'Recibiendo señal de video...'
                                          : 'Cámara del sensor en espera'}
                                    </p>
                                    {cam.connected && !cam.cameraActive && (
                                      <button
                                        type="button"
                                        onClick={() => sendRemoteCameraCommand(cam.id, 'start_camera')}
                                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                                      >
                                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span>Encender Cámara Remota</span>
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* CCTV HUD Overlay */}
                                <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/80 to-transparent px-3 py-2 text-[11px] font-mono text-white">
                                  <span className="flex items-center gap-1.5 truncate">
                                    <span
                                      className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                                        cam.status === 'alert'
                                          ? 'bg-red-500'
                                          : cam.hasLiveVideo
                                            ? 'bg-emerald-400'
                                            : cam.connected
                                              ? 'bg-amber-400'
                                              : 'bg-slate-500'
                                      }`}
                                    />
                                    <span className="font-bold truncate">{cam.name}</span>
                                    <span className="text-slate-300">
                                      · {cam.hasLiveVideo ? 'EN VIVO' : cam.connected ? 'ENLACE' : 'OFFLINE'}
                                    </span>
                                  </span>
                                  <span className="shrink-0 tabular-nums text-slate-200">
                                    CAMBIO: {cam.motionPct}%
                                  </span>
                                </div>

                                {cam.hasLiveVideo && (
                                  <button
                                    type="button"
                                    onClick={() => setFocusedSensorId(cam.id)}
                                    title="Ampliar cámara"
                                    aria-label={`Ampliar cámara de ${cam.name}`}
                                    className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg border border-white/20 bg-black/70 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black/90"
                                  >
                                    <Maximize2 className="h-3 w-3" aria-hidden="true" />
                                    <span>Ampliar</span>
                                  </button>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/90 px-3.5 py-2.5 text-[11px]">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-slate-300">{cam.lastObservation}</p>
                                </div>

                                {cam.connected && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => sendRemoteCameraCommand(cam.id, 'flip_camera')}
                                      title="Cambiar lente frontal/trasero en sensor"
                                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                                    >
                                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                                      <span>{cam.facingMode === 'environment' ? 'Trasera' : 'Frontal'}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        sendRemoteCameraCommand(
                                          cam.id,
                                          cam.cameraActive ? 'stop_camera' : 'start_camera'
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                                    >
                                      {cam.cameraActive ? (
                                        <>
                                          <CameraOff className="h-3 w-3" aria-hidden="true" />
                                          <span>Apagar</span>
                                        </>
                                      ) : (
                                        <>
                                          <Camera className="h-3 w-3" aria-hidden="true" />
                                          <span>Encender</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Expanded Sensor Camera Modal */}
                    {focusedCamera && (
                      <div
                        className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Monitor ampliado de ${focusedCamera.name}`}
                      >
                        <div className="w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-950 shadow-2xl">
                          <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                                  focusedCamera.hasLiveVideo ? 'bg-emerald-400' : 'bg-amber-400'
                                }`}
                              />
                              <h3 className="font-display text-sm font-bold text-white truncate">
                                {focusedCamera.name} · Monitor En Vivo
                              </h3>
                            </div>
                            <button
                              type="button"
                              onClick={() => setFocusedSensorId(null)}
                              aria-label="Cerrar monitor ampliado"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Cerrar</span>
                            </button>
                          </div>

                          <div className="relative aspect-video w-full bg-black">
                            <img
                              ref={(el) => {
                                focusedFeedImgRef.current = el;
                                const cached = latestFramesRef.current[focusedCamera.id];
                                if (el && cached && el.src !== cached) {
                                  el.src = cached;
                                }
                              }}
                              alt={`Vista ampliada de ${focusedCamera.name}`}
                              className={`h-full w-full object-contain ${
                                focusedCamera.hasLiveVideo ? 'block' : 'hidden'
                              }`}
                            />
                            {!focusedCamera.hasLiveVideo && (
                              <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
                                <CameraOff className="h-9 w-9 text-slate-500" aria-hidden="true" />
                                <p className="mt-3 text-sm font-semibold text-slate-200">
                                  {focusedCamera.connected
                                    ? 'La cámara del sensor está apagada'
                                    : 'El sensor perdió conexión en vivo'}
                                </p>
                                {focusedCamera.connected && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      sendRemoteCameraCommand(focusedCamera.id, 'start_camera')
                                    }
                                    className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                                  >
                                    <Camera className="h-4 w-4" aria-hidden="true" />
                                    <span>Encender Cámara</span>
                                  </button>
                                )}
                              </div>
                            )}
                            <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent px-4 py-3 text-xs font-mono text-white">
                              <span>
                                {focusedCamera.hasLiveVideo ? 'HD STREAM EN VIVO' : 'EN ESPERA'} ·{' '}
                                {focusedCamera.facingMode === 'environment' ? 'Trasera' : 'Frontal'}
                              </span>
                              <span className="tabular-nums">
                                CAMBIO: {focusedCamera.motionPct}%
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 px-5 py-3.5 text-xs">
                            <p className="text-slate-300 truncate max-w-md">
                              {focusedCamera.lastObservation}
                            </p>
                            {focusedCamera.connected && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    sendRemoteCameraCommand(focusedCamera.id, 'flip_camera')
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700"
                                >
                                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Voltear cámara</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    sendRemoteCameraCommand(
                                      focusedCamera.id,
                                      focusedCamera.cameraActive ? 'stop_camera' : 'start_camera'
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-slate-200 hover:bg-slate-700"
                                >
                                  {focusedCamera.cameraActive ? (
                                    <>
                                      <CameraOff className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Apagar cámara</span>
                                    </>
                                  ) : (
                                    <>
                                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Encender cámara</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}

              {/* AI Camera Card */}
              <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
                  <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
                    <Camera className="h-4 w-4 text-blue-400" aria-hidden="true" />
                    <span>Cámara IA (Ultra-Ahorro de Cuota)</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isBypassed}
                      onClick={() => setUltraSaverMode((v) => !v)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-40 ${
                        ultraSaverMode
                          ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-300'
                          : 'border-slate-700 bg-slate-800 text-slate-300'
                      }`}
                    >
                      {ultraSaverMode ? 'Ahorro Máximo: ON' : 'Ahorro Máximo: OFF'}
                    </button>

                    <button
                      type="button"
                      disabled={isBypassed}
                      onClick={handleFlipCamera}
                      title="Cambiar cámara frontal / trasera"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{facingMode === 'environment' ? 'Trasera' : 'Frontal'}</span>
                    </button>

                    {cameraActive ? (
                      <button
                        type="button"
                        disabled={armState === 'entry_delay'}
                        onClick={() => {
                          setAiSensorsActive(false);
                          armStateRef.current = 'idle';
                          setArmState('idle');
                          setArmCountdown(10);
                          stopCameraStream();
                          if (deviceRole === 'principal' && firebaseUser?.uid && stationReady && stationState.armMode !== 'idle') {
                            void updateDoc(doc(db, 'alarmStations', firebaseUser.uid), {
                              armMode: 'idle',
                              updatedAt: serverTimestamp(),
                            }).catch((error) => {
                              reportFirestoreError(error, OperationType.UPDATE, `alarmStations/${firebaseUser.uid}`);
                            });
                          }
                          if (deviceRole === 'sensor') {
                            void syncRemoteSensorDoc(false, 'paused', 'Cámara apagada');
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <CameraOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Apagar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBypassed}
                        onClick={() => {
                          alarmAudio.unlock();
                          void startCameraStream(facingMode);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-700 whitespace-nowrap disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Encender</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Video Viewport */}
                <div className="relative aspect-video w-full bg-slate-950">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
                  />
                  <canvas ref={canvasRef} className="hidden" />

                  {!cameraActive && (
                    <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900">
                        {isBypassed ? (
                          <Radio className="h-6 w-6 text-amber-400" aria-hidden="true" />
                        ) : (
                          <Camera className="h-6 w-6 text-slate-400" aria-hidden="true" />
                        )}
                      </div>
                      <p className="mt-4 text-sm font-medium text-slate-200">
                        {isBypassed
                          ? 'Modo Bypass Activo en Dispositivo Principal'
                          : cameraError
                            ? cameraError
                            : 'Cámara en espera'}
                      </p>
                      <p className="mt-1 max-w-md text-xs text-slate-400">
                        {isBypassed
                          ? armState === 'counting'
                            ? `Armando protección por movimiento en ${armCountdown}s: la detección se ejecutará en el sensor extra conectado.`
                            : armState === 'entry_delay'
                              ? `Movimiento detectado en Sensor Extra: ingresa la clave en ${entryCountdown}s para desarmar.`
                              : armState === 'armed'
                                ? 'Armado activo desde Principal: el sensor extra está buscando movimiento y sonará esta bocina si detecta intrusión.'
                                : 'La cámara local está omitida. Puedes activar los sensores extra o Armar desde este panel y esta bocina sonará al detectar peligro.'
                          : 'El filtro local analiza movimiento y fuego en tu navegador sin gastar cuota de Gemini. Solo envía una micro-captura si detecta actividad real.'}
                      </p>
                      {isBypassed ? (
                        <button
                          type="button"
                          onClick={() => void handleToggleAiSensors()}
                          className={`mt-5 inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                            stationState.remoteAiWatch
                              ? 'bg-emerald-600 hover:bg-emerald-700'
                              : 'bg-blue-600 hover:bg-blue-700'
                          }`}
                        >
                          <ScanEye className="h-4 w-4" aria-hidden="true" />
                          <span>
                            {stationState.remoteAiWatch
                              ? 'Pausar Sensores Extra (IA)'
                              : 'Activar Sensores Extra (IA)'}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleToggleAiSensors()}
                          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          <ScanEye className="h-4 w-4" aria-hidden="true" />
                          <span>Iniciar Cámara y Sensores IA</span>
                        </button>
                      )}
                    </div>
                  )}

                  {cameraActive && (
                    <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent px-4 py-3 text-xs font-mono text-white">
                      <span className="flex items-center gap-2">
                        {(aiSensorsActive || armState !== 'idle') && (
                          <span
                            className={`inline-block h-2 w-2 rounded-full ${
                              armState === 'entry_delay'
                                ? 'bg-amber-400'
                                : armState === 'armed'
                                  ? 'bg-rose-400'
                                  : armState === 'counting'
                                    ? 'bg-amber-400'
                                    : 'bg-emerald-400'
                            }`}
                          />
                        )}
                        {armState === 'counting'
                          ? `ARMANDO PROTECCIÓN EN ${armCountdown}s`
                          : armState === 'entry_delay'
                            ? `MOVIMIENTO · INGRESA CLAVE (${entryCountdown}s)`
                            : armState === 'armed'
                              ? `ARMADO · VIGILANDO MOVIMIENTO (>${motionThresholdPct}%)`
                              : aiSensorsActive
                                ? deviceRole === 'sensor'
                                  ? `SENSOR REMOTO (${sensorName})`
                                  : 'PRE-FILTRO LOCAL ACTIVO'
                                : 'SOLO VIDEO'}
                      </span>
                      <span className="tabular-nums">
                        {isAnalyzing ? 'VERIFICANDO IA...' : `CAMBIO: ${lastMotionPct}%`}
                      </span>
                    </div>
                  )}
                </div>

                {/* Quota-Saver Stats & Manual Scan */}
                <div className="flex flex-col gap-4 border-t border-slate-800 p-5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono tabular-nums text-emerald-400">
                        {savedCallsCount} ahorradas
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-300">
                        {aiCallsCount} consultas Gemini
                      </span>
                      {lastConfidence !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-slate-300">
                            {lastConfidence}% conf.
                          </span>
                        </>
                      )}
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-100">
                      {apiError ? (
                        <span className="text-red-400">{apiError}</span>
                      ) : (
                        lastObservation
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={!cameraActive || isAnalyzing || isBypassed}
                    onClick={() => {
                      alarmAudio.unlock();
                      void analyzeCurrentFrame('análisis manual');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    <ScanEye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isAnalyzing ? 'Analizando...' : 'Analizar ahora'}</span>
                  </button>
                </div>
              </div>

              {/* Venezuela Seismic Monitor Card */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Activity className="h-4 w-4 text-indigo-400" aria-hidden="true" />
                      <h2 className="font-display text-base font-bold tracking-tight text-white">
                        Detector de Sismos · Venezuela
                      </h2>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Magnitud &gt; 1.5 activa la alarma sísmica · Magnitud &lt; 1.5 muestra aviso
                      de calma.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSeismicMonitorActive((v) => !v)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        seismicMonitorActive
                          ? 'border-indigo-400/40 bg-indigo-950/70 text-indigo-200'
                          : 'border-slate-700 bg-slate-800 text-slate-300'
                      }`}
                    >
                      {seismicMonitorActive ? 'Monitor Activo' : 'Pausado'}
                    </button>

                    <button
                      type="button"
                      disabled={quakesLoading}
                      onClick={() => {
                        alarmAudio.unlock();
                        void fetchVenezuelaQuakes(true);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${quakesLoading ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Actualizar</span>
                    </button>
                  </div>
                </div>

                {quakesError && (
                  <p className="mt-4 rounded-xl border border-red-500/30 bg-red-950/40 px-4 py-2.5 text-xs text-red-300">
                    {quakesError}
                  </p>
                )}

                {quakes.length === 0 && !quakesLoading && !quakesError ? (
                  <p className="mt-4 text-xs text-slate-400">
                    No se encontraron sismos recientes en los catálogos USGS/EMSC para Venezuela.
                  </p>
                ) : (
                  <ul className="mt-4 divide-y divide-slate-800/80">
                    {quakes.slice(0, 5).map((q) => {
                      const isHigh = q.magnitude > 1.5;
                      return (
                        <li
                          key={q.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-mono font-bold tabular-nums ${
                                  isHigh ? 'text-indigo-300' : 'text-sky-300'
                                }`}
                              >
                                M {q.magnitude.toFixed(1)}
                              </span>
                              <span aria-hidden="true" className="text-slate-600">
                                ·
                              </span>
                              <span className="truncate font-medium text-slate-100">
                                {q.place}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
                              {formatQuakeTime(q.timeMs)} · Prof. {q.depthKm} km · {q.source}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              evaluateQuakeThreshold(q.magnitude, q.place, true)
                            }
                            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
                          >
                            {isHigh ? 'Probar Alarma' : 'Ver Aviso'}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4 text-xs text-slate-400">
                  <span>Evaluar regla de umbral menor a 1.5:</span>
                  <button
                    type="button"
                    onClick={() =>
                      evaluateQuakeThreshold(1.2, 'Prueba umbral Venezuela', false)
                    }
                    className="rounded-lg border border-sky-500/30 bg-sky-950/50 px-3 py-1.5 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-900/60"
                  >
                    Simular aviso M 1.2 (&lt; 1.5)
                  </button>
                </div>
              </div>
            </section>

            {/* Right Column: Instant 1-Button Triggers, Audio & Event Log */}
            <aside className="lg:col-span-5 flex flex-col gap-6">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
                <h2 className="font-display text-lg font-bold tracking-tight text-white">
                  Activación Instantánea (1 Botón)
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Dispara cualquier alarma de inmediato con su sirena exclusiva sin esperar
                  verificación de la cámara IA ni del monitor sísmico.
                </p>

                <div className="mt-5 flex flex-col gap-3.5">
                  <button
                    type="button"
                    onClick={() =>
                      triggerAlarm(
                        'fire',
                        deviceRole === 'sensor' ? 'Sensor Extra' : 'Botón Directo',
                        'Activación manual instantánea de incendio',
                        {
                          skipSound: deviceRole === 'sensor' && muteLocalInSensorMode,
                          customSourceLabel:
                            deviceRole === 'sensor' ? sensorName : 'Botón Directo',
                        }
                      )
                    }
                    className={`flex items-center justify-between gap-4 rounded-xl border px-5 py-4 text-left transition-all duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 ${
                      activeAlarm === 'fire'
                        ? 'border-red-400 bg-red-600 text-white'
                        : 'border-red-500/40 bg-red-950/50 text-red-50 hover:border-red-400 hover:bg-red-900/60'
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-500/20 text-red-300">
                        <Flame className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <span className="block text-sm font-bold">
                          Activar Alarma de Fuego
                        </span>
                        <span className="mt-0.5 block text-xs text-red-200/80">
                          Sonido: Bocina Temporal-3 (pulsos de incendio)
                        </span>
                      </div>
                    </div>
                    <Siren className="h-5 w-5 shrink-0 text-red-300" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      triggerAlarm(
                        'assault',
                        deviceRole === 'sensor' ? 'Sensor Extra' : 'Botón Directo',
                        'Activación manual instantánea de asalto',
                        {
                          skipSound: deviceRole === 'sensor' && muteLocalInSensorMode,
                          customSourceLabel:
                            deviceRole === 'sensor' ? sensorName : 'Botón Directo',
                        }
                      )
                    }
                    className={`flex items-center justify-between gap-4 rounded-xl border px-5 py-4 text-left transition-all duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                      activeAlarm === 'assault'
                        ? 'border-amber-300 bg-amber-600 text-white'
                        : 'border-amber-500/40 bg-amber-950/40 text-amber-50 hover:border-amber-400 hover:bg-amber-900/50'
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300">
                        <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <span className="block text-sm font-bold">
                          Activar Alarma de Asalto
                        </span>
                        <span className="mt-0.5 block text-xs text-amber-200/80">
                          Sonido: Sirena Yelp continua (anti-intrusión)
                        </span>
                      </div>
                    </div>
                    <Siren className="h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      triggerAlarm(
                        'earthquake',
                        deviceRole === 'sensor' ? 'Sensor Extra' : 'Botón Directo',
                        'Activación manual instantánea de sismo',
                        {
                          skipSound: deviceRole === 'sensor' && muteLocalInSensorMode,
                          customSourceLabel:
                            deviceRole === 'sensor' ? sensorName : 'Botón Directo',
                        }
                      )
                    }
                    className={`flex items-center justify-between gap-4 rounded-xl border px-5 py-4 text-left transition-all duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                      activeAlarm === 'earthquake'
                        ? 'border-indigo-300 bg-indigo-700 text-white'
                        : 'border-indigo-500/40 bg-indigo-950/50 text-indigo-50 hover:border-indigo-400 hover:bg-indigo-900/60'
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-300">
                        <Activity className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div>
                        <span className="block text-sm font-bold">
                          Activar Alarma de Sismo
                        </span>
                        <span className="mt-0.5 block text-xs text-indigo-200/80">
                          Sonido: Alerta sísmica resonante alternante
                        </span>
                      </div>
                    </div>
                    <Siren className="h-5 w-5 shrink-0 text-indigo-300" aria-hidden="true" />
                  </button>

                  {/* Armar (10s exit delay + motion protection + 7s PIN 9628 entry delay) */}
                  <div
                    className={`rounded-xl border p-4 transition-all ${
                      activeAlarm === 'motion'
                        ? 'border-rose-400 bg-rose-950/70'
                        : armState === 'entry_delay'
                          ? 'border-amber-400 bg-amber-950/60'
                          : armState === 'armed'
                            ? 'border-emerald-500/60 bg-emerald-950/40'
                            : armState === 'counting'
                              ? 'border-amber-400/60 bg-amber-950/40'
                              : 'border-rose-500/35 bg-rose-950/30'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleToggleArm()}
                      className="flex w-full items-center justify-between gap-4 rounded-lg px-2 py-1 text-left transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                    >
                      <div className="flex items-center gap-3.5">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                            armState === 'entry_delay'
                              ? 'bg-amber-500/20 text-amber-300'
                              : armState === 'armed'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : armState === 'counting'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {armState === 'entry_delay' ? (
                            <KeyRound className="h-5 w-5" aria-hidden="true" />
                          ) : armState === 'counting' ? (
                            <Timer className="h-5 w-5" aria-hidden="true" />
                          ) : armState === 'armed' ? (
                            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                          ) : (
                            <Lock className="h-5 w-5" aria-hidden="true" />
                          )}
                        </div>
                        <div>
                          <span className="block text-sm font-bold text-white">
                            {armState === 'counting'
                              ? `Armando en ${armCountdown}s (Cancelar)`
                              : armState === 'entry_delay'
                                ? `Movimiento · Clave en ${entryCountdown}s`
                                : armState === 'armed'
                                  ? 'Armado · Desarmar'
                                  : 'Armar'}
                          </span>
                          <span className="mt-0.5 block text-xs text-slate-300">
                            {armState === 'counting'
                              ? isBypassed
                                ? 'Espera 10s · Se armará en tu sensor extra...'
                                : 'Espera 10s mientras sales de la zona...'
                              : armState === 'entry_delay'
                                ? 'Coloca la clave de 4 dígitos arriba antes de 7s'
                                : armState === 'armed'
                                  ? isBypassed
                                    ? 'Sensor extra buscando movimiento · 7s para clave al entrar'
                                    : 'Cámara buscando movimiento · 7s para clave al entrar'
                                  : isBypassed
                                    ? 'Activa el armado desde aquí (vigila el sensor extra)'
                                    : 'Protección con movimiento (espera 10s · 7s para clave)'}
                          </span>
                        </div>
                      </div>

                      <span
                        className={`shrink-0 rounded-md px-2.5 py-1 font-mono text-xs font-bold tabular-nums ${
                          armState === 'entry_delay'
                            ? 'bg-amber-400 text-slate-950'
                            : armState === 'counting'
                              ? 'bg-amber-500 text-slate-950'
                              : armState === 'armed'
                                ? 'bg-emerald-500 text-slate-950'
                                : 'bg-rose-500/20 text-rose-200'
                        }`}
                      >
                        {armState === 'counting'
                          ? `${armCountdown}s`
                          : armState === 'entry_delay'
                            ? `${entryCountdown}s`
                            : armState === 'armed'
                              ? 'ACTIVO'
                              : '10s'}
                      </span>
                    </button>

                    <div className="mt-3.5 border-t border-slate-800/80 pt-3">
                      <div className="flex items-center justify-between text-[11px] text-slate-300">
                        <span className="font-medium">Sensibilidad de movimiento</span>
                        <span className="font-mono tabular-nums text-rose-200">
                          {motionSensitivity}% (dispara &gt;{motionThresholdPct}% · actual {lastMotionPct}%)
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={95}
                        step={5}
                        value={motionSensitivity}
                        onChange={(e) => setMotionSensitivity(Number(e.target.value))}
                        aria-label="Sensibilidad de movimiento para Armar"
                        className="mt-2 h-1.5 w-full cursor-pointer accent-rose-500"
                      />
                    </div>
                  </div>

                  {activeAlarm && (
                    <button
                      type="button"
                      onClick={() => void silenceAlarm()}
                      className="mt-1 flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <BellOff className="h-4 w-4" aria-hidden="true" />
                      <span>Silenciar Alarma Activa</span>
                    </button>
                  )}
                </div>

                {/* Volume Control */}
                <div className="mt-6 border-t border-slate-800 pt-5">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span className="flex items-center gap-2 font-medium">
                      <Volume2 className="h-4 w-4 text-slate-400" aria-hidden="true" />
                      <span>Volumen de Sirena</span>
                    </span>
                    <span className="font-mono tabular-nums">{volume}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={volume}
                    onChange={(e) => handleVolumeChange(Number(e.target.value))}
                    aria-label="Volumen de sirena"
                    className="mt-2.5 h-2 w-full cursor-pointer accent-blue-500"
                  />
                </div>
              </div>

              {/* Event Log */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold tracking-tight text-white">
                    Registro de Eventos
                  </h2>
                  {events.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setEvents([])}
                      className="text-xs font-medium text-slate-400 hover:text-white"
                    >
                      Limpiar
                    </button>
                  )}
                </div>

                {events.length === 0 ? (
                  <p className="mt-4 text-xs leading-relaxed text-slate-400">
                    Sin eventos registrados todavía. Activa los sensores IA, conecta sensores extra
                    o pulsa un botón de emergencia.
                  </p>
                ) : (
                  <ul className="mt-4 divide-y divide-slate-800/80 max-h-64 overflow-y-auto pr-1">
                    {events.map((ev) => (
                      <li key={ev.id} className="py-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2 text-slate-400">
                          <span
                            className={`font-semibold ${
                              ev.kind === 'fire'
                                ? 'text-red-400'
                                : ev.kind === 'assault'
                                  ? 'text-amber-400'
                                  : ev.kind === 'motion'
                                    ? 'text-rose-300'
                                    : ev.kind === 'earthquake'
                                      ? 'text-indigo-400'
                                      : ev.kind === 'error'
                                        ? 'text-rose-400'
                                        : 'text-slate-300'
                            }`}
                          >
                            {ev.source}
                          </span>
                          <span className="font-mono tabular-nums">{ev.timestamp}</span>
                        </div>
                        <p className="mt-0.5 text-slate-200">{ev.message}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </aside>
          </div>
        </main>
      </div>
    </MotionConfig>
  );
}
