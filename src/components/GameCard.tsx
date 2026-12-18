import React, { memo, useState, Suspense, useMemo, useRef } from 'react';
import { CheckIcon, Car } from 'lucide-react';
import type { Game, CarpoolEntry } from '../types';
import { motion, AnimatePresence, useInView } from 'framer-motion';

// Sub-components
import GameHeader from './GameCard/GameHeader';
import VolunteerSection from './GameCard/VolunteerSection';
import ActionButtons from './GameCard/ActionButtons';
import CarpoolingSection from './GameCard/CarpoolingSection';
import {
  isGameUrgent,
  getCarpoolStats,
  getGameRoleStats,
  isCupCompetition,
} from '../utils/gameUtils';
import { lazyWithRetry } from '../utils/lazyWithRetry';

// Lazy-loaded with automatic chunk-reload retry on new deployment
const GameForm = lazyWithRetry(() => import('./GameForm'));

interface GameCardProps {
  game: Game;
  onVolunteer: (gameId: string, roleId: string, parentName: string | string[]) => void;
  onRemoveVolunteer: (gameId: string, roleId: string, volunteerName: string) => void;
  onUpdateVolunteer: (gameId: string, roleId: string, oldName: string, newName: string) => void;
  onAddCarpool: (
    gameId: string,
    entry: Omit<CarpoolEntry, 'id'>,
  ) => Promise<boolean> | boolean | void;
  onRemoveCarpool: (gameId: string, entryId: string) => void;
  onRequestSeat?: (gameId: string, passengerId: string, driverId: string) => void;
  onAcceptPassenger?: (gameId: string, driverId: string, passengerId: string) => void;
  onRejectPassenger?: (gameId: string, driverId: string, passengerId: string) => void;
  onCancelRequest?: (gameId: string, passengerId: string) => void;
  onToast?: (message: string, type: 'success' | 'error' | 'info') => void;
  isAdmin: boolean;
  isEditing: boolean;
  onEditRequest: (gameId: string) => void;
  onCancelEdit: () => void;
  onDeleteRequest: (gameId: string) => void;
  onUpdateRequest: (game: Game) => void;
  userRegistrations?: Map<string, string[]>;
  isAuthenticated?: boolean;
  index?: number;
}

// Chevron Icon for Accordion
const ChevronIcon: React.FC<{ className?: string; isOpen: boolean }> = ({ className, isOpen }) => (
  <motion.svg
    animate={{ rotate: isOpen ? 180 : 0 }}
    className={className}
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
  >
    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
  </motion.svg>
);

const CompleteGarland = () => {
  const ref = useRef<HTMLDivElement>(null);
  const isInView = useInView(ref, { amount: 0.1 });

  return (
    <div ref={ref} className="garland" aria-hidden="true">
      {isInView && <div className="garland-light" />}
    </div>
  );
};

const GameCard: React.FC<GameCardProps> = memo(
  ({
    game,
    onVolunteer,
    onRemoveVolunteer,
    onUpdateVolunteer,
    onAddCarpool,
    onRemoveCarpool,
    onRequestSeat,
    onAcceptPassenger,
    onRejectPassenger,
    onCancelRequest,
    onToast: _onToast,
    isAdmin,
    isEditing,
    onEditRequest,
    onCancelEdit,
    onDeleteRequest,
    onUpdateRequest,
    userRegistrations,
    isAuthenticated,
    index = 0,
  }) => {
    // Accordéon fermé par défaut — s'ouvre uniquement sur action explicite de l'utilisateur
    const [isExpanded, setIsExpanded] = useState(false);

    const roleStats = useMemo(() => getGameRoleStats(game), [game]);
    const isFullyStaffed = roleStats.isFullyStaffed;
    const filledSlots = roleStats.filledSlots;
    const totalCapacity = roleStats.totalCapacity;
    const missingRolesNames = roleStats.missingRoles;

    const carpoolStats = useMemo(() => getCarpoolStats(game.carpool), [game.carpool]);
    const totalCarpoolSeats = carpoolStats.totalSeats;
    const totalPassengerRequests = carpoolStats.passengers;

    const isHomeGame = game.isHome ?? true;

    const isUrgent = useMemo(
      () => isGameUrgent(game, Date.now(), isFullyStaffed),
      [game, isFullyStaffed],
    );

    // P0 Phase 3 : badge "Mon engagement" visible sans ouvrir l'accordéon.
    // True si userRegistrations contient au moins un rôle pour ce match.
    // ⚡ Bolt Optimization: Replace O(M) Map.keys() iteration with O(1) Map.has() lookup
    // by iterating over the game's specific roles instead, preventing O(N*M) list rendering bottleneck.
    const isUserRegistered = useMemo(() => {
      if (!userRegistrations) return false;
      for (const role of game.roles) {
        if (userRegistrations.has(`${game.id}_${role.id}`)) return true;
      }
      return false;
    }, [userRegistrations, game.id, game.roles]);

    if (isEditing) {
      return (
        <Suspense
          fallback={
            <div className="p-8 bg-white rounded-2xl shadow-sm animate-pulse">
              <div className="h-64 bg-slate-100 rounded-xl"></div>
            </div>
          }
        >
          <GameForm
            gameToEdit={game}
            onSave={(data) => onUpdateRequest(data as Game)}
            onCancel={onCancelEdit}
          />
        </Suspense>
      );
    }

    return (
      <motion.div
        id={`game-${game.id}`}
        data-game-id={game.id}
        initial={{ opacity: 0, y: 12 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '-40px' }}
        transition={{ duration: 0.25, ease: 'easeOut', delay: index * 0.04 }}
        className={`
          game-card-container antigravity-card antigravity-card-hover relative rounded-2xl overflow-hidden h-full isolate
          bg-gradient-to-b from-white to-slate-50/80 dark:from-slate-900 dark:to-[#0d1526]
          border transition-all duration-300
          shadow-md shadow-slate-900/5 dark:shadow-[0_10px_30px_-5px_rgba(0,0,0,0.5)]
          ${
            isCupCompetition(game.competition)
              ? 'border-amber-400/60 dark:border-amber-500/50 hover:border-amber-400 dark:hover:border-amber-400 hover:shadow-amber-500/15'
              : isFullyStaffed
                ? 'border-emerald-500/40 dark:border-emerald-500/40 hover:border-emerald-400 dark:hover:border-emerald-400 hover:shadow-emerald-500/15'
                : isUrgent
                  ? 'border-red-500/60 dark:border-red-500/50 hover:border-red-500 dark:hover:border-red-400 hover:shadow-red-500/20'
                  : 'border-slate-200 dark:border-slate-800 hover:border-[#3629e1]/50 dark:hover:border-indigo-400/50 hover:shadow-indigo-500/15'
          }
        `}
      >
        {isHomeGame && isFullyStaffed && totalCapacity > 0 && <CompleteGarland />}

        {/* 1. Header Section */}
        <div className="relative z-10">
          <GameHeader
            game={game}
            isHomeGame={isHomeGame}
            isFullyStaffed={isFullyStaffed}
            filledSlots={filledSlots}
            totalCapacity={totalCapacity}
            totalCarpoolSeats={totalCarpoolSeats}
            totalPassengerRequests={totalPassengerRequests}
            isUrgent={isUrgent}
            isAdmin={isAdmin}
            isUserRegistered={isUserRegistered}
            onEditRequest={() => onEditRequest(game.id)}
            onDeleteRequest={() => onDeleteRequest(game.id)}
          />
        </div>

        {/* 2. Accordion Trigger — Phase 4 : CTA explicite + surface de tap optimisée */}
        <button
          onClick={() => setIsExpanded(!isExpanded)}
          aria-expanded={isExpanded}
          aria-controls={`game-card-panel-${game.id}`}
          aria-label={`${
            isExpanded ? 'Masquer' : 'Voir'
          } les détails du match ${game.team} contre ${game.opponent}`}
          className={`
            w-full px-4 flex items-center justify-between cursor-pointer
            min-h-[52px]
            ${!isExpanded ? 'rounded-b-2xl' : ''}
            bg-slate-50/80 dark:bg-slate-900/60
            border-t border-slate-200/80 dark:border-slate-800/80
            hover:bg-slate-100 dark:hover:bg-slate-800/80
            active:bg-slate-200/80 dark:active:bg-slate-700/80
            transition-colors relative group overflow-hidden
          `}
        >
          {/* Progress Bar Background */}
          {isHomeGame && (
            <div
              className={`absolute left-0 top-0 bottom-0 z-0 transition-all duration-700 ease-out ${
                !isExpanded ? 'rounded-b-2xl' : ''
              }
                ${
                  isFullyStaffed
                    ? 'bg-gradient-to-r from-emerald-500/12 to-emerald-500/25 dark:from-emerald-900/35 dark:to-emerald-900/55'
                    : isUrgent
                      ? 'bg-gradient-to-r from-red-500/8 to-red-500/18 dark:from-red-900/20 dark:to-red-900/35'
                      : 'bg-gradient-to-r from-emerald-500/6 to-emerald-500/14 dark:from-emerald-900/12 dark:to-emerald-900/22'
                }`}
              style={{
                width: isFullyStaffed
                  ? '100%'
                  : `${Math.round((filledSlots / Math.max(totalCapacity, 1)) * 100)}%`,
              }}
            />
          )}

          {/* Status content — left side */}
          <div className="flex items-center gap-3 relative z-10 pl-1 flex-1 min-w-0">
            {isHomeGame ? (
              isFullyStaffed ? (
                <motion.div
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                  className="shine-badge relative overflow-hidden flex items-center gap-2 py-1 px-3 bg-emerald-100/80 dark:bg-emerald-900/60 rounded-full border border-emerald-200 dark:border-emerald-800 shadow-sm backdrop-blur-sm"
                >
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ delay: 0.1, type: 'spring', stiffness: 500, damping: 20 }}
                    className="relative z-10 p-0.5 rounded-full bg-emerald-500 text-white"
                  >
                    <CheckIcon className="w-3 h-3" strokeWidth={3} />
                  </motion.span>
                  <span className="relative z-10 font-bold text-emerald-800 dark:text-emerald-200 text-sm">
                    Équipe au complet
                  </span>
                </motion.div>
              ) : (
                <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300">
                  <div className="flex items-baseline gap-1">
                    <span className="font-black text-xl text-slate-800 dark:text-slate-100">
                      {filledSlots}
                    </span>
                    <span className="text-slate-400 font-light text-lg">/</span>
                    <span className="font-bold text-slate-500 dark:text-slate-400 text-lg">
                      {totalCapacity}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5 min-w-0">
                    <span className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-none truncate">
                      Bénévoles
                    </span>
                    {missingRolesNames.length > 0 && (
                      <span
                        className={`text-xs font-black ${
                          isUrgent
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                        } leading-none truncate`}
                        title={`Postes requis : ${missingRolesNames.join(', ')}`}
                      >
                        Besoin {missingRolesNames[0]}
                        {missingRolesNames.length > 1 ? ` +${missingRolesNames.length - 1}` : ''}
                      </span>
                    )}
                  </div>
                </div>
              )
            ) : (
              /* Matchs extérieurs : statut covoiturage */
              <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300 min-w-0">
                <div className="p-1.5 rounded-lg bg-[#3629e1]/10 text-[#3629e1] dark:bg-indigo-950/40 dark:text-indigo-400 flex-shrink-0">
                  <Car className="w-4 h-4" />
                </div>
                {(() => {
                  const drivers = carpoolStats.drivers;
                  const passengers = carpoolStats.passengers;
                  if (drivers === 0 && passengers === 0)
                    return (
                      <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 truncate">
                        Covoiturage disponible
                      </span>
                    );
                  return (
                    <div className="flex items-center gap-1.5 min-w-0">
                      {drivers > 0 && (
                        <span className="px-3 py-1 bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 rounded-full text-xs font-bold border border-blue-100 dark:border-blue-800 flex-shrink-0">
                          {drivers} conducteur{drivers > 1 ? 's' : ''}
                        </span>
                      )}
                      {passengers > 0 && (
                        <span className="px-3 py-1 bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 rounded-full text-xs font-bold border border-slate-200 dark:border-slate-700 flex-shrink-0">
                          {passengers} passager{passengers > 1 ? 's' : ''}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {/* CTA label + chevron — right side (Phase 4) */}
          <div className="flex items-center gap-2 relative z-10 flex-shrink-0 ml-2">
            {/* Label CTA visible sur tablette et desktop */}
            {!isExpanded && isHomeGame && !isFullyStaffed && (
              <span
                className={`text-xs font-black uppercase tracking-wider hidden sm:inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full transition-colors shadow-2xs ${
                  isUrgent
                    ? 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400 border border-red-200/60 dark:border-red-800/40'
                    : 'bg-[#3629e1]/10 text-[#3629e1] dark:bg-indigo-950/40 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-800/40'
                }`}
              >
                {isUrgent ? "Rejoindre l'équipe" : 'Voir les postes'}
              </span>
            )}
            <div
              className={`
                w-8 h-8 rounded-full flex items-center justify-center transition-all duration-300 border border-slate-200/80 dark:border-slate-700/80 shadow-xs
                ${
                  isExpanded
                    ? 'bg-slate-200 dark:bg-slate-700 rotate-180'
                    : 'bg-white dark:bg-slate-800 group-hover:bg-slate-50'
                }
              `}
            >
              <ChevronIcon
                className="w-4 h-4 text-slate-600 dark:text-slate-400"
                isOpen={isExpanded}
              />
            </div>
          </div>
        </button>

        {/* 3. Dropdown Content */}
        <AnimatePresence initial={false}>
          {isExpanded && (
            <motion.div
              id={`game-card-panel-${game.id}`}
              role="region"
              aria-label={`Détails du match ${game.team} contre ${game.opponent}`}
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ type: 'tween', duration: 0.2, ease: 'easeOut' }}
              className="overflow-hidden relative z-20"
            >
              <div className="p-4 pt-2 border-t border-slate-200/50 dark:border-slate-800">
                {/* Actions (Calendrier, Trajet) */}
                <ActionButtons game={game} isHomeGame={isHomeGame} />

                {/* Volunteer Slots */}
                {isHomeGame && (
                  <VolunteerSection
                    roles={game.roles}
                    gameId={game.id}
                    teamName={game.team}
                    isAdmin={isAdmin}
                    userRegistrations={userRegistrations}
                    isAuthenticated={isAuthenticated}
                    onVolunteer={onVolunteer}
                    onRemoveVolunteer={onRemoveVolunteer}
                    onUpdateVolunteer={onUpdateVolunteer}
                  />
                )}

                {/* Carpooling */}
                {!isHomeGame && (
                  <CarpoolingSection
                    gameId={game.id}
                    entries={game.carpool || []}
                    isAdmin={isAdmin}
                    isAuthenticated={isAuthenticated}
                    onAddEntry={(entry) => onAddCarpool(game.id, entry)}
                    onRemoveEntry={(entryId) => onRemoveCarpool(game.id, entryId)}
                    onRequestSeat={
                      onRequestSeat
                        ? (passengerId, driverId) => onRequestSeat(game.id, passengerId, driverId)
                        : undefined
                    }
                    onAcceptPassenger={
                      onAcceptPassenger
                        ? (driverId, passengerId) =>
                            onAcceptPassenger(game.id, driverId, passengerId)
                        : undefined
                    }
                    onRejectPassenger={
                      onRejectPassenger
                        ? (driverId, passengerId) =>
                            onRejectPassenger(game.id, driverId, passengerId)
                        : undefined
                    }
                    onCancelRequest={
                      onCancelRequest
                        ? (passengerId) => onCancelRequest(game.id, passengerId)
                        : undefined
                    }
                  />
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    );
  },
);

GameCard.displayName = 'GameCard';

export default GameCard;
