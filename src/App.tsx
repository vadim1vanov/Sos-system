import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  onIdTokenChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  Mic,
  MicOff,
  Navigation,
  PhoneIncoming,
  Settings,
  ShieldAlert,
  Users,
  Lock,
} from 'lucide-react';
import { AudioHistory } from './components/AudioHistory';
import { AuthScreen } from './components/AuthScreen';
import { CallsView } from './components/CallsView';
import { ClaimLoginModal } from './components/ClaimLoginModal';
import { ContactsView } from './components/ContactsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IncomingCallOverlay } from './components/IncomingCallOverlay';
import { LiveMap } from './components/LiveMap';
import { PinModal } from './components/PinModal';
import { SettingsView } from './components/SettingsView';
import { SosButton } from './components/SosButton';
import { ContinuousAudioRecorder, type RecordedAudioChunk } from './lib/audioRecorder';
import {
  attachNativeBackButton,
  clearIncomingAlarmNotification,
  requestNativePermissions,
  stopNativeAlarm,
  stopNativeSosMonitor,
  syncNativeSosMonitor,
  watchGeoPosition,
} from './lib/nativeBridge';
import {
  auth,
  authPersistenceReady,
  googleProvider,
  isQuotaError,
  testConnection,
} from './lib/firebase';
import {
  acknowledgeDispatch,
  claimUserLogin,
  deriveAcceptedContacts,
  distanceMeters,
  formatCoords,
  formatElapsed,
  loadOrCreateSettings,
  loadUserProfile,
  pushAlertLocation,
  registerWithLoginPassword,
  removeContactRelationship,
  resolveAlertSession,
  signInWithLoginPassword,
  startAlertSession,
  subscribeActiveAlert,
  subscribeAlertTrail,
  subscribeAudioChunks,
  subscribeContactRequests,
  subscribeIncomingDispatches,
  subscribeOwnerDispatches,
  toggleContactAlarm,
  triggerDuressFlag,
  updateUserSettings,
  uploadAudioChunk,
  verifyPinInput,
} from './services/sosService';
import type {
  AlertDispatch,
  AlertSession,
  AppTab,
  AudioChunk,
  ContactRequest,
  GeoFix,
  TrailPoint,
  UserProfile,
  UserSettings,
} from './types';

const FALLBACK_CENTER: GeoFix = {
  lat: 55.7558,
  lng: 37.6173,
  accuracy: 35,
  timestamp: Date.now(),
};

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [toast, setToast] = useState('');

  const [tab, setTab] = useState<AppTab>('sos');
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [contactRequests, setContactRequests] = useState<ContactRequest[]>([]);
  const [activeAlert, setActiveAlert] = useState<AlertSession | null>(null);
  const [alertTrail, setAlertTrail] = useState<TrailPoint[]>([]);
  const [ownerAudioChunks, setOwnerAudioChunks] = useState<AudioChunk[]>([]);
  const [ownerDispatches, setOwnerDispatches] = useState<AlertDispatch[]>([]);
  const [incomingDispatches, setIncomingDispatches] = useState<AlertDispatch[]>([]);
  const [selectedCallId, setSelectedCallId] = useState<string | null>(null);

  // Local GPS & optional simulation
  const [currentFix, setCurrentFix] = useState<GeoFix | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'watching' | 'denied'>('idle');
  const [simulateRoute, setSimulateRoute] = useState(false);
  const [showSenderMap, setShowSenderMap] = useState(false);

  // Continuous 1-minute audio recorder state
  const recorderRef = useRef<ContinuousAudioRecorder | null>(null);
  const activeAlertIdRef = useRef<string | null>(null);
  const [audioStatus, setAudioStatus] = useState<'idle' | 'recording' | 'denied'>('idle');
  const [chunkElapsedSec, setChunkElapsedSec] = useState(0);

  // PIN & duress mask
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinError, setPinError] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [duressMasked, setDuressMasked] = useState(false);
  const logoTapsRef = useRef<number[]>([]);

  // Preview call overlay
  const [previewCallOpen, setPreviewCallOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Throttle refs
  const lastPushMsRef = useRef(0);
  const lastTrailFixRef = useRef<GeoFix | null>(null);
  const simStepRef = useRef(0);
  const dispatchIdsRef = useRef<string[]>([]);

  const showToast = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => {
      setToast((prev) => (prev === text ? '' : prev));
    }, 3600);
  }, []);

  useEffect(() => {
    activeAlertIdRef.current = activeAlert?.id ?? null;
  }, [activeAlert?.id]);

  // Persistent auth initialization
  useEffect(() => {
    let unsub = () => {};
    testConnection();
    authPersistenceReady.finally(() => {
      unsub = onAuthStateChanged(auth, (nextUser) => {
        setUser(nextUser);
        setAuthReady(true);
      });
    });
    return () => unsub();
  }, []);

  // Keep native Android background SOS monitor synced with Firebase Auth token rotation
  useEffect(() => {
    if (!authReady) return;
    const soundEnabled = settings?.alarmSoundEnabled ?? true;
    const unsubToken = onIdTokenChanged(auth, (nextUser) => {
      if (nextUser) {
        void syncNativeSosMonitor(nextUser, soundEnabled);
      } else {
        void stopNativeSosMonitor();
      }
    });
    return () => unsubToken();
  }, [authReady, settings?.alarmSoundEnabled]);

  // 1s UI timer for elapsed duration & audio chunk countdown
  useEffect(() => {
    const t = window.setInterval(() => {
      setNowMs(Date.now());
      if (recorderRef.current) {
        setChunkElapsedSec(recorderRef.current.getCurrentElapsedSec());
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, []);

  // Load user profile, settings, contact requests, alerts, and incoming dispatches
  useEffect(() => {
    if (!authReady || !user) {
      setProfile(null);
      setProfileLoaded(false);
      setSettings(null);
      setContactRequests([]);
      setActiveAlert(null);
      setOwnerDispatches([]);
      setIncomingDispatches([]);
      setAlertTrail([]);
      setOwnerAudioChunks([]);
      return;
    }

    const uid = user.uid;
    let alive = true;
    setProfileLoaded(false);

    loadUserProfile(uid)
      .then((p) => {
        if (alive) {
          setProfile(p);
          setProfileLoaded(true);
        }
      })
      .catch(() => {
        if (alive) setProfileLoaded(true);
      });

    loadOrCreateSettings(uid)
      .then((s) => {
        if (alive) setSettings(s);
      })
      .catch((err) => {
        if (isQuotaError(err)) showToast('Превышен лимит запросов Firestore.');
      });

    const unsubReqs = subscribeContactRequests(uid, setContactRequests);
    const unsubAlert = subscribeActiveAlert(uid, setActiveAlert);
    const unsubIncoming = subscribeIncomingDispatches(uid, setIncomingDispatches);

    return () => {
      alive = false;
      unsubReqs();
      unsubAlert();
      unsubIncoming();
    };
  }, [authReady, user, showToast]);

  // Owner trail, audio chunks, and dispatch statuses while alert is active
  useEffect(() => {
    if (!user || !activeAlert) {
      setAlertTrail([]);
      setOwnerAudioChunks([]);
      setOwnerDispatches([]);
      dispatchIdsRef.current = [];
      setDuressMasked(false);
      if (recorderRef.current) {
        recorderRef.current.stop();
        recorderRef.current = null;
        setAudioStatus('idle');
        setChunkElapsedSec(0);
      }
      return;
    }

    const unsubTrail = subscribeAlertTrail(activeAlert.id, activeAlert.ownerId, setAlertTrail);
    const unsubAudio = subscribeAudioChunks(activeAlert.id, activeAlert.ownerId, setOwnerAudioChunks);
    const unsubDispatches = subscribeOwnerDispatches(user.uid, activeAlert.id, (items) => {
      setOwnerDispatches(items);
      dispatchIdsRef.current = items.filter((d) => d.status !== 'ended').map((d) => d.id);
    });

    return () => {
      unsubTrail();
      unsubAudio();
      unsubDispatches();
    };
  }, [user, activeAlert?.id]);

  // Start gapless 1-minute audio recorder helper
  const beginAudioRecording = useCallback(
    async (uid: string, alertId: string, ownerLabel: string) => {
      if (recorderRef.current) return;
      const recorder = new ContinuousAudioRecorder(
        async (chunk: RecordedAudioChunk) => {
          const targetAlertId = activeAlertIdRef.current || alertId;
          try {
            await uploadAudioChunk({
              uid,
              alertId: targetAlertId,
              chunkIndex: chunk.chunkIndex,
              mimeType: chunk.mimeType,
              durationSec: chunk.durationSec,
              audioData: chunk.audioData,
            });
            showToast(`Аудио #${chunk.chunkIndex} отправлено контактам`);
          } catch (err) {
            if (isQuotaError(err)) {
              showToast('Превышен лимит записи Firestore.');
            }
          }
        },
        (state) => {
          if (state === 'recording') setAudioStatus('recording');
          else if (state === 'denied') setAudioStatus('denied');
          else setAudioStatus('idle');
        }
      );
      recorderRef.current = recorder;
      const ok = await recorder.start(ownerLabel);
      if (!ok) {
        recorderRef.current = null;
        showToast('Нет доступа к микрофону. GPS продолжает работать.');
      }
    },
    [showToast]
  );

  // Request native Android permissions (location & notifications) once signed in
  useEffect(() => {
    if (!user) return;
    void requestNativePermissions();
  }, [user]);

  // Handle Android hardware back button cleanly
  useEffect(() => {
    return attachNativeBackButton(() => {
      if (pinModalOpen) {
        setPinModalOpen(false);
        return true;
      }
      if (tab !== 'sos') {
        setTab('sos');
        return true;
      }
      return false;
    });
  }, [pinModalOpen, tab]);

  // Resume GPS watcher (native Capacitor Geolocation on Android, browser API on web)
  useEffect(() => {
    if (!user || simulateRoute) return;
    setGpsStatus('watching');
    return watchGeoPosition(
      (fix) => {
        setGpsStatus('watching');
        setCurrentFix(fix);
      },
      () => setGpsStatus('denied')
    );
  }, [user, simulateRoute]);

  // Explicit desktop test route simulation
  useEffect(() => {
    if (!simulateRoute) return;
    const baseLat = currentFix?.lat ?? FALLBACK_CENTER.lat;
    const baseLng = currentFix?.lng ?? FALLBACK_CENTER.lng;

    const timer = window.setInterval(() => {
      simStepRef.current += 1;
      const angle = simStepRef.current * 0.25;
      const radius = 0.00045 * Math.min(simStepRef.current, 18);
      setCurrentFix({
        lat: baseLat + Math.sin(angle) * radius * 0.6 + simStepRef.current * 0.00004,
        lng: baseLng + Math.cos(angle) * radius * 0.9,
        accuracy: 8 + (simStepRef.current % 6),
        heading: Math.round(((angle * 180) / Math.PI + 360) % 360),
        speed: 1.4,
        timestamp: Date.now(),
      });
    }, 3000);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulateRoute]);

  // Stream live GPS fix to Firestore during active SOS
  useEffect(() => {
    if (!user || !activeAlert || !currentFix) return;
    const intervalMs = (settings?.updateIntervalSec ?? 3) * 1000;
    const now = Date.now();
    if (now - lastPushMsRef.current < intervalMs) return;

    const prevTrail = lastTrailFixRef.current;
    const movedEnough = !prevTrail || distanceMeters(prevTrail, currentFix) >= 5;
    lastPushMsRef.current = now;
    if (movedEnough) lastTrailFixRef.current = currentFix;

    pushAlertLocation({
      uid: user.uid,
      alertId: activeAlert.id,
      fix: currentFix,
      dispatchIds: dispatchIdsRef.current,
      addTrailPoint: movedEnough,
    }).catch(() => {});
  }, [user, activeAlert, currentFix, settings?.updateIntervalSec]);

  const acceptedContacts = useMemo(
    () => (user ? deriveAcceptedContacts(user.uid, contactRequests) : []),
    [user, contactRequests]
  );

  const pendingIncomingCount = useMemo(
    () => (user ? contactRequests.filter((r) => r.status === 'pending' && r.toUid === user.uid).length : 0),
    [user, contactRequests]
  );

  const activeIncomingCount = useMemo(
    () => incomingDispatches.filter((d) => d.status !== 'ended').length,
    [incomingDispatches]
  );

  const ringingDispatch = useMemo(
    () => incomingDispatches.find((d) => d.status === 'ringing') || null,
    [incomingDispatches]
  );

  // Stop native alarm loop once a previously ringing dispatch ends (never prematurely on initial mount)
  const hadRingingRef = useRef(false);
  useEffect(() => {
    if (ringingDispatch) {
      hadRingingRef.current = true;
    } else if (hadRingingRef.current) {
      hadRingingRef.current = false;
      void stopNativeAlarm();
      void clearIncomingAlarmNotification();
    }
  }, [ringingDispatch?.id]);

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch {
      showToast('Не удалось войти через Google.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLoginPassword = async (
    mode: 'login' | 'register',
    login: string,
    password: string,
    displayName: string
  ) => {
    if (mode === 'register') {
      const created = await registerWithLoginPassword(login, password, displayName);
      setProfile(created);
      setProfileLoaded(true);
    } else {
      await signInWithLoginPassword(login, password);
    }
  };

  const handleClaimLogin = async (login: string, displayName: string) => {
    if (!user) return;
    const saved = await claimUserLogin(user.uid, login, displayName);
    setProfile(saved);
    showToast(`Логин @${saved.login} сохранён`);
  };

  const handleSignOut = async () => {
    recorderRef.current?.stop();
    recorderRef.current = null;
    await stopNativeSosMonitor();
    await signOut(auth);
    setTab('sos');
    setDuressMasked(false);
  };

  const handleStartSos = async () => {
    if (!user || !profile || activeAlert) return;
    const initialFix = currentFix ?? FALLBACK_CENTER;
    try {
      const result = await startAlertSession({
        me: profile,
        initialFix,
        isSimulated: simulateRoute || !currentFix,
        contacts: acceptedContacts,
      });
      dispatchIdsRef.current = result.dispatchIds;
      activeAlertIdRef.current = result.alertId;
      lastPushMsRef.current = Date.now();
      lastTrailFixRef.current = initialFix;
      setDuressMasked(false);

      // Start continuous 1-minute chunked audio recording right away
      void beginAudioRecording(user.uid, result.alertId, profile.displayName);

      showToast(
        result.dispatchIds.length > 0
          ? `Тревога запущена! Контактов: ${result.dispatchIds.length} · Запись аудио включена`
          : 'Тревога и запись аудио запущены. Примите контакты для звонка.'
      );
    } catch (err) {
      showToast(
        isQuotaError(err) ? 'Превышен лимит Firestore.' : 'Не удалось запустить тревогу.'
      );
    }
  };

  const handlePinSubmit = async (pin: string) => {
    if (!user || !settings || !activeAlert) return;
    setPinBusy(true);
    setPinError('');
    try {
      const verdict = await verifyPinInput(settings, pin);
      if (verdict === 'invalid') {
        setPinError('Неверный PIN-код.');
        return;
      }
      if (verdict === 'duress') {
        await triggerDuressFlag(user.uid, activeAlert.id, dispatchIdsRef.current);
        setPinModalOpen(false);
        setDuressMasked(true);
        return;
      }
      // Stop recorder cleanly so final audio chunk uploads before resolving
      if (recorderRef.current) {
        recorderRef.current.stop();
        recorderRef.current = null;
        setAudioStatus('idle');
        setChunkElapsedSec(0);
      }
      await resolveAlertSession(user.uid, activeAlert.id, dispatchIdsRef.current);
      setPinModalOpen(false);
      setDuressMasked(false);
      showToast('Тревога остановлена.');
    } catch {
      setPinError('Ошибка проверки PIN-кода.');
    } finally {
      setPinBusy(false);
    }
  };

  const handleAcknowledgeIncoming = async (dispatch: AlertDispatch) => {
    hadRingingRef.current = false;
    void stopNativeAlarm();
    void clearIncomingAlarmNotification();
    try {
      await acknowledgeDispatch(dispatch.id);
      setSelectedCallId(dispatch.id);
      setTab('calls');
      showToast(`Вызов принят: ${dispatch.ownerName}`);
    } catch {
      showToast('Не удалось принять вызов.');
    }
  };

  const handleLogoTap = () => {
    if (!duressMasked) return;
    const now = Date.now();
    const recent = [...logoTapsRef.current.filter((t) => now - t < 1500), now];
    logoTapsRef.current = recent;
    if (recent.length >= 3) {
      logoTapsRef.current = [];
      setDuressMasked(false);
      setPinError('');
      setPinModalOpen(true);
    }
  };

  const effectiveIsActiveUI = Boolean(activeAlert) && !duressMasked;
  const alarmReadyContacts = acceptedContacts.filter((c) => c.alarmEnabled);

  const navItems: Array<{
    id: AppTab;
    label: string;
    icon: typeof ShieldAlert;
    badge: number;
  }> = [
    { id: 'sos', label: 'SOS', icon: ShieldAlert, badge: effectiveIsActiveUI ? 1 : 0 },
    { id: 'calls', label: 'Вызовы', icon: PhoneIncoming, badge: activeIncomingCount },
    { id: 'contacts', label: 'Контакты', icon: Users, badge: pendingIncomingCount },
    { id: 'settings', label: 'Настройки', icon: Settings, badge: 0 },
  ];

  if (!authReady) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <div className="text-sm font-semibold text-muted">Загрузка Маяк SOS...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col">
      {/* Minimal clean top bar */}
      <header className="sticky top-0 z-40 pt-safe bg-surface/95 backdrop-blur-md border-b border-line">
        <div className="max-w-7xl mx-auto h-14 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={handleLogoTap}
            className="text-lg font-extrabold tracking-tight text-ink whitespace-nowrap shrink-0 cursor-pointer"
          >
            Маяк
          </button>

          {user && profile && (
            <button
              type="button"
              onClick={() => setTab('settings')}
              className="text-sm font-mono font-semibold text-muted hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              @{profile.login}
            </button>
          )}
        </div>
      </header>

      {/* Main content area with generous bottom padding for Telegram-style bottom navigation */}
      <main
        className={`flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 ${
          user ? 'pb-28' : 'pb-12'
        }`}
      >
        {!user ? (
          <AuthScreen
            busy={authBusy}
            onGoogleSignIn={handleGoogleSignIn}
            onLoginPasswordSubmit={handleLoginPassword}
            onOpenPreviewCall={() => setPreviewCallOpen(true)}
          />
        ) : !profileLoaded ? (
          <div className="py-20 text-center text-sm font-semibold text-muted">
            Загрузка профиля...
          </div>
        ) : !profile ? (
          <ClaimLoginModal
            defaultName={user.displayName || user.email?.split('@')[0] || ''}
            onClaim={handleClaimLogin}
          />
        ) : (
          <>
            {tab === 'sos' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Focal SOS button */}
                <section className="lg:col-span-6 bg-surface border border-line rounded-3xl p-8 sm:p-10 flex flex-col items-center justify-center min-h-[440px]">
                  <div className="text-center mb-7">
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink">
                      {effectiveIsActiveUI ? 'Тревога активна' : 'Экстренная кнопка'}
                    </h1>
                    <p className="text-sm text-muted mt-1.5 tabular-nums">
                      {effectiveIsActiveUI && activeAlert
                        ? `${formatElapsed(activeAlert.startedAt?.toMillis() ?? nowMs, nowMs)} · Уведомлено: ${activeAlert.notifiedCount}`
                        : `Контактов для звонка: ${alarmReadyContacts.length}`}
                    </p>
                  </div>

                  <SosButton
                    holdSeconds={settings?.holdSeconds ?? 0}
                    isActive={effectiveIsActiveUI}
                    onActivate={handleStartSos}
                    onRequestStop={() => {
                      setPinError('');
                      setPinModalOpen(true);
                    }}
                  />

                  {effectiveIsActiveUI && (
                    <div className="flex flex-wrap items-center justify-center gap-2.5 mt-7">
                      <button
                        type="button"
                        onClick={() => setPinModalOpen(true)}
                        className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-ink text-white text-sm font-semibold hover:bg-ink/90 transition-colors cursor-pointer"
                      >
                        <Lock className="w-4 h-4" />
                        Ввести PIN
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSenderMap((prev) => !prev)}
                        className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-canvas text-ink text-sm font-semibold hover:bg-line/70 transition-colors cursor-pointer"
                      >
                        <Navigation className="w-4 h-4" />
                        {showSenderMap ? 'Скрыть карту' : 'Моя карта'}
                      </button>
                      {audioStatus !== 'recording' && activeAlert && (
                        <button
                          type="button"
                          onClick={() =>
                            beginAudioRecording(user.uid, activeAlert.id, profile.displayName)
                          }
                          className="inline-flex items-center gap-2 h-11 px-4 rounded-xl bg-red-50 text-signal text-sm font-semibold hover:bg-red-100 transition-colors cursor-pointer"
                        >
                          <Mic className="w-4 h-4" />
                          Включить микрофон
                        </button>
                      )}
                    </div>
                  )}
                </section>

                {/* Right column: GPS, audio recorder history, and live contact status */}
                <aside className="lg:col-span-6 space-y-6">
                  <div className="bg-surface border border-line rounded-3xl p-6 space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <h2 className="text-base font-bold text-ink">Геопозиция и микрофон</h2>
                      <button
                        type="button"
                        onClick={() => setSimulateRoute((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          simulateRoute
                            ? 'bg-ink text-white'
                            : 'bg-canvas text-muted hover:text-ink'
                        }`}
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        {simulateRoute ? 'Тест вкл.' : 'Тестовый маршрут'}
                      </button>
                    </div>

                    <div className="font-mono text-lg font-semibold text-ink tabular-nums">
                      {currentFix ? formatCoords(currentFix.lat, currentFix.lng) : 'Определение...'}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted tabular-nums">
                      <span>
                        {simulateRoute
                          ? 'Имитация маршрута'
                          : gpsStatus === 'denied'
                          ? 'Нет доступа к GPS'
                          : currentFix
                          ? `Точность ±${Math.round(currentFix.accuracy)} м`
                          : 'Запрос координат'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-semibold">
                        {audioStatus === 'recording' ? (
                          <>
                            <Mic className="w-3.5 h-3.5 text-signal" />
                            <span className="text-signal">Запись 1-мин кусков</span>
                          </>
                        ) : audioStatus === 'denied' ? (
                          <>
                            <MicOff className="w-3.5 h-3.5 text-signal" />
                            <span>Микрофон запрещён</span>
                          </>
                        ) : (
                          <span>Аудио запустится при SOS</span>
                        )}
                      </span>
                    </div>
                  </div>

                  {showSenderMap && (
                    <LiveMap
                      lat={(activeAlert ?? currentFix ?? FALLBACK_CENTER).lat}
                      lng={(activeAlert ?? currentFix ?? FALLBACK_CENTER).lng}
                      accuracy={(activeAlert ?? currentFix ?? FALLBACK_CENTER).accuracy}
                      trail={alertTrail.map((p) => ({ lat: p.lat, lng: p.lng }))}
                      isAlertActive={effectiveIsActiveUI}
                      label="Ваша позиция"
                      heightClass="h-[320px]"
                    />
                  )}

                  {effectiveIsActiveUI && activeAlert ? (
                    <>
                      <div className="bg-surface border border-line rounded-3xl p-6">
                        <AudioHistory
                          alertId={activeAlert.id}
                          chunks={ownerAudioChunks}
                          me={profile}
                          isOwnerView
                          isRecordingNow={audioStatus === 'recording'}
                          recordingElapsedSec={chunkElapsedSec}
                          onForceSendCurrent={() => recorderRef.current?.rotateChunk()}
                        />
                      </div>

                      {ownerDispatches.length > 0 && (
                        <div className="bg-surface border border-line rounded-3xl p-6 space-y-3">
                          <h2 className="text-base font-bold text-ink">Статус контактов</h2>
                          <div className="divide-y divide-line">
                            {ownerDispatches.map((dsp) => (
                              <div
                                key={dsp.id}
                                className="py-2.5 flex items-center justify-between gap-3 text-sm"
                              >
                                <span className="font-semibold text-ink truncate">
                                  {dsp.recipientName}{' '}
                                  <span className="font-mono text-xs text-muted">
                                    @{dsp.recipientLogin}
                                  </span>
                                </span>
                                <span
                                  className={
                                    dsp.status === 'acknowledged'
                                      ? 'text-safe font-semibold whitespace-nowrap'
                                      : 'text-signal font-semibold whitespace-nowrap'
                                  }
                                >
                                  {dsp.status === 'acknowledged' ? 'Нажал ОК' : 'Звонит...'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="bg-surface border border-line rounded-3xl p-6 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <h2 className="text-base font-bold text-ink">Проверка экрана звонка</h2>
                        <button
                          type="button"
                          onClick={() => setPreviewCallOpen(true)}
                          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-red-50 text-signal hover:bg-red-100 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <PhoneIncoming className="w-4 h-4" />
                          Тест звонка
                        </button>
                      </div>
                      <p className="text-sm text-muted leading-relaxed">
                        Убедитесь, что у ваших контактов принята заявка во вкладке «Контакты» — тогда они получат громкий звонок, живую карту и аудиозаписи по 1 минуте.
                      </p>
                    </div>
                  )}
                </aside>
              </div>
            )}

            {tab === 'calls' && (
              <CallsView
                me={profile}
                dispatches={incomingDispatches}
                selectedId={selectedCallId}
                onSelect={setSelectedCallId}
                nowMs={nowMs}
                onOpenPreviewCall={() => setPreviewCallOpen(true)}
              />
            )}

            {tab === 'contacts' && (
              <ContactsView
                me={profile}
                requests={contactRequests}
                acceptedContacts={acceptedContacts}
                onToggleAlarm={async (contact) => {
                  await toggleContactAlarm(contact);
                }}
                onRemoveContact={async (pairId) => {
                  await removeContactRelationship(pairId);
                  showToast('Контакт удалён.');
                }}
                onNotify={showToast}
              />
            )}

            {tab === 'settings' && settings && (
              <SettingsView
                profile={profile}
                settings={settings}
                onSaveSettings={async (next) => {
                  await updateUserSettings(user.uid, next);
                  setSettings((prev) => (prev ? { ...prev, ...next } : prev));
                }}
                onSignOut={handleSignOut}
              />
            )}
          </>
        )}
      </main>

      {/* Telegram-style Bottom Navigation Bar (shown on both mobile & desktop when signed in) */}
      {user && profile && (
        <nav
          aria-label="Основная навигация"
          className="fixed bottom-0 left-0 right-0 z-40 bg-surface/95 backdrop-blur-md border-t border-line pb-safe"
        >
          <div className="max-w-2xl mx-auto grid grid-cols-4 h-16 px-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl transition-colors cursor-pointer ${
                    active ? 'text-signal' : 'text-muted hover:text-ink'
                  }`}
                >
                  <div className="relative">
                    <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.4 : 2} />
                    {item.badge > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-signal text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Real incoming alarm call overlay */}
      {ringingDispatch && (
        <IncomingCallOverlay
          senderName={`${ringingDispatch.ownerName} (@${ringingDispatch.ownerLogin})`}
          lat={ringingDispatch.lat}
          lng={ringingDispatch.lng}
          accuracy={ringingDispatch.accuracy}
          startedMs={ringingDispatch.startedAt?.toMillis() ?? Date.now()}
          duressTriggered={ringingDispatch.duressTriggered}
          onAcknowledge={() => handleAcknowledgeIncoming(ringingDispatch)}
        />
      )}

      {/* Preview call overlay */}
      {!ringingDispatch && previewCallOpen && (
        <IncomingCallOverlay
          senderName={profile ? `${profile.displayName} (тест)` : 'Анна (тест вызова)'}
          lat={currentFix?.lat ?? FALLBACK_CENTER.lat}
          lng={currentFix?.lng ?? FALLBACK_CENTER.lng}
          accuracy={currentFix?.accuracy ?? FALLBACK_CENTER.accuracy}
          startedMs={Date.now()}
          duressTriggered={false}
          isPreview
          onAcknowledge={() => {
            setPreviewCallOpen(false);
            if (user && profile) setTab('calls');
          }}
        />
      )}

      {/* PIN modal */}
      {pinModalOpen && (
        <PinModal
          title="Остановка тревоги"
          subtitle="Введите основной PIN-код (по умолчанию 1234)"
          error={pinError}
          busy={pinBusy}
          onSubmit={handlePinSubmit}
          onCancel={() => {
            setPinModalOpen(false);
            setPinError('');
          }}
        />
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[950] bg-ink text-white text-sm font-semibold px-5 py-3 rounded-2xl shadow-lg max-w-[90vw] text-center">
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
