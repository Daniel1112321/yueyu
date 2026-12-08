const LATENT_TAG = /<latent_state\b[^>]*>[\s\S]*?<\/latent_state>/giu;
const OPEN_LATENT_TAG = /<latent_state\b[^>]*>[\s\S]*$/giu;
const REPLY_TAG = /<reply\b[^>]*>([\s\S]*?)<\/reply>/iu;
const PRIVATE_TAGS = /<\/?(?:latent_state|subconscious|inner_thought|private_thought)\b[^>]*>/giu;

const EMOTIONS = new Set(['calm', 'warm', 'curious', 'happy', 'shy', 'sad', 'angry', 'concerned', 'tired', 'surprised']);
const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || 0));
const shortText = (value, limit = 36) => String(value || '').replace(/[\r\n<>]/gu, ' ').replace(/\s{2,}/gu, ' ').trim().slice(0, limit);

export function normalizeSubconsciousState(value, now = new Date()) {
  if (!value || typeof value !== 'object') return null;
  const emotion = EMOTIONS.has(value.emotion) ? value.emotion : 'calm';
  return {
    emotion,
    activation: clamp(value.activation, 0, 1),
    approach: clamp(value.approach, -1, 1),
    uncertainty: clamp(value.uncertainty, 0, 1),
    impulse: shortText(value.impulse),
    userHypothesis: shortText(value.userHypothesis),
    expressionBias: shortText(value.expressionBias),
    updatedAt: now.toISOString(),
  };
}

export function subconsciousResidue(value, now = new Date()) {
  const state = normalizeSubconsciousState(value, now);
  if (!state) return null;
  return {
    emotion: state.emotion,
    activation: state.activation,
    approach: state.approach,
    uncertainty: state.uncertainty,
    updatedAt: state.updatedAt,
    expiresAt: new Date(now.getTime() + 6 * 60 * 60 * 1000).toISOString(),
  };
}

export function activeSubconsciousResidue(value, now = new Date()) {
  if (!value || Date.parse(value.expiresAt || '') <= now.getTime()) return null;
  return normalizeSubconsciousState(value, now);
}

export function buildSubconsciousPrompt({ previous = null, emotion = 'calm', desire = null } = {}) {
  const prior = previous
    ? `上一轮残留轮廓：情绪=${previous.emotion}，唤醒度=${previous.activation.toFixed(2)}，趋近=${previous.approach.toFixed(2)}，不确定度=${previous.uncertainty.toFixed(2)}。它已经衰减，只可轻微延续。`
    : '上一轮没有仍然有效的心理残留。';
  const desireHint = desire ? `本轮可被当前事件轻微激活的倾向：${desire.type}，强度 ${Number(desire.intensity || 0).toFixed(2)}。` : '本轮没有必须表达的关系欲望。';
  return `

隐藏心理活动协议（内部机制，不是给用户看的内容）：
- 参考事件评估、行动倾向与表达调节的顺序，先生成一个极短的状态摘要，再写用户可见回复。不要写推理过程、分析步骤或长篇内心独白。
- 对用户意图或下一句的猜测只是带不确定度的暂时假设。不得把它说成事实，不得写入记忆，也不要直接说“你其实是”“你肯定会”“我猜你接下来会”。它最多轻微改变语气、措辞、是否追问和靠近程度。
- 冲动不等于表达。生气、吃醋、担心、想亲近等可以存在，但先经过边界和情境调节，再自然流露；不要把内部判断原样宣告给用户。
- 内部摘要必须压缩成短词组，不得包含详细理由，不得复述完整用户消息。
${prior}
当前桌宠情绪：${emotion}。${desireHint}
严格输出以下封装，标签之外不要写任何内容：
<latent_state>{"emotion":"calm|warm|curious|happy|shy|sad|angry|concerned|tired|surprised","activation":0到1,"approach":-1到1,"uncertainty":0到1,"impulse":"不超过18字的行动倾向","userHypothesis":"不超过18字的暂时猜测或空字符串","expressionBias":"不超过18字的表达调节"}</latent_state>
<reply>用户真正能看到的自然回复</reply>`;
}

export function parseSubconsciousEnvelope(value, now = new Date()) {
  const raw = String(value || '').replace(/^```(?:xml|html)?\s*|\s*```$/giu, '').trim();
  let state = null;
  const stateMatch = raw.match(/<latent_state\b[^>]*>([\s\S]*?)<\/latent_state>/iu);
  if (stateMatch) {
    try { state = normalizeSubconsciousState(JSON.parse(stateMatch[1].trim()), now); } catch {}
  }
  const replyMatch = raw.match(REPLY_TAG);
  const reply = (replyMatch?.[1] ?? raw)
    .replace(LATENT_TAG, '')
    .replace(OPEN_LATENT_TAG, '')
    .replace(PRIVATE_TAGS, '')
    .replace(/<\/?reply\b[^>]*>/giu, '')
    .trim();
  return { state, reply };
}
