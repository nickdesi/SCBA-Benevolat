import { afterEach, describe, expect, it, vi } from 'vitest';
import { findLogoContentBounds, trimLogoImage } from './logoTrim';

const makeBuffer = (
  width: number,
  height: number,
  fill: [number, number, number, number] = [255, 255, 255, 255],
): Uint8ClampedArray => {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    buf[i * 4] = fill[0];
    buf[i * 4 + 1] = fill[1];
    buf[i * 4 + 2] = fill[2];
    buf[i * 4 + 3] = fill[3];
  }
  return buf;
};

const fillRect = (
  buf: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: [number, number, number, number],
) => {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * width + x) * 4;
      buf[i] = rgba[0];
      buf[i + 1] = rgba[1];
      buf[i + 2] = rgba[2];
      buf[i + 3] = rgba[3];
    }
  }
};

describe('findLogoContentBounds', () => {
  it('trims large white margins around a centered crest', () => {
    const buf = makeBuffer(100, 100, [255, 255, 255, 255]);
    fillRect(buf, 100, 25, 20, 74, 79, [20, 50, 180, 255]);

    const bounds = findLogoContentBounds(buf, 100, 100);
    expect(bounds).toEqual({
      left: 0.25,
      top: 0.2,
      width: 0.5,
      height: 0.6,
    });
  });

  it('trims transparent margins and keeps colored content', () => {
    const buf = makeBuffer(100, 100, [0, 0, 0, 0]);
    fillRect(buf, 100, 30, 30, 69, 69, [200, 30, 30, 255]);

    const bounds = findLogoContentBounds(buf, 100, 100);
    expect(bounds).toEqual({
      left: 0.3,
      top: 0.3,
      width: 0.4,
      height: 0.4,
    });
  });

  it('returns null when the logo already fills almost the whole canvas', () => {
    const buf = makeBuffer(100, 100, [255, 255, 255, 255]);
    fillRect(buf, 100, 1, 1, 98, 98, [0, 60, 160, 255]);

    expect(findLogoContentBounds(buf, 100, 100)).toBeNull();
  });

  it('returns null for blank white or transparent images', () => {
    expect(findLogoContentBounds(makeBuffer(20, 20, [255, 255, 255, 255]), 20, 20)).toBeNull();
    expect(findLogoContentBounds(makeBuffer(20, 20, [0, 0, 0, 0]), 20, 20)).toBeNull();
  });
});

describe('trimLogoImage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('crops from an intermediate rasterized canvas instead of calling 9-arg drawImage on img (SVG safe)', () => {
    const drawCalls: Array<{ target: string; args: unknown[] }> = [];
    let canvasCount = 0;
    const createdCanvases: Array<{
      id: string;
      width: number;
      height: number;
      getContext: () => {
        imageSmoothingEnabled: boolean;
        imageSmoothingQuality: string;
        drawImage: (...args: unknown[]) => void;
        getImageData: (x: number, y: number, w: number, h: number) => { data: Uint8ClampedArray };
      };
      toDataURL: () => string;
    }> = [];

    vi.stubGlobal('document', {
      createElement: () => {
        const id = canvasCount++ === 0 ? 'renderCanvas' : 'outCanvas';
        const canvas = {
          id,
          width: 0,
          height: 0,
          getContext: () => ({
            imageSmoothingEnabled: false,
            imageSmoothingQuality: 'low',
            drawImage: (...args: unknown[]) => {
              drawCalls.push({ target: id, args });
            },
            getImageData: (_x: number, _y: number, w: number, h: number) => {
              const buf = makeBuffer(w, h, [0, 0, 0, 0]);
              fillRect(
                buf,
                w,
                Math.floor(w * 0.2),
                Math.floor(h * 0.2),
                Math.floor(w * 0.8),
                Math.floor(h * 0.8),
                [227, 6, 19, 255],
              );
              return { data: buf };
            },
          }),
          toDataURL: () => 'data:image/png;base64,TRIMMED',
        };
        createdCanvases.push(canvas);
        return canvas;
      },
    });

    const mockImg = { naturalWidth: 204, naturalHeight: 255 } as HTMLImageElement;
    const result = trimLogoImage(mockImg, '/api/v1/assets/scabb-svg-test');

    expect(result).toBe('data:image/png;base64,TRIMMED');
    expect(drawCalls).toHaveLength(2);
    // First call: 5-arg drawImage on img -> renderCanvas
    expect(drawCalls[0].target).toBe('renderCanvas');
    expect(drawCalls[0].args[0]).toBe(mockImg);
    expect(drawCalls[0].args).toHaveLength(5);
    // Second call: 9-arg drawImage from renderCanvas (NOT mockImg) -> outCanvas
    expect(drawCalls[1].target).toBe('outCanvas');
    expect(drawCalls[1].args[0]).toBe(createdCanvases[0]);
    expect(drawCalls[1].args[0]).not.toBe(mockImg);
    expect(drawCalls[1].args).toHaveLength(9);
  });
});
