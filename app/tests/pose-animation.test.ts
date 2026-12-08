import { describe, expect, it } from 'vitest';
import { POSE_ANIMATION } from '../src/poseAnimation';

describe('pet emotion animation phases', () => {
  it('raises the thinking hand once and sustains only chin-held frames', () => {
    expect(POSE_ANIMATION.thinking.entry?.frames).toEqual([0, 1, 2]);
    expect(POSE_ANIMATION.thinking.sustain.frames).toEqual([2, 3]);
  });

  it('does not repeatedly change the main concerned, shy or annoyed gesture', () => {
    expect(POSE_ANIMATION.concerned.sustain.frames).toEqual([3]);
    expect(POSE_ANIMATION.shy.sustain.frames).toEqual([3, 4]);
    expect(POSE_ANIMATION.annoyed.sustain.frames).toEqual([2]);
  });

  it('keeps sleepy as a complete repeating cycle', () => {
    expect(POSE_ANIMATION.sleepy.entry).toBeUndefined();
    expect(POSE_ANIMATION.sleepy.sustain.frames).toEqual([0, 1, 2, 3, 4, 5]);
    expect(POSE_ANIMATION.sleepy.oneShot).not.toBe(true);
  });
});
