import { describe, expect, it } from 'vitest';
import { normalizeProactivePlan, PROACTIVE_POSES } from '../electron/proactive-plan.mjs';

describe('reasoned proactive emotion', () => {
  it('accepts every conversational emotion only when a reason and message exist', () => {
    for (const pose of PROACTIVE_POSES) {
      expect(normalizeProactivePlan({ message: '想和你说句话🙂', reason: '傍晚想起了近期话题', pose })).toEqual({ message: '想和你说句话🙂', reason: '傍晚想起了近期话题', pose });
    }
    expect(normalizeProactivePlan({ message: '无缘无故', pose: 'annoyed' })).toBeNull();
  });

  it('uses greeting for an unknown but otherwise valid pose', () => {
    expect(normalizeProactivePlan({ message: '晚上好', reason: '到了晚上', pose: 'walking' })?.pose).toBe('greeting');
  });
});
