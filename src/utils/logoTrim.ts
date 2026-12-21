export interface NormalizedCropBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

const ALPHA_THRESHOLD = 24;
const WHITE_THRESHOLD = 242;
const MIN_TRIM_FRACTION = 0.08;
const MIN_RASTER_SIZE = 256;
const MAX_RASTER_SIZE = 512;
const MAX_OUTPUT_SIZE = 256;

const trimmedLogoCache = new Map<string, string | null>();

/**
 * Computes the normalized bounding box of visible (non-transparent, non-near-white)
 * pixels inside an RGBA buffer composited over a white card background.
 * Returns null if the image is blank or already fills most of its frame.
 */
export function findLogoContentBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): NormalizedCropBounds | null {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    return null;
  }

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = rowOffset + x * 4;
      const a = data[i + 3];
      if (a <= ALPHA_THRESHOLD) continue;

      const alpha = a / 255;
      const br = data[i] * alpha + 255 * (1 - alpha);
      const bg = data[i + 1] * alpha + 255 * (1 - alpha);
      const bb = data[i + 2] * alpha + 255 * (1 - alpha);

      if (br < WHITE_THRESHOLD || bg < WHITE_THRESHOLD || bb < WHITE_THRESHOLD) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const trimmedFraction = 1 - (cropW * cropH) / (width * height);

  if (trimmedFraction < MIN_TRIM_FRACTION) {
    return null;
  }

  return {
    left: minX / width,
    top: minY / height,
    width: cropW / width,
    height: cropH / height,
  };
}

export function getCachedTrimmedLogo(src: string): string | null | undefined {
  return trimmedLogoCache.get(src);
}

/**
 * Generates and caches a trimmed PNG data URL for a same-origin logo image that
 * has built-in transparent or white margins. Returns null when trimming is not
 * needed or unavailable (e.g. cross-origin canvas taint).
 */
export function trimLogoImage(img: HTMLImageElement, cacheKey: string): string | null {
  if (trimmedLogoCache.has(cacheKey)) {
    return trimmedLogoCache.get(cacheKey) ?? null;
  }

  const natW = img.naturalWidth;
  const natH = img.naturalHeight;
  if (!natW || !natH || typeof document === 'undefined') {
    return null;
  }

  try {
    // Always rasterize the full image once with the 5-arg drawImage form before cropping.
    // Calling 9-arg drawImage directly on viewBox-only SVGs (no width/height attrs) causes
    // browsers to render the logo at the wrong scale in the top-left corner.
    const maxDim = Math.max(natW, natH);
    const renderScale =
      maxDim < MIN_RASTER_SIZE
        ? Math.min(2, MIN_RASTER_SIZE / maxDim)
        : Math.min(1, MAX_RASTER_SIZE / maxDim);
    const renderW = Math.max(1, Math.round(natW * renderScale));
    const renderH = Math.max(1, Math.round(natH * renderScale));

    const renderCanvas = document.createElement('canvas');
    renderCanvas.width = renderW;
    renderCanvas.height = renderH;
    const renderCtx = renderCanvas.getContext('2d', { willReadFrequently: true });
    if (!renderCtx) {
      trimmedLogoCache.set(cacheKey, null);
      return null;
    }

    renderCtx.imageSmoothingEnabled = true;
    renderCtx.imageSmoothingQuality = 'high';
    renderCtx.drawImage(img, 0, 0, renderW, renderH);
    const imageData = renderCtx.getImageData(0, 0, renderW, renderH);
    const bounds = findLogoContentBounds(imageData.data, renderW, renderH);

    if (!bounds) {
      trimmedLogoCache.set(cacheKey, null);
      return null;
    }

    const sx = Math.max(0, Math.floor(bounds.left * renderW));
    const sy = Math.max(0, Math.floor(bounds.top * renderH));
    const sw = Math.min(renderW - sx, Math.ceil(bounds.width * renderW));
    const sh = Math.min(renderH - sy, Math.ceil(bounds.height * renderH));

    if (sw <= 0 || sh <= 0) {
      trimmedLogoCache.set(cacheKey, null);
      return null;
    }

    const outScale = Math.min(1, MAX_OUTPUT_SIZE / Math.max(sw, sh));
    const outW = Math.max(1, Math.round(sw * outScale));
    const outH = Math.max(1, Math.round(sh * outScale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) {
      trimmedLogoCache.set(cacheKey, null);
      return null;
    }

    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(renderCanvas, sx, sy, sw, sh, 0, 0, outW, outH);

    const dataUrl = outCanvas.toDataURL('image/png');
    trimmedLogoCache.set(cacheKey, dataUrl);
    return dataUrl;
  } catch {
    // Cross-origin image or canvas restriction: gracefully fall back to the raw logo URL.
    trimmedLogoCache.set(cacheKey, null);
    return null;
  }
}
