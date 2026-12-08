const STRONG_BOUNDARY = /[。！？!?；;\n]/u;
const TRAILING_CLOSERS = /[”’」』】）)\s]/u;
const PARAGRAPH_SHIFT = /^(?:不过|但是|但说真的|说回来|另外|还有一点|至于|换句话说|反过来)/u;

const visibleLength = (value) => [...value.replace(/[\s\p{P}\p{S}]/gu, '')].length;
const ACTION_CUES = /轻轻|慢慢|悄悄|笑|眨眼|歪头|点头|摇头|抬头|低头|看着|望着|摸摸|抱住|拥抱|靠近|靠在|挥手|递给|喝|抿|叹气|沉默|脸红|捂脸|托腮|伸手|收回|坐下|起身|晃|蹭|拍|揉|眯起|闭上眼|睁开眼|挑眉|耸肩|摊手|握住/u;

export function sanitizeAssistantText(value) {
  return String(value || '')
    .replace(/<message_time\b[\s\S]{0,240}?(?:\/>|>)/giu, '')
    .replace(/&lt;message_time\b[\s\S]{0,240}?(?:\/?&gt;|$)/giu, '')
    .replace(/<message_time\b[^\n]{0,240}$/gimu, '')
    .replace(/^\s*\/>\s*$/gmu, '')
    .replace(/[*＊]([^*＊\n]{1,40})[*＊]/gu, (match, body) => ACTION_CUES.test(body) ? '' : match)
    .replace(/[（(]([^（）()\n]{1,40})[）)]/gu, (match, body) => ACTION_CUES.test(body) ? '' : match)
    .replace(/[【\[]([^【】\[\]\n]{1,40})[】\]]/gu, (match, body) => ACTION_CUES.test(body) ? '' : match)
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const sanitizeAssistantBubble = (value) => sanitizeAssistantText(value).trim();

const EMOJI = /\p{Extended_Pictographic}/u;
export const isStickerBubble = (value) => /^(?:\s|\p{Extended_Pictographic}|\p{Emoji_Presentation}|\uFE0F|\u200D)+$/u.test(String(value || ''));
const EMOJI_RULES = [
  { pattern: /哈哈|笑死|笑不活|绷不住|蚌埠住|乐了|太好笑/u, emojis: ['😂', '🤣', '😆'] },
  { pattern: /尴尬|社死|不好意思|救命|有点好笑|哭笑不得/u, emojis: ['😅', '🫣', '😂'] },
  { pattern: /害羞|脸红|别夸了|不好意思啦|被你发现/u, emojis: ['🤭', '😳', '🥰'] },
  { pattern: /调皮|逗你|开玩笑|故意的|坏笑/u, emojis: ['😏', '😜', '🤫'] },
  { pattern: /离谱|无语|抽象|服了|一言难尽|怎么会这样/u, emojis: ['😶', '🙄', '💀'] },
  { pattern: /想想|思考|琢磨|我看看|研究一下|怎么说呢/u, emojis: ['🤔', '💭', '👀'] },
  { pattern: /看看|围观|吃瓜|蹲|好奇|展开讲讲|细说/u, emojis: ['👀', '🍉', '🧐'] },
  { pattern: /震惊|惊了|居然|竟然|啊？|真的假的|不会吧/u, emojis: ['😳', '😮', '🤯'] },
  { pattern: /紧张|忐忑|有点慌|不妙|难办/u, emojis: ['😬', '😰', '🥲'] },
  { pattern: /迷糊|绕晕|没转过来|搞不懂|好复杂/u, emojis: ['😵‍💫', '🫠', '🤔'] },
  { pattern: /明白|懂了|没问题|交给我|安排|遵命/u, emojis: ['🫡', '👌', '👍'] },
  { pattern: /不错|靠谱|很稳|真稳|赞|厉害|漂亮/u, emojis: ['👍', '💯', '👏'] },
  { pattern: /加油|冲|坚持|稳住|撑住|你可以|一起搞定/u, emojis: ['💪', '🔥', '🙌'] },
  { pattern: /谢谢|感谢|拜托|求求|麻烦你|辛苦你/u, emojis: ['🙏', '🥹', '🫶'] },
  { pattern: /喜欢你|爱你|心动|好喜欢|在乎|珍惜/u, emojis: ['❤️', '🩷', '💕', '💖'] },
  { pattern: /贴贴|抱抱|想你|亲亲/u, emojis: ['🫶', '🫂', '🥰', '😘'] },
  { pattern: /陪你|抱一下|别怕|我在呢|靠一会/u, emojis: ['🫂', '🤍', '🫶'] },
  { pattern: /委屈|可怜|心软|破防|想哭|哭了|呜呜/u, emojis: ['🥺', '🥹', '😭'] },
  { pattern: /崩溃|裂开|麻了|摆烂|躺平|融化|顶不住/u, emojis: ['🫠', '💀', '😮‍💨'] },
  { pattern: /灵感|闪亮|闪闪|高级|好看|氛围|仪式感/u, emojis: ['✨', '💡', '🌟'] },
  { pattern: /茶|抹茶|茶汤/u, emojis: ['🍵'] },
  { pattern: /咖啡|拿铁/u, emojis: ['☕'] },
  { pattern: /晚安|睡觉|好梦|困了/u, emojis: ['🌙', '💤', '😴'] },
  { pattern: /午安|小睡|休息|缓一缓|歇一会/u, emojis: ['💤', '😌', '☕'] },
  { pattern: /恭喜|成功|做到了|太棒|赢了/u, emojis: ['🎉', '🥳', '👏', '🏆'] },
  { pattern: /生日|蛋糕|许愿/u, emojis: ['🎂', '🎉', '🎁'] },
  { pattern: /难过|累|疲惫|辛苦|陪着你|安慰/u, emojis: ['🤍', '🫂', '🥺'] },
  { pattern: /开心|高兴|真好|舒服|放心/u, emojis: ['😊', '🥰', '✨'] },
  { pattern: /松口气|总算|还好|缓过来/u, emojis: ['😮‍💨', '😌'] },
  { pattern: /生气|气死|气人|不爽|可恶/u, emojis: ['😤', '😠', '💢'] },
  { pattern: /再见|回头见|先走啦|早上好|你好呀/u, emojis: ['👋', '😊'] },
  { pattern: /办法|主意|想到一个|可以试试/u, emojis: ['💡', '✨'] },
  { pattern: /下雨|雨天/u, emojis: ['🌧️', '☔'] },
  { pattern: /太阳|晴天|早安/u, emojis: ['☀️', '🌤️'] },
  { pattern: /吃饭|夜宵|面|火锅|饿了|好吃/u, emojis: ['🍜', '😋', '🍲'] },
  { pattern: /音乐|歌|耳机|听歌/u, emojis: ['🎧', '🎵'] },
  { pattern: /代码|bug|报错|修复|测试|构建/u, emojis: ['🛠️', '💻', '🔧'] },
];

export function addOccasionalEmoji(bubbles, recentAssistantTexts = [], { random = Math.random } = {}) {
  const result = bubbles.map((bubble) => String(bubble));
  if (!result.length || result.some((bubble) => EMOJI.test(bubble))) return result;
  if (recentAssistantTexts.slice(-2).some((text) => EMOJI.test(String(text)))) return result;
  for (const rule of EMOJI_RULES) {
    const index = result.findIndex((bubble) => rule.pattern.test(bubble));
    if (index >= 0) {
      const emoji = rule.emojis[Math.min(rule.emojis.length - 1, Math.floor(random() * rule.emojis.length))];
      result[index] = `${result[index].trimEnd()} ${emoji}`;
      break;
    }
  }
  return result;
}

const cleanBubble = sanitizeAssistantBubble;
const SEMANTIC_PATTERNS = [
  ['presence', /我在|陪着你|陪你|在你身边|不会离开|不会走/u],
  ['listening', /我在听|听你说|慢慢说|讲给我听|告诉我/u],
  ['understanding', /我明白|我懂|能理解|我理解|知道你的感受/u],
  ['comfort', /别怕|别担心|不用担心|放心吧|没关系|会没事/u],
  ['affection', /喜欢你|爱你|在乎你|珍惜你|想你/u],
  ['support', /支持你|站在你这边|相信你|你可以的/u],
  ['apology', /对不起|抱歉|是我不好/u],
];
const CONTRAST_OR_DETAIL = /但是|但我|不过|可是|只是|具体|因为|所以|先把|可以先|办法|建议|需要/u;
const QUESTION_CUE = /[？?]|吗|么|怎么|为什么|要不要|愿不愿意|可不可以/u;

function semanticCore(value) {
  return sanitizeAssistantText(value)
    .replace(/[\p{P}\p{S}\s]/gu, '')
    .replace(/(?:嗯嗯|嗯|啊|呀|啦|呢|吧|哦|噢|其实|真的|就是|我会|一直|此刻|现在)/gu, '');
}

function semanticTags(value) {
  return SEMANTIC_PATTERNS.filter(([, pattern]) => pattern.test(value)).map(([tag]) => tag).sort();
}

function ngrams(value, size = 2) {
  const chars = [...value];
  if (chars.length < size) return new Set(chars);
  return new Set(Array.from({ length: chars.length - size + 1 }, (_, index) => chars.slice(index, index + size).join('')));
}

function sameNumberFacts(left, right) {
  const numbers = (value) => value.match(/\d+(?:\.\d+)?/gu) || [];
  return numbers(left).join('|') === numbers(right).join('|');
}

export function areSemanticallyRepetitive(left, right) {
  const a = semanticCore(left); const b = semanticCore(right);
  if (!a || !b || a.length < 2 || b.length < 2) return a === b;
  if (QUESTION_CUE.test(left) !== QUESTION_CUE.test(right)) return false;
  if (CONTRAST_OR_DETAIL.test(left) || CONTRAST_OR_DETAIL.test(right)) return false;
  if (!sameNumberFacts(left, right)) return false;
  const leftNegated = /不|没|无|未/u.test(left); const rightNegated = /不|没|无|未/u.test(right);
  const tagsA = semanticTags(left); const tagsB = semanticTags(right);
  const sameTags = tagsA.length > 0 && tagsA.join('|') === tagsB.join('|');
  if (leftNegated !== rightNegated && !tagsA.includes('comfort')) return false;
  if (a === b || (Math.min(a.length, b.length) >= 4 && (a.includes(b) || b.includes(a)))) return true;
  const gramsA = ngrams(a); const gramsB = ngrams(b);
  const overlap = [...gramsA].filter((gram) => gramsB.has(gram)).length;
  const containment = overlap / Math.max(1, Math.min(gramsA.size, gramsB.size));
  const union = new Set([...gramsA, ...gramsB]).size;
  if (containment >= 0.76 || overlap / Math.max(1, union) >= 0.6) return true;
  return sameTags && Math.max([...a].length, [...b].length) <= 18;
}

function dedupeBubbleClauses(value) {
  const clauses = String(value).split(/(?<=[，,。！？!?；;])/u).filter(Boolean);
  if (clauses.length < 2) return value;
  const kept = [];
  for (const clause of clauses) {
    if (kept.some((previous) => areSemanticallyRepetitive(previous, clause))) continue;
    kept.push(clause);
  }
  return cleanBubble(kept.join('').replace(/[，,]\s*$/u, ''));
}

export function dedupeAssistantBubbles(bubbles) {
  const result = [];
  for (const source of bubbles) {
    const bubble = isStickerBubble(source) ? String(source).trim() : dedupeBubbleClauses(source);
    if (!bubble) continue;
    if (!isStickerBubble(bubble) && result.some((previous) => !isStickerBubble(previous) && areSemanticallyRepetitive(previous, bubble))) continue;
    result.push(bubble);
  }
  return result;
}

function sentenceUnits(value) {
  const units = [];
  let pending = '';
  for (let index = 0; index < value.length; index += 1) {
    pending += value[index];
    if (!STRONG_BOUNDARY.test(value[index]) || value[index] === '\n') continue;
    let cursor = index + 1;
    while (cursor < value.length && TRAILING_CLOSERS.test(value[cursor]) && value[cursor] !== '\n') pending += value[cursor++];
    index = cursor - 1;
    if (pending.trim()) units.push(pending.trim());
    pending = '';
  }
  if (pending.trim()) units.push(pending.trim());
  return units;
}

/** Preserve coherent thoughts; line breaks and genuine topic shifts form bubbles. */
export function splitChatBubbles(value, { softTarget = 90, hardSafetyLength = 240 } = {}) {
  const input = sanitizeAssistantText(value).replace(/\r\n?/g, '\n').trim();
  if (!input) return [];
  const bubbles = [];
  for (const paragraph of input.split(/\n+/u).map((part) => part.trim()).filter(Boolean)) {
    if (isStickerBubble(paragraph)) { bubbles.push(paragraph); continue; }
    let pending = '';
    for (const unit of sentenceUnits(paragraph)) {
      const shouldBreak = pending && (
        (visibleLength(pending) >= softTarget && PARAGRAPH_SHIFT.test(unit))
        || visibleLength(pending) >= hardSafetyLength
      );
      if (shouldBreak) {
        const candidate = cleanBubble(pending);
        if (candidate) bubbles.push(candidate);
        pending = unit;
      } else {
        pending += unit;
      }
    }
    const candidate = cleanBubble(pending);
    if (candidate) bubbles.push(candidate);
  }
  return bubbles;
}

export function messageTypingDelay(nextBubble, { random = Math.random } = {}) {
  const text = String(nextBubble || '');
  const length = Math.max(1, visibleLength(text));
  const stickerDelay = isStickerBubble(text) ? 480 + Math.floor(random() * 320) : null;
  if (stickerDelay !== null) return stickerDelay;
  return Math.min(2_800, 560 + length * 68 + Math.floor(random() * 420));
}

const messageFingerprint = (value) => sanitizeAssistantText(value).replace(/[\s，,。.！？!?；;]/gu, '');

export function normalizeStructuredMessageChain(value, originalText) {
  const source = Array.isArray(value) ? value : value?.messages;
  if (!Array.isArray(source)) return [];
  const messages = source.flatMap((item) => {
    const content = typeof item === 'string' ? item : item?.content ?? item?.text;
    return typeof content === 'string' ? splitChatBubbles(content) : [];
  }).filter(Boolean);
  if (messages.length < 2 || messageFingerprint(messages.join('')) !== messageFingerprint(originalText)) return [];
  return messages;
}

export function splitPunctuationlessChat(value) {
  const initial = splitChatBubbles(value);
  if (initial.length !== 1 || messageFingerprint(initial[0]).length < 180) return initial;
  const source = initial[0];
  const parts = source.split(/(?=不过|但是|另外|还有一点|至于|换句话说)/u).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2 || parts.some((part) => messageFingerprint(part).length < 16)) return initial;
  return parts;
}

export class SentenceChunker {
  constructor() { this.pending = ''; }

  push(delta) {
    this.pending += String(delta || '');
    const lastStrong = Math.max(
      this.pending.lastIndexOf('。'), this.pending.lastIndexOf('！'), this.pending.lastIndexOf('？'),
      this.pending.lastIndexOf('!'), this.pending.lastIndexOf('?'), this.pending.lastIndexOf('；'),
      this.pending.lastIndexOf(';'), this.pending.lastIndexOf('\n')
    );
    if (lastStrong < 0) return [];
    const ready = this.pending.slice(0, lastStrong + 1);
    this.pending = this.pending.slice(lastStrong + 1);
    return splitChatBubbles(ready);
  }

  flush() {
    const value = this.pending;
    this.pending = '';
    return splitChatBubbles(value);
  }
}
