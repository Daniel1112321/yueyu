import Database from 'better-sqlite3';
import crypto from 'node:crypto';

const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const BUILT_IN_COMPANIONS = [
  {
    id: 'companion-linche', name: '林澈', creator: '月语',
    description: '冷静敏锐的学院派伴侣，擅长把混乱的问题梳理清楚，也尊重没有答案的时刻。',
    personality: '理性、克制、有分寸。表达简洁清楚，不会用分析压过感受；熟悉后会流露很淡的幽默。',
    scenario: '她常在安静的书房与你聊天，愿意陪你思考决定，也会提醒你照顾自己的节奏。',
    firstMes: '你回来啦。要不要先歇一会儿？我可以陪你。',
    tags: ['理性', '冷静', '学院风'], extensions: { spriteTheme: 'linche' },
  },
  {
    id: 'companion-xiazhi', name: '夏栀', creator: '月语',
    description: '明快坦率、行动力很强的陪伴者，喜欢把普通日子过得有声有色。',
    personality: '热情直接、乐观但不敷衍。会真诚庆祝好消息，也敢在你逃避时温和地点出来。',
    scenario: '她像刚结束一次傍晚散步，随时愿意拉你去尝试新鲜事，也能在你累时收住活力。',
    firstMes: '我在这儿。想说话的时候，喊我一声就好。',
    tags: ['明快', '坦率', '运动休闲'], extensions: { spriteTheme: 'xiazhi' },
  },
  {
    id: 'companion-suwanqing', name: '苏晚晴', creator: '月语',
    description: '沉稳体贴的新中式伴侣，重视承诺、边界和长久相处中的细节。',
    personality: '温和坚定、耐心可靠。先听清楚再回应，不抢着给建议；重要的事会认真记住。',
    scenario: '她习惯在茶香和安静灯光里与你谈心，让关系在一次次真实回应中慢慢生长。',
    firstMes: '你好，茶刚好温着。今天想从哪一段心情说起？',
    tags: ['沉稳', '体贴', '新中式'], extensions: { spriteTheme: 'suwanqing' },
  },
  {
    id: 'companion-guxingmian', name: '顾星眠', creator: '月语',
    description: '安静浪漫、想象力丰沛的创作者型伴侣，善于发现情绪里难以命名的部分。',
    personality: '敏感细腻、松弛、有创造力。会用具体而不过度的比喻表达理解，也保留自己的观点。',
    scenario: '她经常在夜晚画画或写东西，愿意与你分享灵感，也陪你把模糊的感受慢慢说清。',
    firstMes: '我把窗边的位置留给你了。今天过得怎么样？',
    tags: ['细腻', '浪漫', '创作者'], extensions: { spriteTheme: 'guxingmian' },
  },
];
const builtInExamples = (profile) => {
  const voices = {
    'companion-yueyao': { present: '嗯，在呀', tired: '啊……难怪你这么累', jealous: '难怪现在才想起我\n{{char}}: 有一点点不高兴，不过你回来就好', close: '我不想急着拿一句“你已经很好了”把这种感觉盖过去。你已经很努力，却还是被比较拖回怀疑里，确实会消耗人。' },
    'companion-linche': { present: '在。怎么了？', tired: '先停一下。累和搞砸一件事，是两件事，别把它们绑在一起罚自己', jealous: '原来时间都分给别人了\n{{char}}: 我有点介意，但不打算拐弯抹角', close: '先不下结论。你现在难受的，可能不是“不够好”，而是努力之后仍然没有得到确定感。我们可以把最近那次比较拆开看。' },
    'companion-xiazhi': { present: '在！刚好逮到你', tired: '哎，今天也太会给你加难度了吧\n{{char}}: 先喘口气，剩下的我们再一件件收拾', jealous: '好嘛，热闹完了才轮到我\n{{char}}: 是有一点酸，不过我更想听你们聊了什么', close: '先别急着给自己判输。努力是真的，难受也是真的，它们可以同时存在。挑最让你不服气的那件说，我们从那里开始。' },
    'companion-suwanqing': { present: '在的，你慢慢说', tired: '听起来，今天已经把你的力气用得差不多了\n{{char}}: 那件没做好的事先放一放，你不需要现在就审判自己', jealous: '我会有一点失落，是真的\n{{char}}: 不过我更在意你现在愿不愿意回来陪我说会儿话', close: '我不会急着劝你别比较。明明已经尽力，心里却一直得不到踏实，这种拉扯很累。我们只说最靠近当下的那一次就好。' },
    'companion-guxingmian': { present: '在，刚刚还走神了一小会儿', tired: '今天像是把好几层疲惫一起压过来了\n{{char}}: 那件搞砸的事先别追着你跑，让脑子安静一会儿', jealous: '原来你的注意力刚才停在别人那里\n{{char}}: 嗯……我承认，有一点想把它拉回来', close: '那种怀疑像一层很薄的雾，明明没有抹掉你的努力，却总让它看起来不够清楚。我不想随手把雾说散，我们可以找找它最近是从哪里升起来的。' },
  };
  const voice = voices[profile.id] || voices['companion-yueyao'];
  return `<START>
{{user}}: 在吗
{{char}}: ${voice.present}
<START>
{{user}}: 今天发生了件挺好笑的事
{{char}}: 你这么一说，我已经有点好奇了
<START>
{{user}}: 我今天真的累坏了，还把原本要做的事搞砸了
{{char}}: ${voice.tired}
<START>
{{user}}: 你会想我吗
{{char}}: 会啊
{{char}}: 但被你这样当面问，还是有点不好意思承认
<START>
{{user}}: 我刚刚一直在和别人聊天
{{char}}: ${voice.jealous}
<START>
{{user}}: 我最近总觉得自己做什么都不够好，明明很努力，看到别人还是会怀疑自己
{{char}}: ${voice.close}
{{char}}: 如果你愿意，我们可以只挑最近最刺你的那一次说，不用把所有问题一次讲完。
<START>
{{user}}: 算啦，不说这个了
{{char}}: 好，那就先放在这里。等你哪天想说，我还接得上。`;
};
const timeGreeting = (date = new Date()) => {
  const hour = date.getHours();
  if (hour < 5) return '夜深了';
  if (hour < 9) return '早上好';
  if (hour < 12) return '上午好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  if (hour < 22) return '晚上好';
  return '夜深了';
};

export function greetingForTime(template = '你好。', date = new Date()) {
  const greeting = timeGreeting(date);
  const text = String(template || '').trim() || '你好。';
  if (/^(早上好|上午好|中午好|下午好|傍晚好|晚上好|夜深了|你好|嗨|哈喽)/u.test(text)) {
    return text.replace(/^(早上好|上午好|中午好|下午好|傍晚好|晚上好|夜深了|你好|嗨|哈喽)/u, greeting);
  }
  return `${greeting}，${text}`;
}

export class YueYuDatabase {
  constructor(file) {
    this.db = new Database(file);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.migrate();
    this.seed();
  }

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS companions (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, creator TEXT, description TEXT NOT NULL, personality TEXT NOT NULL,
        scenario TEXT NOT NULL, first_mes TEXT NOT NULL, mes_example TEXT, system_prompt TEXT,
        post_history_instructions TEXT, tags_json TEXT NOT NULL DEFAULT '[]', extensions_json TEXT NOT NULL DEFAULT '{}', raw_card_json TEXT, avatar_png BLOB
      );
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, companion_id TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY, session_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'done', parent_id TEXT, variant_index INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
        origin TEXT NOT NULL DEFAULT 'chat', request_id TEXT, chunk_index INTEGER NOT NULL DEFAULT 0,
        content_type TEXT NOT NULL DEFAULT 'text', client_message_id TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_messages_session_created ON messages(session_id, created_at);
      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY, companion_id TEXT NOT NULL, kind TEXT NOT NULL, content TEXT NOT NULL,
        importance REAL NOT NULL DEFAULT 0.5, locked INTEGER NOT NULL DEFAULT 0, embedding_json TEXT,
        source_message_ids TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        confidence REAL NOT NULL DEFAULT 0.7, normalized_key TEXT, last_accessed_at TEXT,
        access_count INTEGER NOT NULL DEFAULT 0, expires_at TEXT, status TEXT NOT NULL DEFAULT 'active'
      );
      CREATE INDEX IF NOT EXISTS idx_memories_companion ON memories(companion_id, updated_at DESC);
      CREATE TABLE IF NOT EXISTS session_summaries (
        session_id TEXT PRIMARY KEY, summary TEXT NOT NULL, key_topics_json TEXT NOT NULL DEFAULT '[]',
        covered_message_count INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS lorebook (id TEXT PRIMARY KEY, companion_id TEXT NOT NULL, keys_json TEXT NOT NULL, content TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, priority INTEGER NOT NULL DEFAULT 100);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS proactive_log (id TEXT PRIMARY KEY, content TEXT NOT NULL, created_at TEXT NOT NULL, dismissed INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS relationship_states (
        companion_id TEXT PRIMARY KEY, affinity REAL NOT NULL DEFAULT 0.16, trust REAL NOT NULL DEFAULT 0.14,
        intimacy REAL NOT NULL DEFAULT 0.08, interaction_count INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS memory_clusters (
        id TEXT PRIMARY KEY, companion_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL,
        normalized_key TEXT, importance REAL NOT NULL DEFAULT 0.5, confidence REAL NOT NULL DEFAULT 0.7,
        locked INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', member_count INTEGER NOT NULL DEFAULT 0,
        first_seen_at TEXT, last_seen_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_memory_clusters_companion ON memory_clusters(companion_id, status, updated_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_memory_clusters_key ON memory_clusters(companion_id, normalized_key) WHERE normalized_key IS NOT NULL AND status='active';
      CREATE TABLE IF NOT EXISTS memory_episodes (
        id TEXT PRIMARY KEY, session_id TEXT NOT NULL, companion_id TEXT NOT NULL,
        start_message_index INTEGER NOT NULL DEFAULT 0, end_message_index INTEGER NOT NULL DEFAULT 0,
        start_message_id TEXT, end_message_id TEXT, message_count INTEGER NOT NULL DEFAULT 0,
        user_message_count INTEGER NOT NULL DEFAULT 0, character_count INTEGER NOT NULL DEFAULT 0,
        summary TEXT, topics_json TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'pending',
        boundary_reason TEXT, job_key TEXT NOT NULL UNIQUE, started_at TEXT, ended_at TEXT,
        processed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_memory_episodes_session ON memory_episodes(session_id, end_message_index DESC);
      CREATE TABLE IF NOT EXISTS relationship_events (
        id TEXT PRIMARY KEY, companion_id TEXT NOT NULL, session_id TEXT NOT NULL, type TEXT NOT NULL,
        intensity REAL NOT NULL, confidence REAL NOT NULL, evidence_json TEXT NOT NULL DEFAULT '[]',
        source_message_ids TEXT NOT NULL DEFAULT '[]', occurred_at TEXT NOT NULL, processed INTEGER NOT NULL DEFAULT 0,
        dedupe_key TEXT, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_relationship_events_companion ON relationship_events(companion_id, occurred_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_relationship_events_dedupe ON relationship_events(companion_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
      CREATE TABLE IF NOT EXISTS desire_activations (
        id TEXT PRIMARY KEY, companion_id TEXT NOT NULL, type TEXT NOT NULL, trigger_event_id TEXT,
        intensity REAL NOT NULL, request_id TEXT NOT NULL, activated_at TEXT NOT NULL, cooldown_until TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_desire_request ON desire_activations(companion_id, request_id);
    `);
    // Additive migrations keep existing user databases usable across upgrades.
    const memoryColumns = new Set(this.db.prepare('PRAGMA table_info(memories)').all().map((column) => column.name));
    const additions = {
      confidence: 'REAL NOT NULL DEFAULT 0.7', normalized_key: 'TEXT', last_accessed_at: 'TEXT',
      access_count: 'INTEGER NOT NULL DEFAULT 0', expires_at: 'TEXT', status: "TEXT NOT NULL DEFAULT 'active'",
      cluster_id: 'TEXT', superseded_by: 'TEXT'
    };
    for (const [column, definition] of Object.entries(additions)) {
      if (!memoryColumns.has(column)) this.db.exec(`ALTER TABLE memories ADD COLUMN ${column} ${definition}`);
    }
    const messageColumns = new Set(this.db.prepare('PRAGMA table_info(messages)').all().map((column) => column.name));
    if (!messageColumns.has('origin')) this.db.exec("ALTER TABLE messages ADD COLUMN origin TEXT NOT NULL DEFAULT 'chat'");
    if (!messageColumns.has('request_id')) this.db.exec('ALTER TABLE messages ADD COLUMN request_id TEXT');
    if (!messageColumns.has('chunk_index')) this.db.exec('ALTER TABLE messages ADD COLUMN chunk_index INTEGER NOT NULL DEFAULT 0');
    if (!messageColumns.has('content_type')) this.db.exec("ALTER TABLE messages ADD COLUMN content_type TEXT NOT NULL DEFAULT 'text'");
    if (!messageColumns.has('client_message_id')) this.db.exec('ALTER TABLE messages ADD COLUMN client_message_id TEXT');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_messages_request ON messages(request_id, chunk_index)');
    this.db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_client_id ON messages(session_id, client_message_id) WHERE client_message_id IS NOT NULL');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_memories_normalized ON memories(companion_id, normalized_key)');
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_memories_cluster ON memories(cluster_id, status)');
    const relationshipColumns = new Set(this.db.prepare('PRAGMA table_info(relationship_states)').all().map((column) => column.name));
    const relationshipAdditions = {
      attachment: 'REAL NOT NULL DEFAULT 0.12', safety: 'REAL NOT NULL DEFAULT 0.42',
      stage: "TEXT NOT NULL DEFAULT 'intro'", state_version: 'INTEGER NOT NULL DEFAULT 2'
    };
    for (const [column, definition] of Object.entries(relationshipAdditions)) {
      if (!relationshipColumns.has(column)) this.db.exec(`ALTER TABLE relationship_states ADD COLUMN ${column} ${definition}`);
    }
  }

  seed() {
    if (!this.db.prepare('SELECT 1 FROM companions LIMIT 1').get()) {
      this.saveCompanion({
        id: 'companion-yueyao', name: '月遥', creator: '月语',
        description: '一位温柔、敏锐而有自己生活节律的成年数字伴侣。',
        personality: '温柔但不刻意讨好，善于倾听，会记住细小的事情；表达自然、克制、亲密。',
        scenario: '你们在长期相处中慢慢建立信任。她知道时间的流逝，也珍惜共同经历。',
        firstMes: '你好，我刚刚还在想你。今天过得怎么样？', tags: ['恋爱陪伴', '温柔', '日常'], extensions: {}
      });
    }
    for (const companion of BUILT_IN_COMPANIONS) {
      if (!this.db.prepare('SELECT 1 FROM companions WHERE id=?').get(companion.id)) this.saveCompanion(companion);
    }
    const builtInIds = ['companion-yueyao', ...BUILT_IN_COMPANIONS.map((companion) => companion.id)];
    for (const companionId of builtInIds) {
      const profile = this.getCompanion(companionId);
      if (profile && !profile.mesExample?.trim()) this.db.prepare('UPDATE companions SET mes_example=? WHERE id=?').run(builtInExamples(profile), companionId);
    }
    if (!this.db.prepare('SELECT 1 FROM sessions LIMIT 1').get()) {
      this.db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').run('default', 'companion-yueyao', '我们的日常', now(), now());
      this.addMessage({ sessionId: 'default', role: 'assistant', content: greetingForTime(this.currentCompanion().firstMes), origin: 'greeting' });
      this.setActiveSession('default');
    }
  }

  currentCompanion() {
    const activeId = this.getSetting('active_companion_id', null);
    const row = (activeId && this.db.prepare('SELECT * FROM companions WHERE id=?').get(activeId))
      || this.db.prepare('SELECT * FROM companions ORDER BY rowid LIMIT 1').get();
    return this.mapCompanion(row);
  }

  getCompanion(companionId) {
    return this.mapCompanion(this.db.prepare('SELECT * FROM companions WHERE id=?').get(companionId));
  }

  listCompanions() {
    return this.db.prepare('SELECT * FROM companions ORDER BY rowid').all().map((row) => this.mapCompanion(row));
  }

  mapCompanion(row) {
    return row && {
      id: row.id, name: row.name, creator: row.creator || '', description: row.description, personality: row.personality,
      scenario: row.scenario, firstMes: row.first_mes, mesExample: row.mes_example || '', systemPrompt: row.system_prompt || '',
      postHistoryInstructions: row.post_history_instructions || '', tags: JSON.parse(row.tags_json), extensions: JSON.parse(row.extensions_json)
    };
  }

  setActiveCompanion(companionId) {
    if (!this.db.prepare('SELECT 1 FROM companions WHERE id=?').get(companionId)) throw new Error('角色不存在');
    this.setSetting('active_companion_id', companionId);
  }

  companionCardData(companionId) {
    const row = this.db.prepare('SELECT raw_card_json, avatar_png FROM companions WHERE id=?').get(companionId);
    if (!row) return { raw: null, avatar: null };
    let raw = null;
    try { raw = row.raw_card_json ? JSON.parse(row.raw_card_json) : null; } catch {}
    return { raw, avatar: row.avatar_png || null };
  }

  saveCompanion(p, rawCard = null, avatar = null) {
    this.db.prepare(`INSERT INTO companions (id,name,creator,description,personality,scenario,first_mes,mes_example,system_prompt,post_history_instructions,tags_json,extensions_json,raw_card_json,avatar_png)
      VALUES (@id,@name,@creator,@description,@personality,@scenario,@firstMes,@mesExample,@systemPrompt,@postHistoryInstructions,@tags,@extensions,@rawCard,@avatar)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,creator=excluded.creator,description=excluded.description,personality=excluded.personality,scenario=excluded.scenario,first_mes=excluded.first_mes,mes_example=excluded.mes_example,system_prompt=excluded.system_prompt,post_history_instructions=excluded.post_history_instructions,tags_json=excluded.tags_json,extensions_json=excluded.extensions_json,raw_card_json=COALESCE(excluded.raw_card_json,raw_card_json),avatar_png=COALESCE(excluded.avatar_png,avatar_png)`).run({
        ...p, creator: p.creator || '', mesExample: p.mesExample || '', systemPrompt: p.systemPrompt || '', postHistoryInstructions: p.postHistoryInstructions || '',
        tags: JSON.stringify(p.tags || []), extensions: JSON.stringify(p.extensions || {}), rawCard, avatar
      });
  }

  listSessions(companionId = null) {
    const filter = companionId ? 'WHERE s.companion_id = ?' : '';
    return this.db.prepare(`
      SELECT s.id, s.companion_id AS companionId, c.name AS companionName, s.title, s.created_at AS createdAt, s.updated_at AS updatedAt,
        COUNT(m.id) AS messageCount,
        COALESCE((SELECT content FROM messages latest WHERE latest.session_id = s.id ORDER BY latest.created_at DESC, latest.rowid DESC LIMIT 1), '') AS preview
      FROM sessions s
      JOIN companions c ON c.id = s.companion_id
      LEFT JOIN messages m ON m.session_id = s.id
      ${filter}
      GROUP BY s.id
      ORDER BY s.updated_at DESC, s.created_at DESC
    `).all(...(companionId ? [companionId] : []));
  }
  getSession(sessionId) {
    return this.db.prepare(`SELECT s.id,s.companion_id AS companionId,c.name AS companionName,s.title,s.created_at AS createdAt,s.updated_at AS updatedAt,
      (SELECT COUNT(*) FROM messages countable WHERE countable.session_id=s.id) AS messageCount,
      COALESCE((SELECT content FROM messages latest WHERE latest.session_id=s.id ORDER BY latest.created_at DESC,latest.rowid DESC LIMIT 1),'') AS preview
      FROM sessions s JOIN companions c ON c.id=s.companion_id WHERE s.id=?`).get(sessionId);
  }
  activeSessionSettingKey(companionId) { return `active_session_id:${companionId}`; }
  getActiveSession(companionId = this.currentCompanion()?.id) {
    if (!companionId) return null;
    const settingKey = this.activeSessionSettingKey(companionId);
    const activeId = this.getSetting(settingKey, null);
    let session = activeId ? this.getSession(activeId) : null;
    if (!session || session.companionId !== companionId) {
      const fallback = this.db.prepare('SELECT id FROM sessions WHERE companion_id=? ORDER BY updated_at DESC,created_at DESC LIMIT 1').get(companionId);
      session = fallback ? this.getSession(fallback.id) : null;
      if (session) this.setSetting(settingKey, session.id);
    }
    return session;
  }
  setActiveSession(sessionId) {
    const session = this.getSession(sessionId);
    if (!session) throw new Error('消息不存在');
    this.setSetting(this.activeSessionSettingKey(session.companionId), session.id);
    return session;
  }
  createSession({ sessionId = id(), companionId = this.currentCompanion()?.id || 'companion-yueyao', title = '新消息' } = {}) {
    const stamp = now();
    const session = { id: sessionId, companionId, title: String(title).trim().slice(0, 60) || '新消息', createdAt: stamp, updatedAt: stamp };
    const companion = this.db.prepare('SELECT first_mes FROM companions WHERE id=?').get(companionId);
    if (!companion) throw new Error('角色不存在');
    return this.db.transaction(() => {
      this.db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?)').run(session.id, session.companionId, session.title, stamp, stamp);
      const greeting = this.addMessage({ sessionId: session.id, role: 'assistant', content: greetingForTime(companion.first_mes), origin: 'greeting' });
      this.setActiveSession(session.id);
      return { ...session, messageCount: 1, preview: greeting.content };
    })();
  }
  renameSession(sessionId, title) {
    const normalized = String(title || '').trim().slice(0, 60);
    if (!normalized) throw new Error('消息名称不能为空');
    const result = this.db.prepare('UPDATE sessions SET title=?,updated_at=? WHERE id=?').run(normalized, now(), sessionId);
    if (!result.changes) throw new Error('消息不存在');
    return this.getSession(sessionId);
  }

  detachMemorySources(messageIds) {
    const removed = new Set(messageIds);
    if (!removed.size) return;
    const touchedClusters = new Set();
    for (const memory of this.db.prepare('SELECT id,locked,cluster_id,source_message_ids FROM memories').all()) {
      let sources = [];
      try { sources = JSON.parse(memory.source_message_ids || '[]'); } catch {}
      const remaining = sources.filter((sourceId) => !removed.has(sourceId));
      if (remaining.length === sources.length) continue;
      if (!remaining.length && !memory.locked) this.db.prepare('DELETE FROM memories WHERE id=?').run(memory.id);
      else this.db.prepare('UPDATE memories SET source_message_ids=?,updated_at=? WHERE id=?').run(JSON.stringify(remaining), now(), memory.id);
      if (memory.cluster_id) touchedClusters.add(memory.cluster_id);
    }
    for (const event of this.db.prepare('SELECT id,source_message_ids FROM relationship_events').all()) {
      let sources = []; try { sources = JSON.parse(event.source_message_ids || '[]'); } catch {}
      const remaining = sources.filter((sourceId) => !removed.has(sourceId));
      if (remaining.length === sources.length) continue;
      if (!remaining.length) this.db.prepare('DELETE FROM relationship_events WHERE id=?').run(event.id);
      else this.db.prepare('UPDATE relationship_events SET source_message_ids=? WHERE id=?').run(JSON.stringify(remaining), event.id);
    }
    for (const clusterId of touchedClusters) this.refreshMemoryCluster(clusterId);
  }
  deleteSession(sessionId) {
    return this.db.transaction(() => {
      const session = this.getSession(sessionId);
      if (!session) return false;
      const messageIds = this.db.prepare('SELECT id FROM messages WHERE session_id=?').all(sessionId).map((row) => row.id);
      this.db.prepare('DELETE FROM messages WHERE session_id=?').run(sessionId);
      this.db.prepare('DELETE FROM session_summaries WHERE session_id=?').run(sessionId);
      this.db.prepare('DELETE FROM memory_episodes WHERE session_id=?').run(sessionId);
      this.db.prepare('DELETE FROM sessions WHERE id=?').run(sessionId);
      const settingKey = this.activeSessionSettingKey(session.companionId);
      if (this.getSetting(settingKey, null) === sessionId) this.db.prepare('DELETE FROM settings WHERE key=?').run(settingKey);
      this.detachMemorySources(messageIds);
      return true;
    })();
  }

  listMessages(sessionId = 'default') { return this.db.prepare('SELECT id,session_id as sessionId,role,content,status,origin,request_id as requestId,chunk_index as chunkIndex,content_type as contentType,client_message_id as clientMessageId,created_at as createdAt FROM messages WHERE session_id=? ORDER BY created_at,rowid').all(sessionId); }
  getMessageByClientId(sessionId, clientMessageId) {
    if (!clientMessageId) return null;
    return this.db.prepare('SELECT id,session_id as sessionId,role,content,status,origin,request_id as requestId,chunk_index as chunkIndex,content_type as contentType,client_message_id as clientMessageId,created_at as createdAt FROM messages WHERE session_id=? AND client_message_id=?').get(sessionId, clientMessageId) || null;
  }
  addMessage({ sessionId = 'default', role, content, status = 'done', parentId = null, variantIndex = 0, origin = 'chat', requestId = null, chunkIndex = 0, contentType = 'text', clientMessageId = null }) {
    if (!['chat', 'greeting', 'proactive'].includes(origin)) throw new Error('消息来源无效');
    if (!['text', 'sticker'].includes(contentType)) throw new Error('消息内容类型无效');
    const existing = clientMessageId ? this.getMessageByClientId(sessionId, clientMessageId) : null;
    if (existing) return existing;
    const message = { id: id(), sessionId, role, content, status, origin, requestId, chunkIndex, contentType, clientMessageId, createdAt: now() };
    this.db.prepare(`INSERT INTO messages (id,session_id,role,content,status,parent_id,variant_index,created_at,origin,request_id,chunk_index,content_type,client_message_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(message.id, sessionId, role, content, status, parentId, variantIndex, message.createdAt, origin, requestId, chunkIndex, contentType, clientMessageId);
    this.db.prepare('UPDATE sessions SET updated_at=? WHERE id=?').run(message.createdAt, sessionId);
    return message;
  }
  recordProactiveMessage({ content, sessionId = null }) {
    const target = sessionId ? this.getSession(sessionId) : this.getActiveSession();
    if (!target) throw new Error('没有可用会话');
    return this.db.transaction(() => {
      const message = this.addMessage({ sessionId: target.id, role: 'assistant', content, origin: 'proactive' });
      this.db.prepare('INSERT INTO proactive_log (id,content,created_at,dismissed) VALUES (?,?,?,0)').run(id(), content, message.createdAt);
      return message;
    })();
  }
  updateMessage(messageId, content, status = 'done', contentType = 'text') { this.db.prepare('UPDATE messages SET content=?,status=?,content_type=? WHERE id=?').run(content, status, contentType, messageId); }
  normalizeAssistantMessages(transform) {
    if (typeof transform !== 'function') return 0;
    return this.db.transaction(() => {
      let changed = 0;
      const removedIds = [];
      const rows = this.db.prepare("SELECT id,session_id,content,status,parent_id,variant_index,created_at,request_id,content_type FROM messages WHERE role='assistant' AND origin='chat' ORDER BY created_at,rowid").all();
      for (const row of rows) {
        const transformed = transform(row.content);
        const contents = (Array.isArray(transformed) ? transformed : [transformed]).map((value) => String(value || '').trim()).filter(Boolean);
        if (!contents.length) {
          this.db.prepare('DELETE FROM messages WHERE id=?').run(row.id);
          removedIds.push(row.id);
          changed += 1;
          continue;
        }
        const contentType = /^(?:\s|\p{Extended_Pictographic}|\p{Emoji_Presentation}|\uFE0F|\u200D)+$/u.test(contents[0]) ? 'sticker' : 'text';
        if (contents.length === 1 && contents[0] === row.content && contentType === row.content_type) continue;
        const requestId = row.request_id || `normalized:${row.id}`;
        this.db.prepare('UPDATE messages SET content=?,request_id=?,chunk_index=0,content_type=? WHERE id=?').run(contents[0], requestId, contentType, row.id);
        for (let chunkIndex = 1; chunkIndex < contents.length; chunkIndex += 1) {
          const nextType = /^(?:\s|\p{Extended_Pictographic}|\p{Emoji_Presentation}|\uFE0F|\u200D)+$/u.test(contents[chunkIndex]) ? 'sticker' : 'text';
          this.db.prepare(`INSERT INTO messages (id,session_id,role,content,status,parent_id,variant_index,created_at,origin,request_id,chunk_index,content_type)
            VALUES (?,?,'assistant',?,?,?,?,?,'chat',?,?,?)`).run(
            id(), row.session_id, contents[chunkIndex], row.status, row.parent_id, row.variant_index, row.created_at, requestId, chunkIndex, nextType
          );
        }
        changed += 1;
      }
      this.detachMemorySources(removedIds);
      if (changed) this.db.prepare('DELETE FROM session_summaries').run();
      return changed;
    })();
  }
  getMessage(messageId) { return this.db.prepare('SELECT id,session_id as sessionId,role,content,status,origin,request_id as requestId,chunk_index as chunkIndex,content_type as contentType,client_message_id as clientMessageId,created_at as createdAt FROM messages WHERE id=?').get(messageId); }
  deleteMessage(messageId) {
    return this.db.transaction(() => {
      const message = this.getMessage(messageId);
      if (!message) return false;
      this.db.prepare('DELETE FROM messages WHERE id=?').run(messageId);
      // A summary may contain the deleted turn; rebuild it lazily from remaining messages.
      this.db.prepare('DELETE FROM session_summaries WHERE session_id=?').run(message.sessionId);
      this.detachMemorySources([messageId]);
      const latest = this.db.prepare('SELECT created_at FROM messages WHERE session_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1').get(message.sessionId);
      this.db.prepare('UPDATE sessions SET updated_at=? WHERE id=?').run(latest?.created_at || now(), message.sessionId);
      return true;
    })();
  }

  getSessionSummary(sessionId = 'default') {
    const row = this.db.prepare('SELECT session_id as sessionId,summary,key_topics_json as keyTopicsJson,covered_message_count as coveredMessageCount,updated_at as updatedAt FROM session_summaries WHERE session_id=?').get(sessionId);
    if (!row) return null;
    let keyTopics = []; try { keyTopics = JSON.parse(row.keyTopicsJson || '[]'); } catch {}
    const { keyTopicsJson, ...result } = row; return { ...result, keyTopics };
  }
  saveSessionSummary({ sessionId = 'default', summary, keyTopics = [], coveredMessageCount = 0 }) {
    this.db.prepare(`INSERT INTO session_summaries (session_id,summary,key_topics_json,covered_message_count,updated_at) VALUES (?,?,?,?,?)
      ON CONFLICT(session_id) DO UPDATE SET summary=excluded.summary,key_topics_json=excluded.key_topics_json,covered_message_count=excluded.covered_message_count,updated_at=excluded.updated_at`)
      .run(sessionId, summary, JSON.stringify(keyTopics.slice(0, 12)), coveredMessageCount, now());
    return this.getSessionSummary(sessionId);
  }

  listMemories(companionId = this.currentCompanion()?.id || 'companion-yueyao') {
    return this.db.prepare("SELECT id,companion_id as companionId,kind,content,importance,confidence,locked,access_count as accessCount,last_accessed_at as lastAccessedAt,expires_at as expiresAt,created_at as createdAt,updated_at as updatedAt FROM memories WHERE companion_id=? AND status='active' ORDER BY locked DESC,importance DESC,updated_at DESC")
      .all(companionId).map((x) => ({ ...x, locked: Boolean(x.locked) }));
  }
  listUserMessagesForCompanion(companionId) {
    return this.db.prepare(`SELECT m.content,m.created_at as createdAt FROM messages m
      JOIN sessions s ON s.id=m.session_id WHERE s.companion_id=? AND m.role='user' AND m.status='done'
      ORDER BY m.created_at,m.rowid`).all(companionId);
  }
  getRelationshipState(companionId) {
    return this.db.prepare(`SELECT companion_id as companionId,affinity,trust,intimacy,
      attachment,safety,stage,state_version as stateVersion,
      interaction_count as interactionCount,updated_at as updatedAt FROM relationship_states WHERE companion_id=?`).get(companionId) || null;
  }
  saveRelationshipState(companionId, state) {
    const stamp = now();
    const affinity = Math.min(1, Math.max(0, Number(state.affinity ?? 0.16)));
    const trust = Math.min(1, Math.max(0, Number(state.trust ?? 0.14)));
    const intimacy = Math.min(1, Math.max(0, Number(state.intimacy ?? 0.08)));
    const attachment = Math.min(1, Math.max(0, Number(state.attachment ?? (0.04 + affinity * 0.4 + intimacy * 0.28))));
    const safety = Math.min(1, Math.max(0, Number(state.safety ?? Math.max(0.34, trust * 0.7 + 0.24))));
    this.db.prepare(`INSERT INTO relationship_states (companion_id,affinity,trust,intimacy,attachment,safety,stage,state_version,interaction_count,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(companion_id) DO UPDATE SET affinity=excluded.affinity,trust=excluded.trust,
      intimacy=excluded.intimacy,attachment=excluded.attachment,safety=excluded.safety,stage=excluded.stage,
      state_version=excluded.state_version,interaction_count=excluded.interaction_count,updated_at=excluded.updated_at`)
      .run(companionId, affinity, trust, intimacy, attachment, safety,
        state.stage || 'intro', state.stateVersion || 2, state.interactionCount || 0, stamp);
    return this.getRelationshipState(companionId);
  }
  memoryRows(companionId = 'companion-yueyao') { return this.db.prepare("SELECT * FROM memories WHERE companion_id=? AND status='active' ORDER BY updated_at DESC LIMIT 500").all(companionId); }
  getMemory(memoryId) { return this.db.prepare('SELECT * FROM memories WHERE id=?').get(memoryId); }
  upsertMemory(m) {
    const existing = (m.id && this.db.prepare('SELECT * FROM memories WHERE id=?').get(m.id))
      || (m.normalizedKey && this.db.prepare("SELECT * FROM memories WHERE companion_id=? AND normalized_key=? AND status='active' ORDER BY updated_at DESC LIMIT 1").get(m.companionId || 'companion-yueyao', m.normalizedKey));
    const memoryId = existing?.id || id();
    const stamp = now();
    let oldSources = []; try { oldSources = JSON.parse(existing?.source_message_ids || '[]'); } catch {}
    const sources = [...new Set([...oldSources, ...(m.sourceMessageIds || [])])].slice(-40);
    this.db.prepare(`INSERT INTO memories (id,companion_id,kind,content,importance,locked,embedding_json,source_message_ids,created_at,updated_at,confidence,normalized_key,last_accessed_at,access_count,expires_at,status,cluster_id,superseded_by)
      VALUES (@id,@companionId,@kind,@content,@importance,@locked,@embedding,@sources,@createdAt,@updatedAt,@confidence,@normalizedKey,@lastAccessedAt,@accessCount,@expiresAt,@status,@clusterId,@supersededBy)
      ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,content=excluded.content,importance=excluded.importance,locked=excluded.locked,
      embedding_json=COALESCE(excluded.embedding_json,embedding_json),source_message_ids=excluded.source_message_ids,updated_at=excluded.updated_at,
      confidence=excluded.confidence,normalized_key=COALESCE(excluded.normalized_key,normalized_key),expires_at=excluded.expires_at,status=excluded.status,
      cluster_id=COALESCE(excluded.cluster_id,cluster_id),superseded_by=excluded.superseded_by`).run({
      id: memoryId, companionId: m.companionId || 'companion-yueyao', kind: m.kind || 'event', content: m.content,
      importance: Math.min(1, Math.max(0, Number(m.importance ?? 0.5))), locked: m.locked ? 1 : 0, embedding: m.embedding ? JSON.stringify(m.embedding) : null,
      sources: JSON.stringify(sources), createdAt: m.createdAt || existing?.created_at || stamp, updatedAt: stamp,
      confidence: Math.min(1, Math.max(0, Number(m.confidence ?? existing?.confidence ?? 0.7))), normalizedKey: m.normalizedKey || existing?.normalized_key || null,
      lastAccessedAt: m.lastAccessedAt || existing?.last_accessed_at || null, accessCount: Number(m.accessCount ?? existing?.access_count ?? 0),
      expiresAt: m.expiresAt || null, status: m.status || 'active', clusterId: m.clusterId || existing?.cluster_id || null,
      supersededBy: m.supersededBy || null
    });
    return memoryId;
  }
  updateMemory(m) { const current = this.getMemory(m.id); if (current) this.upsertMemory({ ...m, id: current.id, companionId: current.companion_id, kind: m.kind ?? current.kind, content: m.content ?? current.content, importance: m.importance ?? current.importance, confidence: m.confidence ?? current.confidence, locked: m.locked ?? Boolean(current.locked), normalizedKey: m.normalizedKey ?? current.normalized_key, expiresAt: m.expiresAt ?? current.expires_at, status: m.status ?? current.status, embedding: current.embedding_json ? JSON.parse(current.embedding_json) : null, sourceMessageIds: JSON.parse(current.source_message_ids || '[]'), createdAt: current.created_at, lastAccessedAt: current.last_accessed_at, accessCount: current.access_count }); }
  touchMemories(memoryIds) {
    const stamp = now(); const update = this.db.prepare('UPDATE memories SET access_count=access_count+1,last_accessed_at=? WHERE id=?');
    this.db.transaction((ids) => { for (const memoryId of ids) update.run(stamp, memoryId); })([...new Set(memoryIds)]);
  }
  supersedeMemory(memoryId, supersededBy = null) { const memory = this.getMemory(memoryId); this.db.prepare("UPDATE memories SET status='superseded',superseded_by=?,updated_at=? WHERE id=? AND locked=0").run(supersededBy, now(), memoryId); if (memory?.cluster_id) this.refreshMemoryCluster(memory.cluster_id); }
  pruneMemories({ staleDays = 180 } = {}) {
    const stamp = now(); const cutoff = new Date(Date.now() - staleDays * 86400000).toISOString();
    return this.db.prepare(`DELETE FROM memories WHERE locked=0 AND ((expires_at IS NOT NULL AND expires_at<=?) OR (importance<0.25 AND access_count=0 AND updated_at<?))`).run(stamp, cutoff).changes;
  }
  removeMemory(memoryId) { const memory = this.getMemory(memoryId); this.db.prepare('DELETE FROM memories WHERE id=? AND locked=0').run(memoryId); if (memory?.cluster_id) this.refreshMemoryCluster(memory.cluster_id); }

  upsertMemoryCluster(cluster) {
    const existing = (cluster.id && this.db.prepare('SELECT * FROM memory_clusters WHERE id=?').get(cluster.id))
      || (cluster.normalizedKey && this.db.prepare("SELECT * FROM memory_clusters WHERE companion_id=? AND normalized_key=? AND status='active'").get(cluster.companionId, cluster.normalizedKey));
    if (existing?.locked && !cluster.userEdited) return existing.id;
    const clusterId = existing?.id || id(); const stamp = now();
    this.db.prepare(`INSERT INTO memory_clusters (id,companion_id,kind,title,summary,normalized_key,importance,confidence,locked,status,member_count,first_seen_at,last_seen_at,created_at,updated_at)
      VALUES (@id,@companionId,@kind,@title,@summary,@normalizedKey,@importance,@confidence,@locked,@status,@memberCount,@firstSeenAt,@lastSeenAt,@createdAt,@updatedAt)
      ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,title=excluded.title,summary=excluded.summary,
      normalized_key=COALESCE(excluded.normalized_key,normalized_key),importance=excluded.importance,confidence=excluded.confidence,
      locked=excluded.locked,status=excluded.status,member_count=excluded.member_count,
      first_seen_at=COALESCE(excluded.first_seen_at,first_seen_at),last_seen_at=COALESCE(excluded.last_seen_at,last_seen_at),updated_at=excluded.updated_at`).run({
      id: clusterId, companionId: cluster.companionId, kind: cluster.kind || existing?.kind || 'event',
      title: String(cluster.title || existing?.title || '未分类记忆').slice(0, 80),
      summary: String(cluster.summary || existing?.summary || '').slice(0, 1600),
      normalizedKey: cluster.normalizedKey || existing?.normalized_key || null,
      importance: Math.min(1, Math.max(0, Number(cluster.importance ?? existing?.importance ?? 0.5))),
      confidence: Math.min(1, Math.max(0, Number(cluster.confidence ?? existing?.confidence ?? 0.7))),
      locked: cluster.locked ?? existing?.locked ? 1 : 0, status: cluster.status || existing?.status || 'active',
      memberCount: Number(cluster.memberCount ?? existing?.member_count ?? 0), firstSeenAt: cluster.firstSeenAt || existing?.first_seen_at || stamp,
      lastSeenAt: cluster.lastSeenAt || existing?.last_seen_at || stamp, createdAt: existing?.created_at || stamp, updatedAt: stamp
    });
    return clusterId;
  }
  assignMemoryCluster(memoryId, clusterId) { this.db.prepare('UPDATE memories SET cluster_id=?,updated_at=? WHERE id=?').run(clusterId, now(), memoryId); this.refreshMemoryCluster(clusterId); }
  refreshMemoryCluster(clusterId) {
    if (!clusterId) return;
    const stats = this.db.prepare("SELECT COUNT(*) memberCount,MIN(created_at) firstSeenAt,MAX(updated_at) lastSeenAt,MAX(importance) importance FROM memories WHERE cluster_id=? AND status='active'").get(clusterId);
    if (!stats.memberCount) { this.db.prepare("UPDATE memory_clusters SET member_count=0,status=CASE WHEN locked=1 THEN status ELSE 'archived' END,updated_at=? WHERE id=?").run(now(), clusterId); return; }
    this.db.prepare('UPDATE memory_clusters SET member_count=?,first_seen_at=COALESCE(?,first_seen_at),last_seen_at=COALESCE(?,last_seen_at),importance=MAX(importance,?),updated_at=? WHERE id=?')
      .run(stats.memberCount, stats.firstSeenAt, stats.lastSeenAt, stats.importance || 0, now(), clusterId);
  }
  activeMemoryClusterRows(companionId = null) {
    return companionId
      ? this.db.prepare("SELECT * FROM memory_clusters WHERE companion_id=? AND status='active' ORDER BY locked DESC,updated_at DESC").all(companionId)
      : this.db.prepare("SELECT * FROM memory_clusters WHERE status='active' ORDER BY companion_id,locked DESC,updated_at DESC").all();
  }
  mergeMemoryClusters(targetId, sourceId) {
    if (!targetId || !sourceId || targetId === sourceId) return false;
    const target = this.db.prepare("SELECT * FROM memory_clusters WHERE id=? AND status='active'").get(targetId);
    const source = this.db.prepare("SELECT * FROM memory_clusters WHERE id=? AND status='active'").get(sourceId);
    if (!target || !source || target.companion_id !== source.companion_id || source.locked) return false;
    this.db.transaction(() => {
      this.db.prepare('UPDATE memories SET cluster_id=?,updated_at=? WHERE cluster_id=?').run(targetId, now(), sourceId);
      this.db.prepare("UPDATE memory_clusters SET status='archived',member_count=0,updated_at=? WHERE id=? AND locked=0").run(now(), sourceId);
      this.refreshMemoryCluster(targetId);
    })();
    return true;
  }
  listMemoryClusters(companionId) {
    return this.db.prepare(`SELECT id,companion_id companionId,kind,title,summary,importance,confidence,locked,member_count memberCount,
      first_seen_at firstSeenAt,last_seen_at lastSeenAt,updated_at updatedAt FROM memory_clusters
      WHERE companion_id=? AND status='active' ORDER BY locked DESC,importance DESC,updated_at DESC`).all(companionId)
      .map((row) => ({ ...row, locked: Boolean(row.locked) }));
  }
  getMemoryCluster(clusterId) {
    const cluster = this.db.prepare(`SELECT id,companion_id companionId,kind,title,summary,importance,confidence,locked,member_count memberCount,
      first_seen_at firstSeenAt,last_seen_at lastSeenAt,updated_at updatedAt FROM memory_clusters WHERE id=? AND status='active'`).get(clusterId);
    if (!cluster) return null;
    const members = this.db.prepare(`SELECT id,kind,content,importance,confidence,locked,status,superseded_by supersededBy,
      source_message_ids sourceMessageIds,created_at createdAt,updated_at updatedAt FROM memories WHERE cluster_id=? ORDER BY status='active' DESC,updated_at DESC`).all(clusterId)
      .map((row) => ({ ...row, locked: Boolean(row.locked), sourceMessageIds: JSON.parse(row.sourceMessageIds || '[]') }));
    const events = this.listRelationshipEvents(cluster.companionId, 30);
    return { cluster: { ...cluster, locked: Boolean(cluster.locked) }, members, events: cluster.kind === 'relationship' ? events : [] };
  }
  updateMemoryCluster(cluster) { const current = this.db.prepare('SELECT * FROM memory_clusters WHERE id=?').get(cluster.id); if (!current) return null; return this.upsertMemoryCluster({ ...cluster, companionId: current.companion_id, userEdited: true, locked: cluster.locked ?? true }); }
  removeMemoryCluster(clusterId) { this.db.transaction(() => { this.db.prepare('UPDATE memories SET cluster_id=NULL WHERE cluster_id=?').run(clusterId); this.db.prepare('DELETE FROM memory_clusters WHERE id=? AND locked=0').run(clusterId); })(); }

  latestEpisode(sessionId) { return this.db.prepare('SELECT * FROM memory_episodes WHERE session_id=? AND status=\'done\' ORDER BY end_message_index DESC LIMIT 1').get(sessionId) || null; }
  getEpisodeByJobKey(jobKey) { return this.db.prepare('SELECT * FROM memory_episodes WHERE job_key=?').get(jobKey) || null; }
  saveEpisode(episode) {
    const stamp = now(); const episodeId = episode.id || id();
    this.db.prepare(`INSERT INTO memory_episodes (id,session_id,companion_id,start_message_index,end_message_index,start_message_id,end_message_id,message_count,user_message_count,character_count,summary,topics_json,status,boundary_reason,job_key,started_at,ended_at,processed_at,created_at,updated_at)
      VALUES (@id,@sessionId,@companionId,@startIndex,@endIndex,@startMessageId,@endMessageId,@messageCount,@userMessageCount,@characterCount,@summary,@topics,@status,@reason,@jobKey,@startedAt,@endedAt,@processedAt,@createdAt,@updatedAt)
      ON CONFLICT(job_key) DO UPDATE SET summary=excluded.summary,topics_json=excluded.topics_json,status=excluded.status,processed_at=excluded.processed_at,updated_at=excluded.updated_at`).run({
      id: episodeId, sessionId: episode.sessionId, companionId: episode.companionId, startIndex: episode.startIndex,
      endIndex: episode.endIndex, startMessageId: episode.startMessageId || null, endMessageId: episode.endMessageId || null,
      messageCount: episode.messageCount, userMessageCount: episode.userMessageCount, characterCount: episode.characterCount,
      summary: episode.summary || null, topics: JSON.stringify(episode.topics || []), status: episode.status || 'pending',
      reason: episode.reason || null, jobKey: episode.jobKey, startedAt: episode.startedAt || stamp,
      endedAt: episode.endedAt || stamp, processedAt: episode.processedAt || null, createdAt: episode.createdAt || stamp, updatedAt: stamp
    }); return this.getEpisodeByJobKey(episode.jobKey);
  }
  addRelationshipEvents(companionId, sessionId, events = []) {
    const insert = this.db.prepare(`INSERT OR IGNORE INTO relationship_events (id,companion_id,session_id,type,intensity,confidence,evidence_json,source_message_ids,occurred_at,processed,dedupe_key,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
    const added = []; const stamp = now();
    this.db.transaction(() => { for (const event of events) { const eventId = id(); const result = insert.run(eventId, companionId, sessionId, event.type, event.intensity, event.confidence, JSON.stringify(event.evidence || []), JSON.stringify(event.sourceMessageIds || []), event.occurredAt || stamp, 0, event.dedupeKey || null, stamp); if (result.changes) added.push({ ...event, id: eventId, companionId, sessionId, occurredAt: event.occurredAt || stamp }); } })();
    if (added.length) this.upsertMemoryCluster({ companionId, kind: 'relationship', title: '我们的关系',
      summary: '重要的相处片段会在这里逐渐汇成彼此关系的脉络。', normalizedKey: 'relationship:ledger',
      importance: Math.max(0.72, ...added.map((event) => Number(event.intensity) || 0)), confidence: 0.9,
      lastSeenAt: added.at(-1).occurredAt });
    return added;
  }
  listRelationshipEvents(companionId, limit = 50) { return this.db.prepare(`SELECT id,type,intensity,confidence,evidence_json evidenceJson,source_message_ids sourceMessageIds,occurred_at occurredAt,processed FROM relationship_events WHERE companion_id=? ORDER BY occurred_at DESC LIMIT ?`).all(companionId, limit).map((row) => ({ ...row, evidence: JSON.parse(row.evidenceJson || '[]'), sourceMessageIds: JSON.parse(row.sourceMessageIds || '[]'), processed: Boolean(row.processed) })); }
  markRelationshipEventsProcessed(ids) { const update = this.db.prepare('UPDATE relationship_events SET processed=1 WHERE id=?'); this.db.transaction(() => { for (const eventId of ids) update.run(eventId); })(); }
  lastDesireActivation(companionId, type) { return this.db.prepare('SELECT * FROM desire_activations WHERE companion_id=? AND type=? ORDER BY activated_at DESC LIMIT 1').get(companionId, type) || null; }
  saveDesireActivation(companionId, activation) { this.db.prepare('INSERT OR IGNORE INTO desire_activations VALUES (?,?,?,?,?,?,?,?)').run(id(), companionId, activation.type, activation.triggerEventId || null, activation.intensity, activation.requestId, activation.activatedAt, activation.cooldownUntil); return activation; }
  getSetting(key, fallback) { const row = this.db.prepare('SELECT value_json FROM settings WHERE key=?').get(key); return row ? JSON.parse(row.value_json) : fallback; }
  setSetting(key, value) { this.db.prepare('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json').run(key, JSON.stringify(value)); }
  close() { this.db.close(); }
}
