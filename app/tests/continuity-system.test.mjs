import { describe, expect, it, vi } from 'vitest';
import { MemoryEngine } from '../electron/memory.mjs';
import {
  DEFAULT_RELATIONSHIP_STATE, applyRelationshipEvents, normalizeRelationshipEvents,
  selectDesireActivation,
} from '../electron/relationship-drive.mjs';
import { parseMesExample, selectMesExamples } from '../electron/grounding.mjs';

describe('character continuity system', () => {
  it('merges exact duplicate topic summaries into the preferred canonical topic', () => {
    const rows = [
      { id: 'legacy', companion_id: 'c1', kind: 'profile', summary: '用户喜欢雕刻橡皮图章。', normalized_key: 'legacy:profile:profile:birthday', locked: 0, member_count: 1 },
      { id: 'explicit', companion_id: 'c1', kind: 'profile', summary: '用户喜欢雕刻橡皮图章。', normalized_key: 'explicit:profile:birthday', locked: 0, member_count: 1 },
    ];
    const db = { activeMemoryClusterRows: () => rows, mergeMemoryClusters: vi.fn(() => true) };
    const engine = new MemoryEngine(db, '', { completeJson: vi.fn() });
    expect(engine.consolidateDuplicateClusters('c1')).toEqual(['explicit', 'legacy']);
    expect(db.mergeMemoryClusters).toHaveBeenCalledWith('explicit', 'legacy');
  });

  it('places explicit profile facts into a visible topic immediately', () => {
    let stored = null; let cluster = null;
    const db = {
      getSession: () => ({ id: 's1', companionId: 'c1' }),
      memoryRows: () => stored ? [stored] : [],
      upsertMemory: vi.fn((value) => { stored = { id: 'memory-1', companion_id: value.companionId, normalized_key: value.normalizedKey, content: value.content, status: 'active', locked: 0, cluster_id: null }; return stored.id; }),
      upsertMemoryCluster: vi.fn((value) => { cluster = value; return 'cluster-1'; }),
      assignMemoryCluster: vi.fn((memoryId, clusterId) => { stored.cluster_id = clusterId; }),
    };
    const engine = new MemoryEngine(db, '', { completeJson: vi.fn() });
    const changed = engine.captureImmediate('s1', [{ id: 'u1', role: 'user', content: '我的生日是8月5日' }]);
    expect(changed).toEqual(['memory-1', 'cluster-1']);
    expect(cluster).toMatchObject({ title: '生日', summary: '用户的生日是8月5日。', normalizedKey: 'explicit:profile:birthday' });
    expect(db.assignMemoryCluster).toHaveBeenCalledWith('memory-1', 'cluster-1');
  });

  it('does not overwrite an explicitly locked profile fact', () => {
    const locked = { id: 'memory-1', companion_id: 'c1', normalized_key: 'profile:name', content: '用户的名字是小林。', status: 'active', locked: 1, cluster_id: 'cluster-1' };
    const db = { getSession: () => ({ id: 's1', companionId: 'c1' }), memoryRows: () => [locked], upsertMemory: vi.fn(), upsertMemoryCluster: vi.fn(), assignMemoryCluster: vi.fn() };
    const engine = new MemoryEngine(db, '', { completeJson: vi.fn() });
    expect(engine.captureImmediate('s1', [{ id: 'u2', role: 'user', content: '我叫小周' }])).toEqual([]);
    expect(db.upsertMemory).not.toHaveBeenCalled();
  });

  it('does not call maintenance for a short low-value episode', async () => {
    const messages = Array.from({ length: 10 }, (_, index) => ({ id: `m${index}`, role: index % 2 ? 'assistant' : 'user', content: '普通聊天', status: 'done', createdAt: new Date(index * 1000).toISOString() }));
    const db = { getSession: () => ({ id: 's1', companionId: 'c1' }), listMessages: () => messages, latestEpisode: () => null,
      upsertMemory: vi.fn(), getEpisodeByJobKey: vi.fn(), saveEpisode: vi.fn() };
    const api = { completeJson: vi.fn() }; const engine = new MemoryEngine(db, '', api);
    await engine.closeEpisode('s1');
    expect(api.completeJson).not.toHaveBeenCalled();
    expect(db.saveEpisode).not.toHaveBeenCalled();
  });

  it('accumulates past a bubble-heavy 24-message window until six user messages exist', () => {
    const firstWindow = Array.from({ length: 24 }, (_, index) => ({
      id: `a${index}`, role: index % 5 === 0 ? 'user' : 'assistant', content: '一条消息',
      status: 'done', createdAt: new Date(index * 1000).toISOString(),
    }));
    const engine = new MemoryEngine({}, '', { completeJson: vi.fn() });
    expect(engine.episodeBoundary(firstWindow)).toBeNull();
    const accumulated = [...firstWindow, { id: 'u6', role: 'user', content: '继续说', status: 'done', createdAt: new Date(25_000).toISOString() }];
    expect(engine.episodeBoundary(accumulated)).toEqual({ end: 25, reason: 'message-limit' });
  });

  it('keeps one maintenance job idempotent for the same episode', async () => {
    const messages = Array.from({ length: 12 }, (_, index) => ({ id: `m${index}`, role: index % 2 ? 'assistant' : 'user', content: `第${index}条`, status: 'done', createdAt: new Date(index * 1000).toISOString() }));
    let job = null;
    const db = { getSession: () => ({ id: 's1', companionId: 'c1' }), listMessages: () => messages, latestEpisode: () => null,
      upsertMemory: vi.fn(), getEpisodeByJobKey: () => job, saveEpisode: vi.fn((value) => { job = { ...value }; return job; }),
      memoryRows: () => [], saveSessionSummary: vi.fn(), pruneMemories: vi.fn() };
    const api = { completeJson: vi.fn().mockResolvedValue({ summary: '一段摘要', keyTopics: [], memories: [] }) };
    const engine = new MemoryEngine(db, '', api);
    await engine.closeEpisode('s1'); await engine.closeEpisode('s1');
    expect(api.completeJson).toHaveBeenCalledTimes(1);
  });

  it('does not mark an incomplete maintenance response as done', async () => {
    const messages = Array.from({ length: 12 }, (_, index) => ({ id: `m${index}`, role: index % 2 ? 'assistant' : 'user', content: `第${index}条`, status: 'done', createdAt: new Date(index * 1000).toISOString() }));
    let job = null;
    const db = { getSession: () => ({ id: 's1', companionId: 'c1' }), getCompanion: () => ({ name: '角色' }), listMessages: () => messages, latestEpisode: () => null,
      upsertMemory: vi.fn(), getEpisodeByJobKey: () => job, saveEpisode: vi.fn((value) => { job = { ...value }; return job; }), memoryRows: () => [] };
    const engine = new MemoryEngine(db, '', { completeJson: vi.fn().mockResolvedValue([]) });
    await engine.closeEpisode('s1');
    expect(job.status).toBe('failed');
  });

  it('validates relationship evidence and applies repeated-event decay', () => {
    const events = normalizeRelationshipEvents([{ type: 'trust_given', intensity: .8, confidence: .9, evidence: [{ role: 'user', quote: '这件事只告诉你' }] }], { userText: '这件事只告诉你', userMessageId: 'u1' });
    expect(events[0].sourceMessageIds).toEqual(['u1']);
    const first = applyRelationshipEvents(DEFAULT_RELATIONSHIP_STATE, events, []).state;
    const repeated = applyRelationshipEvents(DEFAULT_RELATIONSHIP_STATE, events, [{ ...events[0], occurredAt: new Date().toISOString() }]).state;
    expect(first.trust - DEFAULT_RELATIONSHIP_STATE.trust).toBeGreaterThan(repeated.trust - DEFAULT_RELATIONSHIP_STATE.trust);
  });

  it('selects desires reproducibly and respects cooldown', () => {
    const state = { ...DEFAULT_RELATIONSHIP_STATE, trust: .7, affinity: .7, intimacy: .6, attachment: .6, safety: .7, stage: 'close' };
    const input = { state, recentEvents: [], userText: '其实我最近心里有些事', requestId: 'fixed-request', now: new Date('2026-01-01T10:00:00Z'), lastActivations: {} };
    expect(selectDesireActivation(input)).toEqual(selectDesireActivation(input));
    const activation = selectDesireActivation(input); expect(activation?.type).toBe('disclosure');
    expect(selectDesireActivation({ ...input, lastActivations: { disclosure: { cooldown_until: activation.cooldownUntil } } })).toBeNull();
  });

  it('parses card-v2 examples and caps selected groups', () => {
    const source = Array.from({ length: 9 }, (_, index) => `<START>\n{{user}}: 问题${index}\n{{char}}: 回答${index}`).join('\n');
    expect(parseMesExample(source)).toHaveLength(9);
    expect(selectMesExamples(source, '问题2')).toHaveLength(6);
    expect(selectMesExamples(source, '问题2')[0].raw).toContain('问题2');
  });
});
