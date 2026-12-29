import { App as CapApp } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { GeoFix } from '../types';

const ALARM_NOTIFICATION_ID = 911001;

interface SosMonitorPluginInterface {
  start(options: {
    projectId: string;
    databaseId: string;
    apiKey: string;
    uid: string;
    idToken: string;
    refreshToken: string;
    soundEnabled: boolean;
  }): Promise<void>;
  updateTokens(options: {
    idToken?: string;
    refreshToken?: string;
    soundEnabled?: boolean;
  }): Promise<void>;
  stop(): Promise<void>;
  stopAlarm(): Promise<void>;
  getStatus(): Promise<{
    running: boolean;
    hasCredentials?: boolean;
    ignoringBattery: boolean;
    notificationsEnabled?: boolean;
    canFullScreen: boolean;
    lastStatus?: string;
    lastPollAt?: number;
  }>;
  openBatterySettings(): Promise<{ ignoring: boolean }>;
  openNotificationSettings(): Promise<void>;
  openFullScreenSettings(): Promise<void>;
  scheduleTestAlarm(options: { delaySeconds: number }): Promise<void>;
  pollNow(): Promise<void>;
}

const SosMonitor = registerPlugin<SosMonitorPluginInterface>('SosMonitor');
let monitorStartedForUid: string | null = null;

export interface NativeMonitorStatus {
  running: boolean;
  hasCredentials?: boolean;
  ignoringBattery: boolean;
  notificationsEnabled?: boolean;
  canFullScreen: boolean;
  lastStatus?: string;
  lastPollAt?: number;
}

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

export async function requestNativePermissions(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await Geolocation.requestPermissions({ permissions: ['location', 'coarseLocation'] });
  } catch {
    // Ignore if user declines
  }
  try {
    await LocalNotifications.requestPermissions();
  } catch {
    // Ignore if user declines
  }
}

export async function syncNativeSosMonitor(
  user: User,
  soundEnabled: boolean
): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const idToken = await user.getIdToken();
    const refreshToken = user.refreshToken;
    if (!refreshToken) return;

    if (monitorStartedForUid === user.uid) {
      await SosMonitor.updateTokens({ idToken, refreshToken, soundEnabled });
      return;
    }

    await SosMonitor.start({
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId || '(default)',
      apiKey: firebaseConfig.apiKey,
      uid: user.uid,
      idToken,
      refreshToken,
      soundEnabled,
    });
    monitorStartedForUid = user.uid;
  } catch {
    // Plugin may be unavailable in older APK builds
  }
}

export async function stopNativeSosMonitor(): Promise<void> {
  monitorStartedForUid = null;
  if (!isNativeApp()) return;
  try {
    await SosMonitor.stop();
  } catch {
    // Ignore
  }
}

export async function stopNativeAlarm(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await SosMonitor.stopAlarm();
  } catch {
    // Ignore
  }
}

export async function getNativeMonitorStatus(): Promise<NativeMonitorStatus | null> {
  if (!isNativeApp()) return null;
  try {
    return await SosMonitor.getStatus();
  } catch {
    return null;
  }
}

export async function requestBatteryOptimizationExemption(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const res = await SosMonitor.openBatterySettings();
    return Boolean(res?.ignoring);
  } catch {
    return false;
  }
}

export async function openFullScreenIntentSettings(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await SosMonitor.openFullScreenSettings();
  } catch {
    // Ignore
  }
}

export async function openNotificationSettings(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await SosMonitor.openNotificationSettings();
  } catch {
    // Ignore
  }
}

export async function scheduleNativeTestAlarm(delaySeconds = 5): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    await SosMonitor.scheduleTestAlarm({ delaySeconds });
    return true;
  } catch {
    return false;
  }
}

export async function triggerNativePollNow(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await SosMonitor.pollNow();
  } catch {
    // Ignore
  }
}

export function watchGeoPosition(
  onFix: (fix: GeoFix) => void,
  onDenied: () => void
): () => void {
  if (isNativeApp()) {
    let active = true;
    let nativeWatchId: string | null = null;

    Geolocation.watchPosition(
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 12000,
      },
      (pos, err) => {
        if (!active) return;
        if (err || !pos) {
          onDenied();
          return;
        }
        onFix({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          heading:
            typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)
              ? pos.coords.heading
              : undefined,
          speed:
            typeof pos.coords.speed === 'number' && !Number.isNaN(pos.coords.speed)
              ? pos.coords.speed
              : undefined,
          timestamp: pos.timestamp,
        });
      }
    )
      .then((id) => {
        if (!active) {
          Geolocation.clearWatch({ id }).catch(() => {});
        } else {
          nativeWatchId = id;
        }
      })
      .catch(() => {
        if (active) onDenied();
      });

    return () => {
      active = false;
      if (nativeWatchId) {
        Geolocation.clearWatch({ id: nativeWatchId }).catch(() => {});
      }
    };
  }

  if (!('geolocation' in navigator)) {
    onDenied();
    return () => {};
  }

  const watchId = navigator.geolocation.watchPosition(
    (pos) => {
      onFix({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        heading:
          typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)
            ? pos.coords.heading
            : undefined,
        speed:
          typeof pos.coords.speed === 'number' && !Number.isNaN(pos.coords.speed)
            ? pos.coords.speed
            : undefined,
        timestamp: pos.timestamp,
      });
    },
    () => onDenied(),
    { enableHighAccuracy: true, maximumAge: 3000, timeout: 12000 }
  );

  return () => navigator.geolocation.clearWatch(watchId);
}

export async function notifyIncomingAlarm(
  senderName: string,
  coordsText: string
): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await LocalNotifications.schedule({
      notifications: [
        {
          id: ALARM_NOTIFICATION_ID,
          title: `ТРЕВОГА SOS: ${senderName}`,
          body: `Нажмите, чтобы открыть карту и аудио (${coordsText})`,
          ongoing: true,
          autoCancel: false,
          schedule: { at: new Date(Date.now() + 100) },
        },
      ],
    });
  } catch {
    // Notification permission may be disabled
  }
}

export async function clearIncomingAlarmNotification(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await LocalNotifications.cancel({
      notifications: [{ id: ALARM_NOTIFICATION_ID }],
    });
  } catch {
    // Ignore
  }
}

export function attachNativeBackButton(onBack: () => boolean): () => void {
  if (!isNativeApp()) return () => {};
  let handle: { remove: () => Promise<void> } | null = null;
  CapApp.addListener('backButton', ({ canGoBack }) => {
    const handled = onBack();
    if (!handled && !canGoBack) {
      CapApp.minimizeApp().catch(() => {});
    }
  })
    .then((h) => {
      handle = h;
    })
    .catch(() => {});

  return () => {
    handle?.remove().catch(() => {});
  };
}
