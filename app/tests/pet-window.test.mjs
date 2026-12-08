import { describe, expect, it } from 'vitest';
import {
  PET_BASE_SIZE,
  clampPetScale,
  constrainPetPosition,
  keepBottomRight,
  nextPetDragPosition,
  petScaleForSize,
  petSizeForScale,
} from '../electron/pet-window.mjs';

describe('desktop pet window sizing', () => {
  it('clamps invalid and out-of-range scale values', () => {
    expect(clampPetScale('not-a-number')).toBe(1);
    expect(clampPetScale(0.2)).toBe(0.5);
    expect(clampPetScale(2)).toBe(1);
  });

  it('keeps the renderer viewport proportional to the zoom factor', () => {
    expect(petSizeForScale(1)).toEqual(PET_BASE_SIZE);
    expect(petSizeForScale(0.5)).toEqual({ width: 250, height: 180 });
    expect(petScaleForSize(400, 288)).toBe(0.8);
  });

  it('keeps the pet anchored at its bottom-right corner while scaling', () => {
    expect(keepBottomRight(
      { x: 1000, y: 600, width: 500, height: 360 },
      { width: 400, height: 288 },
    )).toEqual({ x: 1100, y: 672, width: 400, height: 288 });
  });

  it('does not accumulate size or position drift across repeated scale round-trips', () => {
    const original = { x: 1000, y: 600, width: 500, height: 360 };
    let bounds = original;
    for (let cycle = 0; cycle < 20; cycle += 1) {
      bounds = keepBottomRight(bounds, petSizeForScale(0.5));
      bounds = keepBottomRight(bounds, petSizeForScale(0.8));
      bounds = keepBottomRight(bounds, petSizeForScale(1));
    }
    expect(bounds).toEqual(original);
  });

  it('round-trips fractional scales without turning a move into a resize', () => {
    for (const scale of [0.5, 0.8, 1]) {
      const size = petSizeForScale(scale);
      expect(petScaleForSize(size.width, size.height)).toBeCloseTo(scale, 2);
      const moved = { x: -340, y: 120, ...size };
      expect(moved).toMatchObject({ width: size.width, height: size.height });
    }
  });

  it('uses incremental cursor deltas so holding still cannot drift and upward drag remains available', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
    const bounds = { x: 1400, y: 700, width: 400, height: 288 };
    expect(nextPetDragPosition(bounds, { x: 1600, y: 850 }, { x: 1600, y: 850 }, workArea)).toEqual({ x: 1400, y: 700 });
    expect(nextPetDragPosition(bounds, { x: 1600, y: 850 }, { x: 1600, y: 750 }, workArea)).toEqual({ x: 1400, y: 600 });
    expect(nextPetDragPosition(bounds, { x: 1600, y: 850 }, { x: 1640, y: 870 }, workArea)).toEqual({ x: 1440, y: 720 });
  });

  it('keeps a draggable pet reachable inside the active work area', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
    const size = { width: 500, height: 360 };
    expect(constrainPetPosition({ x: -900, y: -100 }, size, workArea)).toEqual({ x: -420, y: 0 });
    expect(constrainPetPosition({ x: 2200, y: 1400 }, size, workArea)).toEqual({ x: 1840, y: 960 });
  });

  it('handles displays with negative desktop coordinates', () => {
    const leftDisplay = { x: -1920, y: -200, width: 1920, height: 1080 };
    const size = petSizeForScale(1);
    expect(constrainPetPosition({ x: -3000, y: -500 }, size, leftDisplay)).toEqual({ x: -2340, y: -200 });
    expect(constrainPetPosition({ x: 200, y: 1200 }, size, leftDisplay)).toEqual({ x: -80, y: 800 });
  });
});
