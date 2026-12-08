const DAY = 86_400_000;
const LONG_TERM_KINDS = new Set(['profile', 'preference', 'relationship', 'event', 'reflection']);
const SUMMARY_CHUNK_TOKENS = 6_000;
const EPISODE_MAX_MESSAGES = 24;
const EPISODE_MAX_CHARS = 6_000;
const EPISODE_GAP_MS = 30 * 60_000;
const FAREWELL_CUE = /晚安|先睡了|我去睡|回头聊|下次聊|先走了|拜拜|再见|一会儿再聊/u;

const clamp01 = (value, fallback = 0.5) => Math.min(1, Math.max(0, Number.isFinite(Number(value)) ? Number(value) : fallback));
const ageDays = (value, now = Date.now()) => value ? Math.max(0, (now - Date.parse(value)) / DAY) : Number.POSITIVE_INFINITY;

export const normalizeMemoryKey = (value = '') => value.toLowerCase().normalize('NFKC')
  .replace(/[\s\p{P}\p{S}]+/gu, '').slice(0, 160);

const terms = (value = '') => {
  const normalized = value.toLowerCase().normalize('NFKC');
  const result = new Set(normalized.match(/[a-z\d]+/g) || []);
  const cjk = (normalized.match(/[\p{Script=Han}]+/gu) || []).join('');
  for (let index = 0; index < cjk.length; index += 1) {
    result.add(cjk[index]);
    if (index < cjk.length - 1) result.add(cjk.slice(index, index + 2));
  }
  return result;
};

const dice = (left, right) => {
  const a = terms(left), b = terms(right);
  if (!a.size || !b.size) return 0;
  let intersection = 0; for (const token of a) if (b.has(token)) intersection += 1;
  return (2 * intersection) / (a.size + b.size);
};

const safeDate = (value) => {
  if (!value) return null;
  const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

const conversationMessages = (messages = []) => messages.filter((message) => ['user', 'assistant'].includes(message?.role)
  && typeof message?.content === 'string' && message.content.trim());

export function formatAttributedTranscript(messages = [], companionName = '角色') {
  return conversationMessages(messages).map((message) => JSON.stringify({
    messageId: message.id || null,
    speaker: message.role,
    speakerName: message.role === 'user' ? '用户' : companionName,
    content: message.content,
  })).join('\n');
}

const explicitProfilePatterns = [
  {
    key: 'profile:birthday', importance: 0.98,
    pattern: /(?:我的生日|我生日|生日)(?:是|在|为)?\s*((?:19|20)\d{2})?\s*[-/.]?\s*([01]?\d)\s*[-/.]\s*([0-3]?\d)(?:日|号)?/u,
    content: (match) => `用户的生日是${match[1] ? `${match[1]}年` : ''}${Number(match[2])}月${Number(match[3])}日。`,
  },
  {
    key: 'profile:birthday', importance: 0.98,
    pattern: /(?:我的生日|我生日|生日)(?:是|在|为)?\s*((?:19|20)\d{2}年\s*)?([01]?\d月\s*[0-3]?\d(?:日|号)?)/u,
    content: (match) => `用户的生日是${`${match[1] || ''}${match[2]}`.replace(/\s+/g, '')}。`,
  },
  {
    key: 'profile:name', importance: 0.96,
    pattern: /(?:我叫|我的名字是)\s*([^，。！？,.!?\s]{1,20})/u,
    content: (match) => `用户的名字是${match[1]}。`,
  },
  {
    key: 'profile:hometown', importance: 0.88,
    pattern: /(?:我的家乡是|我来自)\s*([^，。！？,.!?]{1,30})/u,
    content: (match) => `用户来自${match[1].trim()}。`,
  },
  {
    key: 'profile:occupation', importance: 0.86,
    pattern: /(?:我的职业是|我是(?:一名|一个)?)([^，。！？,.!?]{1,24}(?:学生|老师|教师|医生|护士|律师|程序员|工程师|设计师|作家|研究员|自由职业者))/u,
    content: (match) => `用户的职业是${match[1].trim()}。`,
  },
];

const explicitProfileTitles = Object.freeze({
  'profile:birthday': '生日',
  'profile:name': '姓名',
  'profile:hometown': '家乡',
  'profile:occupation': '职业',
});

export function extractExplicitProfileMemories(messages = []) {
  const found = new Map();
  for (const message of messages) {
    if (message?.role !== 'user' || !message.id || typeof message.content !== 'string') continue;
    for (const definition of explicitProfilePatterns) {
      const match = message.content.match(definition.pattern);
      if (!match) continue;
      found.set(definition.key, {
        companionId: null, kind: 'profile', content: definition.content(match), normalizedKey: definition.key,
        importance: definition.importance, confidence: 1, sourceMessageIds: [message.id],
      });
    }
  }
  return [...found.values()];
}

export class MemoryEngine {
  constructor(db, _dataRoot, api) { this.db = db; this.api = api; }

  companionIdForSession(sessionId) {
    return this.db.getSession?.(sessionId)?.companionId || 'companion-yueyao';
  }

  score(row, query, now = Date.now()) {
    const relevance = dice(query, row.content);
    const halfLife = row.kind === 'event' ? 75 : row.kind === 'reflection' ? 120 : 240;
    const freshness = Math.exp(-ageDays(row.updated_at, now) / halfLife);
    const frequency = 1 - Math.exp(-Math.max(0, Number(row.access_count) || 0) / 4);
    const accessRecency = Number(row.access_count) > 0 ? Math.exp(-ageDays(row.last_accessed_at, now) / 60) : 0;
    const strength = frequency * 0.65 + accessRecency * 0.35;
    const pinned = row.locked ? 1 : 0;
    return relevance * 0.42 + clamp01(row.importance) * 0.22 + clamp01(row.confidence, 0.7) * 0.1
      + freshness * 0.12 + strength * 0.09 + pinned * 0.05;
  }

  async retrieve(query, limit = 7, companionId = 'companion-yueyao') {
    const rows = this.db.memoryRows(companionId);
    const clusters = this.db.listMemoryClusters?.(companionId) || [];
    if (!rows.length && !clusters.length) return [];
    const rankedClusters = clusters.map((cluster) => ({ cluster, score: dice(query, `${cluster.title} ${cluster.summary}`) * 0.52 + cluster.importance * 0.33 + (cluster.locked ? 0.15 : 0) }))
      .sort((left, right) => right.score - left.score).slice(0, Math.min(4, limit));
    const usedClusters = new Set(rankedClusters.map(({ cluster }) => cluster.id));
    const ranked = rows.map((row) => ({ row, score: this.score(row, query) }))
      // Highly important facts act like Letta-style always-visible core memory.
      .filter(({ row, score }) => score >= 0.24 || row.locked || row.importance >= 0.86)
      .sort((left, right) => right.score - left.score)
      .filter(({ row }) => !usedClusters.has(row.cluster_id) || row.locked || dice(query, row.content) >= 0.35)
      .slice(0, Math.max(0, limit - rankedClusters.length));
    this.db.touchMemories(ranked.map(({ row }) => row.id));
    return [
      ...rankedClusters.map(({ cluster }) => cluster.kind === 'relationship'
        ? `[双方关系主题：${cluster.title}] ${cluster.summary}`
        : `[关于用户的主题：${cluster.title}] ${cluster.summary}`),
      ...ranked.map(({ row }) => `[关于用户的记忆] ${row.content}`),
    ];
  }

  migrateLegacyMemories(companionId = null) {
    const companions = companionId ? [{ id: companionId }] : (this.db.listCompanions?.() || []);
    const changed = [];
    for (const companion of companions) {
      const rows = this.db.memoryRows(companion.id); const byKey = new Map();
      for (const row of rows) {
        const key = row.normalized_key || normalizeMemoryKey(row.content);
        const previous = byKey.get(key);
        if (previous && !row.locked) { this.db.supersedeMemory(row.id, previous.id); changed.push(row.id); continue; }
        if (!previous || row.locked) byKey.set(key, row);
      }
      for (const row of byKey.values()) {
        if (row.cluster_id) continue;
        const clusterId = this.db.upsertMemoryCluster({ companionId: companion.id, kind: row.kind,
          title: row.content.replace(/[。！？.!?].*$/u, '').slice(0, 24) || '未分类记忆', summary: row.content,
          normalizedKey: `legacy:${row.kind}:${row.normalized_key || normalizeMemoryKey(row.content)}`,
          importance: row.importance, confidence: row.confidence, locked: Boolean(row.locked), memberCount: 1,
          firstSeenAt: row.created_at, lastSeenAt: row.updated_at });
        this.db.assignMemoryCluster(row.id, clusterId); changed.push(clusterId);
      }
    }
    changed.push(...this.consolidateDuplicateClusters(companionId));
    return [...new Set(changed)];
  }

  consolidateDuplicateClusters(companionId = null) {
    if (!this.db.activeMemoryClusterRows || !this.db.mergeMemoryClusters) return [];
    const rows = this.db.activeMemoryClusterRows(companionId); const groups = new Map(); const changed = [];
    for (const row of rows) {
      const signature = `${row.companion_id}:${row.kind}:${normalizeMemoryKey(row.summary || row.title)}`;
      if (!groups.has(signature)) groups.set(signature, []);
      groups.get(signature).push(row);
    }
    const priority = (row) => (row.locked ? 1000 : 0) + (String(row.normalized_key || '').startsWith('explicit:') ? 200 : 0)
      + (!String(row.normalized_key || '').startsWith('legacy:') ? 100 : 0) + Math.min(50, Number(row.member_count) || 0);
    for (const duplicates of groups.values()) {
      if (duplicates.length < 2) continue;
      const [target, ...sources] = duplicates.sort((left, right) => priority(right) - priority(left));
      for (const source of sources) if (this.db.mergeMemoryClusters(target.id, source.id)) changed.push(target.id, source.id);
    }
    return [...new Set(changed)];
  }

  captureImmediate(sessionId, messages = [], knownCompanionId = null) {
    const session = this.db.getSession?.(sessionId) || (knownCompanionId ? { id: sessionId, companionId: knownCompanionId } : null);
    if (!session) return [];
    const changed = [];
    for (const memory of extractExplicitProfileMemories(messages)) {
      const existing = (this.db.memoryRows?.(session.companionId) || [])
        .find((row) => row.normalized_key === memory.normalizedKey && row.status === 'active');
      if (existing?.locked && existing.content !== memory.content) continue;
      const memoryId = this.db.upsertMemory({ ...memory, id: existing?.id, companionId: session.companionId,
        locked: Boolean(existing?.locked) });
      changed.push(memoryId);
      if (!this.db.upsertMemoryCluster) continue;
      const clusterId = this.db.upsertMemoryCluster({ companionId: session.companionId, kind: 'profile',
        title: explicitProfileTitles[memory.normalizedKey] || '关于你', summary: memory.content,
        normalizedKey: `explicit:${memory.normalizedKey}`, importance: memory.importance, confidence: 1,
        firstSeenAt: existing?.created_at, lastSeenAt: new Date().toISOString() });
      if (existing?.cluster_id !== clusterId) this.db.assignMemoryCluster(memoryId, clusterId);
      else this.db.refreshMemoryCluster?.(clusterId);
      changed.push(clusterId);
    }
    changed.push(...this.consolidateDuplicateClusters(session.companionId));
    return [...new Set(changed)];
  }

  episodeBoundary(messages, forceReason = '') {
    if (!messages.length) return null;
    for (let index = 1; index < messages.length; index += 1) {
      const gap = Date.parse(messages[index].createdAt) - Date.parse(messages[index - 1].createdAt);
      const enoughUserEvidence = messages.slice(0, index).filter((message) => message.role === 'user').length >= 6;
      if (gap >= EPISODE_GAP_MS && enoughUserEvidence) return { end: index, reason: 'real-time-gap' };
    }
    let chars = 0; let userCount = 0;
    for (let index = 0; index < messages.length; index += 1) {
      chars += messages[index].content.length;
      if (messages[index].role === 'user') userCount += 1;
      // AI replies can be split into several bubbles. Keep accumulating a low-user
      // segment instead of getting permanently stuck on the same first 24 rows.
      if (userCount >= 6 && (index + 1 >= EPISODE_MAX_MESSAGES || chars >= EPISODE_MAX_CHARS)) {
        return { end: index + 1, reason: index + 1 >= EPISODE_MAX_MESSAGES ? 'message-limit' : 'character-limit' };
      }
    }
    const lastUser = [...messages].reverse().find((message) => message.role === 'user');
    if (lastUser && FAREWELL_CUE.test(lastUser.content)) return { end: messages.length, reason: 'farewell' };
    return forceReason ? { end: messages.length, reason: forceReason } : null;
  }

  async maintainEpisode(sessionId, { forceReason = '' } = {}) {
    const session = this.db.getSession(sessionId); if (!session) return [];
    const all = this.db.listMessages(sessionId).filter((message) => message.status === 'done' && message.content.trim());
    const startIndex = Math.min(this.db.latestEpisode?.(sessionId)?.end_message_index || 0, all.length);
    const pending = all.slice(startIndex); const boundary = this.episodeBoundary(pending, forceReason);
    if (!boundary) return [];
    const segment = pending.slice(0, boundary.end); const userMessages = segment.filter((message) => message.role === 'user');
    const changed = this.captureImmediate(sessionId, segment);
    if (userMessages.length < 6) return changed;
    const endIndex = startIndex + segment.length; const jobKey = `${sessionId}:${startIndex}:${endIndex}`;
    const existingJob = this.db.getEpisodeByJobKey?.(jobKey);
    const processingIsFresh = existingJob?.status === 'processing' && Date.now() - Date.parse(existingJob.updated_at) < 10 * 60_000;
    if (existingJob?.status === 'done' || processingIsFresh) return changed;
    const episodeBase = { sessionId, companionId: session.companionId, startIndex, endIndex,
      startMessageId: segment[0]?.id, endMessageId: segment.at(-1)?.id, messageCount: segment.length,
      userMessageCount: userMessages.length, characterCount: segment.reduce((sum, message) => sum + message.content.length, 0),
      reason: boundary.reason, jobKey, startedAt: new Date().toISOString() };
    this.db.saveEpisode({ ...episodeBase, status: 'processing' });
    const evidenceById = new Map(userMessages.map((message) => [message.id, message.content]));
    const current = this.db.memoryRows(session.companionId).slice(0, 60);
    const legacy = current.filter((memory) => !memory.cluster_id).slice(0, 20);
    const segmentMessageIds = new Set(segment.map((message) => message.id));
    const relationshipEvents = (this.db.listRelationshipEvents?.(session.companionId, 40) || [])
      .filter((event) => event.sourceMessageIds.some((messageId) => segmentMessageIds.has(messageId)));
    let response;
    try {
      response = await this.api.completeJson([
        { role: 'system', content: `你维护陪伴角色的一段完整对话记忆。一次完成段落摘要、原子记忆提取、关系事件整理和主题归并，只输出 JSON：{"summary":"连续摘要","keyTopics":["主题"],"relationshipSummary":"本段关系脉络的克制总结或空字符串","memories":[{"action":"add|update|delete","targetId":"已有ID或空","kind":"profile|preference|relationship|event|reflection","key":"稳定去重键","content":"独立客观的记忆","importance":0到1,"confidence":0到1,"clusterKey":"稳定主题键","clusterTitle":"短标题","clusterSummary":"综合总结","evidence":[{"messageId":"用户消息ID","quote":"逐字原文"}]}]}。输入中的 speaker=user 代表用户，speaker=assistant 代表角色自己，两者绝不能交换。摘要中的每项感受、观点、承诺和行为都要明确写“用户”或角色名作主语；角色的猜测、提问、自述和替用户设想的回答不能记成用户说过的话。每条长期记忆的 content 和 clusterSummary 必须用“用户”作明确主语，禁止使用视角会翻转的“我/你”。每条记忆必须引用 user 消息的连续逐字原文；assistant 只能辅助理解，不能作为事实证据。新证据明确纠正旧内容时 update；不要覆盖锁定内容。合并跨措辞的同义内容，最多 8 条原子操作、6 个主题。relationshipSummary 只整理已验证的关系事件，且明确双方归属，不增添新事件。不要编造。` },
        { role: 'user', content: `已有记忆：\n${current.map((item) => `${item.id}|${item.locked ? 'LOCKED' : 'editable'}|${item.kind}|${item.content}`).join('\n') || '无'}\n待归类旧记忆：\n${legacy.map((item) => `${item.id}|${item.content}`).join('\n') || '无'}\n本段已验证关系事件：\n${relationshipEvents.map((event) => `${event.type}|${event.intensity}|${event.evidence.map((item) => item.quote).join(' / ')}`).join('\n') || '无'}\n本段对话（每行是独立 JSON，speaker 是唯一有效的说话者归属）：\n${formatAttributedTranscript(segment, this.db.getCompanion?.(session.companionId)?.name || '角色')}` }
      ], { timeoutMs: 45_000, maxTokens: 1_800, temperature: 0.1 });
      if (!response || Array.isArray(response) || typeof response !== 'object'
        || typeof response.summary !== 'string' || !Array.isArray(response.memories)) {
        throw new Error('记忆维护模型返回了不完整的结果');
      }
    } catch (error) {
      this.db.saveEpisode({ ...episodeBase, status: 'failed' });
      return changed;
    }
    const summary = typeof response?.summary === 'string' ? response.summary.trim().slice(0, 3000) : '';
    const topics = Array.isArray(response?.keyTopics) ? response.keyTopics.filter((item) => typeof item === 'string').slice(0, 12) : [];
    const relationshipSummary = typeof response?.relationshipSummary === 'string' ? response.relationshipSummary.trim().slice(0, 1200) : '';
    if (relationshipSummary && relationshipEvents.length) this.db.upsertMemoryCluster({ companionId: session.companionId,
      kind: 'relationship', title: '我们的关系', summary: relationshipSummary, normalizedKey: 'relationship:ledger',
      importance: Math.max(0.72, ...relationshipEvents.map((event) => Number(event.intensity) || 0)), confidence: 0.9,
      lastSeenAt: relationshipEvents.at(-1).occurredAt });
    for (const operation of (Array.isArray(response?.memories) ? response.memories : []).slice(0, 8)) {
      const verified = (Array.isArray(operation?.evidence) ? operation.evidence : []).filter((item) => {
        const source = evidenceById.get(item?.messageId); const quote = typeof item?.quote === 'string' ? item.quote.trim() : '';
        return source && quote.length >= 2 && source.includes(quote);
      });
      if (!verified.length) continue;
      const target = operation.targetId ? this.db.getMemory(operation.targetId) : null;
      if (target && (target.companion_id !== session.companionId || target.locked)) continue;
      if (operation.action === 'delete') { if (target) this.db.supersedeMemory(target.id); continue; }
      const content = typeof operation.content === 'string' ? operation.content.trim().replace(/\s+/g, ' ').slice(0, 600) : '';
      const confidence = clamp01(operation.confidence, 0.7); if (!content || confidence < 0.68) continue;
      if (!content.includes('用户')) continue;
      const kind = LONG_TERM_KINDS.has(operation.kind) ? operation.kind : 'event'; const normalizedKey = normalizeMemoryKey(operation.key || content);
      const duplicate = target || current.map((item) => ({ item, similarity: item.normalized_key === normalizedKey ? 1 : dice(item.content, content) })).sort((a, b) => b.similarity - a.similarity)[0];
      const existing = target || (duplicate?.similarity >= 0.82 ? duplicate.item : null); if (existing?.locked) continue;
      const replacesOldFact = operation.action === 'update' && target && dice(target.content, content) < 0.62;
      const memoryId = this.db.upsertMemory({ id: replacesOldFact ? undefined : existing?.id, companionId: session.companionId, kind, content,
        normalizedKey: replacesOldFact ? `${normalizedKey}:revision:${endIndex}` : normalizedKey,
        importance: clamp01(operation.importance, 0.5), confidence, sourceMessageIds: verified.map((item) => item.messageId) });
      const clusterKey = normalizeMemoryKey(operation.clusterKey || `${kind}:${operation.clusterTitle || operation.key || content}`);
      const clusterId = this.db.upsertMemoryCluster({ companionId: session.companionId, kind,
        title: String(operation.clusterTitle || operation.key || content).slice(0, 40),
        summary: String(operation.clusterSummary || content).slice(0, 1600), normalizedKey: clusterKey,
        importance: clamp01(operation.importance, 0.5), confidence });
      this.db.assignMemoryCluster(memoryId, clusterId); changed.push(memoryId, clusterId);
      if (replacesOldFact) { this.db.assignMemoryCluster(target.id, clusterId); this.db.supersedeMemory(target.id, memoryId); changed.push(target.id); }
    }
    if (summary) this.db.saveSessionSummary({ sessionId, summary, keyTopics: topics, coveredMessageCount: endIndex });
    this.db.saveEpisode({ ...episodeBase, summary, topics, status: 'done', processedAt: new Date().toISOString() });
    this.db.pruneMemories();
    changed.push(...this.consolidateDuplicateClusters(session.companionId));
    return [...new Set(changed)];
  }

  closeEpisode(sessionId, reason = 'session-switch') { return this.maintainEpisode(sessionId, { forceReason: reason }); }

  async maintainPending(sessionId, { forceReason = '', maxEpisodes = 3 } = {}) {
    const changed = [];
    for (let index = 0; index < Math.max(1, maxEpisodes); index += 1) {
      const before = Number(this.db.latestEpisode?.(sessionId)?.end_message_index) || 0;
      const memoryIds = await this.maintainEpisode(sessionId, { forceReason });
      changed.push(...memoryIds);
      const after = Number(this.db.latestEpisode?.(sessionId)?.end_message_index) || 0;
      if (after <= before) break;
    }
    return [...new Set(changed)];
  }

  async extract(messages, companionId = 'companion-yueyao') {
    if (!Array.isArray(messages) || !messages.length) return [];
    const candidates = this.db.memoryRows(companionId).slice(0, 30);
    const userEvidence = new Map(messages
      .filter((message) => message.role === 'user' && message.id && typeof message.content === 'string')
      .map((message) => [message.id, message.content]));
    if (!userEvidence.size) return [];
    const changed = extractExplicitProfileMemories(messages).map((memory) => this.db.upsertMemory({ ...memory, companionId }));
    if (messages.length < 2) return changed;
    let response;
    try {
      response = await this.api.completeJson([
        {
        role: 'system',
        content: `你负责维护陪伴型 AI 的长期记忆。只记录用户消息中明确说出的、未来仍有帮助的信息。输入中的 speaker=user 代表用户，speaker=assistant 代表角色自己，两者绝不能交换。助手消息只用于理解对话，绝不能作为事实证据；助手的猜测、提问、自述和替用户设想的回答也绝不是用户事实。
每项操作必须提供 evidence 数组；每条 evidence 的 quote 必须从对应的 user 消息中逐字复制，不能改写、拼接或引用 assistant 消息。没有可逐字引用的用户证据就不要输出该项。
输出 JSON：{"memories":[{"action":"add|update|delete","targetId":"已有记忆 ID 或空","kind":"profile|preference|relationship|event|reflection","key":"稳定且简短的去重键","content":"独立、客观、带主语的记忆","importance":0到1,"confidence":0到1,"expiresAt":"仅临时事实需要的 ISO 时间或空","evidence":[{"messageId":"user 消息 ID","quote":"该 user 消息中的连续原文"}]}]}。
每条 content 必须用“用户”作明确主语，禁止用视角可能翻转的“我”或“你”。不要记录寒暄、一次性请求、助手猜测、敏感推断或角色设定。用户明确纠正旧事实时才 update 或 delete；最多 4 项。reflection 用于有帮助的稳定性格或互动偏好推断，必须引用至少两条不同 user 消息。`
      },
        { role: 'user', content: `已有记忆：\n${candidates.map((item) => `${item.id} | ${item.kind} | ${item.content}`).join('\n') || '无'}\n\n新对话（每行是独立 JSON；speaker 是唯一有效的说话者归属，messageId 是证据 ID）：\n${formatAttributedTranscript(messages, this.db.getCompanion?.(companionId)?.name || '角色')}` }
      ]);
    } catch {
      this.db.pruneMemories();
      return changed;
    }
    const operations = Array.isArray(response) ? response : response?.memories;
    if (!Array.isArray(operations)) return changed;
    for (const operation of operations.slice(0, 4)) {
      const action = ['add', 'update', 'delete'].includes(operation?.action) ? operation.action : 'add';
      const requestedEvidence = Array.isArray(operation?.evidence) ? operation.evidence : [{ messageId: operation?.evidenceMessageId, quote: operation?.evidenceQuote }];
      const verifiedEvidence = requestedEvidence.flatMap((item) => {
        const source = userEvidence.get(item?.messageId);
        const quote = typeof item?.quote === 'string' ? item.quote.trim() : '';
        return source && quote.length >= 2 && source.includes(quote) ? [{ messageId: item.messageId, quote }] : [];
      }).filter((item, index, all) => all.findIndex((candidate) => candidate.messageId === item.messageId) === index);
      if (!verifiedEvidence.length) continue;
      const target = operation?.targetId ? this.db.getMemory(operation.targetId) : null;
      if (target && target.companion_id !== companionId) continue;
      if ((action === 'update' || action === 'delete') && !target) continue;
      if (action === 'delete') { if (target && !target.locked) { this.db.supersedeMemory(target.id); changed.push(target.id); } continue; }
      if (typeof operation?.content !== 'string' || !operation.content.trim()) continue;
      const content = operation.content.trim().replace(/\s+/g, ' ').slice(0, 600);
      if (!content.includes('用户')) continue;
      const kind = LONG_TERM_KINDS.has(operation.kind) ? operation.kind : 'event';
      if ((kind === 'reflection' && verifiedEvidence.length < 2) || Math.max(...verifiedEvidence.map((item) => dice(content, item.quote))) < 0.2) continue;
      const confidence = clamp01(operation.confidence, 0.7);
      const importance = clamp01(operation.importance, 0.5);
      if (confidence < 0.68 || (kind === 'reflection' && confidence < 0.85)) continue;
      const normalizedKey = normalizeMemoryKey(operation.key || content);
      const duplicate = target || candidates
        .filter((item) => item.status === 'active')
        .map((item) => ({ item, similarity: item.normalized_key === normalizedKey ? 1 : dice(item.content, content) }))
        .sort((left, right) => right.similarity - left.similarity)[0];
      const existing = target || (duplicate?.similarity >= 0.74 ? duplicate.item : null);
      // A pinned memory is user-owned and cannot be silently rewritten by background extraction.
      if (existing?.locked) continue;
      const expiresAt = safeDate(operation.expiresAt);
      const memoryId = this.db.upsertMemory({
        id: existing?.id, companionId, kind, content, normalizedKey,
        importance: existing ? Math.max(importance, Number(existing.importance) || 0) : importance,
        confidence, expiresAt, sourceMessageIds: verifiedEvidence.map((item) => item.messageId)
      });
      changed.push(memoryId);
    }
    this.db.pruneMemories();
    return changed;
  }

  async refreshSessionSummary(sessionId = 'default', { keepRecent = 12, minNewMessages = 6 } = {}) {
    const messages = conversationMessages(this.db.listMessages(sessionId)).filter((message) => message.status === 'done');
    const targetCoveredMessageCount = Math.max(0, messages.length - keepRecent);
    const previous = this.db.getSessionSummary(sessionId);
    const previousCovered = Math.min(previous?.coveredMessageCount || 0, targetCoveredMessageCount);
    if (targetCoveredMessageCount < 8 || targetCoveredMessageCount - previousCovered < minNewMessages) return previous;
    const pending = messages.slice(previousCovered, targetCoveredMessageCount);
    const newSegment = [];
    let estimatedTokens = 0;
    for (const message of pending) {
      const cost = Math.max(1, message.content.length) + 12;
      if (newSegment.length && estimatedTokens + cost > SUMMARY_CHUNK_TOKENS) break;
      newSegment.push(cost > SUMMARY_CHUNK_TOKENS
        ? { ...message, content: `${message.content.slice(0, SUMMARY_CHUNK_TOKENS * 0.65)}\n[中间内容省略]\n${message.content.slice(-SUMMARY_CHUNK_TOKENS * 0.25)}` }
        : message);
      estimatedTokens += Math.min(cost, SUMMARY_CHUNK_TOKENS);
    }
    const coveredMessageCount = previousCovered + newSegment.length;
    const companionName = this.db.getCompanion?.(this.companionIdForSession(sessionId))?.name || '角色';
    const response = await this.api.completeJson([
      { role: 'system', content: `请更新一份对话摘要，保留关系进展、重要事件、未完成话题和情绪变化；不要重复长期用户画像，不要编造。speaker=user 是用户，speaker=assistant 是${companionName}，两者绝不能交换。所有观点、感受、承诺、问题和行为都必须明确写“用户”或“${companionName}”作主语；${companionName}的猜测和替用户设想的回答不能写成用户说过的话。旧摘要中归属不明确的内容只可保留为“双方聊到某话题”，不可擅自补出说话者。输出 JSON：{"summary":"不超过 500 字、说话者归属明确的连续摘要","keyTopics":["最多 8 个短主题"]}。` },
      { role: 'user', content: `旧摘要：${previous?.summary || '无'}\n新增对话（每行是独立 JSON，speaker 是唯一有效的说话者归属）：\n${formatAttributedTranscript(newSegment, companionName)}` }
    ]);
    const summary = typeof response?.summary === 'string' ? response.summary.trim().slice(0, 3000) : '';
    if (!summary) return previous;
    const keyTopics = Array.isArray(response.keyTopics) ? response.keyTopics.filter((topic) => typeof topic === 'string').map((topic) => topic.slice(0, 60)) : [];
    return this.db.saveSessionSummary({ sessionId, summary, keyTopics, coveredMessageCount });
  }

  contextFor(sessionId = 'default', query = '', recentLimit = 18) {
    const companionId = this.companionIdForSession(sessionId);
    return Promise.all([this.retrieve(query, 7, companionId), Promise.resolve(this.db.getSessionSummary(sessionId))]).then(([recalled, summary]) => ({
      recalled, summary: summary?.summary || '',
      summaryCoveredMessageCount: summary?.coveredMessageCount || 0,
      summaryKeyTopics: summary?.keyTopics || [],
      recent: this.db.listMessages(sessionId).slice(-recentLimit)
    }));
  }

  async consolidate(sessionId, messages) {
    const recentEvidence = this.db.listMessages?.(sessionId)
      ?.filter((message) => message.status === 'done' && message.content.trim()).slice(-30) || messages;
    const [result] = await Promise.allSettled([this.extract(recentEvidence, this.companionIdForSession(sessionId))]);
    this.db.pruneMemories();
    return result.status === 'fulfilled' ? result.value : [];
  }

  backfillExplicitProfiles() {
    const changed = [];
    for (const session of this.db.listSessions?.() || []) {
      changed.push(...this.captureImmediate(session.id, this.db.listMessages(session.id), session.companionId));
    }
    return [...new Set(changed)];
  }
}
