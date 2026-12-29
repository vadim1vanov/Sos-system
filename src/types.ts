import type { Timestamp } from 'firebase/firestore';

export type AppTab = 'sos' | 'calls' | 'contacts' | 'settings';

export type AlertStatus = 'active' | 'resolved';

export type DispatchStatus = 'ringing' | 'acknowledged' | 'ended';

export type RequestStatus = 'pending' | 'accepted' | 'declined';

export interface UserProfile {
  ownerId: string;
  login: string;
  displayName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UsernameEntry {
  ownerId: string;
  login: string;
  displayName: string;
  createdAt?: Timestamp;
}

export interface UserSettings {
  ownerId: string;
  pinHash: string;
  pinSalt: string;
  duressPinHash: string;
  holdSeconds: 0 | 1.5 | 3;
  alarmSoundEnabled: boolean;
  updateIntervalSec: 3 | 5 | 10;
  updatedAt?: Timestamp;
}

export interface ContactRequest {
  id: string;
  fromUid: string;
  fromLogin: string;
  fromName: string;
  toUid: string;
  toLogin: string;
  toName: string;
  memberUids: string[];
  status: RequestStatus;
  fromAlarmEnabled: boolean;
  toAlarmEnabled: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AcceptedContactView {
  pairId: string;
  peerUid: string;
  peerLogin: string;
  peerName: string;
  alarmEnabled: boolean;
  isSenderRole: boolean;
}

export interface AlertSession {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerLogin: string;
  status: AlertStatus;
  duressTriggered: boolean;
  isSimulated: boolean;
  lat: number;
  lng: number;
  accuracy: number;
  heading?: number;
  speed?: number;
  batteryLevel?: number;
  notifiedCount: number;
  audioCount: number;
  startedAt?: Timestamp;
  updatedAt?: Timestamp;
  endedAt?: Timestamp;
}

export interface TrailPoint {
  id: string;
  ownerId: string;
  lat: number;
  lng: number;
  accuracy: number;
  recordedAt?: Timestamp;
}

export interface AudioChunk {
  id: string;
  ownerId: string;
  alertId: string;
  chunkIndex: number;
  mimeType: string;
  durationSec: number;
  audioData: string;
  recordedAt?: Timestamp;
}

export interface AudioReadReceipt {
  readerUid: string;
  readerLogin: string;
  listenedAt?: Timestamp;
}

export interface AlertDispatch {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerLogin: string;
  alertId: string;
  recipientUid: string;
  recipientLogin: string;
  recipientName: string;
  status: DispatchStatus;
  duressTriggered: boolean;
  isSimulated: boolean;
  lat: number;
  lng: number;
  accuracy: number;
  heading?: number;
  speed?: number;
  startedAt?: Timestamp;
  updatedAt?: Timestamp;
  acknowledgedAt?: Timestamp;
  endedAt?: Timestamp;
}

export interface GeoFix {
  lat: number;
  lng: number;
  accuracy: number;
  heading?: number;
  speed?: number;
  timestamp: number;
}

export const BLUEPRINT_LIMITS = {
  NAME_MAX: 80,
  LOGIN_MIN: 3,
  LOGIN_MAX: 24,
  PASSWORD_MIN: 6,
  PIN_MIN_LEN: 4,
  PIN_MAX_LEN: 6,
  MAX_DISPATCH_CONTACTS: 10,
  AUDIO_CHUNK_MS: 60_000,
  AUDIO_MAX_BASE64_LEN: 890_000,
} as const;

export const LOGIN_REGEX = /^[a-z0-9_]{3,24}$/;
export const SYNTHETIC_EMAIL_DOMAIN = 'users.mayak-sos.app';

export function normalizeLogin(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function loginToEmail(login: string): string {
  return `${normalizeLogin(login)}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

export function makePairId(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}__${uidB}` : `${uidB}__${uidA}`;
}
