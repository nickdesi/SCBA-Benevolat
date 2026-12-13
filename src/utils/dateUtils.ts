import type { Game } from '../types';
import { MONTH_MAP } from '../constants';

/**
 * Normalize a month string by removing diacritics for consistent matching
 */
const normalizeMonth = (str: string): string => {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, ''); // Remove diacritics
};

// ⚡ Bolt Optimization: Pre-compute normalized lookup tables and extract regex patterns
// to the module level to avoid redundant computation (e.g., O(N) searches) and
// re-compilation during repeated calls.
const NORMALIZED_MONTH_MAP: Record<string, number> = Object.fromEntries(
  Object.entries(MONTH_MAP).map(([key, value]) => [normalizeMonth(key), value]),
);

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const FRENCH_DATE_REGEX = /(\d{1,2})\s+([a-zA-ZéèêëàâäùûüôöîïçÉÈÊËÀÂÄÙÛÜÔÖÎÏÇ]+)(?:\s+(\d{4}))?/i;
const TIME_REGEX = /(\d{1,2})[hH:](\d{2})/;

/**
 * Parse a French date string like "Samedi 14 décembre 2024" or ISO format
 * Returns null if parsing fails
 */
export const parseFrenchDate = (dateStr: string, timeStr?: string): Date | null => {
  let day: number,
    month: number,
    year: number = new Date().getFullYear();
  let hours = 0,
    minutes = 0;

  // Format: ISO "YYYY-MM-DD"
  if (ISO_DATE_REGEX.test(dateStr)) {
    const parts = dateStr.split('-');
    year = parseInt(parts[0], 10);
    month = parseInt(parts[1], 10) - 1;
    day = parseInt(parts[2], 10);
  }
  // Format: "DD/MM/YYYY"
  else if (dateStr.includes('/')) {
    const parts = dateStr.split('/');
    day = parseInt(parts[0], 10);
    month = parseInt(parts[1], 10) - 1;
    year = parseInt(parts[2], 10) || year;
  }
  // Format: French "Jour XX mois YYYY" (e.g., "Samedi 14 décembre 2024")
  else {
    const frenchMatch = dateStr.match(FRENCH_DATE_REGEX);
    if (frenchMatch) {
      day = parseInt(frenchMatch[1], 10);
      const monthStr = normalizeMonth(frenchMatch[2]);

      // O(1) lookup instead of O(N) search
      month = NORMALIZED_MONTH_MAP[monthStr] ?? -1;

      if (month === -1) return null;
      if (frenchMatch[3]) {
        year = parseInt(frenchMatch[3], 10);
      }
    } else {
      return null;
    }
  }

  // Parse time if provided
  if (timeStr) {
    const timeMatch = timeStr.match(TIME_REGEX);
    if (timeMatch) {
      hours = parseInt(timeMatch[1], 10);
      minutes = parseInt(timeMatch[2], 10);
    }
  }

  const date = new Date(year, month, day, hours, minutes);
  return isNaN(date.getTime()) ? null : date;
};

/**
 * Convert a Date to ISO date string "YYYY-MM-DD"
 */
export const toISODateString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Get today's date in ISO format (local timezone)
 */
export const getTodayISO = (): string => {
  const today = new Date();
  return toISODateString(today);
};

/**
 * Get a sortable date value from a Game object
 * Returns ISO string for comparison, or far future for unparseable dates
 */
export const getGameDateValue = (game: Game): string => {
  // Use dateISO if available (new format)
  if (game.dateISO) return game.dateISO;

  // Fallback: parse display date for legacy games
  const parsed = parseFrenchDate(game.date);
  if (parsed) {
    return toISODateString(parsed);
  }

  return '9999-12-31'; // Far future for unparseable dates
};

/**
 * Get the 7 days of the week (Monday to Sunday) for a given date
 */
export const getDaysOfWeek = (date: Date): Date[] => {
  const start = new Date(date);
  const day = start.getDay();
  const diff = start.getDate() - day + (day === 0 ? -6 : 1); // adjust when day is sunday
  start.setDate(diff);

  const days: Date[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    days.push(d);
  }
  return days;
};

/**
 * Checks if a given date falls within the summer off-season.
 * Currently disabled: season 2026-2027 matches are already scheduled from August.
 */
export const isOffSeason = (_date: Date): boolean => {
  return false;
};

export type SeasonalBreak = 'winter' | 'summer' | null;

/**
 * Returns the seasonal break period used to contextualize the empty state
 * when no upcoming matches are currently scheduled.
 * - 'winter': Christmas / New Year break (Dec 10 – Jan 5)
 * - 'summer': Summer off-season (Jun 1 – Aug 31)
 */
export const getSeasonalBreak = (date: Date = new Date()): SeasonalBreak => {
  const month = date.getMonth(); // 0-indexed
  const day = date.getDate();

  if ((month === 11 && day >= 10) || (month === 0 && day <= 5)) {
    return 'winter';
  }
  if (month >= 5 && month <= 7) {
    return 'summer';
  }
  return null;
};

/**
 * Returns the ended and next season strings based on a given off-season date
 */
export const getSeasonInfo = (date: Date): { endedSeason: string; nextSeason: string } => {
  const year = date.getFullYear();
  return {
    endedSeason: `${year - 1}-${year}`,
    nextSeason: `${year}-${year + 1}`,
  };
};

/**
 * Returns the ISO date (YYYY-MM-DD) of the start of the active season for a given date.
 *
 * Season logic (basketball):
 * - Sep–Dec → season started Sep 1 of the current year
 * - Jan–May  → season started Sep 1 of the previous year (season still ongoing)
 * - Jun–Aug (off-season) → the UPCOMING season starts Sep 1 of the current year
 *
 * Used to scope volunteer stats to the current season so that past-season
 * registrations don't inflate the new season's counters.
 */
export const getSeasonStartISO = (date: Date = new Date()): string => {
  const year = date.getFullYear();
  const month = date.getMonth(); // 0-indexed
  let seasonStartYear: number;
  if (month >= 8) {
    // Sep–Dec: current season started this Sep
    seasonStartYear = year;
  } else if (month <= 4) {
    // Jan–May: current season started last Sep
    seasonStartYear = year - 1;
  } else {
    // Jun–Aug (off-season): upcoming season starts this Sep
    seasonStartYear = year;
  }
  const m = (9).toString().padStart(2, '0');
  const d = (1).toString().padStart(2, '0');
  return `${seasonStartYear}-${m}-${d}`;
};

/**
 * Condense a game date for mobile display.
 * Input: ISO "YYYY-MM-DD" or French long "Samedi 15 Novembre 2025"
 * Output: "Sam. 15 Nov." (compact, fits in a pill at 375px)
 */
const DAY_SHORT = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.'];
const MONTH_SHORT = [
  'Jan.',
  'Fév.',
  'Mar.',
  'Avr.',
  'Mai',
  'Jun.',
  'Jul.',
  'Aoû.',
  'Sep.',
  'Oct.',
  'Nov.',
  'Déc.',
];

// ⚡ Bolt Optimization: Cache to prevent redundant Date allocations and array re-declarations on every render
const formatDateShortCache = new Map<string, string>();

/**
 * Condense a game date for mobile display.
 * Input: ISO "YYYY-MM-DD" or French long "Samedi 15 Novembre 2025"
 * Output: "Sam. 15 Nov." (compact, fits in a pill at 375px)
 */
export const formatDateShort = (dateISO?: string, dateLong?: string): string => {
  if (!dateISO && !dateLong) return '';

  const cacheKey = `${dateISO ?? ''}|${dateLong ?? ''}`;
  const cached = formatDateShortCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  let result = dateLong ?? '';

  // Prefer ISO date (most reliable)
  if (dateISO && ISO_DATE_REGEX.test(dateISO)) {
    // ⚡ Bolt Optimization: Use string slicing to avoid array allocation overhead in render loops
    const year = +dateISO.substring(0, 4);
    const month = +dateISO.substring(5, 7);
    const day = +dateISO.substring(8, 10);
    const d = new Date(year, month - 1, day);
    if (!isNaN(d.getTime())) {
      result = `${DAY_SHORT[d.getDay()]} ${day} ${MONTH_SHORT[month - 1]}`;
    }
  } else if (dateLong) {
    const parsed = parseFrenchDate(dateLong);
    if (parsed) {
      result = `${DAY_SHORT[parsed.getDay()]} ${parsed.getDate()} ${MONTH_SHORT[parsed.getMonth()]}`;
    }
  }

  formatDateShortCache.set(cacheKey, result);
  return result;
};

/**
 * Calcule le délai relatif d'un match sous forme de libellé lisible :
 * "Aujourd'hui", "Demain", "Dans 2j", "Dans 3j", etc.
 * Basé sur les jours civils locaux pour éviter tout décalage horaire ou calcul d'heures erroné.
 */
export const getRelativeDateInfo = (
  dateISO?: string,
  todayISO: string = getTodayISO(),
): {
  diffDays: number;
  label: string;
  isToday: boolean;
  isTomorrow: boolean;
} => {
  if (!dateISO || !ISO_DATE_REGEX.test(dateISO)) {
    return { diffDays: 0, label: '', isToday: false, isTomorrow: false };
  }

  // ⚡ Bolt Optimization: Use string slicing to avoid array allocation overhead in render loops
  const tY = +todayISO.substring(0, 4);
  const tM = +todayISO.substring(5, 7);
  const tD = +todayISO.substring(8, 10);
  const gY = +dateISO.substring(0, 4);
  const gM = +dateISO.substring(5, 7);
  const gD = +dateISO.substring(8, 10);
  const today = new Date(tY, tM - 1, tD);
  const gameDate = new Date(gY, gM - 1, gD);

  const diffDays = Math.round((gameDate.getTime() - today.getTime()) / (24 * 3600 * 1000));

  let label: string;
  if (diffDays < 0) {
    label = 'Terminé';
  } else if (diffDays === 0) {
    label = "Aujourd'hui";
  } else if (diffDays === 1) {
    label = 'Demain';
  } else if (diffDays === 2) {
    label = 'Dans 2j';
  } else {
    label = `Dans ${diffDays}j`;
  }

  return {
    diffDays,
    label,
    isToday: diffDays === 0,
    isTomorrow: diffDays === 1,
  };
};

/**
 * Vérifie si un match du jour est déjà terminé (coup d'envoi + 2h30 écoulé).
 */
export const isGamePast = (
  dateISO?: string,
  timeStr?: string,
  now: Date = new Date(),
  todayISOParam?: string,
): boolean => {
  if (!dateISO || !ISO_DATE_REGEX.test(dateISO)) return false;
  const todayISO = todayISOParam ?? toISODateString(now);

  if (dateISO < todayISO) return true;
  if (dateISO > todayISO) return false;

  // Même jour : vérification avec l'heure de coup d'envoi + buffer de 2h30
  if (!timeStr) return false;
  const match = timeStr.match(TIME_REGEX);
  if (!match) return false;

  const hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const gameEndTime = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    hours + 2,
    minutes + 30,
  );
  return now.getTime() > gameEndTime.getTime();
};
