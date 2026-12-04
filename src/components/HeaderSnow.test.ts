import { describe, expect, it } from 'vitest';
import { isSnowSeason } from './HeaderSnow';

describe('isSnowSeason', () => {
  it('is active only in December', () => {
    expect(isSnowSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isSnowSeason(new Date(2026, 11, 31, 23, 59))).toBe(true);
    expect(isSnowSeason(new Date(2026, 10, 30))).toBe(false);
    expect(isSnowSeason(new Date(2027, 0, 1))).toBe(false);
  });
});
