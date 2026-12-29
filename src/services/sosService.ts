import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { generateDocId, generateSalt, hashPin } from '../lib/crypto';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BLUEPRINT_LIMITS,
  LOGIN_REGEX,
  loginToEmail,
  makePairId,
  normalizeLogin,
  type AcceptedContactView,
  type AlertDispatch,
  type AlertSession,
  type AudioChunk,
  type AudioReadReceipt,
  type ContactRequest,
  type GeoFix,
  type TrailPoint,
  type UsernameEntry,
  type UserProfile,
  type UserSettings,
} from '../types';

function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

function sanitizeGeoFix(fix: GeoFix): {
  lat: number;
  lng: number;
  accuracy: number;
  heading?: number;
  speed?: number;
} {
  const clean: {
    lat: number;
    lng: number;
    accuracy: number;
    heading?: number;
    speed?: number;
  } = {
    lat: clampNumber(fix.lat, -90, 90),
    lng: clampNumber(fix.lng, -180, 180),
    accuracy: clampNumber(Math.round(fix.accuracy || 0), 0, 100000),
  };
  if (typeof fix.heading === 'number' && Number.isFinite(fix.heading) && fix.heading >= 0 && fix.heading <= 360) {
    clean.heading = Math.round(fix.heading);
  }
  if (typeof fix.speed === 'number' && Number.isFinite(fix.speed) && fix.speed >= 0 && fix.speed <= 500) {
    clean.speed = Math.round(fix.speed * 10) / 10;
  }
  return clean;
}

function cleanName(raw: string, fallback: string): string {
  const trimmed = raw.trim().slice(0, BLUEPRINT_LIMITS.NAME_MAX);
  return trimmed.length > 0 ? trimmed : fallback;
}

export async function getBatteryLevel(): Promise<number | undefined> {
  try {
    const nav = navigator as unknown as { getBattery?: () => Promise<{ level: number }> };
    if (typeof nav.getBattery !== 'function') return undefined;
    const battery = await nav.getBattery();
    if (typeof battery.level !== 'number') return undefined;
    return clampNumber(Math.round(battery.level * 100), 0, 100);
  } catch {
    return undefined;
  }
}

export function formatCoords(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export function formatTimeShort(ms?: number): string {
  if (!ms) return '--:--:--';
  const d = new Date(ms);
  return d.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatDurationSec(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatElapsed(startedMs: number, nowMs: number): string {
  const totalSec = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

// --- Auth: Login + Password ---

export async function registerWithLoginPassword(
  rawLogin: string,
  password: string,
  displayName: string
): Promise<UserProfile> {
  const login = normalizeLogin(rawLogin);
  if (!LOGIN_REGEX.test(login)) {
    throw new Error('Логин: 3–24 символа, только латиница (a-z), цифры и _.');
  }
  if (password.length < BLUEPRINT_LIMITS.PASSWORD_MIN) {
    throw new Error('Пароль должен содержать минимум 6 символов.');
  }
  const safeName = cleanName(displayName, login);
  const cred = await createUserWithEmailAndPassword(auth, loginToEmail(login), password);
  await updateProfile(cred.user, { displayName: safeName }).catch(() => {});
  return claimUserLogin(cred.user.uid, login, safeName);
}

export async function signInWithLoginPassword(rawLogin: string, password: string): Promise<void> {
  const login = normalizeLogin(rawLogin);
  if (!LOGIN_REGEX.test(login)) {
    throw new Error('Введите корректный логин (3–24 символа: a-z, 0-9, _).');
  }
  if (!password) {
    throw new Error('Введите пароль.');
  }
  await signInWithEmailAndPassword(auth, loginToEmail(login), password);
}

// --- Profiles & @login registry ---

export async function loadUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}/profile/main`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'profile', 'main'));
    if (!snap.exists()) return null;
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function claimUserLogin(
  uid: string,
  rawLogin: string,
  displayName: string
): Promise<UserProfile> {
  const login = normalizeLogin(rawLogin);
  if (!LOGIN_REGEX.test(login)) {
    throw new Error('Логин: 3–24 символа, только латиница (a-z), цифры и _.');
  }
  const safeName = cleanName(displayName, login);
  const path = `usernames/${login}`;

  try {
    const usernameRef = doc(db, 'usernames', login);
    const existing = await getDoc(usernameRef);
    if (existing.exists() && (existing.data() as UsernameEntry).ownerId !== uid) {
      throw new Error('Этот логин уже занят. Выберите другой.');
    }

    const batch = writeBatch(db);
    if (!existing.exists()) {
      batch.set(usernameRef, {
        ownerId: uid,
        login,
        displayName: safeName,
        createdAt: serverTimestamp(),
      });
    }
    const profileRef = doc(db, 'users', uid, 'profile', 'main');
    batch.set(profileRef, {
      ownerId: uid,
      login,
      displayName: safeName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return { ownerId: uid, login, displayName: safeName };
  } catch (error) {
    if (error instanceof Error && error.message.includes('занят')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function findUserByLogin(rawLogin: string): Promise<UsernameEntry | null> {
  const login = normalizeLogin(rawLogin);
  if (!LOGIN_REGEX.test(login)) {
    throw new Error('Логин: 3–24 символа (a-z, 0-9, _).');
  }
  const path = `usernames/${login}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', login));
    if (!snap.exists()) return null;
    return snap.data() as UsernameEntry;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

// --- Settings ---

export async function loadOrCreateSettings(uid: string): Promise<UserSettings> {
  const path = `users/${uid}/private/settings`;
  try {
    const ref = doc(db, 'users', uid, 'private', 'settings');
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserSettings;
    }
    const salt = generateSalt();
    const defaultPinHash = await hashPin('1234', salt);
    const payload = {
      ownerId: uid,
      pinHash: defaultPinHash,
      pinSalt: salt,
      duressPinHash: '',
      holdSeconds: 0 as const,
      alarmSoundEnabled: true,
      updateIntervalSec: 3 as const,
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return {
      ownerId: uid,
      pinHash: defaultPinHash,
      pinSalt: salt,
      duressPinHash: '',
      holdSeconds: 0,
      alarmSoundEnabled: true,
      updateIntervalSec: 3,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateUserSettings(
  uid: string,
  next: {
    pinHash: string;
    pinSalt: string;
    duressPinHash: string;
    holdSeconds: 0 | 1.5 | 3;
    alarmSoundEnabled: boolean;
    updateIntervalSec: 3 | 5 | 10;
  }
): Promise<void> {
  const path = `users/${uid}/private/settings`;
  try {
    await updateDoc(doc(db, 'users', uid, 'private', 'settings'), {
      pinHash: next.pinHash,
      pinSalt: next.pinSalt,
      duressPinHash: next.duressPinHash,
      holdSeconds: next.holdSeconds,
      alarmSoundEnabled: next.alarmSoundEnabled,
      updateIntervalSec: next.updateIntervalSec,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function verifyPinInput(
  settings: UserSettings,
  inputPin: string
): Promise<'normal' | 'duress' | 'invalid'> {
  const candidate = await hashPin(inputPin, settings.pinSalt);
  if (candidate === settings.pinHash) return 'normal';
  if (settings.duressPinHash && candidate === settings.duressPinHash) return 'duress';
  return 'invalid';
}

// --- Mutual Contact Requests ---

export function subscribeContactRequests(
  uid: string,
  onData: (requests: ContactRequest[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'contactRequests';
  const q = query(collection(db, path), where('memberUids', 'array-contains', uid), limit(60));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ContactRequest, 'id'>),
      }));
      items.sort((a, b) => (b.updatedAt?.toMillis() ?? 0) - (a.updatedAt?.toMillis() ?? 0));
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function deriveAcceptedContacts(uid: string, requests: ContactRequest[]): AcceptedContactView[] {
  return requests
    .filter((r) => r.status === 'accepted')
    .map((r) => {
      const isSenderRole = r.fromUid === uid;
      return {
        pairId: r.id,
        peerUid: isSenderRole ? r.toUid : r.fromUid,
        peerLogin: isSenderRole ? r.toLogin : r.fromLogin,
        peerName: isSenderRole ? r.toName : r.fromName,
        alarmEnabled: isSenderRole ? r.fromAlarmEnabled : r.toAlarmEnabled,
        isSenderRole,
      };
    })
    .sort((a, b) => a.peerName.localeCompare(b.peerName, 'ru'));
}

export async function sendContactRequest(
  me: UserProfile,
  target: UsernameEntry
): Promise<void> {
  if (target.ownerId === me.ownerId) {
    throw new Error('Нельзя добавить самого себя в контакты.');
  }
  const pairId = makePairId(me.ownerId, target.ownerId);
  const path = `contactRequests/${pairId}`;
  try {
    const ref = doc(db, 'contactRequests', pairId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as ContactRequest;
      if (existing.status === 'accepted') {
        throw new Error('Этот пользователь уже в ваших контактах.');
      }
      if (existing.status === 'pending') {
        throw new Error('Заявка уже отправлена или ожидает вашего подтверждения.');
      }
      if (existing.fromUid === me.ownerId && existing.status === 'declined') {
        await updateDoc(ref, {
          status: 'pending',
          updatedAt: serverTimestamp(),
        });
        return;
      }
      await deleteDoc(ref);
    }

    await setDoc(ref, {
      fromUid: me.ownerId,
      fromLogin: me.login,
      fromName: cleanName(me.displayName, me.login),
      toUid: target.ownerId,
      toLogin: target.login,
      toName: cleanName(target.displayName, target.login),
      memberUids: [me.ownerId, target.ownerId],
      status: 'pending',
      fromAlarmEnabled: true,
      toAlarmEnabled: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('уже') || error.message.includes('самого себя'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function respondContactRequest(
  pairId: string,
  status: 'accepted' | 'declined'
): Promise<void> {
  const path = `contactRequests/${pairId}`;
  try {
    await updateDoc(doc(db, 'contactRequests', pairId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleContactAlarm(contact: AcceptedContactView): Promise<void> {
  const path = `contactRequests/${contact.pairId}`;
  const field = contact.isSenderRole ? 'fromAlarmEnabled' : 'toAlarmEnabled';
  try {
    await updateDoc(doc(db, 'contactRequests', contact.pairId), {
      [field]: !contact.alarmEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeContactRelationship(pairId: string): Promise<void> {
  const path = `contactRequests/${pairId}`;
  try {
    await deleteDoc(doc(db, 'contactRequests', pairId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Alerts, Trail & Dispatches ---

export function subscribeActiveAlert(
  uid: string,
  onData: (alert: AlertSession | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'alerts';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    where('status', '==', 'active'),
    limit(5)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      if (snapshot.empty) {
        onData(null);
        return;
      }
      const docs = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AlertSession, 'id'>),
      }));
      docs.sort((a, b) => (b.startedAt?.toMillis() ?? 0) - (a.startedAt?.toMillis() ?? 0));
      onData(docs[0]);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAlertTrail(
  alertId: string,
  ownerId: string,
  onData: (points: TrailPoint[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `alerts/${alertId}/trail`;
  const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      const points = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TrailPoint, 'id'>),
      }));
      points.sort((a, b) => (a.recordedAt?.toMillis() ?? 0) - (b.recordedAt?.toMillis() ?? 0));
      onData(points);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeOwnerDispatches(
  uid: string,
  alertId: string,
  onData: (dispatches: AlertDispatch[]) => void
): Unsubscribe {
  const path = 'alertDispatches';
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    where('alertId', '==', alertId),
    limit(20)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AlertDispatch, 'id'>),
      }));
      onData(items);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeIncomingDispatches(
  recipientUid: string,
  onData: (dispatches: AlertDispatch[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'alertDispatches';
  const q = query(
    collection(db, path),
    where('recipientUid', '==', recipientUid),
    limit(25)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AlertDispatch, 'id'>),
      }));
      items.sort((a, b) => (b.startedAt?.toMillis() ?? 0) - (a.startedAt?.toMillis() ?? 0));
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function startAlertSession(params: {
  me: UserProfile;
  initialFix: GeoFix;
  isSimulated: boolean;
  contacts: AcceptedContactView[];
}): Promise<{ alertId: string; dispatchIds: string[] }> {
  const alertId = generateDocId('sos');
  const fix = sanitizeGeoFix(params.initialFix);
  const battery = await getBatteryLevel();
  const targets = params.contacts
    .filter((c) => c.alarmEnabled)
    .slice(0, BLUEPRINT_LIMITS.MAX_DISPATCH_CONTACTS);

  const ownerName = cleanName(params.me.displayName, params.me.login);
  const dispatchIds: string[] = [];

  try {
    const alertData: Record<string, unknown> = {
      ownerId: params.me.ownerId,
      ownerName,
      ownerLogin: params.me.login,
      status: 'active',
      duressTriggered: false,
      isSimulated: params.isSimulated,
      lat: fix.lat,
      lng: fix.lng,
      accuracy: fix.accuracy,
      notifiedCount: targets.length,
      audioCount: 0,
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (fix.heading !== undefined) alertData.heading = fix.heading;
    if (fix.speed !== undefined) alertData.speed = fix.speed;
    if (battery !== undefined) alertData.batteryLevel = battery;
    await setDoc(doc(db, 'alerts', alertId), alertData);

    const batch = writeBatch(db);
    batch.set(doc(db, 'alerts', alertId, 'trail', generateDocId('pt')), {
      ownerId: params.me.ownerId,
      lat: fix.lat,
      lng: fix.lng,
      accuracy: fix.accuracy,
      recordedAt: serverTimestamp(),
    });

    for (const contact of targets) {
      const dispatchId = generateDocId('dsp');
      dispatchIds.push(dispatchId);
      const dspData: Record<string, unknown> = {
        ownerId: params.me.ownerId,
        ownerName,
        ownerLogin: params.me.login,
        alertId,
        recipientUid: contact.peerUid,
        recipientLogin: contact.peerLogin,
        recipientName: cleanName(contact.peerName, contact.peerLogin),
        status: 'ringing',
        duressTriggered: false,
        isSimulated: params.isSimulated,
        lat: fix.lat,
        lng: fix.lng,
        accuracy: fix.accuracy,
        startedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (fix.heading !== undefined) dspData.heading = fix.heading;
      if (fix.speed !== undefined) dspData.speed = fix.speed;
      batch.set(doc(db, 'alertDispatches', dispatchId), dspData);
    }

    await batch.commit();
    return { alertId, dispatchIds };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `alerts/${alertId}`);
  }
}

export async function pushAlertLocation(params: {
  uid: string;
  alertId: string;
  fix: GeoFix;
  dispatchIds: string[];
  addTrailPoint: boolean;
}): Promise<void> {
  const fix = sanitizeGeoFix(params.fix);
  const battery = await getBatteryLevel();
  const path = `alerts/${params.alertId}`;

  try {
    const batch = writeBatch(db);
    const alertUpdate: Record<string, unknown> = {
      lat: fix.lat,
      lng: fix.lng,
      accuracy: fix.accuracy,
      updatedAt: serverTimestamp(),
    };
    if (fix.heading !== undefined) alertUpdate.heading = fix.heading;
    if (fix.speed !== undefined) alertUpdate.speed = fix.speed;
    if (battery !== undefined) alertUpdate.batteryLevel = battery;
    batch.update(doc(db, 'alerts', params.alertId), alertUpdate);

    if (params.addTrailPoint) {
      batch.set(doc(db, 'alerts', params.alertId, 'trail', generateDocId('pt')), {
        ownerId: params.uid,
        lat: fix.lat,
        lng: fix.lng,
        accuracy: fix.accuracy,
        recordedAt: serverTimestamp(),
      });
    }

    for (const dspId of params.dispatchIds) {
      const dspUpdate: Record<string, unknown> = {
        lat: fix.lat,
        lng: fix.lng,
        accuracy: fix.accuracy,
        updatedAt: serverTimestamp(),
      };
      if (fix.heading !== undefined) dspUpdate.heading = fix.heading;
      if (fix.speed !== undefined) dspUpdate.speed = fix.speed;
      batch.update(doc(db, 'alertDispatches', dspId), dspUpdate);
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Audio Chunks & Listened Receipts ---

export async function uploadAudioChunk(params: {
  uid: string;
  alertId: string;
  chunkIndex: number;
  mimeType: string;
  durationSec: number;
  audioData: string;
}): Promise<string> {
  const chunkId = generateDocId('aud');
  const path = `alerts/${params.alertId}/audioChunks/${chunkId}`;
  try {
    await setDoc(doc(db, 'alerts', params.alertId, 'audioChunks', chunkId), {
      ownerId: params.uid,
      alertId: params.alertId,
      chunkIndex: params.chunkIndex,
      mimeType: params.mimeType.slice(0, 80) || 'audio/webm',
      durationSec: clampNumber(params.durationSec, 0, 180),
      audioData: params.audioData,
      recordedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'alerts', params.alertId), {
      audioCount: params.chunkIndex,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
    return chunkId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAudioChunks(
  alertId: string,
  ownerId: string,
  onData: (chunks: AudioChunk[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `alerts/${alertId}/audioChunks`;
  const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(60));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AudioChunk, 'id'>),
      }));
      items.sort((a, b) => a.chunkIndex - b.chunkIndex);
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function markAudioChunkListened(
  alertId: string,
  chunkId: string,
  me: UserProfile
): Promise<void> {
  const path = `alerts/${alertId}/audioChunks/${chunkId}/reads/${me.ownerId}`;
  try {
    const ref = doc(db, 'alerts', alertId, 'audioChunks', chunkId, 'reads', me.ownerId);
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    await setDoc(ref, {
      readerUid: me.ownerId,
      readerLogin: me.login,
      listenedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeChunkReads(
  alertId: string,
  chunkId: string,
  isOwnerView: boolean,
  myUid: string,
  onData: (reads: AudioReadReceipt[]) => void
): Unsubscribe {
  const path = `alerts/${alertId}/audioChunks/${chunkId}/reads`;
  const q = isOwnerView
    ? query(collection(db, path), limit(25))
    : query(collection(db, path), where('readerUid', '==', myUid), limit(2));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as AudioReadReceipt));
    },
    () => {
      // Non-fatal receipt subscription error
    }
  );
}

export async function triggerDuressFlag(
  uid: string,
  alertId: string,
  dispatchIds: string[]
): Promise<void> {
  const path = `alerts/${alertId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'alerts', alertId), {
      duressTriggered: true,
      updatedAt: serverTimestamp(),
    });
    const ids = dispatchIds.length > 0 ? dispatchIds : await fetchActiveDispatchIds(uid, alertId);
    for (const dspId of ids) {
      batch.update(doc(db, 'alertDispatches', dspId), {
        duressTriggered: true,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function fetchActiveDispatchIds(uid: string, alertId: string): Promise<string[]> {
  const q = query(
    collection(db, 'alertDispatches'),
    where('ownerId', '==', uid),
    where('alertId', '==', alertId),
    limit(20)
  );
  const snap = await getDocs(q);
  return snap.docs
    .filter((d) => (d.data() as AlertDispatch).status !== 'ended')
    .map((d) => d.id);
}

export async function resolveAlertSession(
  uid: string,
  alertId: string,
  dispatchIds: string[]
): Promise<void> {
  const path = `alerts/${alertId}`;
  try {
    const ids = dispatchIds.length > 0 ? dispatchIds : await fetchActiveDispatchIds(uid, alertId);
    const batch = writeBatch(db);
    batch.update(doc(db, 'alerts', alertId), {
      status: 'resolved',
      endedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const dspId of ids) {
      batch.update(doc(db, 'alertDispatches', dspId), {
        status: 'ended',
        endedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function acknowledgeDispatch(dispatchId: string): Promise<void> {
  const path = `alertDispatches/${dispatchId}`;
  try {
    await updateDoc(doc(db, 'alertDispatches', dispatchId), {
      status: 'acknowledged',
      acknowledgedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
