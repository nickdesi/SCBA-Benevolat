import { describe, expect, it, vi } from 'vitest';
import type { Role } from '../types';

vi.mock('../firebase', () => ({
  db: {},
  auth: { currentUser: null },
}));

import { renameVolunteerInRoles } from './useVolunteers';

describe('renameVolunteerInRoles', () => {
  const baseRoles: Role[] = [
    {
      id: '1',
      name: 'Buvette',
      capacity: 2,
      volunteers: ['Alice', 'Bob'],
      avatars: { Alice: 'https://example.com/alice.jpg' },
      volunteerUids: { Alice: 'uid-alice', Bob: 'uid-bob' },
    },
  ];

  it('migrates volunteer name, avatar, and owner UID while preserving original owner', () => {
    const { updatedRoles, trimmedNewName } = renameVolunteerInRoles(
      baseRoles,
      '1',
      'Alice',
      '  Alicia  ',
      'uid-alice',
      false,
    );

    expect(trimmedNewName).toBe('Alicia');
    expect(updatedRoles[0].volunteers).toEqual(['Alicia', 'Bob']);
    expect(updatedRoles[0].avatars).toEqual({ Alicia: 'https://example.com/alice.jpg' });
    expect(updatedRoles[0].volunteerUids).toEqual({ Alicia: 'uid-alice', Bob: 'uid-bob' });
  });

  it('allows an admin to rename another volunteer without stealing ownership', () => {
    const { updatedRoles } = renameVolunteerInRoles(
      baseRoles,
      '1',
      'Alice',
      'Alice M.',
      'uid-admin',
      true,
    );

    expect(updatedRoles[0].volunteerUids).toEqual({ 'Alice M.': 'uid-alice', Bob: 'uid-bob' });
  });

  it('rejects renaming another volunteer when not admin', () => {
    expect(() =>
      renameVolunteerInRoles(baseRoles, '1', 'Alice', 'Mallory', 'uid-bob', false),
    ).toThrow('Vous ne pouvez modifier que vos propres inscriptions.');

    expect(() =>
      renameVolunteerInRoles(baseRoles, '1', 'Alice', 'Mallory', undefined, false),
    ).toThrow('Vous ne pouvez modifier que vos propres inscriptions.');
  });

  it('rejects empty or duplicate names', () => {
    expect(() =>
      renameVolunteerInRoles(baseRoles, '1', 'Alice', '   ', 'uid-alice', false),
    ).toThrow('Veuillez saisir un nom valide.');
    expect(() =>
      renameVolunteerInRoles(baseRoles, '1', 'Alice', 'bob', 'uid-alice', false),
    ).toThrow('bob est déjà inscrit(e) sur ce poste.');
  });
});
