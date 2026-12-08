import { describe, expect, it, vi } from 'vitest';
import { MemoryEngine, extractExplicitProfileMemories, formatAttributedTranscript, normalizeMemoryKey } from '../electron/memory.mjs';

const row = (overrides = {}) => ({
  id: 'm1', companion_id: 'companion-yueyao', kind: 'preference', content: '用户喜欢在雨天散步',
  importance: 0.7, confidence: 0.9, locked: 0, access_count: 0, last_accessed_at: null,
  normalized_key: '雨天散步', status: 'active', updated_at: new Date().toISOString(), ...overrides
});

describe('layered companion memory', () => {
  it('captures an explicitly stated birthday without relying on model extraction', () => {
    expect(extractExplicitProfileMemories([{ id: 'birthday-message', role: 'user', content: '对了，我的生日是2001年8月17日。' }]))
      .toEqual([expect.objectContaining({ content: '用户的生日是2001年8月17日。', normalizedKey: 'profile:birthday', sourceMessageIds: ['birthday-message'] })]);
    expect(extractExplicitProfileMemories([{ id: 'existing-birthday-message', role: 'user', content: '我的生日是6月17日。' }]))
      .toEqual([expect.objectContaining({ content: '用户的生日是6月17日。', normalizedKey: 'profile:birthday', sourceMessageIds: ['existing-birthday-message'] })]);
  });

  it('shows the model the real message ids required by evidence validation', async () => {
    const db = { memoryRows: () => [], getMemory: vi.fn(), upsertMemory: vi.fn(), pruneMemories: vi.fn() };
    const api = { completeJson: vi.fn().mockResolvedValue({ memories: [] }) };
    const engine = new MemoryEngine(db, '', api);
    await engine.extract([{ id: 'real-user-id', role: 'user', content: '我喜欢海边' }, { id: 'assistant-id', role: 'assistant', content: '记住啦' }]);
    expect(api.completeJson.mock.calls[0][0][1].content).toContain('{"messageId":"real-user-id","speaker":"user","speakerName":"用户","content":"我喜欢海边"}');
  });

  it('backfills explicit profile facts from existing role conversations', () => {
    const db = {
      listSessions: () => [{ id: 'old-session', companionId: 'companion-b' }],
      listMessages: () => [{ id: 'old-birthday', role: 'user', content: '我生日是9月3号' }],
      upsertMemory: vi.fn(() => 'birthday-memory'),
    };
    const engine = new MemoryEngine(db, '', { completeJson: vi.fn() });
    expect(engine.backfillExplicitProfiles()).toEqual(['birthday-memory']);
    expect(db.upsertMemory).toHaveBeenCalledWith(expect.objectContaining({ companionId: 'companion-b', content: '用户的生日是9月3号。' }));
  });

  it('normalizes keys and retrieves with relevance, importance and access reinforcement', async () => {
    const rows = [
      row(),
      row({ id: 'm2', content: '用户偶尔喝咖啡', normalized_key: '咖啡', importance: 0.2, confidence: 0.6 })
    ];
    const db = { memoryRows: vi.fn(() => rows), touchMemories: vi.fn() };
    const engine = new MemoryEngine(db, '', { completeJson: vi.fn() });
    expect(normalizeMemoryKey(' 雨天 / 散步！ ')).toBe('雨天散步');
    await expect(engine.retrieve('下雨时出去走走')).resolves.toEqual(['[关于用户的记忆] 用户喜欢在雨天散步']);
    expect(db.touchMemories).toHaveBeenCalledWith(['m1']);
  });

  it('consolidates a duplicate into the existing record and protects pinned memory', async () => {
    const existing = row();
    const pinned = row({ id: 'pinned', content: '用户希望被称为阿宁', normalized_key: '用户称呼', locked: 1 });
    const db = {
      memoryRows: () => [existing, pinned], getMemory: (id) => [existing, pinned].find((item) => item.id === id),
      upsertMemory: vi.fn(() => 'm1'), supersedeMemory: vi.fn(), pruneMemories: vi.fn(),
    };
    const api = { completeJson: vi.fn().mockResolvedValue([
      { action: 'update', targetId: 'm1', kind: 'preference', key: '雨天散步', content: '用户非常喜欢雨天散步', importance: 0.9, confidence: 0.95, evidenceMessageId: 'u1', evidenceQuote: '我真的很喜欢雨天散步' },
      { action: 'update', targetId: 'pinned', kind: 'profile', key: '用户称呼', content: '用户希望被称为小宁', importance: 1, confidence: 1, evidenceMessageId: 'u1', evidenceQuote: '我真的很喜欢雨天散步' }
    ]) };
    const engine = new MemoryEngine(db, '', api);
    await engine.extract([{ id: 'u1', role: 'user', content: '我真的很喜欢雨天散步' }, { id: 'a1', role: 'assistant', content: '记住了' }]);
    expect(db.upsertMemory).toHaveBeenCalledTimes(1);
    expect(db.upsertMemory.mock.calls[0][0]).toMatchObject({ id: 'm1', normalizedKey: '雨天散步', importance: 0.9 });
  });

  it('rejects memories without a verbatim quote from a user message', async () => {
    const db = { memoryRows: () => [], getMemory: vi.fn(), upsertMemory: vi.fn(), pruneMemories: vi.fn() };
    const api = { completeJson: vi.fn().mockResolvedValue([
      { action: 'add', kind: 'event', content: '用户曾经去过北海道', confidence: 0.95, evidenceMessageId: 'a1', evidenceQuote: '你去过北海道' },
      { action: 'add', kind: 'preference', content: '用户喜欢爵士乐', confidence: 0.95, evidenceMessageId: 'u1', evidenceQuote: '喜欢爵士乐' }
    ]) };
    const engine = new MemoryEngine(db, '', api);
    await engine.extract([{ id: 'u1', role: 'user', content: '我今天在听古典乐' }, { id: 'a1', role: 'assistant', content: '你去过北海道，也喜欢爵士乐' }]);
    expect(db.upsertMemory).not.toHaveBeenCalled();
  });

  it('rejects perspective-ambiguous model memories even with valid user evidence', async () => {
    const db = { memoryRows: () => [], getMemory: vi.fn(), upsertMemory: vi.fn(), pruneMemories: vi.fn() };
    const api = { completeJson: vi.fn().mockResolvedValue([{
      action: 'add', kind: 'preference', content: '我喜欢在海边散步', confidence: 0.95,
      evidence: [{ messageId: 'u1', quote: '我喜欢在海边散步' }]
    }]) };
    const engine = new MemoryEngine(db, '', api);
    await engine.extract([{ id: 'u1', role: 'user', content: '我喜欢在海边散步' }]);
    expect(db.upsertMemory).not.toHaveBeenCalled();
  });

  it('serializes history with immutable speaker ownership', () => {
    const transcript = formatAttributedTranscript([
      { id: 'u1', role: 'user', content: '你猜我会说什么' },
      { id: 'a1', role: 'assistant', content: '我猜你会答应' },
      { id: 'bad', role: 'system', content: '不应进入历史' },
    ], '月遥');
    expect(transcript).toContain('{"messageId":"u1","speaker":"user","speakerName":"用户"');
    expect(transcript).toContain('{"messageId":"a1","speaker":"assistant","speakerName":"月遥"');
    expect(transcript).not.toContain('不应进入历史');
  });

  it('keeps evidence-based personality inference from multiple user messages', async () => {
    const db = { memoryRows: () => [], getMemory: vi.fn(), upsertMemory: vi.fn(() => 'reflection-1'), pruneMemories: vi.fn() };
    const api = { completeJson: vi.fn().mockResolvedValue([{
      action: 'add', kind: 'reflection', key: '沟通偏好', content: '用户遇到压力时更偏好先梳理感受', confidence: 0.92,
      evidence: [{ messageId: 'u1', quote: '我压力大时想先说说感受' }, { messageId: 'u2', quote: '先听我说完再给建议' }]
    }]) };
    const engine = new MemoryEngine(db, '', api);
    await engine.extract([
      { id: 'u1', role: 'user', content: '我压力大时想先说说感受' },
      { id: 'u2', role: 'user', content: '先听我说完再给建议' },
      { id: 'a1', role: 'assistant', content: '我会听着' }
    ]);
    expect(db.upsertMemory).toHaveBeenCalledWith(expect.objectContaining({ kind: 'reflection', sourceMessageIds: ['u1', 'u2'] }));
  });

  it('incrementally summarizes old turns while retaining recent messages verbatim', async () => {
    const messages = Array.from({ length: 22 }, (_, index) => ({ id: String(index), role: index % 2 ? 'assistant' : 'user', content: `第 ${index + 1} 条消息`, status: 'done' }));
    let saved;
    const db = {
      listMessages: () => messages, getSessionSummary: () => null,
      saveSessionSummary: vi.fn((value) => { saved = value; return value; }),
    };
    const api = { completeJson: vi.fn().mockResolvedValue({ summary: '用户和月遥讨论了雨天出游。', keyTopics: ['雨天', '出游'] }) };
    const engine = new MemoryEngine(db, '', api);
    await expect(engine.refreshSessionSummary('s1')).resolves.toMatchObject({ coveredMessageCount: 10 });
    expect(saved).toMatchObject({ sessionId: 's1', summary: '用户和月遥讨论了雨天出游。', keyTopics: ['雨天', '出游'] });
    expect(api.completeJson.mock.calls[0][0][0].content).toContain('两者绝不能交换');
    expect(api.completeJson.mock.calls[0][0][1].content).toContain('"speaker":"assistant"');
  });

  it('retrieves and writes memory under the companion that owns the session', async () => {
    const db = {
      getSession: vi.fn(() => ({ id: 'session-b', companionId: 'companion-b' })),
      memoryRows: vi.fn(() => []),
      getSessionSummary: vi.fn(() => null),
      listMessages: vi.fn(() => []),
      pruneMemories: vi.fn(),
    };
    const engine = new MemoryEngine(db, '', { completeJson: vi.fn() });
    await engine.contextFor('session-b', '还记得我吗');
    expect(db.memoryRows).toHaveBeenCalledWith('companion-b');
  });
});
