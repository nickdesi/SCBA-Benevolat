import { useState, useEffect, useMemo, useCallback } from 'react';
import { collection, query, onSnapshot, doc, runTransaction } from 'firebase/firestore';
import { db, auth } from '../firebase';
import type { Game, Role, UserRegistration } from '../types';

export const renameVolunteerInRoles = (
  roles: Role[],
  roleId: string,
  oldName: string,
  newName: string,
  currentUid: string | undefined,
  isAdmin: boolean,
): { updatedRoles: Role[]; trimmedNewName: string } => {
  const trimmedNewName = newName.trim();
  if (!trimmedNewName) {
    throw new Error('Veuillez saisir un nom valide.');
  }

  let matchedRole = false;
  const updatedRoles = roles.map((role) => {
    if (String(role.id) !== String(roleId)) {
      return role;
    }
    matchedRole = true;
    const currentVolunteers = role.volunteers || [];
    const currentAvatars = role.avatars || {};
    const currentUids = role.volunteerUids || {};

    const ownerUid = currentUids[oldName];
    if (ownerUid && !isAdmin && ownerUid !== currentUid) {
      throw new Error('Vous ne pouvez modifier que vos propres inscriptions.');
    }

    const duplicate = currentVolunteers.some(
      (v) => v !== oldName && v.trim().toLowerCase() === trimmedNewName.toLowerCase(),
    );
    if (duplicate) {
      throw new Error(`${trimmedNewName} est déjà inscrit(e) sur ce poste.`);
    }

    const newAvatars = { ...currentAvatars };
    if (newAvatars[oldName]) {
      newAvatars[trimmedNewName] = newAvatars[oldName];
      delete newAvatars[oldName];
    }

    const newUids = { ...currentUids };
    if (newUids[oldName]) {
      newUids[trimmedNewName] = newUids[oldName];
      delete newUids[oldName];
    }

    const updatedRole: Role = {
      ...role,
      volunteers: currentVolunteers.map((v) => (v === oldName ? trimmedNewName : v)),
      avatars: newAvatars,
    };
    if (Object.keys(newUids).length > 0) {
      updatedRole.volunteerUids = newUids;
    } else {
      delete updatedRole.volunteerUids;
    }
    return updatedRole;
  });

  if (!matchedRole) {
    throw new Error('Poste bénévole introuvable.');
  }

  return { updatedRoles, trimmedNewName };
};

const isCurrentUserAdmin = async (): Promise<boolean> => {
  const user = auth.currentUser;
  if (!user) return false;
  try {
    const tokenResult = await user.getIdTokenResult();
    return tokenResult.claims['admin'] === true || user.email === 'benevole@scba.fr';
  } catch {
    return user.email === 'benevole@scba.fr';
  }
};

/** Hook return type for better TypeScript inference */
interface UseVolunteersReturn {
  userRegistrations: UserRegistration[];
  userRegistrationsMap: Map<string, string[]>;
  handleVolunteer: (gameId: string, roleId: string, parentName: string | string[]) => Promise<void>;
  handleRemoveVolunteer: (
    gameId: string,
    roleId: string,
    volunteerName: string,
    registrationId?: string,
  ) => Promise<void>;
  handleUpdateVolunteer: (
    gameId: string,
    roleId: string,
    oldName: string,
    newName: string,
  ) => Promise<void>;
}

export const useVolunteers = (): UseVolunteersReturn => {
  const [userRegistrations, setUserRegistrations] = useState<UserRegistration[]>([]);

  // Listen to User Registrations (for "My Planning" when logged in)
  useEffect(() => {
    // Track both the Firestore snapshot listener and the auth state listener
    // so both can be cleaned up when the component unmounts.
    let unsubscribeSnapshot = () => {};

    const unsubscribeAuth = auth.onAuthStateChanged((user) => {
      // Tear down any previous snapshot listener before setting up a new one
      unsubscribeSnapshot();

      if (user) {
        const q = query(collection(db, `users/${user.uid}/registrations`));
        unsubscribeSnapshot = onSnapshot(
          q,
          (snapshot) => {
            const regs: UserRegistration[] = snapshot.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                gameId: data.gameId,
                roleId: data.roleId,
                roleName: data.roleName,
                gameDate: data.gameDate,
                gameDateISO: data.gameDateISO,
                gameTime: data.gameTime,
                location: data.location,
                team: data.team,
                opponent: data.opponent,
                volunteerName: data.volunteerName,
                isValid: true,
              } as UserRegistration;
            });
            setUserRegistrations(regs);
          },
          (error) => {
            // Expected briefly on sign-out: Firestore may re-listen without auth
            // before this auth callback tears the listener down.
            console.warn('[useVolunteers] Snapshot error:', error.code || error.message);
          },
        );
      } else {
        setUserRegistrations([]);
      }
    });

    return () => {
      unsubscribeAuth();
      unsubscribeSnapshot();
    };
  }, []);

  const userRegistrationsMap = useMemo(() => {
    const map = new Map<string, string[]>();
    userRegistrations.forEach((reg) => {
      const key = `${reg.gameId}_${reg.roleId}`;
      const existing = map.get(key) || [];
      if (reg.volunteerName) {
        map.set(key, [...existing, reg.volunteerName]);
      }
    });
    return map;
  }, [userRegistrations]);

  // ---------------------------------------------------------------------------
  // Volunteer Operations - TRANSACTIONAL
  // ---------------------------------------------------------------------------

  const handleVolunteer = useCallback(
    async (gameId: string, roleId: string, parentName: string | string[]) => {
      const gameRef = doc(db, 'matches', gameId);
      const rawNames = Array.isArray(parentName) ? parentName : [parentName];
      const namesToAdd = Array.from(
        new Set(rawNames.map((n) => n.trim()).filter((n) => n.length > 0)),
      );
      if (namesToAdd.length === 0) {
        throw new Error('Veuillez saisir un nom valide.');
      }

      try {
        await runTransaction(db, async (transaction) => {
          const gameDoc = await transaction.get(gameRef);
          if (!gameDoc.exists()) {
            throw new Error('Ce match est introuvable.');
          }
          const gameData = gameDoc.data() as Game;

          // Get current user's avatar URL and UID if available
          const currentUserAvatar = auth.currentUser?.photoURL || undefined;
          const currentUid = auth.currentUser?.uid;
          let matchedRole = false;

          const updatedRoles = gameData.roles.map((role) => {
            // Robust check: Compare as strings to handle legacy number IDs
            if (String(role.id) === String(roleId)) {
              matchedRole = true;
              const currentVolunteers = role.volunteers || [];
              const currentAvatars = role.avatars || {};
              const currentUids = role.volunteerUids || {};

              const existingNormalized = new Set(
                currentVolunteers.map((v) => v.trim().toLowerCase()),
              );
              const duplicate = namesToAdd.find((name) =>
                existingNormalized.has(name.toLowerCase()),
              );
              if (duplicate) {
                throw new Error(`${duplicate} est déjà inscrit(e) sur ce poste.`);
              }

              const isUnlimited = role.capacity === 0 || role.capacity === Infinity;
              if (!isUnlimited && currentVolunteers.length + namesToAdd.length > role.capacity) {
                throw new Error('Plus assez de places disponibles pour ce poste.');
              }

              // Add new avatars and owner UIDs to the maps
              const newAvatars = { ...currentAvatars };
              const newUids = { ...currentUids };
              namesToAdd.forEach((name) => {
                if (currentUserAvatar) {
                  newAvatars[name] = currentUserAvatar;
                }
                if (currentUid) {
                  newUids[name] = currentUid;
                }
              });

              return {
                ...role,
                volunteers: [...currentVolunteers, ...namesToAdd],
                avatars: newAvatars,
                ...(Object.keys(newUids).length > 0 ? { volunteerUids: newUids } : {}),
              };
            }
            return role;
          });

          if (!matchedRole) {
            throw new Error('Poste bénévole introuvable.');
          }

          transaction.update(gameRef, { roles: updatedRoles });

          if (auth.currentUser) {
            namesToAdd.forEach((name) => {
              const uniqueKey = `${gameId}_${roleId}_${name}`; // New Key Format
              const userRegReference = doc(
                db,
                `users/${auth.currentUser!.uid}/registrations`,
                uniqueKey,
              );

              transaction.set(userRegReference, {
                gameId,
                roleId,
                roleName:
                  gameData.roles.find((r) => String(r.id) === String(roleId))?.name || 'Bénévole',
                gameDate: gameData.date,
                gameDateISO: gameData.dateISO,
                gameTime: gameData.time,
                location: gameData.location,
                team: gameData.team,
                opponent: gameData.opponent,
                createdAt: new Date().toISOString(),
                volunteerName: name,
              });
            });
          }
        });
      } catch (e) {
        console.error('Transaction failed: ', e);
        throw e;
      }
    },
    [],
  );

  const handleRemoveVolunteer = useCallback(
    async (gameId: string, roleId: string, volunteerName: string, registrationId?: string) => {
      const gameRef = doc(db, 'matches', gameId);
      const currentUid = auth.currentUser?.uid;
      const admin = await isCurrentUserAdmin();

      try {
        await runTransaction(db, async (transaction) => {
          const gameDoc = await transaction.get(gameRef);

          if (gameDoc.exists()) {
            const gameData = gameDoc.data() as Game;
            const updatedRoles = gameData.roles.map((role) => {
              // Robust check: Compare as strings
              if (String(role.id) === String(roleId)) {
                const currentVolunteers = role.volunteers || [];
                const currentAvatars = role.avatars || {};
                const currentUids = role.volunteerUids || {};

                const ownerUid = currentUids[volunteerName];
                if (ownerUid && currentUid && ownerUid !== currentUid && !admin) {
                  throw new Error('Vous ne pouvez retirer que vos propres inscriptions.');
                }

                // Remove avatar and ownership entry
                const newAvatars = { ...currentAvatars };
                delete newAvatars[volunteerName];
                const newUids = { ...currentUids };
                delete newUids[volunteerName];

                return {
                  ...role,
                  volunteers: currentVolunteers.filter((v) => v !== volunteerName),
                  avatars: newAvatars,
                  ...(Object.keys(newUids).length > 0 ? { volunteerUids: newUids } : {}),
                };
              }
              return role;
            });
            transaction.update(gameRef, { roles: updatedRoles });
          }

          if (auth.currentUser) {
            const uniqueKey = `${gameId}_${roleId}_${volunteerName}`;
            const legacyKey = `${gameId}_${roleId}`;
            const userRegRef = doc(db, `users/${auth.currentUser.uid}/registrations`, uniqueKey);
            const legacyRegRef = doc(db, `users/${auth.currentUser.uid}/registrations`, legacyKey);

            transaction.delete(userRegRef);
            transaction.delete(legacyRegRef);

            if (registrationId && registrationId !== uniqueKey && registrationId !== legacyKey) {
              const specificRegRef = doc(
                db,
                `users/${auth.currentUser.uid}/registrations`,
                registrationId,
              );
              transaction.delete(specificRegRef);
            }
          }
        });
      } catch (e) {
        console.error('Remove Transaction failed: ', e);
        throw e;
      }
    },
    [],
  );

  const handleUpdateVolunteer = useCallback(
    async (gameId: string, roleId: string, oldName: string, newName: string) => {
      const gameRef = doc(db, 'matches', gameId);
      const currentUid = auth.currentUser?.uid;
      const admin = await isCurrentUserAdmin();

      try {
        await runTransaction(db, async (transaction) => {
          // 1. ALL READS FIRST
          const gameDoc = await transaction.get(gameRef);
          if (!gameDoc.exists()) throw new Error('Game missing');

          const gameData = gameDoc.data() as Game;
          const { updatedRoles, trimmedNewName } = renameVolunteerInRoles(
            gameData.roles,
            roleId,
            oldName,
            newName,
            currentUid,
            admin,
          );

          let oldRegDoc = null;
          let legacyRegDoc = null;
          let newRef = null;
          let oldRef = null;
          let legacyRef = null;

          if (auth.currentUser) {
            const oldKey = `${gameId}_${roleId}_${oldName}`;
            const newKey = `${gameId}_${roleId}_${trimmedNewName}`;
            const legacyKey = `${gameId}_${roleId}`;

            oldRef = doc(db, `users/${auth.currentUser.uid}/registrations`, oldKey);
            newRef = doc(db, `users/${auth.currentUser.uid}/registrations`, newKey);
            legacyRef = doc(db, `users/${auth.currentUser.uid}/registrations`, legacyKey);

            // Fetch both in parallel
            [oldRegDoc, legacyRegDoc] = await Promise.all([
              transaction.get(oldRef),
              transaction.get(legacyRef),
            ]);
          }

          // 2. ALL WRITES AFTER
          transaction.update(gameRef, { roles: updatedRoles });

          if (auth.currentUser && newRef) {
            if (oldRegDoc?.exists()) {
              const oldData = oldRegDoc.data();
              transaction.delete(oldRef!);
              transaction.set(newRef, {
                ...oldData,
                volunteerName: trimmedNewName,
              });
            } else if (legacyRegDoc?.exists()) {
              // Fallback: Check for legacy key for backward compatibility
              const legacyData = legacyRegDoc.data();
              transaction.delete(legacyRef!);
              transaction.set(newRef, {
                ...legacyData,
                volunteerName: trimmedNewName,
              });
            } else {
              console.warn('Could not find user registration doc (new or legacy) to update');
            }
          }
        });
      } catch (e) {
        console.error('Update Transaction failed', e);
        throw e;
      }
    },
    [],
  );

  return {
    userRegistrations,
    userRegistrationsMap,
    handleVolunteer,
    handleRemoveVolunteer,
    handleUpdateVolunteer,
  };
};
