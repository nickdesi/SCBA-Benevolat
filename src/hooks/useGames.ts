import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  deleteDoc,
  doc,
  writeBatch,
  runTransaction,
  getDocsFromServer,
  query,
  where,
  orderBy,
  limit,
} from 'firebase/firestore';
import { db } from '../firebase';
import { DEFAULT_ROLES } from '../constants';
import type { Game, GameFormData, CarpoolEntry, UserRegistration } from '../types';
import { getTodayISO } from '../utils/dateUtils';
import { useVolunteers } from './useVolunteers';
import { useCarpool } from './useCarpool';
import { mergeDuplicateGames, normalizeScbaMatchesTeams, sortGames } from '../utils/gameUtils';
import { useGameFilters } from './useGameFilters';

interface UseGamesReturn {
  games: Game[];
  sortedGames: Game[];
  filteredGames: Game[];
  loading: boolean;
  error: string | null;
  refreshGames: () => Promise<boolean>;
  teams: string[];
  uniqueLocations: string[];
  uniqueOpponents: string[];
  allTeams: string[];
  // CRUD operations
  addGame: (gameData: GameFormData) => Promise<void>;
  updateGame: (updatedGame: Game) => Promise<void>;
  deleteGame: (gameId: string) => Promise<boolean>;
  importGames: (matchesData: (GameFormData & { id?: string })[]) => Promise<void>;
  // Volunteer operations
  handleVolunteer: (gameId: string, roleId: string, parentName: string | string[]) => Promise<void>;
  handleRemoveVolunteer: (gameId: string, roleId: string, volunteerName: string) => Promise<void>;
  handleUpdateVolunteer: (
    gameId: string,
    roleId: string,
    oldName: string,
    newName: string,
  ) => Promise<void>;
  // Carpool operations
  handleAddCarpool: (gameId: string, entry: Omit<CarpoolEntry, 'id'>) => Promise<void>;
  handleRemoveCarpool: (gameId: string, entryId: string) => Promise<void>;
  handleRequestSeat: (gameId: string, passengerId: string, driverId: string) => Promise<void>;
  handleAcceptPassenger: (gameId: string, driverId: string, passengerId: string) => Promise<void>;
  handleRejectPassenger: (gameId: string, driverId: string, passengerId: string) => Promise<void>;
  handleCancelRequest: (gameId: string, passengerId: string) => Promise<void>;
  userRegistrations: UserRegistration[];
  userRegistrationsMap: Map<string, string[]>;
}

interface UseGamesOptions {
  selectedTeam: string | null;
  currentView: 'home' | 'planning' | 'calendar';
  favoriteTeams: string[];
}

export const useGames = (options: UseGamesOptions): UseGamesReturn => {
  const { selectedTeam, currentView, favoriteTeams } = options;
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  // Use sub-hooks
  const {
    userRegistrations,
    userRegistrationsMap,
    handleVolunteer,
    handleRemoveVolunteer,
    handleUpdateVolunteer,
  } = useVolunteers();

  const {
    handleAddCarpool,
    handleRemoveCarpool,
    handleRequestSeat,
    handleAcceptPassenger,
    handleRejectPassenger,
    handleCancelRequest,
  } = useCarpool();

  // ---------------------------------------------------------------------------
  // Firestore Synchronization
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const todayISO = getTodayISO();
    // NOTE: la limite doit couvrir toute la saison à venir. Avec limit(50),
    // les matchs de fin de saison (ex. décembre, positions 52+/58) étaient
    // exclus du snapshot -> invisibles dans l'UI + recréés en doublons à
    // chaque import car absents de `existingGames` lors de la réconciliation.
    const matchesQuery = query(
      collection(db, 'matches'),
      where('dateISO', '>=', todayISO),
      orderBy('dateISO', 'asc'),
      limit(500),
    );

    const unsubscribe = onSnapshot(
      matchesQuery,
      (snapshot) => {
        const matchesData: Game[] = snapshot.docs.map(
          (docSnap) =>
            ({
              id: docSnap.id,
              ...docSnap.data(),
            }) as Game,
        );

        setGames(normalizeScbaMatchesTeams(mergeDuplicateGames(matchesData)));
        setError(null);
        setLoading(false);
      },
      (snapshotError) => {
        console.error('[useGames] Firestore snapshot error:', snapshotError);
        setError('Impossible de charger les matchs depuis le serveur.');
        setLoading(false);
      },
    );

    return () => unsubscribe();
  }, [retryNonce]);

  const refreshGames = useCallback(async (): Promise<boolean> => {
    const todayISO = getTodayISO();
    const matchesQuery = query(
      collection(db, 'matches'),
      where('dateISO', '>=', todayISO),
      orderBy('dateISO', 'asc'),
      limit(500),
    );
    try {
      const snapshot = await getDocsFromServer(matchesQuery);
      const matchesData: Game[] = snapshot.docs.map(
        (docSnap) =>
          ({
            id: docSnap.id,
            ...docSnap.data(),
          }) as Game,
      );
      setGames(normalizeScbaMatchesTeams(mergeDuplicateGames(matchesData)));
      setError(null);
      setLoading(false);
      setRetryNonce((n) => n + 1);
      return true;
    } catch (refreshError) {
      console.error('[useGames] Server refresh error:', refreshError);
      setError('Impossible de joindre le serveur. Vérifiez votre connexion.');
      setLoading(false);
      return false;
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Sorting & Filtering (Refactored)
  // ---------------------------------------------------------------------------

  // Sort games using pure function
  const sortedGames = useMemo(() => sortGames(games), [games]);

  // Apply filters using custom hook
  const { teams, allTeams, uniqueLocations, uniqueOpponents, filteredGames } = useGameFilters({
    games: sortedGames,
    selectedTeam,
    currentView,
    favoriteTeams,
    userRegistrations,
  });

  // ---------------------------------------------------------------------------
  // Shared helper: build default roles based on team
  // ---------------------------------------------------------------------------
  const buildDefaultRoles = (team: string) => {
    const isSenior = ['SENIOR M1', 'SENIOR M2'].includes(team);
    const applicableRoles = DEFAULT_ROLES.filter((role) => !(role.name === 'Goûter' && isSenior));
    return applicableRoles.map((role, idx) => ({
      id: String(idx + 1),
      name: role.name,
      capacity: role.capacity,
      volunteers: [],
    }));
  };

  // ---------------------------------------------------------------------------
  // CRUD Operations
  // ---------------------------------------------------------------------------
  const addGame = useCallback(async (gameData: GameFormData) => {
    const newGame = {
      ...gameData,
      roles: buildDefaultRoles(gameData.team),
    };
    await addDoc(collection(db, 'matches'), newGame);
  }, []);

  const updateGame = useCallback(async (updatedGame: Game) => {
    const gameRef = doc(db, 'matches', updatedGame.id);
    // Transactionally merge edited metadata & role capacities without overwriting live volunteers or carpool
    await runTransaction(db, async (transaction) => {
      const gameDoc = await transaction.get(gameRef);
      if (!gameDoc.exists()) {
        throw new Error('Ce match est introuvable.');
      }
      const liveGame = gameDoc.data() as Game;
      const capacityByRoleId = new Map(
        (updatedGame.roles || []).map((r) => [String(r.id), r.capacity]),
      );
      const mergedRoles = (liveGame.roles || []).map((liveRole) => {
        const nextCapacity = capacityByRoleId.get(String(liveRole.id));
        return nextCapacity !== undefined ? { ...liveRole, capacity: nextCapacity } : liveRole;
      });

      const { id: _id, roles: _roles, carpool: _carpool, ...metadataFields } = updatedGame;
      const cleanMetadata = Object.fromEntries(
        Object.entries(metadataFields).filter(([, value]) => value !== undefined),
      );

      transaction.update(gameRef, {
        ...cleanMetadata,
        roles: mergedRoles,
      });
    });
  }, []);

  const deleteGame = useCallback(async (gameId: string): Promise<boolean> => {
    await deleteDoc(doc(db, 'matches', gameId));
    return true;
  }, []);

  const importGames = useCallback(async (matchesData: (GameFormData & { id?: string })[]) => {
    try {
      const batch = writeBatch(db);

      for (const gameData of matchesData) {
        const cleanData = Object.fromEntries(
          Object.entries(gameData).filter(([, v]) => v !== undefined),
        ) as Partial<GameFormData> & { id?: string };

        if (cleanData.id) {
          const { id, ...data } = cleanData;
          const docRef = doc(db, 'matches', id);
          batch.set(docRef, data, { merge: true });
        } else {
          const newGame = {
            ...cleanData,
            roles: buildDefaultRoles(cleanData.team || ''),
          };
          const docRef = doc(collection(db, 'matches'));
          batch.set(docRef, newGame);
        }
      }
      await batch.commit();
    } catch (importError) {
      console.error('Detailed Import Error:', importError);
      throw importError;
    }
  }, []);

  return {
    games,
    sortedGames,
    filteredGames,
    loading,
    error,
    refreshGames,
    teams,
    uniqueLocations,
    uniqueOpponents,
    allTeams,
    addGame,
    updateGame,
    deleteGame,
    importGames,
    handleVolunteer,
    handleRemoveVolunteer,
    handleUpdateVolunteer,
    handleAddCarpool,
    handleRemoveCarpool,
    handleRequestSeat,
    handleAcceptPassenger,
    handleRejectPassenger,
    handleCancelRequest,
    userRegistrations,
    userRegistrationsMap,
  };
};
