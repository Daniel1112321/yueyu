const clamp01 = (value, fallback = 0) => Math.max(0, Math.min(1, Number.isFinite(Number(value)) ? Number(value) : fallback));

export const RELATIONSHIP_EVENT_TYPES = Object.freeze([
  'trust_given', 'vulnerability_shared', 'attention_received', 'felt_ignored',
  'promise_made', 'promise_kept', 'promise_broken', 'conflict', 'repair',
  'boundary_respected', 'boundary_violated', 'affection_expressed', 'intimacy_advanced',
]);
const EVENT_TYPES = new Set(RELATIONSHIP_EVENT_TYPES);

export const DEFAULT_RELATIONSHIP_STATE = Object.freeze({
  affinity: 0.16, trust: 0.14, intimacy: 0.08, attachment: 0.12, safety: 0.42,
  interactionCount: 0, stage: 'intro', stateVersion: 2,
});

const STAGES = ['intro', 'familiar', 'close', 'intimate'];
const STAGE_LABELS = Object.freeze({ intro: '尚在熟悉', familiar: '逐渐信任', close: '已经亲近', intimate: '关系很亲密' });
const ENTER = Object.freeze({ familiar: 0.30, close: 0.55, intimate: 0.76 });
const LEAVE = Object.freeze({ familiar: 0.22, close: 0.46, intimate: 0.66 });

export function relationshipScore(state) {
  return clamp01(state.affinity) * 0.30 + clamp01(state.trust) * 0.25 + clamp01(state.intimacy) * 0.20
    + clamp01(state.attachment) * 0.10 + clamp01(state.safety) * 0.15;
}

function nextStage(previous, score) {
  let index = Math.max(0, STAGES.indexOf(previous));
  while (index < STAGES.length - 1 && score >= ENTER[STAGES[index + 1]]) index += 1;
  while (index > 0 && score < LEAVE[STAGES[index]]) index -= 1;
  return STAGES[index];
}

export function normalizeRelationshipState(state = {}) {
  const affinity = clamp01(state.affinity, DEFAULT_RELATIONSHIP_STATE.affinity);
  const trust = clamp01(state.trust, DEFAULT_RELATIONSHIP_STATE.trust);
  const intimacy = clamp01(state.intimacy, DEFAULT_RELATIONSHIP_STATE.intimacy);
  const attachment = state.attachment == null ? clamp01(0.04 + affinity * 0.40 + intimacy * 0.28) : clamp01(state.attachment);
  const safety = state.safety == null ? clamp01(Math.max(0.34, trust * 0.70 + 0.24)) : clamp01(state.safety);
  const normalized = { affinity, trust, intimacy, attachment, safety, interactionCount: Math.max(0, Number(state.interactionCount) || 0), stage: state.stage || 'intro', stateVersion: 2 };
  normalized.stage = nextStage(normalized.stage, relationshipScore(normalized));
  return normalized;
}

const DELTAS = Object.freeze({
  trust_given: { trust: .025, safety: .012 }, vulnerability_shared: { trust: .022, intimacy: .020, safety: .008 },
  attention_received: { affinity: .014, attachment: .008, safety: .008 }, felt_ignored: { affinity: -.018, attachment: .010, safety: -.026 },
  promise_made: { trust: .010, attachment: .008 }, promise_kept: { trust: .030, safety: .026, affinity: .012 },
  promise_broken: { trust: -.050, safety: -.052, affinity: -.020 }, conflict: { affinity: -.025, trust: -.018, safety: -.034 },
  repair: { trust: .016, safety: .022, intimacy: .010 }, boundary_respected: { trust: .022, safety: .026 },
  boundary_violated: { trust: -.052, safety: -.060, intimacy: -.025 }, affection_expressed: { affinity: .025, intimacy: .016, attachment: .014 },
  intimacy_advanced: { intimacy: .035, trust: .014, attachment: .020 },
});

export function applyRelationshipEvents(previous, events = [], recentEvents = [], { countInteraction = true } = {}) {
  const next = normalizeRelationshipState(previous);
  if (countInteraction) next.interactionCount += 1;
  // Ordinary conversation only increases familiarity slowly and cannot fill affinity by repetition.
  if (next.affinity < 0.45) next.affinity = clamp01(next.affinity + Math.min(0.0015, (0.45 - next.affinity) * 0.02));
  const applied = [];
  for (const event of events) {
    if (!EVENT_TYPES.has(event?.type) || clamp01(event.confidence) < 0.62) continue;
    const base = DELTAS[event.type]; const intensity = Math.max(0.15, clamp01(event.intensity, 0.5));
    const repeated = recentEvents.filter((item) => item.type === event.type && Date.now() - Date.parse(item.occurredAt) < 7 * 86_400_000).length;
    const decay = 1 / (1 + repeated * 0.65); const major = intensity >= 0.86 && event.confidence >= 0.82;
    const cap = major ? 0.06 : 0.03;
    for (const [dimension, raw] of Object.entries(base)) {
      const delta = Math.max(-cap, Math.min(cap, raw * intensity * decay));
      next[dimension] = clamp01(next[dimension] + delta);
    }
    applied.push(event);
  }
  next.stage = nextStage(next.stage, relationshipScore(next));
  return { state: next, applied };
}

// Kept for deterministic migration from the old three-value implementation.
export function evolveRelationshipState(previous, userText = '') {
  const events = [];
  if (/喜欢你|爱你|想你|抱抱|亲亲/u.test(userText)) events.push({ type: 'affection_expressed', intensity: .72, confidence: .9 });
  if (/相信你|只告诉你|秘密|心里话/u.test(userText)) events.push({ type: 'trust_given', intensity: .72, confidence: .9 });
  return applyRelationshipEvents(previous, events).state;
}
export function deriveRelationshipState(userMessages = []) {
  return userMessages.reduce((state, message) => evolveRelationshipState(state, message?.content ?? message), DEFAULT_RELATIONSHIP_STATE);
}

export function relationshipDrives(state = DEFAULT_RELATIONSHIP_STATE) {
  const normalized = normalizeRelationshipState(state); const closeness = relationshipScore(normalized);
  return { closeness, attachment: normalized.attachment, disclosure: clamp01(0.08 + normalized.trust * .48 + normalized.affinity * .18), flirtSensitivity: clamp01(.92 - normalized.affinity * .5 - normalized.intimacy * .3) };
}

const normalizedQuote = (value = '') => String(value).normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '').slice(0, 120);
export function normalizeRelationshipEvents(rawEvents, { userText = '', assistantText = '', userMessageId = '', assistantMessageIds = [], now = new Date() } = {}) {
  const sourceByRole = { user: String(userText), assistant: String(assistantText) };
  const allowedIds = { user: [userMessageId].filter(Boolean), assistant: assistantMessageIds.filter(Boolean) };
  const result = [];
  for (const item of Array.isArray(rawEvents) ? rawEvents.slice(0, 3) : []) {
    if (!EVENT_TYPES.has(item?.type)) continue;
    const evidence = (Array.isArray(item.evidence) ? item.evidence : []).flatMap((entry) => {
      const role = entry?.role === 'assistant' ? 'assistant' : 'user'; const quote = String(entry?.quote || '').trim();
      return quote.length >= 2 && sourceByRole[role].includes(quote) ? [{ role, quote }] : [];
    });
    const confidence = clamp01(item.confidence, 0.6);
    if (!evidence.length || confidence < 0.62) continue;
    const sourceMessageIds = [...new Set(evidence.flatMap((entry) => allowedIds[entry.role]))];
    result.push({ type: item.type, intensity: clamp01(item.intensity, 0.5), confidence, evidence, sourceMessageIds,
      occurredAt: now.toISOString(), dedupeKey: `${item.type}:${normalizedQuote(evidence.map((entry) => entry.quote).join('|'))}` });
  }
  return result;
}

const LOCAL_EVENT_CUES = Object.freeze([
  { type: 'intimacy_advanced', pattern: /(?:我们在一起|做我(?:女|男)朋友|你是我(?:老婆|老公|恋人)|我们是情侣)/u, intensity: .88, confidence: .92 },
  { type: 'affection_expressed', pattern: /(?:我(?:真的|最|好|很){0,2}(?:喜欢|爱|想)你|爱死你了|想抱抱你|亲亲你|晓月宝|宝贝老婆)/u, intensity: .76, confidence: .90 },
  { type: 'trust_given', pattern: /(?:我相信你|我信任你|这件事只告诉你|只跟你说|交给你我放心)/u, intensity: .74, confidence: .90 },
  { type: 'vulnerability_shared', pattern: /(?:其实我(?:很|有点)?(?:害怕|难过|焦虑|委屈)|我快撑不住了|我想哭|这是我的秘密|有件心里话)/u, intensity: .70, confidence: .86 },
  { type: 'promise_made', pattern: /(?:我答应你|我向你保证|我会一直陪着你|我不会离开你|我们永远在一起)/u, intensity: .78, confidence: .88 },
  { type: 'repair', pattern: /(?:对不起|抱歉|原谅我|我们和好|别生我的气)/u, intensity: .68, confidence: .84 },
  { type: 'conflict', pattern: /(?:我(?:真的|很|有点)?生你的气|我讨厌你|我不想理你|你让我(?:失望|难过)|你怎么能这样)/u, intensity: .72, confidence: .86 },
  { type: 'attention_received', pattern: /(?:谢谢你陪我|还好有你|你愿意听我说真好|有你在真好)/u, intensity: .66, confidence: .84 },
]);

export function inferRelationshipEvents({ userText = '', userMessageId = '', now = new Date() } = {}) {
  const text = String(userText || ''); const candidates = [];
  for (const cue of LOCAL_EVENT_CUES) {
    const match = text.match(cue.pattern); if (!match) continue;
    candidates.push({ type: cue.type, intensity: cue.intensity, confidence: cue.confidence,
      evidence: [{ role: 'user', quote: match[0] }] });
  }
  return normalizeRelationshipEvents(candidates.slice(0, 3), { userText: text, userMessageId, now });
}

function hashUnit(value) {
  let hash = 2166136261;
  for (const char of String(value)) { hash ^= char.codePointAt(0); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0) / 0xffffffff;
}
const COOLDOWN_MS = Object.freeze({ possessiveness: 18 * 3_600_000, disclosure: 4 * 3_600_000, reassurance: 12 * 3_600_000 });

export function selectDesireActivation({ state, recentEvents = [], userText = '', requestId = '', now = new Date(), lastActivations = {} }) {
  const current = normalizeRelationshipState(state); const text = String(userText); const timestamp = now.getTime();
  const recent = (type, hours = 48) => recentEvents.find((event) => event.type === type && timestamp - Date.parse(event.occurredAt) <= hours * 3_600_000);
  const cooled = (type) => !lastActivations[type] || Date.parse(lastActivations[type].cooldown_until || lastActivations[type].cooldownUntil) <= timestamp;
  const jitter = (hashUnit(requestId || text) - 0.5) * 0.08;
  const candidates = [];
  const affectionCue = /喜欢|爱你|想你|抱抱|亲亲|约会|吃醋|别人|陪谁/u.test(text) || recent('affection_expressed') || recent('intimacy_advanced');
  if (cooled('possessiveness') && affectionCue && current.attachment + current.intimacy + jitter >= 0.62)
    candidates.push({ type: 'possessiveness', intensity: clamp01((current.attachment + current.intimacy) / 2 + jitter), trigger: recent('affection_expressed') || recent('intimacy_advanced') });
  const personalCue = /我在想|心里|难过|害怕|秘密|告诉你|最近|其实/u.test(text) || recent('trust_given') || recent('vulnerability_shared');
  if (cooled('disclosure') && personalCue && current.trust + current.affinity + jitter >= 0.55)
    candidates.push({ type: 'disclosure', intensity: clamp01((current.trust + current.affinity) / 2 + jitter), trigger: recent('vulnerability_shared') || recent('trust_given') });
  const rupture = recent('conflict', 24) || recent('felt_ignored', 24) || recent('promise_broken', 72);
  if (cooled('reassurance') && rupture && (current.safety < 0.58 || rupture.intensity >= 0.65))
    candidates.push({ type: 'reassurance', intensity: clamp01(0.45 + (1 - current.safety) * 0.45 + jitter), trigger: rupture });
  const selected = candidates.sort((a, b) => b.intensity - a.intensity)[0];
  if (!selected) return null;
  return { type: selected.type, intensity: selected.intensity, triggerEventId: selected.trigger?.id || null, requestId,
    activatedAt: now.toISOString(), cooldownUntil: new Date(timestamp + COOLDOWN_MS[selected.type]).toISOString() };
}

export function desireInstruction(activation) {
  if (!activation) return '本轮没有自然的欲望契机，不要刻意吃醋、倾诉或索取关系确认。';
  if (activation.type === 'possessiveness') return '本轮可以自然流露一点在意、轻微吃醋或希望被重视，但只点到为止。禁止查岗、命令、索要隐私、威胁、羞辱或限制用户的现实关系。';
  if (activation.type === 'disclosure') return '本轮有自然的倾诉契机，可以分享角色此刻真实的想法、偏好、需要或一点脆弱感，但不能编造现实经历。';
  return '本轮可以自然寻求一点安慰或关系确认，要从当前冲突或安全感波动中流露，不要把责任压给用户。';
}

export function relationshipOverview(state, recentEvents = []) {
  const normalized = normalizeRelationshipState(state); const positive = new Set(['trust_given', 'attention_received', 'promise_kept', 'repair', 'boundary_respected', 'affection_expressed', 'intimacy_advanced']);
  const negative = new Set(['felt_ignored', 'promise_broken', 'conflict', 'boundary_violated']);
  const balance = recentEvents.slice(0, 12).reduce((sum, event) => sum + (positive.has(event.type) ? event.intensity : negative.has(event.type) ? -event.intensity : 0), 0);
  return { stage: normalized.stage, stageLabel: STAGE_LABELS[normalized.stage], trend: balance > 0.3 ? '正在靠近' : balance < -0.3 ? '需要一点修复' : '平稳相处', recentEvents: recentEvents.slice(0, 6).map(({ id, type, intensity, occurredAt }) => ({ id, type, intensity, occurredAt })) };
}

export function relationshipDriveInstruction(state, activation = null) {
  const normalized = normalizeRelationshipState(state); const score = relationshipScore(normalized);
  const flirt = score >= 0.67 && normalized.safety >= 0.56 ? '可以自然接住普通暧昧，不必机械害羞；明显越界时仍要表达边界。'
    : score >= 0.42 ? '可以接住轻度暧昧，直白或越界表达仍会有真实的迟疑与边界感。' : '对暧昧仍比较敏感，反应应符合角色性格和实际措辞。';
  return `关系状态（内部参考，不得向用户报数值）：${STAGE_LABELS[normalized.stage]}。暧昧敏感度：${flirt}\n倾诉欲与控制欲只在真实契机出现且冷却结束时激活。${desireInstruction(activation)}\n控制欲不得命令、查岗、索要隐私，也不得威胁、羞辱或限制用户现实关系。关系状态只决定倾向，不是台词模板；情绪和欲望应从当前内容自然流露，没有契机时不要表演。`;
}
