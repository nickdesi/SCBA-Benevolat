import { useCallback } from 'react';
import { useToast } from '../components/Toast';
import type { Game, GameFormData, CarpoolEntry } from '../types';

interface UseAppActionsProps {
  isAuthenticated: boolean;
  setIsAuthModalOpen: (open: boolean) => void;
  addGame: (data: GameFormData) => Promise<void>;
  updateGame: (game: Game) => Promise<void>;
  deleteGame: (id: string) => Promise<boolean>;
  importGames: (data: GameFormData[]) => Promise<void>;
  handleVolunteer: (gameId: string, roleId: string, name: string | string[]) => Promise<void>;
  handleRemoveVolunteer: (
    gameId: string,
    roleId: string,
    name: string,
    registrationId?: string,
  ) => Promise<void>;
  handleUpdateVolunteer: (
    gameId: string,
    roleId: string,
    old: string,
    next: string,
  ) => Promise<void>;
  handleAddCarpool: (gameId: string, entry: Omit<CarpoolEntry, 'id'>) => Promise<void>;
  handleRemoveCarpool: (gameId: string, entryId: string) => Promise<void>;
  handleRequestSeat: (gameId: string, pId: string, dId: string) => Promise<void>;
  handleAcceptPassenger: (gameId: string, dId: string, pId: string) => Promise<void>;
  handleRejectPassenger: (gameId: string, dId: string, pId: string) => Promise<void>;
  handleCancelRequest: (gameId: string, pId: string) => Promise<void>;
}

export const useAppActions = (props: UseAppActionsProps) => {
  const { addToast } = useToast();
  const {
    isAuthenticated,
    setIsAuthModalOpen,
    addGame,
    updateGame,
    deleteGame,
    importGames,
    handleVolunteer,
    handleRemoveVolunteer,
    handleUpdateVolunteer,
    handleAddCarpool,
    handleRequestSeat,
    handleAcceptPassenger,
    handleRejectPassenger,
    handleCancelRequest,
  } = props;

  const addGameWithToast = useCallback(
    async (data: GameFormData) => {
      try {
        await addGame(data);
        return true;
      } catch (err) {
        console.error('Add error:', err);
        addToast("Erreur lors de l'ajout", 'error');
        return false;
      }
    },
    [addGame, addToast],
  );

  const updateGameWithToast = useCallback(
    async (game: Game) => {
      try {
        await updateGame(game);
        return true;
      } catch (err) {
        console.error('Update error:', err);
        addToast('Erreur lors de la modification', 'error');
        return false;
      }
    },
    [updateGame, addToast],
  );

  const deleteGameWithToast = useCallback(
    async (id: string) => {
      try {
        await deleteGame(id);
        return true;
      } catch (err) {
        console.error('Delete error:', err);
        addToast('Erreur lors de la suppression', 'error');
        return false;
      }
    },
    [deleteGame, addToast],
  );

  const importCSVWithToast = useCallback(
    async (data: GameFormData[], summary?: { newCount: number; updateCount: number }) => {
      try {
        await importGames(data);
        const label = summary
          ? (
              [
                summary.newCount > 0 ? `${summary.newCount} nouveau(x)` : null,
                summary.updateCount > 0 ? `${summary.updateCount} mise(s) à jour` : null,
              ].filter(Boolean) as string[]
            ).join(', ') || 'aucun changement (déjà à jour)'
          : `${data.length} match(s) importé(s)`;
        addToast(`${label} !`, 'success');
        return true;
      } catch (err) {
        console.error('Import error:', err);
        addToast("Erreur lors de l'import", 'error');
        return false;
      }
    },
    [importGames, addToast],
  );

  const volunteerWithToast = useCallback(
    async (gameId: string, roleId: string, name: string | string[]) => {
      if (!isAuthenticated) {
        addToast('Connectez-vous pour vous inscrire', 'info');
        setTimeout(() => setIsAuthModalOpen(true), 400);
        return false;
      }
      try {
        await handleVolunteer(gameId, roleId, name);
        addToast('Inscription confirmée !', 'success');
        return true;
      } catch (err: unknown) {
        const message =
          err instanceof Error && err.message ? err.message : "Erreur lors de l'inscription";
        addToast(message, 'error');
        return false;
      }
    },
    [handleVolunteer, addToast, isAuthenticated, setIsAuthModalOpen],
  );

  const removeVolunteerWithToast = useCallback(
    async (gameId: string, roleId: string, name: string, registrationId?: string) => {
      try {
        await handleRemoveVolunteer(gameId, roleId, name, registrationId);
      } catch (err: unknown) {
        const message =
          err instanceof Error && err.message ? err.message : 'Erreur lors de la désinscription';
        addToast(message, 'error');
      }
    },
    [handleRemoveVolunteer, addToast],
  );

  const updateVolunteerWithToast = useCallback(
    async (gameId: string, roleId: string, old: string, next: string) => {
      try {
        await handleUpdateVolunteer(gameId, roleId, old, next);
        addToast('Nom modifié', 'success');
      } catch {
        addToast('Erreur lors de la modification', 'error');
      }
    },
    [handleUpdateVolunteer, addToast],
  );

  const addCarpoolWithToast = useCallback(
    async (gameId: string, entry: Omit<CarpoolEntry, 'id'>) => {
      if (!isAuthenticated) {
        addToast('Connectez-vous pour le covoiturage', 'info');
        setTimeout(() => setIsAuthModalOpen(true), 400);
        return false;
      }
      try {
        await handleAddCarpool(gameId, entry);
        addToast('🚗 Inscription covoiturage !', 'success');
        return true;
      } catch (err: unknown) {
        const message = err instanceof Error && err.message ? err.message : 'Erreur covoiturage';
        addToast(message, 'error');
        return false;
      }
    },
    [handleAddCarpool, addToast, isAuthenticated, setIsAuthModalOpen],
  );

  return {
    addGameWithToast,
    updateGameWithToast,
    deleteGameWithToast,
    importCSVWithToast,
    volunteerWithToast,
    removeVolunteerWithToast,
    updateVolunteerWithToast,
    addCarpoolWithToast,
    requestSeatWithToast: async (gId: string, pId: string, dId: string) => {
      try {
        await handleRequestSeat(gId, pId, dId);
        addToast('✨ Demande envoyée !', 'success');
      } catch (err: unknown) {
        const errorMsg = err instanceof Error && err.message ? err.message : 'Erreur demande';
        addToast(errorMsg, 'error');
      }
    },
    acceptPassengerWithToast: async (gId: string, dId: string, pId: string) => {
      try {
        await handleAcceptPassenger(gId, dId, pId);
        addToast('✅ Passager accepté !', 'success');
      } catch (err: unknown) {
        const errorMsg = err instanceof Error && err.message ? err.message : 'Erreur acceptation';
        addToast(errorMsg, 'error');
      }
    },
    rejectPassengerWithToast: async (gId: string, dId: string, pId: string) => {
      try {
        await handleRejectPassenger(gId, dId, pId);
        addToast('Demande refusée', 'info');
      } catch (err: unknown) {
        const errorMsg = err instanceof Error && err.message ? err.message : 'Erreur refus';
        addToast(errorMsg, 'error');
      }
    },
    cancelRequestWithToast: async (gId: string, pId: string) => {
      try {
        await handleCancelRequest(gId, pId);
        addToast('Demande annulée', 'info');
      } catch (err: unknown) {
        const errorMsg = err instanceof Error && err.message ? err.message : 'Erreur annulation';
        addToast(errorMsg, 'error');
      }
    },
  };
};
