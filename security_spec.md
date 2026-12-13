# Security Specification — Rodri-Alarmas 2 Pro (Firebase Firestore)

## 1. Data Invariants
1. Every `alarmStations/{stationId}` document belongs strictly to the authenticated, email-verified Google user (`stationId == request.auth.uid && data.ownerId == request.auth.uid`).
2. Every `RemoteSensor` under `alarmStations/{stationId}/sensors/{sensorId}` must belong to an existing parent `AlarmStation` owned by `request.auth.uid`, and `data.stationId == stationId` and `data.ownerId == request.auth.uid`.
3. Every `StationAlert` under `alarmStations/{stationId}/alerts/{alertId}` must belong to an existing parent `AlarmStation` owned by `request.auth.uid`, and once `status == 'silenced'`, it is terminally locked against further mutation.
4. Client timestamps are never trusted (`createdAt == request.time` on create; `updatedAt == request.time` on create and update).
5. All string fields enforce explicit `min`/`max` bounds matching `firebase-blueprint.json`, and all path IDs match `^[a-zA-Z0-9_-]+$` (`<= 128` chars).

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated read/write on `/alarmStations/user1` -> `PERMISSION_DENIED`.
2. Unverified email (`email_verified == false`) attempting to create/update station -> `PERMISSION_DENIED`.
3. Identity spoofing: User B attempting to create `/alarmStations/userA` or setting `ownerId: 'userA'` -> `PERMISSION_DENIED`.
4. Shadow/ghost field injection (`isAdmin: true`) during station/sensor/alert create or update -> `PERMISSION_DENIED`.
5. Poisoned oversized string (`reason` > 200 chars or `name` > 40 chars) -> `PERMISSION_DENIED`.
6. Poisoned document ID (`sensorId` containing spaces or > 128 chars) -> `PERMISSION_DENIED`.
7. Client-forged timestamp (`createdAt: new Date(0)`) instead of `serverTimestamp()` -> `PERMISSION_DENIED`.
8. Mutating immutable `createdAt` or `ownerId` during `update` -> `PERMISSION_DENIED`.
9. Invalid enum value (`activeAlertType: 'nuclear'` or `status: 'hacked'`) -> `PERMISSION_DENIED`.
10. Re-activating a terminally locked alert (`status: 'silenced'` -> `'active'`) -> `PERMISSION_DENIED`.
11. Orphaned sensor write under a nonexistent `/alarmStations/missingStation/sensors/s1` -> `PERMISSION_DENIED`.
12. Cross-tenant list query scraping another user's sensors or alerts -> `PERMISSION_DENIED`.
