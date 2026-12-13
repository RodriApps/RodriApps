/**
 * Phase 0 Dirty Dozen Security Test Specification for Rodri-Alarmas 2 Pro
 * Covers Identity Spoofing, Shadow Fields, Value Poisoning, Terminal State Locking,
 * Client-Forged Timestamps, and Cross-Tenant List Scraping.
 */

export const DIRTY_DOZEN_CASES = [
  { name: 'Unauthenticated station read', path: 'alarmStations/user1', op: 'get', auth: null, expect: 'PERMISSION_DENIED' },
  { name: 'Unverified email write', path: 'alarmStations/user1', op: 'create', auth: { uid: 'user1', email_verified: false }, expect: 'PERMISSION_DENIED' },
  { name: 'Identity spoofing ownerId', path: 'alarmStations/user1', op: 'create', auth: { uid: 'user1', email_verified: true }, payload: { ownerId: 'user2' }, expect: 'PERMISSION_DENIED' },
  { name: 'Shadow field injection', path: 'alarmStations/user1', op: 'update', auth: { uid: 'user1', email_verified: true }, payload: { bypassPrincipal: true, isAdmin: true }, expect: 'PERMISSION_DENIED' },
  { name: 'Oversized sensor name > 40 chars', path: 'alarmStations/user1/sensors/s1', op: 'create', auth: { uid: 'user1', email_verified: true }, payload: { name: 'A'.repeat(41) }, expect: 'PERMISSION_DENIED' },
  { name: 'Poisoned document ID with spaces', path: 'alarmStations/user1/sensors/bad id', op: 'create', auth: { uid: 'user1', email_verified: true }, expect: 'PERMISSION_DENIED' },
  { name: 'Client-forged createdAt timestamp', path: 'alarmStations/user1', op: 'create', auth: { uid: 'user1', email_verified: true }, payload: { createdAt: '1999-01-01T00:00:00Z' }, expect: 'PERMISSION_DENIED' },
  { name: 'Mutating immutable createdAt', path: 'alarmStations/user1', op: 'update', auth: { uid: 'user1', email_verified: true }, expect: 'PERMISSION_DENIED' },
  { name: 'Invalid activeAlertType enum', path: 'alarmStations/user1', op: 'update', auth: { uid: 'user1', email_verified: true }, payload: { activeAlertType: 'nuclear' }, expect: 'PERMISSION_DENIED' },
  { name: 'Re-activating silenced alert', path: 'alarmStations/user1/alerts/a1', op: 'update', auth: { uid: 'user1', email_verified: true }, payload: { status: 'active' }, expect: 'PERMISSION_DENIED' },
  { name: 'Orphaned sensor under missing station', path: 'alarmStations/user2/sensors/s1', op: 'create', auth: { uid: 'user1', email_verified: true }, expect: 'PERMISSION_DENIED' },
  { name: 'Cross-tenant list scraping', path: 'alarmStations/user2/alerts', op: 'list', auth: { uid: 'user1', email_verified: true }, expect: 'PERMISSION_DENIED' },
] as const;
