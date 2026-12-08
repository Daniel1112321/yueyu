import type { PetPose } from './types';
import type { PosePhase } from './petFrames';

export type PoseAnimationStage = {
  frames: readonly PosePhase[];
  delays: readonly number[];
};

export type PoseAnimationProfile = {
  entry?: PoseAnimationStage;
  sustain: PoseAnimationStage;
  oneShot?: boolean;
};

const stage = (frames: readonly PosePhase[], delays: readonly number[]): PoseAnimationStage => ({ frames, delays });

export const POSE_ANIMATION: Record<PetPose, PoseAnimationProfile> = {
  idle: { sustain: stage([0, 1, 4, 5], [900, 760, 980, 820]) },
  greeting: { sustain: stage([0, 1, 2, 3, 4, 5], [190, 170, 180, 210, 240, 700]), oneShot: true },
  listening: { sustain: stage([2], [1000]) },

  // Deliberate gestures play once. Sustained frames keep the main pose fixed
  // and only use artwork where the remaining change reads as a local motion.
  thinking: {
    entry: stage([0, 1, 2], [220, 260, 900]),
    sustain: stage([2, 3], [1_150, 560]),
  },
  happy: {
    entry: stage([0, 1, 2], [220, 230, 620]),
    sustain: stage([2, 3, 4, 5], [620, 360, 760, 420]),
  },
  cheer: { sustain: stage([0, 1, 2, 3, 4, 5], [150, 140, 150, 180, 220, 650]), oneShot: true },
  concerned: {
    entry: stage([0, 1, 2, 3], [300, 340, 420, 1_100]),
    sustain: stage([3], [1_600]),
  },
  comfort: {
    entry: stage([0, 1, 2, 3], [250, 300, 460, 920]),
    sustain: stage([3, 4], [980, 620]),
  },
  shy: {
    entry: stage([0, 1, 2, 3], [260, 320, 600, 920]),
    sustain: stage([3, 4], [860, 420]),
  },
  surprised: { sustain: stage([0, 1, 2, 3, 4, 5], [120, 130, 160, 210, 280, 650]), oneShot: true },
  sleepy: { sustain: stage([0, 1, 2, 3, 4, 5], [560, 620, 720, 600, 680, 820]) },
  annoyed: {
    entry: stage([0, 1, 2], [250, 320, 900]),
    sustain: stage([2], [1_600]),
  },
};
