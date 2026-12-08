import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import Database from 'better-sqlite3';
import { greetingForTime, YueYuDatabase } from '../electron/database.mjs';
import { MemoryEngine } from '../electron/memory.mjs';

const testTempRoot = path.resolve(process.cwd(), '..', '.build-cache', 'test-temp');
fs.mkdirSync(testTempRoot, { recursive: true });
const dirs = [];
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const workspace = () => { const dir = fs.mkdtempSync(path.join(testTempRoot, 'yueyu-e2e-')); dirs.push(dir); return dir; };

describe('time-aware greetings', () => {
  it('keeps the character wording while replacing only the time greeting', () => {
    expect(greetingForTime('晚上好，我刚刚还在想你。', new Date('2026-07-18T08:15:00'))).toBe('早上好，我刚刚还在想你。');
    expect(greetingForTime('今天想从哪里开始聊？', new Date('2026-07-18T15:00:00'))).toBe('下午好，今天想从哪里开始聊？');
  });
});

// electron-builder rebuilds better-sqlite3 for Electron's ABI. The suite runs
// there (ABI 140); ordinary Node installations with another ABI skip it rather
// than replacing the production binary during tests.
describe.skipIf(process.versions.modules !== '140')('backend persistence flows', () => {
  it('seeds built-in roles and keeps sessions and memories isolated per role', () => {
    const dir = workspace(); const db = new YueYuDatabase(path.join(dir, 'role-isolation.db'));
    expect(db.listCompanions().map((profile) => profile.id)).toEqual(expect.arrayContaining([
      'companion-yueyao', 'companion-linche', 'companion-xiazhi', 'companion-suwanqing', 'companion-guxingmian'
    ]));
    const yueyaoSession = db.getActiveSession('companion-yueyao');
    const lincheSession = db.createSession({ companionId: 'companion-linche', title: '林澈的会话' });
    db.upsertMemory({ companionId: 'companion-yueyao', kind: 'profile', normalizedKey: 'profile:birthday', content: '用户喜欢用彩铅画路灯。' });
    db.upsertMemory({ companionId: 'companion-linche', kind: 'preference', normalizedKey: 'preference:reading', content: '用户喜欢读推理小说。' });
    db.saveRelationshipState('companion-yueyao', { affinity: 0.76, trust: 0.7, intimacy: 0.64, interactionCount: 120 });
    db.saveRelationshipState('companion-linche', { affinity: 0.22, trust: 0.18, intimacy: 0.1, interactionCount: 8 });
    expect(db.getActiveSession('companion-yueyao').id).toBe(yueyaoSession.id);
    expect(db.getActiveSession('companion-linche').id).toBe(lincheSession.id);
    expect(db.listMemories('companion-yueyao').map((memory) => memory.content)).toEqual(['用户喜欢用彩铅画路灯。']);
    expect(db.listMemories('companion-linche').map((memory) => memory.content)).toEqual(['用户喜欢读推理小说。']);
    expect(db.getRelationshipState('companion-yueyao')).toMatchObject({ affinity: 0.76, interactionCount: 120 });
    expect(db.getRelationshipState('companion-linche')).toMatchObject({ affinity: 0.22, interactionCount: 8 });
    expect(db.listSessions('companion-linche')).toEqual([expect.objectContaining({ id: lincheSession.id, companionId: 'companion-linche' })]);
    expect(db.listSessions()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: yueyaoSession.id, companionName: '月遥' }),
      expect.objectContaining({ id: lincheSession.id, companionName: '林澈' })
    ]));
    db.close();
  });

  it('migrates the legacy memory table without losing existing records', () => {
    const dir = workspace(); const file = path.join(dir, 'legacy.db');
    const legacy = new Database(file);
    legacy.exec(`CREATE TABLE memories (id TEXT PRIMARY KEY, companion_id TEXT NOT NULL, kind TEXT NOT NULL, content TEXT NOT NULL,
      importance REAL NOT NULL DEFAULT 0.5, locked INTEGER NOT NULL DEFAULT 0, embedding_json TEXT,
      source_message_ids TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
    legacy.prepare('INSERT INTO memories VALUES (?,?,?,?,?,?,?,?,?,?)').run('legacy-memory', 'companion-yueyao', 'profile', '用户叫阿宁', 0.9, 0, null, '[]', new Date().toISOString(), new Date().toISOString());
    legacy.close();
    const db = new YueYuDatabase(file);
    const columns = db.db.prepare('PRAGMA table_info(memories)').all().map((column) => column.name);
    expect(columns).toEqual(expect.arrayContaining(['confidence', 'normalized_key', 'last_accessed_at', 'access_count', 'expires_at', 'status']));
    expect(db.getMemory('legacy-memory')).toMatchObject({ content: '用户叫阿宁', confidence: 0.7, access_count: 0, status: 'active' });
    db.close();
  });
  it('extracts, validates, retrieves, edits, locks and removes memories', async () => {
    const dir = workspace(); const db = new YueYuDatabase(path.join(dir, 'yueyu.db'));
    const api = { completeJson: vi.fn().mockResolvedValue([
      { kind: 'bad-kind', content: '  用户喜欢雨天  ', importance: 9, confidence: 0.95, evidenceMessageId: 'u1', evidenceQuote: '我喜欢雨天' },
      { kind: 'event', content: '', importance: 0.5 }
    ]) };
    const engine = new MemoryEngine(db, dir, api);
    engine.embed = vi.fn(async (text) => text.includes('雨天') ? [1, 0] : [0, 1]);
    await engine.extract([{ id: 'u1', role: 'user', content: '我喜欢雨天' }, { id: 'a1', role: 'assistant', content: '记住了' }]);
    let [memory] = db.listMemories();
    expect(memory).toMatchObject({ kind: 'event', content: '用户喜欢雨天', importance: 1 });
    expect(await engine.retrieve('雨天')).toContain('[关于用户的记忆] 用户喜欢雨天');
    db.updateMemory({ ...memory, content: '用户很喜欢雨天', locked: true });
    memory = db.listMemories()[0]; expect(memory.locked).toBe(true);
    db.removeMemory(memory.id); expect(db.listMemories()).toHaveLength(1);
    db.updateMemory({ ...memory, locked: false }); db.removeMemory(memory.id); expect(db.listMemories()).toHaveLength(0);
    db.close();
  });

  it('creates a consistent zip backup that can restore into a validated database', async () => {
    const dir = workspace(); const current = path.join(dir, 'yueyu.db'); const snapshot = path.join(dir, 'snapshot.db');
    const db = new YueYuDatabase(current);
    db.addMessage({ sessionId: 'default', role: 'user', content: '需要被备份的消息' });
    await db.db.backup(snapshot); db.close();
    const archive = path.join(dir, 'backup.zip'); const zip = new AdmZip(); zip.addLocalFile(snapshot, '', 'yueyu.db'); zip.addFile('manifest.json', Buffer.from('{"app":"YueYu","version":1}')); zip.writeZip(archive);
    const restored = path.join(dir, 'restored.db'); fs.writeFileSync(restored, new AdmZip(archive).getEntry('yueyu.db').getData());
    const check = new YueYuDatabase(restored);
    expect(check.db.pragma('quick_check')[0].quick_check).toBe('ok');
    expect(check.listMessages().some((message) => message.content === '需要被备份的消息')).toBe(true);
    check.close();
  });

  it('persists the active companion after importing another card', () => {
    const dir = workspace(); const file = path.join(dir, 'yueyu.db'); let db = new YueYuDatabase(file);
    db.saveCompanion({ id: 'imported', name: '新角色', description: '', personality: '', scenario: '', firstMes: '你好', extensions: {} });
    db.setActiveCompanion('imported'); db.close();
    db = new YueYuDatabase(file); expect(db.currentCompanion()).toMatchObject({ id: 'imported', name: '新角色' }); db.close();
  });

  it('migrates message origins additively and preserves legacy messages', () => {
    const dir = workspace(); const file = path.join(dir, 'legacy-messages.db');
    const legacy = new Database(file);
    legacy.exec(`CREATE TABLE messages (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'done', parent_id TEXT, variant_index INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
    )`);
    legacy.prepare('INSERT INTO messages VALUES (?,?,?,?,?,?,?,?)').run('legacy-message', 'missing-session', 'assistant', '保留我', 'done', null, 0, new Date().toISOString());
    legacy.close();
    const db = new YueYuDatabase(file);
    expect(db.db.prepare('PRAGMA table_info(messages)').all().map((column) => column.name)).toEqual(expect.arrayContaining(['origin', 'request_id', 'chunk_index', 'content_type']));
    expect(db.getMessage('legacy-message')).toMatchObject({ content: '保留我', origin: 'chat' });
    db.close();
  });

  it('persists ordered assistant bubbles from one generation request', () => {
    const dir = workspace(); const db = new YueYuDatabase(path.join(dir, 'bubble-messages.db'));
    const requestId = 'request-1';
    const first = db.addMessage({ sessionId: 'default', role: 'assistant', content: '你好呀 👋', requestId, chunkIndex: 0 });
    const second = db.addMessage({ sessionId: 'default', role: 'assistant', content: '我很喜欢喝茶 🍵', requestId, chunkIndex: 1 });
    const bubbles = db.listMessages('default').filter((message) => message.requestId === requestId);
    expect(bubbles).toEqual([
      expect.objectContaining({ id: first.id, requestId, chunkIndex: 0 }),
      expect.objectContaining({ id: second.id, requestId, chunkIndex: 1 })
    ]);
    db.close();
  });

  it('deduplicates user messages by client message id', () => {
    const dir = workspace(); const db = new YueYuDatabase(path.join(dir, 'deduplicated-messages.db'));
    const first = db.addMessage({ sessionId: 'default', role: 'user', content: '刚才那句话', clientMessageId: 'client-send-1' });
    const duplicate = db.addMessage({ sessionId: 'default', role: 'user', content: '刚才那句话', clientMessageId: 'client-send-1' });
    expect(duplicate.id).toBe(first.id);
    expect(db.listMessages('default').filter((message) => message.clientMessageId === 'client-send-1')).toHaveLength(1);
    db.close();
  });

  it('migrates a legacy long reply into ordered text and sticker messages', () => {
    const dir = workspace(); const db = new YueYuDatabase(path.join(dir, 'normalize-chat.db'));
    const legacy = db.addMessage({ sessionId: 'default', role: 'assistant', content: '是吗？可以讲给我听听吗？🎉' });
    db.normalizeAssistantMessages((content) => content === legacy.content ? ['是吗？', '可以讲给我听听吗？', '🎉'] : [content]);
    expect(db.listMessages('default').filter((message) => message.requestId === `normalized:${legacy.id}`)).toEqual([
      expect.objectContaining({ content: '是吗？', chunkIndex: 0, contentType: 'text' }),
      expect.objectContaining({ content: '可以讲给我听听吗？', chunkIndex: 1, contentType: 'text' }),
      expect.objectContaining({ content: '🎉', chunkIndex: 2, contentType: 'sticker' })
    ]);
    db.close();
  });

  it('creates greeting and active-session state atomically per companion', () => {
    const dir = workspace(); const file = path.join(dir, 'active-session.db'); let db = new YueYuDatabase(file);
    const session = db.createSession({ title: '新旅程' });
    expect(db.listMessages(session.id)).toEqual([
      expect.objectContaining({ role: 'assistant', content: greetingForTime(db.currentCompanion().firstMes), origin: 'greeting' })
    ]);
    expect(db.getActiveSession()).toMatchObject({ id: session.id, companionId: session.companionId });
    db.setActiveSession('default'); db.close();
    db = new YueYuDatabase(file);
    expect(db.getActiveSession()).toMatchObject({ id: 'default' });
    expect(db.deleteSession('default')).toBe(true);
    expect(db.getActiveSession()).toMatchObject({ id: session.id });
    expect(db.listMessages(session.id)).toHaveLength(1);
    db.close();
  });

  it('persists proactive messages in the active conversation without duplicating greetings', () => {
    const dir = workspace(); const db = new YueYuDatabase(path.join(dir, 'proactive.db'));
    const session = db.createSession({ title: '主动问候测试' });
    const proactive = db.recordProactiveMessage({ content: '记得喝水呀。' });
    expect(proactive).toMatchObject({ sessionId: session.id, role: 'assistant', origin: 'proactive' });
    expect(db.listMessages(session.id).map((message) => message.origin)).toEqual(['greeting', 'proactive']);
    expect(db.db.prepare('SELECT content FROM proactive_log').all()).toContainEqual({ content: '记得喝水呀。' });
    db.close();
  });

  it('persists summaries, reinforces recalled memories and forgets expired unlocked facts', async () => {
    const dir = workspace(); const db = new YueYuDatabase(path.join(dir, 'yueyu.db'));
    db.saveSessionSummary({ sessionId: 'default', summary: '我们讨论过雨天散步。', keyTopics: ['雨天'], coveredMessageCount: 8 });
    expect(db.getSessionSummary('default')).toMatchObject({ summary: '我们讨论过雨天散步。', coveredMessageCount: 8 });
    const activeId = db.upsertMemory({ kind: 'preference', content: '用户喜欢雨天散步', normalizedKey: '雨天散步', importance: 0.8, confidence: 0.9 });
    db.upsertMemory({ kind: 'event', content: '用户今天临时改期', normalizedKey: '临时改期', expiresAt: '2000-01-01T00:00:00.000Z' });
    const engine = new MemoryEngine(db, dir, { completeJson: vi.fn() });
    expect(await engine.retrieve('下雨时散步')).toContain('[关于用户的记忆] 用户喜欢雨天散步');
    expect(db.getMemory(activeId).access_count).toBe(1);
    expect(db.pruneMemories()).toBe(1);
    expect(db.memoryRows().map((memory) => memory.id)).toContain(activeId);
    db.close();
  });

  it('persists an episode, summary, memory and topic for bubble-heavy conversations', async () => {
    const dir = workspace(); const db = new YueYuDatabase(path.join(dir, 'memory-pipeline.db'));
    const userMessages = [];
    for (let turn = 0; turn < 6; turn += 1) {
      userMessages.push(db.addMessage({ sessionId: 'default', role: 'user', content: turn === 0 ? '我喜欢用于验证的雨天散步' : `用户消息${turn}` }));
      for (let bubble = 0; bubble < 4; bubble += 1) db.addMessage({ sessionId: 'default', role: 'assistant', content: `回复${turn}-${bubble}` });
    }
    const api = { completeJson: vi.fn().mockResolvedValue({
      summary: '用户表示喜欢雨天散步，月遥对此作出回应。', keyTopics: ['雨天散步'], relationshipSummary: '',
      memories: [{ action: 'add', kind: 'preference', key: '雨天散步', content: '用户喜欢用于验证的雨天散步',
        importance: 0.8, confidence: 0.95, clusterKey: 'preference:雨天散步', clusterTitle: '雨天散步',
        clusterSummary: '用户喜欢在雨天散步。', evidence: [{ messageId: userMessages[0].id, quote: '我喜欢用于验证的雨天散步' }] }],
    }) };
    const engine = new MemoryEngine(db, dir, api);
    const changed = await engine.maintainPending('default', { maxEpisodes: 1 });
    expect(db.latestEpisode('default')).toMatchObject({ status: 'done', user_message_count: 6 });
    expect(db.getSessionSummary('default')).toMatchObject({ summary: '用户表示喜欢雨天散步，月遥对此作出回应。' });
    expect(db.listMemories()).toContainEqual(expect.objectContaining({ content: '用户喜欢用于验证的雨天散步' }));
    expect(db.listMemoryClusters('companion-yueyao')).toContainEqual(expect.objectContaining({ title: '雨天散步', memberCount: 1 }));
    expect(changed.length).toBeGreaterThanOrEqual(2);
    db.close();
  });

  it('creates, renames and deletes conversations and individual messages safely', () => {
    const dir = workspace(); const db = new YueYuDatabase(path.join(dir, 'yueyu.db'));
    const session = db.createSession({ title: ' 周末计划 ' });
    const user = db.addMessage({ sessionId: session.id, role: 'user', content: '周末想去看海' });
    const assistant = db.addMessage({ sessionId: session.id, role: 'assistant', content: '我陪你计划路线' });
    expect(db.listSessions()[0]).toMatchObject({ id: session.id, title: '周末计划', messageCount: 3, preview: '我陪你计划路线' });
    expect(db.renameSession(session.id, '海边之旅').title).toBe('海边之旅');

    const automaticMemory = db.upsertMemory({ content: '用户周末想看海', sourceMessageIds: [user.id, assistant.id] });
    const lockedMemory = db.upsertMemory({ content: '一起看海的约定', locked: true, sourceMessageIds: [user.id] });
    expect(db.deleteMessage(user.id)).toBe(true);
    expect(db.listMessages(session.id).map((message) => message.id)).toEqual([expect.any(String), assistant.id]);
    expect(db.listMessages(session.id)[0].origin).toBe('greeting');
    expect(JSON.parse(db.db.prepare('SELECT source_message_ids FROM memories WHERE id=?').get(automaticMemory).source_message_ids)).toEqual([assistant.id]);
    expect(JSON.parse(db.db.prepare('SELECT source_message_ids FROM memories WHERE id=?').get(lockedMemory).source_message_ids)).toEqual([]);

    expect(db.deleteSession(session.id)).toBe(true);
    expect(db.getSession(session.id)).toBeUndefined();
    expect(db.db.prepare('SELECT 1 FROM memories WHERE id=?').get(automaticMemory)).toBeUndefined();
    expect(db.db.prepare('SELECT 1 FROM memories WHERE id=?').get(lockedMemory)).toBeTruthy();
    db.close();
  });
});
