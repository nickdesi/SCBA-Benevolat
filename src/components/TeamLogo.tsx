import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getCachedTrimmedLogo, trimLogoImage } from '../utils/logoTrim';

interface TeamLogoProps {
  src: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  onError?: () => void;
}

/**
 * Displays a team logo cleanly without clipping tightly cropped badges
 * or shrinking logos that carry large built-in white/transparent margins.
 */
const TeamLogo: React.FC<TeamLogoProps> = ({ src, alt, className, loading, onError }) => {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [trimmedEntry, setTrimmedEntry] = useState<{ source: string; trimmed: string } | null>(
    null,
  );

  const processImage = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img || src.startsWith('data:') || getCachedTrimmedLogo(src) !== undefined) return;
      const trimmed = trimLogoImage(img, src);
      if (trimmed) {
        setTrimmedEntry((prev) =>
          prev?.source === src && prev.trimmed === trimmed ? prev : { source: src, trimmed },
        );
      }
    },
    [src],
  );

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      processImage(img);
    }
  }, [processImage]);

  const cachedTrimmed = getCachedTrimmedLogo(src);
  const displaySrc = trimmedEntry?.source === src ? trimmedEntry.trimmed : (cachedTrimmed ?? src);

  return (
    <img
      ref={imgRef}
      src={displaySrc}
      alt={alt}
      className={className}
      loading={loading}
      onLoad={(e) => processImage(e.currentTarget)}
      onError={onError}
    />
  );
};

export default TeamLogo;
