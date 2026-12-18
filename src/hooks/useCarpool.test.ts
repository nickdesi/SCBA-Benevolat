import { describe, expect, it, vi } from 'vitest';
import type { CarpoolEntry } from '../types';

vi.mock('../firebase', () => ({
  db: {},
  auth: { currentUser: null },
}));

import { getRemainingSeats, assertCarpoolOwnership } from './useCarpool';

describe('getRemainingSeats', () => {
  it('computes remaining seats based on matched passengers seats', () => {
    const driver: CarpoolEntry = {
      id: 'driver-1',
      name: 'Alice',
      type: 'driver',
      seats: 4,
      matchedWith: ['pass-1', 'pass-2'],
    };
    const carpool: CarpoolEntry[] = [
      driver,
      { id: 'pass-1', name: 'Bob', type: 'passenger', seats: 2, status: 'matched' },
      { id: 'pass-2', name: 'Chloé', type: 'passenger', seats: 1, status: 'matched' },
    ];

    expect(getRemainingSeats(driver, carpool)).toBe(1);
  });

  it('never returns a negative seat count', () => {
    const driver: CarpoolEntry = {
      id: 'driver-1',
      name: 'Alice',
      type: 'driver',
      seats: 1,
      matchedWith: ['pass-1'],
    };
    const carpool: CarpoolEntry[] = [
      driver,
      { id: 'pass-1', name: 'Bob', type: 'passenger', seats: 3, status: 'matched' },
    ];

    expect(getRemainingSeats(driver, carpool)).toBe(0);
  });
});

describe('assertCarpoolOwnership', () => {
  const ownedEntry: CarpoolEntry = {
    id: 'entry-1',
    name: 'Alice',
    type: 'driver',
    ownerUid: 'uid-alice',
  };

  it('allows the owner or an admin to mutate an owned entry', () => {
    expect(() => assertCarpoolOwnership(ownedEntry, 'uid-alice', false, 'Refusé')).not.toThrow();
    expect(() => assertCarpoolOwnership(ownedEntry, 'uid-admin', true, 'Refusé')).not.toThrow();
  });

  it('rejects another user or an unauthenticated caller', () => {
    expect(() => assertCarpoolOwnership(ownedEntry, 'uid-bob', false, 'Refusé')).toThrow('Refusé');
    expect(() => assertCarpoolOwnership(ownedEntry, undefined, false, 'Refusé')).toThrow('Refusé');
  });

  it('allows legacy entries without ownerUid', () => {
    const legacyEntry: CarpoolEntry = { id: 'legacy-1', name: 'Legacy', type: 'passenger' };
    expect(() => assertCarpoolOwnership(legacyEntry, 'uid-bob', false, 'Refusé')).not.toThrow();
  });
});
