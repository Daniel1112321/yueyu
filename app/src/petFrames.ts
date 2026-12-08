import type { PetPose, PetVisualState } from './types';
export type PosePhase = 0 | 1 | 2 | 3 | 4 | 5;
export type PetFrameName = `${PetPose}-${PosePhase}`;

export interface PetFrameStyle {
  name: PetFrameName;
  backgroundPosition: string;
  backgroundSize: string;
  shiftX: 0;
  shiftY: 0;
  flip: 1 | -1;
  sheet: PetPose;
  baseline: 202;
  rootX: 107;
  visualLeft: number;
}

const POSE_POSITIONS = ['0% 0%', '50% 0%', '100% 0%', '0% 100%', '50% 100%', '100% 100%'] as const;
export const POSE_PHASES = [0, 1, 2, 3, 4, 5] as const;
export const ONE_SHOT_POSES = new Set<PetPose>(['greeting', 'cheer', 'surprised']);

// These are state-row envelopes, not per-frame alpha bounds. Keeping the
// bubble on the row envelope prevents a waving sleeve from making it vibrate.
export const PET_VISUAL_LEFT: Record<PetPose, number> = {
  idle: 47, greeting: 37, listening: 46, thinking: 48, happy: 45, cheer: 37,
  concerned: 48, comfort: 35, shy: 46, surprised: 44, sleepy: 46, annoyed: 49,
};

export function resolvePetFrame(state: PetVisualState, posePhase: PosePhase): PetFrameStyle {
  const pose = state.activity === 'dragging' ? 'idle' : state.pose;
  return {
    name: `${pose}-${posePhase}`,
    backgroundPosition: POSE_POSITIONS[posePhase],
    backgroundSize: '300% 200%',
    shiftX: 0,
    shiftY: 0,
    flip: 1,
    sheet: pose,
    baseline: 202,
    rootX: 107,
    visualLeft: PET_VISUAL_LEFT[pose],
  };
}
