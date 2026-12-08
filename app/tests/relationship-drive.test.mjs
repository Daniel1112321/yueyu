import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RELATIONSHIP_STATE,
  deriveRelationshipState,
  evolveRelationshipState,
  inferRelationshipEvents,
  relationshipDriveInstruction,
  relationshipDrives,
} from '../electron/relationship-drive.mjs';

describe('relationship desire system', () => {
  it('extracts high-confidence relationship events without a model call', () => {
    const affection = inferRelationshipEvents({ userText: '我真的很喜欢你', userMessageId: 'u1', now: new Date('2026-08-05T10:00:00Z') });
    const conflict = inferRelationshipEvents({ userText: '我有点生你的气', userMessageId: 'u2' });
    expect(affection).toEqual([expect.objectContaining({ type: 'affection_expressed', sourceMessageIds: ['u1'] })]);
    expect(conflict).toEqual([expect.objectContaining({ type: 'conflict', sourceMessageIds: ['u2'] })]);
    expect(inferRelationshipEvents({ userText: '今天吃了一碗面', userMessageId: 'u3' })).toEqual([]);
  });

  it('changes slowly through ordinary interaction and responds more to intimacy and trust', () => {
    const ordinary = evolveRelationshipState(DEFAULT_RELATIONSHIP_STATE, '今天吃了面');
    const intimate = evolveRelationshipState(DEFAULT_RELATIONSHIP_STATE, '我很喜欢你，只告诉你这些心里话');
    expect(ordinary.affinity).toBeGreaterThan(DEFAULT_RELATIONSHIP_STATE.affinity);
    expect(intimate.affinity).toBeGreaterThan(ordinary.affinity);
    expect(intimate.trust).toBeGreaterThan(ordinary.trust);
    expect(intimate.intimacy).toBeGreaterThan(ordinary.intimacy);
  });

  it('raises attachment and disclosure while lowering flirt sensitivity as closeness grows', () => {
    const early = relationshipDrives(DEFAULT_RELATIONSHIP_STATE);
    const close = relationshipDrives({ affinity: 0.88, trust: 0.82, intimacy: 0.76, interactionCount: 300 });
    expect(close.attachment).toBeGreaterThan(early.attachment);
    expect(close.disclosure).toBeGreaterThan(early.disclosure);
    expect(close.flirtSensitivity).toBeLessThan(early.flirtSensitivity);
  });

  it('builds role-safe behavioral guidance without exposing scores or permitting coercion', () => {
    const state = deriveRelationshipState(['你好', '我相信你', '我喜欢你', '只告诉你一个秘密']);
    const instruction = relationshipDriveInstruction(state);
    expect(instruction).toContain('倾诉欲');
    expect(instruction).toContain('暧昧敏感度');
    expect(instruction).toContain('不得命令、查岗、索要隐私');
    expect(instruction).toContain('不得向用户报数值');
  });
});
