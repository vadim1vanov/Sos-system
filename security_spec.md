# Security Specification — Маяк SOS

## 1. Data Invariants
1. **Strict Ownership for Private Data**: `/users/{userId}/private/{docId}` (PIN hashes, salt, preferences) and `/users/{userId}/contacts/{contactId}` (names, phones, emails) can only be read, listed, created, updated, or deleted by the authenticated, email-verified user matching `userId`.
2. **No Cross-Contact PII Exposure**: `/alerts/{alertId}` contains no phone numbers or email addresses. Each recipient receives an isolated `/alertDispatches/{dispatchId}` document containing only their own `recipientEmail`.
3. **Immutable Ownership & Timestamps**: `ownerId`, `alertId`, `recipientEmail`, `createdAt`, and `startedAt` cannot be modified after creation. Server time (`request.time`) is strictly required on `createdAt`, `startedAt`, `updatedAt`, `recordedAt`, `acknowledgedAt`, and `endedAt`.
4. **Terminal State Locking**: Once an `AlertSession` reaches `status == 'resolved'` or an `AlertDispatch` reaches `status == 'ended'`, no further updates are permitted by anyone.
5. **Bounded Coordinates & Strings**: Every coordinate satisfies `-90 <= lat <= 90`, `-180 <= lng <= 180`, `0 <= accuracy <= 100000`. Every string and document ID has strict length and character constraints.
6. **Parent Existence (Master Gate)**: Creating a `TrailPoint` or `AlertDispatch` requires that the parent `/alerts/{alertId}` exists and belongs to `request.auth.uid`.
7. **Tiered Recipient Actions**: A verified recipient matching `resource.data.recipientEmail` can ONLY transition an `alertDispatch` from `'ringing'` to `'acknowledged'` (setting `acknowledgedAt: request.time` and `updatedAt: request.time`). They cannot change coordinates, `ownerId`, `duressTriggered`, or end the alert.

## 2. The "Dirty Dozen" Attack Payloads
1. **Cross-user PIN read/write**: User B attempts `get`/`update` on `/users/userA/private/settings`. -> `PERMISSION_DENIED`.
2. **Shadow field on UserSettings**: User A adds `{ isAdmin: true }` when writing `/users/userA/private/settings`. -> `PERMISSION_DENIED`.
3. **Plaintext short PIN**: User A writes `{ pinHash: "1234" }` instead of 64-hex SHA-256 digest. -> `PERMISSION_DENIED`.
4. **ID poisoning on contact**: User A creates `/users/userA/contacts/aaa...200chars` or ID with spaces/symbols. -> `PERMISSION_DENIED`.
5. **Contact owner spoofing**: User A creates a contact under `/users/userA/contacts/c1` with `ownerId: "userB"`. -> `PERMISSION_DENIED`.
6. **Blanket alert listing**: User B queries `/alerts` without filtering `ownerId == userB`. -> `PERMISSION_DENIED`.
7. **Update resolved alert**: User A attempts to reopen `/alerts/a1` from `status: "resolved"` back to `"active"`. -> `PERMISSION_DENIED`.
8. **Out-of-bounds GPS**: User A writes `{ lat: 999, lng: -500 }` to `/alerts/a1`. -> `PERMISSION_DENIED`.
9. **Spoofed timestamp**: User A creates `/alerts/a1` with client timestamp in the past instead of `request.time`. -> `PERMISSION_DENIED`.
10. **Orphaned AlertDispatch**: User A creates `/alertDispatches/d1` referencing a nonexistent or foreign `alertId`. -> `PERMISSION_DENIED`.
11. **Recipient tampering coordinates**: Contact B acknowledges `/alertDispatches/d1` while also altering `lat`/`lng` or `duressTriggered`. -> `PERMISSION_DENIED`.
12. **Unverified email spoofing**: Unverified account with `email_verified: false` tries to list or acknowledge `/alertDispatches`. -> `PERMISSION_DENIED`.
