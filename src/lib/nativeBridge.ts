import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { GeoFix } from '../types';

const ALARM_NOTIFICATION_ID = 911001;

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
