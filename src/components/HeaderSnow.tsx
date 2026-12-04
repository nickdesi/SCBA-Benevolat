import React, { memo } from 'react';

const FLAKE_COUNT = 36;

export const isSnowSeason = (date: Date = new Date()): boolean => date.getMonth() === 11;

// Deterministic pseudo-random values keep renders stable (no Math.random in render).
const seeded = (i: number, salt: number) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

const FLAKES = Array.from({ length: FLAKE_COUNT }, (_, i) => ({
  left: seeded(i, 1) * 100,
  size: 2 + seeded(i, 2) * 3.5,
  duration: 6 + seeded(i, 3) * 8,
  delay: -seeded(i, 4) * 14,
  drift: (seeded(i, 5) - 0.5) * 40,
  opacity: 0.45 + seeded(i, 6) * 0.5,
  top: seeded(i, 7) * 100,
}));

const HeaderSnow: React.FC = memo(() => {
  if (!isSnowSeason()) return null;

  return (
    <div aria-hidden="true" className="header-snow">
      {FLAKES.map((f, i) => (
        <span
          key={i}
          className="header-snowflake"
          style={
            {
              left: `${f.left}%`,
              width: `${f.size}px`,
              height: `${f.size}px`,
              opacity: f.opacity,
              animationDuration: `${f.duration}s`,
              animationDelay: `${f.delay}s`,
              '--snow-drift': `${f.drift}px`,
              '--snow-top': `${f.top}%`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
});

HeaderSnow.displayName = 'HeaderSnow';

export default HeaderSnow;
