import { describe, expect, it } from 'vitest';
import { PET_VISUAL_LEFT, POSE_PHASES, resolvePetFrame, type PetFrameStyle } from '../src/petFrames';
import type { PetActivity, PetPose, PetVisualState } from '../src/types';

const poses = [
  'idle', 'greeting', 'listening', 'thinking', 'happy', 'cheer',
  'concerned', 'comfort', 'shy', 'surprised', 'sleepy', 'annoyed',
] as const satisfies readonly PetPose[];

const state = (pose: PetPose = 'idle', activity: PetActivity = 'stationary'): PetVisualState => ({ pose, activity, version: 1 });
const anchors = (frame: PetFrameStyle) => ({ baseline: frame.baseline + frame.shiftY, rootX: frame.rootX + frame.shiftX });

describe('pet sprite frame mapping', () => {
  it('maps every visual pose to six unique frames on its own 3x2 sheet', () => {
    for (const pose of poses) {
      const frames = POSE_PHASES.map((phase) => resolvePetFrame(state(pose), phase));
      expect(frames.map((frame) => frame.name)).toEqual(POSE_PHASES.map((phase) => `${pose}-${phase}`));
      expect(new Set(frames.map((frame) => frame.backgroundPosition)).size).toBe(6);
      expect(frames.every((frame) => frame.sheet === pose && frame.backgroundSize === '300% 200%')).toBe(true);
      expect(frames.every((frame) => frame.visualLeft === PET_VISUAL_LEFT[pose])).toBe(true);
    }
  });

  it('keeps all pose frames on baked root/ground anchors with no runtime correction', () => {
    const frames = poses.flatMap((pose) => POSE_PHASES.map((phase) => resolvePetFrame(state(pose), phase)));
    for (const frame of frames) {
      expect(anchors(frame)).toEqual({ baseline: 202, rootX: 107 });
      expect(frame.shiftX).toBe(0);
      expect(frame.shiftY).toBe(0);
    }
  });

  it('renders dragging as idle without leaking locomotion transforms', () => {
    for (const pose of poses) {
      const frame = resolvePetFrame(state(pose, 'dragging'), 4);
      expect(frame).toMatchObject({ name: 'idle-4', sheet: 'idle', flip: 1 });
    }
  });
});
