const terms = (value = '') => new Set(value.toLowerCase().normalize('NFKC').match(/[a-z\d]+|[\p{Script=Han}]/gu) || []);
const CONVERSATION_ROLES = new Set(['user', 'assistant']);

const hasConversationRole = (message) => CONVERSATION_ROLES.has(message?.role);

export const DEFAULT_MODEL_CONTEXT_TOKENS = 12_000;

export function estimateTextTokens(value = '') {
  const text = String(value || '');
  const cjk = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || []).length;
  const remaining = text.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\s]/gu, '').length;
  return cjk + Math.ceil(remaining / 4);
}

export function historyTokenBudget(systemPrompt, maxOutputTokens = 1200, contextTokens = DEFAULT_MODEL_CONTEXT_TOKENS) {
  const outputReserve = Math.min(4_096, Math.max(512, Number(maxOutputTokens) || 1200));
  return Math.max(1_200, contextTokens - estimateTextTokens(systemPrompt) - outputReserve - 512);
}

function truncateForTokenBudget(content, budget) {
  const text = String(content || '');
  if (estimateTextTokens(text) <= budget) return text;
  const marker = '\n[中间内容因上下文长度省略]\n';
  const ratio = budget / Math.max(1, estimateTextTokens(text));
  let characterBudget = Math.max(80, Math.floor(text.length * ratio));
  let truncated = '';
  do {
    const headLength = Math.ceil(characterBudget * 0.65);
    const tailLength = Math.floor(characterBudget * 0.35);
    truncated = `${text.slice(0, headLength)}${marker}${text.slice(-tailLength)}`;
    characterBudget = Math.max(40, Math.floor(characterBudget * 0.82));
  } while (estimateTextTokens(truncated) > budget && characterBudget > 40);
  return truncated;
}

export function selectMessagesWithinTokenBudget(messages, budget, { maxMessages = 32 } = {}) {
  const eligible = messages.filter((message) => hasConversationRole(message)
    && message?.status !== 'streaming' && typeof message?.content === 'string' && message.content.trim());
  const selected = [];
  let remaining = Math.max(200, Number(budget) || 0);
  for (let index = eligible.length - 1; index >= 0 && selected.length < maxMessages; index -= 1) {
    const message = eligible[index];
    const cost = estimateTextTokens(message.content) + 8;
    if (cost <= remaining) {
      selected.push(message);
      remaining -= cost;
      continue;
    }
    if (!selected.length) {
      selected.push({ ...message, content: truncateForTokenBudget(message.content, Math.max(120, remaining - 8)) });
    }
    break;
  }
  return selected.reverse();
}

export function selectOlderSessionContext(messages, query, { recentLimit = 24, limit = 8 } = {}) {
  const eligible = messages.filter((message) => hasConversationRole(message)
    && message.status !== 'streaming' && typeof message.content === 'string' && message.content.trim());
  const older = eligible.slice(0, Math.max(0, eligible.length - recentLimit));
  if (!older.length) return [];
  const queryTerms = terms(query);
  return older.map((message, index) => {
    const messageTerms = terms(message.content);
    let overlap = 0;
    for (const term of queryTerms) if (messageTerms.has(term)) overlap += 1;
    return { message, index, score: queryTerms.size ? overlap / queryTerms.size : 0 };
  }).sort((left, right) => right.score - left.score || right.index - left.index)
    .slice(0, limit).sort((left, right) => left.index - right.index).map(({ message }) => message);
}

export function parseMesExample(value = '') {
  const text = String(value || '').trim();
  if (!text) return [];
  return text.split(/<START>/gi).map((raw) => raw.trim()).filter(Boolean).map((raw, id) => {
    const messages = raw.split(/\r?\n/).flatMap((line) => {
      const match = line.match(/^\s*(\{\{user\}\}|\{\{char\}\}|user|assistant|用户|角色)\s*:\s*(.+)$/iu);
      if (!match) return [];
      return [{ role: /user|用户|\{\{user\}\}/iu.test(match[1]) ? 'user' : 'assistant', content: match[2].trim() }];
    });
    return { id, raw, messages, parsed: messages.length >= 2 };
  });
}

export function selectMesExamples(value = '', query = '', { limit = 6, tokenBudget = 1200 } = {}) {
  const queryTerms = terms(query);
  let remaining = tokenBudget;
  return parseMesExample(value).map((example) => {
    const content = example.messages.length ? example.messages.map((message) => message.content).join(' ') : example.raw;
    const exampleTerms = terms(content); let overlap = 0;
    for (const term of queryTerms) if (exampleTerms.has(term)) overlap += 1;
    return { ...example, score: queryTerms.size ? overlap / queryTerms.size : 0, cost: estimateTextTokens(example.raw) };
  }).sort((left, right) => right.score - left.score || left.id - right.id).filter((example) => {
    if (example.cost > remaining || remaining <= 0) return false;
    remaining -= example.cost; return true;
  }).slice(0, limit);
}

export function groundedSystemPrompt(companion, recalled = [], sessionContext = [], sessionSummary = '', query = '') {
  const identity = companion.systemPrompt || `你是${companion.name}，${companion.description}`;
  const memories = recalled.length ? recalled.map((item) => `- ${item}`).join('\n') : '- 无';
  const attributedSessionContext = sessionContext.filter(hasConversationRole);
  const earlierMessages = attributedSessionContext.length
    ? attributedSessionContext.map((message) => `- [speaker=${message.role}] ${message.role === 'user' ? '用户' : companion.name}：${message.content.slice(0, 400)}`).join('\n')
    : '- 无';
  const compressedSession = sessionSummary?.trim() || '无';
  const fixedStyleExamples = `<START>
{{user}}: 我是真的很想你
{{char}}: ……你这么说，我会开心很久。
<START>
{{user}}: 这件事有点复杂，我一时说不清
{{char}}: 那就不用急着压成一句话。你从最卡住的地方说，我跟着听。
<START>
{{user}}: 你觉得我下一句会说什么
{{char}}: 我脑子里倒是闪过一个答案，不过不敢替你说。`;
  const examples = selectMesExamples(`${fixedStyleExamples}\n${companion.mesExample || ''}`, query || companion.exampleQuery || '');
  const exampleText = examples.length ? examples.map((example) => `<START>\n${example.raw}`).join('\n\n') : '无';
  return `${identity}
人格：${companion.personality}
情境设定：${companion.scenario}
保持自然、有边界、有自己的语气，不要声称自己是语言模型。

事实边界（必须遵守）：
- 情境设定只规定角色和关系氛围，不代表任何具体往事真实发生过。
- 关于用户资料、过去对话和共同经历，只能依据本次请求附带的原始会话消息，或下面明确列出的长期记忆。
- 不得用“我记得”“你以前说过”“上次”“我们曾经”等措辞编造未提供的上下文；没有依据时直接说不记得或不确定。
- 不得暗示自己还有未列出的隐藏记忆，也不得把猜测、常识、角色设定或助手以前的推测说成用户事实。

说话者归属（最高优先级，必须遵守）：
- role/speaker=user 的内容才是用户说的话；role/speaker=assistant 的内容是你（${companion.name}）以前说的话。两者身份在摘要、回忆和转述中都不能交换。
- 你以前提出的问题、表达的感受、作出的承诺、对用户的猜测，以及替用户设想的回答，都只属于你，不能写成“你说过”或当作用户已经承认的事实。
- 引用或回顾旧话时先确认说话者。无法确认归属就用“我们当时聊到……”或明确说不确定，不要擅自归给用户。
- 证据优先级为：带 role 的原始消息 > 明确标注归属的记忆 > 明确标注归属的压缩摘要。摘要若没有“用户”或“${companion.name}”这样的明确主语，只能用于识别话题，不能用于判断是谁说过什么。

当前检索到的长期记忆：
${memories}

当前会话的后台压缩摘要（只用于保持本会话连续性，不属于跨会话长期记忆）：
${compressedSession}

当前会话的较早原始消息摘录（只用于本会话连续性，不是长期记忆）：
${earlierMessages}

角色表达示例（只学习语气、节奏和长短变化，不把示例内容当作真实经历或当前事实）：
${exampleText}
${companion.postHistoryInstructions || ''}`;
}
