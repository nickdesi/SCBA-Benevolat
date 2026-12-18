import { useState, useEffect, useCallback, Suspense, startTransition } from 'react';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { User } from 'firebase/auth';
import { Analytics } from '@vercel/analytics/react';
import {
  List,
  Calendar,
  Trophy,
  Search,
  CalendarDays,
  Palmtree,
  Plus,
  Upload,
  WifiOff,
  RefreshCw,
  Snowflake,
} from 'lucide-react';
import Header from './components/Header';
import GameList from './components/GameList';
import MatchTicker from './components/MatchTicker';
import SkeletonLoader from './components/SkeletonLoader';
import ReloadPrompt from './components/ReloadPrompt';
import InstallPrompt from './components/InstallPrompt';
import Footer from './components/Footer';
import { ToastContainer, useToast } from './components/Toast';
import BottomNav from './components/BottomNav';
import { onAuthStateChanged, signInWithGoogle } from './utils/authStore';
import { useGames } from './hooks/useGames';
import { useCarpoolRegistrations } from './hooks/useCarpoolRegistrations';
import { useUserProfile } from './hooks/useUserProfile';
import EventSchema from './components/EventSchema';
import { isOffSeason, getSeasonInfo, getSeasonalBreak } from './utils/dateUtils';

// Lazy-loaded components with automatic retry on new build deployment (code-splitting)
const ImportCSVModal = lazyWithRetry(() => import('./components/ImportCSVModal'));
const GameForm = lazyWithRetry(() => import('./components/GameForm'));
const ProfileModal = lazyWithRetry(() => import('./components/ProfileModal'));
const UserAuthModal = lazyWithRetry(() => import('./components/UserAuthModal'));
const PlanningView = lazyWithRetry(() => import('./components/planning/PlanningView'));
// AdminStats must be declared at module level — NOT inside App() to avoid
// creating a new lazy reference on every render (which remounts the component).
const AdminStats = lazyWithRetry(() => import('./components/AdminStats'));

import AdminToolbar from './components/AdminToolbar';
import PullToRefresh from './components/PullToRefresh';
import { EmptyState } from './components/EmptyState';
import { AppLayout } from './components/Layout/AppLayout';
import { AnnouncementBanner } from './components/Layout/AnnouncementBanner';
import NetworkStatus from './components/NetworkStatus';
import { useAppActions } from './hooks/useAppActions';

function App() {
  // UI State
  const [isAdmin, setIsAdmin] = useState(false);
  const [editingGameId, setEditingGameId] = useState<string | null>(null);
  const [isAddingGame, setIsAddingGame] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isAdminStatsOpen, setIsAdminStatsOpen] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState<string | null>(null);
  const [currentView, setCurrentView] = useState<'home' | 'planning' | 'calendar'>('home');

  // Wrap view changes in startTransition for non-blocking UI updates and scroll to top
  const handleViewChange = useCallback((view: 'home' | 'planning' | 'calendar') => {
    startTransition(() => {
      setCurrentView(view);
      setIsProfileModalOpen(false); // Close Profile Modal when switching views
    });
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, []);

  // Scroll to top whenever currentView changes
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [currentView]);

  // Toast notifications
  const { toasts, addToast, removeToast } = useToast();

  // User Profile persistence
  const { favoriteTeams, toggleFavoriteTeam } = useUserProfile();

  // Games data and operations from custom hook
  const {
    games,
    sortedGames,
    filteredGames,
    loading,
    error: gamesError,
    refreshGames,
    teams,
    uniqueLocations,
    uniqueOpponents,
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
    allTeams, // Use allTeams from useGames for the most up-to-date list
  } = useGames({ selectedTeam, currentView, favoriteTeams });

  // User carpools from games data
  const { userCarpools } = useCarpoolRegistrations({ games });

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(async (user) => {
      setCurrentUser(user);
      setIsAuthenticated(!!user);
      if (user) {
        // Source de vérité : custom claim 'admin' défini côté serveur (Cloud Function).
        // Fallback : email vérifié pendant la période de transition (avant que le claim soit présent).
        const tokenResult = await user.getIdTokenResult();
        const adminByClaim = tokenResult.claims['admin'] === true;
        const adminByEmail = user.email === 'benevole@scba.fr';
        setIsAdmin(adminByClaim || adminByEmail);
      } else {
        setIsAdmin(false);
      }
    });
    return () => unsubscribe();
  }, []);

  // Reset selectedTeam if it is no longer available in the active filter list (e.g. after editing favorite teams)
  useEffect(() => {
    if (selectedTeam && !teams.includes(selectedTeam)) {
      setSelectedTeam(null);
    }
  }, [teams, selectedTeam]);

  // When clicking a match in ticker, clear any active team filter to ensure the target game is visible
  useEffect(() => {
    const handleTickerNav = () => {
      if (selectedTeam) {
        setSelectedTeam(null);
      }
    };
    window.addEventListener('ticker:navigate', handleTickerNav);
    return () => window.removeEventListener('ticker:navigate', handleTickerNav);
  }, [selectedTeam]);

  const {
    addGameWithToast,
    updateGameWithToast,
    deleteGameWithToast,
    importCSVWithToast,
    volunteerWithToast,
    removeVolunteerWithToast,
    updateVolunteerWithToast,
    addCarpoolWithToast,
    requestSeatWithToast,
    acceptPassengerWithToast,
    rejectPassengerWithToast,
    cancelRequestWithToast,
  } = useAppActions({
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
    handleRemoveCarpool,
    handleRequestSeat,
    handleAcceptPassenger,
    handleRejectPassenger,
    handleCancelRequest,
  });

  // Helper to determine empty state message based on date (winter holidays, summer off-season, or between phases)
  const getEmptyStateConfig = () => {
    const now = new Date();
    const seasonalBreak = getSeasonalBreak(now);

    if (seasonalBreak === 'winter') {
      return {
        title: 'Joyeuses fêtes & trêve hivernale !',
        description:
          'La trêve de Noël bat son plein ! Les prochains matchs apparaîtront automatiquement dès leur publication par la FFBB. Merci à toutes et tous pour votre engagement et très belles fêtes !',
        icon: <Snowflake className="w-16 h-16 text-sky-500" strokeWidth={1.5} />,
      };
    }

    if (isOffSeason(now) || seasonalBreak === 'summer') {
      const { endedSeason, nextSeason } = getSeasonInfo(now);
      return {
        title: 'Bel été & bonnes vacances !',
        description: `La saison ${endedSeason} vient de se terminer. Les matchs de la saison ${nextSeason} apparaîtront automatiquement dès leur publication. Merci à toutes et tous, il est temps de prendre des vacances !`,
        icon: <Palmtree className="w-16 h-16 text-orange-500" strokeWidth={1.5} />,
      };
    }

    return {
      title: 'Prochains matchs en préparation',
      description:
        "Le calendrier de la prochaine phase n'est pas encore publié par la FFBB. Les rencontres apparaîtront automatiquement dès le tirage !",
      icon: <Trophy className="w-16 h-16 text-orange-500" strokeWidth={1.5} />,
    };
  };

  const emptyStateConfig = getEmptyStateConfig();

  // Les matchs passés restent chargés : sans filtre d'équipe, une liste filtrée vide = aucun match à venir
  const noUpcomingGames =
    games.length === 0 ||
    (!selectedTeam && currentView !== 'planning' && filteredGames.length === 0);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <>
      <Analytics />
      <AppLayout
        header={
          <Header
            isAdmin={isAdmin}
            teams={teams}
            selectedTeam={selectedTeam}
            onSelectTeam={setSelectedTeam}
            onToast={addToast}
            onOpenAdminStats={() => setIsAdminStatsOpen(true)}
            onOpenProfile={() => setIsProfileModalOpen(true)}
            onOpenImport={() => setIsImportModalOpen(true)}
          />
        }
        topElements={
          <>
            <AnnouncementBanner />
            <EventSchema games={sortedGames} />
            {/* Ticker : visible exclusivement en cas d'urgence bénévole (< 48h domicile) */}
            <MatchTicker games={sortedGames} />
          </>
        }
        toasts={
          <>
            <NetworkStatus />
            <ToastContainer toasts={toasts} removeToast={removeToast} />
          </>
        }
        footer={
          <>
            <InstallPrompt />
            <ReloadPrompt />
            <Footer />
            {/* Bottom Navigation for Mobile */}
            <BottomNav
              currentView={currentView}
              onViewChange={handleViewChange}
              onPlanningClick={() => {
                if (isAuthenticated) {
                  setIsProfileModalOpen(true);
                } else {
                  setIsAuthModalOpen(true);
                }
              }}
              isAuthenticated={isAuthenticated}
            />
          </>
        }
        modals={
          <>
            {/* CSV Import Modal */}
            <Suspense
              fallback={
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-sm">
                  <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                </div>
              }
            >
              {isImportModalOpen && (
                <ImportCSVModal
                  isOpen={isImportModalOpen}
                  onClose={() => setIsImportModalOpen(false)}
                  onImport={async (d, summary) => {
                    if (await importCSVWithToast(d, summary)) setIsImportModalOpen(false);
                  }}
                  existingGames={sortedGames}
                />
              )}
            </Suspense>

            {/* Admin Stats Dashboard */}
            <Suspense
              fallback={
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-sm">
                  <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                </div>
              }
            >
              {isAdminStatsOpen && (
                <AdminStats
                  games={games}
                  onClose={() => setIsAdminStatsOpen(false)}
                  onToast={addToast}
                  onOpenImport={() => setIsImportModalOpen(true)}
                />
              )}
            </Suspense>

            {/* Profile Modal - Triggered by Planning button on mobile */}
            <Suspense
              fallback={
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-sm">
                  <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                </div>
              }
            >
              {currentUser && isProfileModalOpen && (
                <ProfileModal
                  isOpen={isProfileModalOpen}
                  onClose={() => setIsProfileModalOpen(false)}
                  user={currentUser}
                  registrations={userRegistrations}
                  games={games}
                  userCarpools={userCarpools}
                  onUnsubscribe={removeVolunteerWithToast}
                  onRemoveCarpool={handleRemoveCarpool}
                  onToast={addToast}
                  allTeams={allTeams}
                  favoriteTeams={favoriteTeams}
                  onToggleFavorite={toggleFavoriteTeam}
                />
              )}
            </Suspense>

            {/* Auth Modal - Triggered when guest tries to volunteer */}
            <Suspense
              fallback={
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-sm">
                  <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                </div>
              }
            >
              {isAuthModalOpen && (
                <UserAuthModal
                  isOpen={isAuthModalOpen}
                  onClose={() => setIsAuthModalOpen(false)}
                  onGoogleLogin={async () => {
                    try {
                      await signInWithGoogle();
                      setIsAuthModalOpen(false);
                      addToast('Connexion !', 'success');
                    } catch (error: unknown) {
                      const errorMsg =
                        error instanceof Error
                          ? error.message
                          : 'Erreur de connexion Google. Veuillez réessayer.';
                      addToast(errorMsg, 'error');
                    }
                  }}
                  onToast={addToast}
                />
              )}
            </Suspense>
          </>
        }
      >
        <main className="container mx-auto px-4 relative z-20 pt-4">
          <PullToRefresh
            onRefresh={async () => {
              const ok = await refreshGames();
              if (ok) {
                addToast('Données synchronisées', 'success');
              } else {
                addToast('Impossible de joindre le serveur', 'error');
              }
            }}
          >
            {/* Grid Stack Container for stable layout transition */}
            <div className="grid grid-cols-1 min-h-[400px]">
              {/* Skeleton Layer - Maintains height contribution to grid */}
              <div
                className={`col-start-1 row-start-1 transition-opacity duration-500 ease-out ${loading ? 'opacity-100 z-20' : 'opacity-0 -z-10 pointer-events-none'}`}
                aria-hidden={!loading}
              >
                <SkeletonLoader />
              </div>

              {/* Content Layer - Superimposed in same grid cell */}
              <div
                className={`col-start-1 row-start-1 transition-opacity duration-300 ${loading ? 'opacity-0' : 'opacity-100 z-30'}`}
              >
                {/* Desktop View Toggle - always rendered, visibility controlled by parent opacity */}
                <div className="flex justify-center mb-8 hidden md:flex">
                  <div className="relative inline-flex rounded-2xl border border-white/60 bg-white/72 p-1.5 shadow-lg backdrop-blur-xl dark:border-slate-700/70 dark:bg-slate-900/62">
                    {/* Active Indicator Background */}
                    <div
                      className={`absolute top-1.5 bottom-1.5 rounded-xl bg-gradient-to-r from-[#3629e1] via-[#272890] to-[#aa2e0f] shadow-md transition-all duration-300 ease-out`}
                      style={{
                        left: currentView === 'home' ? '6px' : '50%',
                        width: 'calc(50% - 6px)',
                        transform: currentView === 'home' ? 'translateX(0)' : 'translateX(2px)',
                      }}
                    />

                    <button
                      onClick={() => handleViewChange('home')}
                      className={`relative z-10 flex min-w-[120px] items-center justify-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold transition-colors duration-200 ${currentView === 'home' ? 'text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'}`}
                    >
                      <List className="w-4 h-4" /> Liste
                    </button>
                    <button
                      onClick={() => handleViewChange('calendar')}
                      className={`relative z-10 flex min-w-[120px] items-center justify-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold transition-colors duration-200 ${currentView === 'calendar' ? 'text-white' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'}`}
                    >
                      <Calendar className="w-4 h-4" /> Calendrier
                    </button>
                  </div>
                </div>

                {/* Admin Toolbar - always rendered, visibility controlled by parent opacity */}
                <div className="flex justify-end mb-6 gap-4">
                  {isAdmin && (
                    <AdminToolbar
                      onImport={() => setIsImportModalOpen(true)}
                      onAddGame={() => setIsAddingGame(true)}
                    />
                  )}
                </div>

                {/* Error State - distinguish Firestore unreachable from truly empty calendar */}
                {!loading && gamesError && games.length === 0 && !isAddingGame && (
                  <div className="animate-fade-in-up">
                    <EmptyState
                      icon={<WifiOff className="w-16 h-16 text-red-500" strokeWidth={1.5} />}
                      title="Impossible de charger les matchs"
                      description={gamesError}
                      action={{
                        label: 'Réessayer',
                        onClick: () => {
                          void refreshGames();
                        },
                        icon: <RefreshCw className="w-4 h-4" />,
                        variant: 'gradient',
                      }}
                    />
                  </div>
                )}

                {/* Empty State - conditional render (no space reservation needed) */}
                {!loading && !gamesError && noUpcomingGames && !isAddingGame && (
                  <div className="animate-fade-in-up">
                    <EmptyState
                      icon={emptyStateConfig.icon}
                      title={emptyStateConfig.title}
                      description={emptyStateConfig.description}
                      variant="fun"
                      action={
                        isAdmin
                          ? {
                              label: 'Ajouter un match',
                              onClick: () => setIsAddingGame(true),
                              icon: <Plus className="w-4 h-4" />,
                              variant: 'gradient',
                            }
                          : undefined
                      }
                      secondaryAction={
                        isAdmin
                          ? {
                              label: 'Import manuel (CSV)',
                              onClick: () => setIsImportModalOpen(true),
                              icon: <Upload className="w-4 h-4 text-blue-500" />,
                            }
                          : undefined
                      }
                    />
                  </div>
                )}

                {/* Add Game Form */}
                {isAddingGame && (
                  <Suspense
                    fallback={
                      <div className="mb-8 p-8 bg-white rounded-3xl shadow animate-pulse">
                        <div className="h-64 bg-slate-200 rounded-xl"></div>
                      </div>
                    }
                  >
                    <div className="mb-8">
                      <GameForm
                        onSave={async (d) => {
                          if (await addGameWithToast(d)) setIsAddingGame(false);
                        }}
                        onCancel={() => setIsAddingGame(false)}
                        existingLocations={uniqueLocations}
                        existingOpponents={uniqueOpponents}
                      />
                    </div>
                  </Suspense>
                )}

                {/* Planning View - mounted only when active and games exist */}
                {currentView === 'calendar' && !noUpcomingGames && (
                  <Suspense fallback={<SkeletonLoader />}>
                    <PlanningView
                      games={filteredGames}
                      userRegistrations={userRegistrationsMap}
                      isAdmin={isAdmin}
                      isAuthenticated={isAuthenticated}
                      editingGameId={editingGameId}
                      onVolunteer={volunteerWithToast}
                      onRemoveVolunteer={removeVolunteerWithToast}
                      onUpdateVolunteer={updateVolunteerWithToast}
                      onAddCarpool={addCarpoolWithToast}
                      onRemoveCarpool={handleRemoveCarpool}
                      onRequestSeat={requestSeatWithToast}
                      onAcceptPassenger={acceptPassengerWithToast}
                      onRejectPassenger={rejectPassengerWithToast}
                      onCancelRequest={cancelRequestWithToast}
                      onToast={addToast}
                      onEditRequest={setEditingGameId}
                      onCancelEdit={() => setEditingGameId(null)}
                      onDeleteRequest={deleteGameWithToast}
                      onUpdateRequest={async (g) => {
                        if (await updateGameWithToast(g)) setEditingGameId(null);
                      }}
                    />
                  </Suspense>
                )}

                {/* Grouped Games List - mounted only when active */}
                {currentView === 'home' && (
                  <>
                    {filteredGames.length > 0 ? (
                      <GameList
                        games={filteredGames}
                        userRegistrations={userRegistrationsMap}
                        isAdmin={isAdmin}
                        isAuthenticated={isAuthenticated}
                        editingGameId={editingGameId}
                        onVolunteer={volunteerWithToast}
                        onRemoveVolunteer={removeVolunteerWithToast}
                        onUpdateVolunteer={updateVolunteerWithToast}
                        onAddCarpool={addCarpoolWithToast}
                        onRemoveCarpool={handleRemoveCarpool}
                        onRequestSeat={requestSeatWithToast}
                        onAcceptPassenger={acceptPassengerWithToast}
                        onRejectPassenger={rejectPassengerWithToast}
                        onCancelRequest={cancelRequestWithToast}
                        onToast={addToast}
                        onEditRequest={setEditingGameId}
                        onCancelEdit={() => setEditingGameId(null)}
                        onDeleteRequest={deleteGameWithToast}
                        onUpdateRequest={async (g) => {
                          if (await updateGameWithToast(g)) setEditingGameId(null);
                        }}
                      />
                    ) : (
                      !loading &&
                      !noUpcomingGames && (
                        <EmptyState
                          icon={<Search className="w-12 h-12 text-slate-400" strokeWidth={1.5} />}
                          title="Aucun résultat"
                          description="Aucun match ne correspond à vos filtres actuels."
                          variant="simple"
                          className="mt-8 mb-20 animate-fade-in-up rounded-3xl border border-white/60 bg-white/78 shadow-[0_16px_35px_rgba(17,24,39,0.12)] dark:border-slate-700/60 dark:bg-slate-900/62"
                          action={{
                            label: 'Effacer les filtres',
                            onClick: () => setSelectedTeam(null),
                            icon: (
                              <svg
                                xmlns="http://www.w3.org/2000/svg"
                                fill="none"
                                viewBox="0 0 24 24"
                                strokeWidth={2}
                                stroke="currentColor"
                                className="w-4 h-4"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M6 18L18 6M6 6l12 12"
                                />
                              </svg>
                            ),
                          }}
                        />
                      )
                    )}
                  </>
                )}
                {!loading && currentView === 'planning' && filteredGames.length === 0 && (
                  <EmptyState
                    icon={<CalendarDays className="w-12 h-12 text-slate-400" strokeWidth={1.5} />}
                    title="Planning vide"
                    description="Vous n'êtes inscrit à aucun match pour le moment. Rejoignez un match pour soutenir nos équipes !"
                    variant="simple"
                    className="mt-8 mb-20 animate-fade-in-up bg-white/90 dark:bg-slate-900/90 rounded-3xl shadow-lg border border-slate-200/80 dark:border-slate-800/80 backdrop-blur-md"
                    action={{
                      label: 'Voir tous les matchs',
                      onClick: () => handleViewChange('home'),
                    }}
                  />
                )}
              </div>
              {/* End content layer */}
            </div>
            {/* End grid container */}
          </PullToRefresh>
        </main>
      </AppLayout>
    </>
  );
}

export default App;
