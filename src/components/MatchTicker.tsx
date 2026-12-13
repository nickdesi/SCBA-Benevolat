import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { Game } from '../types';
import { getTodayISO, getRelativeDateInfo, isGamePast, formatDateShort } from '../utils/dateUtils';
import { scrollToGameCard } from '../utils/scrollUtils';
import { getGameRoleStats, isGameUrgent } from '../utils/gameUtils';
import { Clock, MapPin, Users, Pause, Play } from 'lucide-react';

interface MatchTickerProps {
  games: Game[];
}

interface UrgentGame extends Game {
  _relativeInfo: {
    diffDays: number;
    label: string;
    isToday: boolean;
    isTomorrow: boolean;
  };
  _roleStats: {
    filledSlots: number;
    totalCapacity: number;
    isFullyStaffed: boolean;
    missingRoles: string[];
    hasUnlimited: boolean;
  };
  _formattedDateShort: string;
  _host: string;
  _visitor: string;
}

const TICKER_SPEED = 40; // Vitesse de défilement (pixels par seconde)

/**
 * Item individuel de match pour le mode défilant des urgences
 */
const TickerItem: React.FC<{
  game: UrgentGame;
  onNavigate: (game: Game) => void;
  tabIndex?: number;
}> = memo(({ game, onNavigate, tabIndex }) => {
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    onNavigate(game);
  };

  return (
    <button
      type="button"
      tabIndex={tabIndex}
      onClick={handleClick}
      aria-label={`${game._host} contre ${game._visitor} — Voir le match`}
      className="inline-flex items-center gap-2 px-3 py-1 text-xs cursor-pointer hover:bg-white/10 transition-colors rounded-lg flex-shrink-0 group"
    >
      {/* Pastille délai relatif (Aujourd'hui, Demain, Dans 2j, etc.) */}
      <span className="font-black text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full border bg-slate-800/80 text-slate-200 border-slate-700/60">
        {game._relativeInfo.label}
      </span>

      {/* Date courte & Heure */}
      <span className="flex items-center gap-1 text-slate-200 text-xs font-bold flex-shrink-0">
        <Clock className="w-3 h-3 text-slate-400" aria-hidden="true" />
        <span>{game._formattedDateShort}</span>
        <span className="text-slate-500">·</span>
        <span>{game.time}</span>
      </span>

      <span className="text-slate-600 text-xs" aria-hidden="true">
        ·
      </span>

      {/* Équipes */}
      <span className="flex items-center gap-1.5 font-bold uppercase tracking-wide">
        <span className={game.isHome ? 'text-emerald-400 font-black' : 'text-slate-100'}>
          {game._host}
        </span>
        <span className="text-slate-500 text-[10px] font-black" aria-hidden="true">
          VS
        </span>
        <span className={!game.isHome ? 'text-emerald-400 font-black' : 'text-slate-300'}>
          {game._visitor}
        </span>
      </span>

      {/* Tag DOM */}
      <span className="text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded border bg-emerald-950/60 text-emerald-300 border-emerald-700/50">
        DOM
      </span>

      {/* Salle si disponible */}
      {game.location && (
        <span className="hidden md:flex items-center gap-1 text-slate-300 text-[11px] max-w-[140px] truncate">
          <MapPin className="w-3 h-3 text-slate-400 flex-shrink-0" aria-hidden="true" />
          <span className="truncate">{game.location}</span>
        </span>
      )}

      {/* Postes bénévoles manquants */}
      <span className="flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border bg-red-950/80 text-red-300 border-red-800/50">
        <Users className="w-3 h-3 text-red-400" aria-hidden="true" />
        {game._roleStats.filledSlots}/{game._roleStats.totalCapacity} bénévoles
      </span>

      {/* Séparateur entre matchs */}
      <span className="text-red-800/60 mx-2 text-xs select-none" aria-hidden="true">
        •
      </span>
    </button>
  );
});
TickerItem.displayName = 'TickerItem';

/**
 * Composant MatchTicker :
 * - EXCLUSIVEMENT RÉSERVÉ AUX URGENCES (matchs domicile dans les 48h non complets en bénévoles)
 * - Si 0 urgence : composant masqué (return null)
 * - Si 1 urgence : Bannière compacte et centrée sur PC (sans boucler inutilement sur le même match)
 * - Si 2+ urgences : Ticker défilant fluide animé (Marquee avec pause au survol et clic de navigation)
 * - Calcul calendaire strict : J = Aujourd'hui, J+1 = Demain, J+2 = Dans 2j, etc.
 */
const MatchTicker: React.FC<MatchTickerProps> = memo(({ games }) => {
  const todayISO = getTodayISO();

  // Réévalue chaque minute pour retirer un match dès son coup d'envoi sans rechargement
  const [minuteTick, setMinuteTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setMinuteTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  // Liste EXCLUSIVEMENT réservée aux matchs urgents
  // ⚡ Bolt Optimization: Pre-compute derived properties (date formatting, role stats, teams)
  // inside this useMemo pass. This prevents redundant O(N) recalculations and Date allocations
  // on every render cycle of MatchTicker and its TickerItem children, significantly reducing CPU overhead.
  const urgentGames = useMemo<UrgentGame[]>(() => {
    const now = new Date();
    const list: UrgentGame[] = [];

    for (const g of games) {
      const iso = g.dateISO ?? '';
      if (!iso || iso < todayISO) continue;
      if (isGamePast(iso, g.time, now, todayISO)) continue;

      if (isGameUrgent(g, now)) {
        const roleStats = getGameRoleStats(g);
        list.push({
          ...g,
          _relativeInfo: getRelativeDateInfo(g.dateISO, todayISO),
          _roleStats: roleStats,
          _formattedDateShort: formatDateShort(g.dateISO),
          _host: g.isHome ? g.team : g.opponent,
          _visitor: g.isHome ? g.opponent : g.team,
        });
      }
    }

    return list;
  }, [games, todayISO, minuteTick]);

  // Navigation fluide vers le match
  const handleNavigate = useCallback((game: Game) => {
    if (game.dateISO) {
      window.dispatchEvent(
        new CustomEvent('ticker:navigate', {
          detail: { dateISO: game.dateISO, gameId: game.id },
        }),
      );
    }
    if (!scrollToGameCard(game.id)) {
      let attempts = 0;
      const interval = setInterval(() => {
        attempts++;
        if (scrollToGameCard(game.id) || attempts >= 25) clearInterval(interval);
      }, 50);
    }
  }, []);

  // Références d'animation pour le mode Ticker défilant
  const trackRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef(0);
  const rafRef = useRef(0);
  const lastTimeRef = useRef(0);
  const hoverPausedRef = useRef(false);
  const manualPausedRef = useRef(false);
  const copyWidthRef = useRef(0);

  const [isPaused, setIsPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const togglePause = useCallback(() => {
    setIsPaused((prev) => {
      const next = !prev;
      manualPausedRef.current = next;
      return next;
    });
  }, []);

  const tick = useCallback((timestamp: number) => {
    if (!trackRef.current) return;

    if (lastTimeRef.current === 0) {
      lastTimeRef.current = timestamp;
    }

    if (!hoverPausedRef.current && !manualPausedRef.current) {
      const delta = (timestamp - lastTimeRef.current) / 1000;
      offsetRef.current += delta * TICKER_SPEED;

      if (copyWidthRef.current > 0 && offsetRef.current >= copyWidthRef.current) {
        offsetRef.current -= copyWidthRef.current;
      }

      trackRef.current.style.transform = `translateX(${-offsetRef.current}px)`;
    }

    lastTimeRef.current = timestamp;
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    if (urgentGames.length < 2 || prefersReducedMotion) return;

    const measureAndStart = () => {
      if (copyRef.current) {
        copyWidthRef.current = copyRef.current.getBoundingClientRect().width;
      }
      lastTimeRef.current = 0;
      offsetRef.current = 0;
      rafRef.current = requestAnimationFrame(tick);
    };

    const raf = requestAnimationFrame(measureAndStart);

    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(rafRef.current);
    };
  }, [urgentGames.length, prefersReducedMotion, tick]);

  // Pas d'urgence -> Aucun affichage
  if (urgentGames.length === 0) return null;

  // CAS 1 : UNE SEULE URGENCE -> Bannière élégante et compacte centrée sur PC
  if (urgentGames.length === 1) {
    const singleGame = urgentGames[0];

    return (
      <motion.div
        initial={{ opacity: 0, y: -4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="w-full min-h-[42px] border-b bg-red-950/95 border-red-900/60 dark:bg-red-950/95 dark:border-red-800/60 transition-colors duration-150"
      >
        <button
          type="button"
          onClick={() => handleNavigate(singleGame)}
          aria-label={`${singleGame._host} contre ${singleGame._visitor} — Voir le match`}
          className="w-full max-w-5xl mx-auto px-4 py-2 flex items-center justify-center gap-2.5 sm:gap-3.5 flex-wrap sm:flex-nowrap cursor-pointer group text-xs text-left sm:text-center"
        >
          {/* Pastille compte à rebours (Aujourd'hui, Demain, Dans 2j, etc.) */}
          <span className="flex-shrink-0 text-xs font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-slate-800/80 text-slate-200 border border-slate-700/60">
            {singleGame._relativeInfo.label}
          </span>

          {/* Date courte & Heure */}
          <span className="flex-shrink-0 flex items-center gap-1.5 text-slate-200 text-xs font-bold">
            <Clock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>{singleGame._formattedDateShort}</span>
            <span className="text-slate-500">·</span>
            <span>{singleGame.time}</span>
          </span>

          <span className="hidden sm:inline text-red-800/70 text-xs" aria-hidden="true">
            ·
          </span>

          {/* Équipes */}
          <span className="flex items-center gap-1.5 flex-shrink-0">
            <span
              className={`font-black text-xs uppercase tracking-wide ${
                singleGame.isHome ? 'text-emerald-400' : 'text-slate-100'
              }`}
            >
              {singleGame._host}
            </span>
            <span
              className="text-slate-500 text-[10px] font-black flex-shrink-0"
              aria-hidden="true"
            >
              VS
            </span>
            <span
              className={`font-bold text-xs uppercase tracking-wide ${
                !singleGame.isHome ? 'text-emerald-400' : 'text-slate-300'
              }`}
            >
              {singleGame._visitor}
            </span>
          </span>

          {/* Tag DOM */}
          <span className="flex-shrink-0 text-[9px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded border bg-emerald-950/60 text-emerald-300 border-emerald-700/50">
            DOM
          </span>

          {/* Lieu */}
          {singleGame.location && (
            <span className="hidden md:flex flex-shrink-0 items-center gap-1 text-slate-300 text-xs font-medium max-w-[180px] truncate">
              <MapPin className="w-3.5 h-3.5 flex-shrink-0 text-slate-400" aria-hidden="true" />
              <span className="truncate">{singleGame.location}</span>
            </span>
          )}

          {/* Statut bénévoles manquants */}
          <span className="flex-shrink-0 flex items-center gap-1.5 text-xs font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border bg-red-900/60 text-red-200 border-red-700/50">
            <Users className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
            {singleGame._roleStats.filledSlots}/{singleGame._roleStats.totalCapacity} bénévoles
          </span>

          {/* Flèche CTA */}
          <span
            className="flex-shrink-0 text-slate-400 group-hover:text-white transition-colors text-xs ml-1"
            aria-hidden="true"
          >
            →
          </span>
        </button>
      </motion.div>
    );
  }

  // CAS 2 : PLUSIEURS URGENCES (>= 2) -> Statique si prefers-reduced-motion, sinon Marquee contrôlable
  if (prefersReducedMotion) {
    return (
      <div
        role="region"
        aria-label="Bandeau des matchs urgents"
        className="relative z-30 border-b border-red-900/60 dark:border-red-800/60 bg-red-950/95 dark:bg-red-950/95 overflow-x-auto scrollbar-hide min-h-[38px] flex items-center px-3"
      >
        <div className="flex items-center flex-shrink-0">
          {urgentGames.map((game, idx) => (
            <TickerItem key={`static-${game.id}-${idx}`} game={game} onNavigate={handleNavigate} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Bandeau des matchs urgents"
      className="relative z-30 border-b border-red-900/60 dark:border-red-800/60 bg-red-950/95 dark:bg-red-950/95 overflow-hidden h-[38px] flex items-center"
    >
      {/* Contrôle Pause/Lecture accessible au clavier et au tactile */}
      <button
        type="button"
        onClick={togglePause}
        aria-label={
          isPaused
            ? 'Reprendre le défilement des matchs urgents'
            : 'Mettre en pause le défilement des matchs urgents'
        }
        aria-pressed={isPaused}
        className="relative z-30 flex-shrink-0 ml-2 mr-1 p-1.5 rounded-full bg-red-900/80 hover:bg-red-800 text-red-100 border border-red-700/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        {isPaused ? (
          <Play className="w-3 h-3" aria-hidden="true" />
        ) : (
          <Pause className="w-3 h-3" aria-hidden="true" />
        )}
      </button>

      {/* Piste de défilement requestAnimationFrame avec pause au hover sur PC */}
      <div className="relative flex-1 overflow-hidden h-full flex items-center">
        {/* Fondu de bord gauche */}
        <div
          className="absolute left-0 top-0 bottom-0 w-8 md:w-16 bg-gradient-to-r from-red-950 to-transparent z-20 pointer-events-none"
          aria-hidden="true"
        />

        {/* Fondu de bord droit */}
        <div
          className="absolute right-0 top-0 bottom-0 w-8 md:w-16 bg-gradient-to-l from-red-950 to-transparent z-20 pointer-events-none"
          aria-hidden="true"
        />

        <div
          ref={trackRef}
          className="flex items-center will-change-transform"
          onMouseEnter={() => {
            if (
              typeof window !== 'undefined' &&
              window.matchMedia('(hover: hover) and (pointer: fine)').matches
            ) {
              hoverPausedRef.current = true;
            }
          }}
          onMouseLeave={() => {
            hoverPausedRef.current = false;
          }}
        >
          {/* Copie 1 (mesurée pour la largeur) */}
          <div ref={copyRef} className="flex items-center flex-shrink-0">
            {urgentGames.map((game, idx) => (
              <TickerItem key={`a-${game.id}-${idx}`} game={game} onNavigate={handleNavigate} />
            ))}
          </div>

          {/* Copie 2 (clone pour boucle infinie transparente, non focusable au clavier) */}
          <div className="flex items-center flex-shrink-0" aria-hidden="true">
            {urgentGames.map((game, idx) => (
              <TickerItem
                key={`b-${game.id}-${idx}`}
                game={game}
                onNavigate={handleNavigate}
                tabIndex={-1}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
});

MatchTicker.displayName = 'MatchTicker';

export default MatchTicker;
