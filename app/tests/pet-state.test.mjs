import { describe, expect, it, vi } from 'vitest';
import { ambientEmotionDelay, chooseAmbientEmotion, emotionExpressionInstruction, PetStateController, PET_STATE_PRIORITY, fallbackEmotionClassification, normalizeEmotionClassification, shouldReplyBeforeDraft } from '../electron/pet-state.mjs';

describe('pet visual state controller', () => {
  it('resolves priorities and ignores stale timers', () => {
    vi.useFakeTimers();
    const emitted = [];
    const controller = new PetStateController({ emit: (state) => emitted.push(state), now: () => Date.now() });
    controller.request('reaction', { pose: 'happy', priority: PET_STATE_PRIORITY.reaction, duration: 2200 });
    controller.request('reaction', { pose: 'comfort', priority: PET_STATE_PRIORITY.reaction, duration: 3000 });
    vi.advanceTimersByTime(2200);
    expect(controller.snapshot().pose).toBe('comfort');
    controller.request('drag', { activity: 'dragging', priority: PET_STATE_PRIORITY.dragging });
    expect(controller.snapshot().activity).toBe('dragging');
    controller.clear('drag');
    expect(controller.snapshot().pose).toBe('comfort');
    vi.advanceTimersByTime(800);
    expect(controller.snapshot().activity).toBe('stationary');
    expect(emitted.every((state, index) => index === 0 || state.version > emitted[index - 1].version)).toBe(true);
    controller.dispose();
    vi.useRealTimers();
  });

  it('normalizes model output and has deterministic language fallback', () => {
    expect(normalizeEmotionClassification({ pose: 'cheer', confidence: 3, intensity: -1 })).toEqual({ pose: 'cheer', confidence: 1, intensity: 0 });
    expect(normalizeEmotionClassification({ pose: 'invalid', confidence: 0.9, intensity: 0.4 }).pose).toBe('idle');
    expect(fallbackEmotionClassification('我终于通过考试了', '你做到了！').pose).toBe('cheer');
    expect(fallbackEmotionClassification('最近真的很难过', '我会陪着你').pose).toBe('comfort');
  });

  it('only bypasses draft waiting for emotions that call for an immediate response', () => {
    expect(shouldReplyBeforeDraft(fallbackEmotionClassification('我真的要崩溃了', ''))).toBe(true);
    expect(shouldReplyBeforeDraft(fallbackEmotionClassification('这件事烦死我了', ''))).toBe(true);
    expect(shouldReplyBeforeDraft(fallbackEmotionClassification('我有点害羞', ''))).toBe(false);
    expect(shouldReplyBeforeDraft(fallbackEmotionClassification('我好困', ''))).toBe(false);
  });

  it('varies quiet-time emotions by time, personality, recent chat, and repetition', () => {
    const sample = (options) => Array.from({ length: 1_000 }, (_, index) => chooseAmbientEmotion({ ...options, random: () => index / 1_000 }));
    const daytime = sample({ hour: 14 });
    const lateNight = sample({ hour: 1 });
    expect(daytime.filter((pose) => pose === 'sleepy').length).toBeLessThan(30);
    expect(lateNight.filter((pose) => pose === 'sleepy').length).toBeGreaterThan(daytime.filter((pose) => pose === 'sleepy').length);
    expect(sample({ hour: 14, personality: '热情乐观、行动力强' }).filter((pose) => ['happy', 'cheer', 'surprised'].includes(pose)).length)
      .toBeGreaterThan(daytime.filter((pose) => ['happy', 'cheer', 'surprised'].includes(pose)).length);
    expect(sample({ hour: 20, recentPose: 'comfort' }).filter((pose) => ['comfort', 'concerned'].includes(pose)).length)
      .toBeGreaterThan(sample({ hour: 20 }).filter((pose) => ['comfort', 'concerned'].includes(pose)).length);
    expect(chooseAmbientEmotion({ excludedPoses: ['greeting', 'happy'], random: () => 0 })).not.toMatch(/greeting|happy/u);
  });

  it('spaces ambient cues between 55 and 150 seconds', () => {
    expect(ambientEmotionDelay(() => 0)).toBe(55_000);
    expect(ambientEmotionDelay(() => 1)).toBe(150_000);
  });

  it('turns character emotion into restrained language guidance', () => {
    const annoyed = emotionExpressionInstruction({ pose: 'annoyed', intensity: 0.72 });
    expect(annoyed).toContain('更短、更直接');
    expect(annoyed).toContain('不要直接复述情绪标签');
    expect(annoyed).toContain('绝不能迁怒用户');
    expect(emotionExpressionInstruction({ pose: 'idle', intensity: 1 })).toBe('');
    expect(emotionExpressionInstruction({ pose: 'happy', intensity: 0.1 })).toBe('');
  });
});
