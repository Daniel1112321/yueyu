export const PET_POSES = [
  'idle', 'greeting', 'listening', 'thinking', 'happy', 'cheer',
  'concerned', 'comfort', 'shy', 'surprised', 'sleepy', 'annoyed',
];

export const PET_ACTIVITIES = ['stationary', 'dragging'];

export const PET_STATE_PRIORITY = Object.freeze({
  idle: 0,
  ambient: 10,
  ambientCue: 20,
  listening: 70,
  reaction: 80,
  thinking: 90,
  dragging: 100,
});

const sameVisualState = (left, right) => left.pose === right.pose
  && left.activity === right.activity
  && left.requestId === right.requestId
  && left.expiresAt === right.expiresAt;

export class PetStateController {
  constructor({ emit, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    this.emit = emit || (() => {});
    this.now = now;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.version = 0;
    this.sequence = 0;
    this.intents = new Map();
    this.timers = new Map();
    this.current = { pose: 'idle', activity: 'stationary', version: 0 };
  }

  snapshot() { return { ...this.current }; }

  request(key, { pose = 'idle', activity = 'stationary', priority = PET_STATE_PRIORITY.idle, requestId, duration = 0 } = {}) {
    if (!PET_POSES.includes(pose)) throw new Error(`Unknown pet pose: ${pose}`);
    if (!PET_ACTIVITIES.includes(activity)) throw new Error(`Unknown pet activity: ${activity}`);
    this.clearTimerFor(key);
    const token = ++this.sequence;
    const expiresAt = duration > 0 ? this.now() + duration : undefined;
    this.intents.set(key, { key, pose, activity, priority, requestId, expiresAt, token, sequence: token });
    if (duration > 0) {
      const timer = this.setTimer(() => {
        if (this.intents.get(key)?.token !== token) return;
        this.intents.delete(key);
        this.timers.delete(key);
        this.resolve();
      }, duration);
      this.timers.set(key, timer);
    }
    return this.resolve();
  }

  clear(key) {
    this.clearTimerFor(key);
    const removed = this.intents.delete(key);
    if (removed) this.resolve();
    return this.snapshot();
  }

  clearMatching(prefix) {
    let changed = false;
    for (const key of [...this.intents.keys()]) {
      if (!key.startsWith(prefix)) continue;
      this.clearTimerFor(key);
      this.intents.delete(key);
      changed = true;
    }
    if (changed) this.resolve();
    return this.snapshot();
  }

  clearTimerFor(key) {
    const timer = this.timers.get(key);
    if (timer !== undefined) this.clearTimer(timer);
    this.timers.delete(key);
  }

  resolve() {
    const winner = [...this.intents.values()].sort((left, right) => right.priority - left.priority || right.sequence - left.sequence)[0];
    const next = winner ? {
      pose: winner.pose,
      activity: winner.activity,
      requestId: winner.requestId,
      expiresAt: winner.expiresAt,
      version: this.current.version,
    } : { pose: 'idle', activity: 'stationary', version: this.current.version };
    if (sameVisualState(this.current, next)) return this.snapshot();
    this.current = { ...next, version: ++this.version };
    this.emit(this.snapshot());
    return this.snapshot();
  }

  dispose() {
    for (const key of this.timers.keys()) this.clearTimerFor(key);
    this.intents.clear();
  }
}

const EMOTION_POSES = new Set(['greeting', 'happy', 'cheer', 'concerned', 'comfort', 'shy', 'surprised', 'sleepy', 'annoyed', 'idle']);

export function normalizeEmotionClassification(value) {
  const source = Array.isArray(value) ? value[0] : value;
  const pose = EMOTION_POSES.has(source?.pose) ? source.pose : 'idle';
  const confidence = Math.max(0, Math.min(1, Number(source?.confidence) || 0));
  const intensity = Math.max(0, Math.min(1, Number(source?.intensity) || 0));
  return { pose, confidence, intensity };
}

export function emotionExpressionInstruction({ pose = 'idle', intensity = 0 } = {}) {
  const strength = Math.max(0, Math.min(1, Number(intensity) || 0));
  if (pose === 'idle' || pose === 'greeting' || strength < 0.2) return '';
  const guidance = {
    happy: '语气可以更轻快亲近，回应更有兴致，但不要每句都欢呼或堆叠感叹号。',
    cheer: '喜悦可以明显一些，句子更有冲劲，适合真诚庆祝，但不要像口号。',
    concerned: '让担心体现在更直接地确认情况和具体细节上，少说空泛安慰，不要制造恐慌。',
    comfort: '语气放柔、节奏稍慢，直接回应对方当下的具体感受，不说教，也不要连续堆砌安慰套话。',
    shy: '可以有一点含蓄、停顿或不完全说满的亲近感，但不要反复声称自己脸红或害羞。',
    surprised: '可以先给出短而真实的惊讶反应，再回应事情本身，不要夸张尖叫。',
    sleepy: '表达可以简短松弛一些，但不要反复打哈欠，也不要因此忽略用户的问题。',
    annoyed: '让不悦自然体现在更短、更直接、少一点刻意缓和的措辞里；若当前或近期对话确有具体缘由，可以克制地指出哪里让你不舒服。没有事实依据时只能略显冷淡或保留，绝不能迁怒用户、捏造旧账或突然指责。',
  };
  const selected = guidance[pose];
  if (!selected) return '';
  const degree = strength >= 0.7 ? '当前情绪较明显' : strength >= 0.45 ? '当前情绪中等' : '当前情绪很轻';
  return `\n角色此刻的表达倾向（只用于自然调整语气，不要直接复述情绪标签）：${degree}。${selected}`;
}

export function fallbackEmotionClassification(userText = '', assistantText = '') {
  const text = `${userText}\n${assistantText}`.toLowerCase();
  const matches = (items) => items.some((item) => text.includes(item));
  if (matches(['恭喜', '成功', '完成了', '做到了', '太棒', '赢了', '录取', '通过了', 'congrat'])) return { pose: 'cheer', confidence: 0.7, intensity: 0.8 };
  if (matches(['难过', '伤心', '痛苦', '崩溃', '想哭', '失去', '孤独', 'sad', 'grief'])) return { pose: 'comfort', confidence: 0.7, intensity: 0.72 };
  if (matches(['担心', '害怕', '焦虑', '不安', '出错', '失败', 'worried', 'anxious'])) return { pose: 'concerned', confidence: 0.68, intensity: 0.65 };
  if (matches(['惊讶', '没想到', '居然', '真的吗', '哇', '好奇', '怎么会', 'surprise', 'wow', 'curious'])) return { pose: 'surprised', confidence: 0.67, intensity: 0.62 };
  if (matches(['害羞', '不好意思', '脸红', 'shy', 'embarrass'])) return { pose: 'shy', confidence: 0.66, intensity: 0.55 };
  if (matches(['生气', '烦死', '讨厌', '不耐烦', 'angry', 'annoy'])) return { pose: 'annoyed', confidence: 0.66, intensity: 0.55 };
  if (matches(['困了', '好困', '想睡', '睡不着', '失眠', '晚安', '熬夜', 'tired', 'sleepy', 'insomnia'])) return { pose: 'sleepy', confidence: 0.69, intensity: 0.58 };
  if (matches(['你好', '早上好', '早安', '午安', '晚上好', '嗨', 'hello', 'hi '])) return { pose: 'greeting', confidence: 0.7, intensity: 0.48 };
  if (matches(['开心', '高兴', '喜欢', '幸福', '谢谢', '哈哈', '笑死', '想你', '抱抱', '可爱', 'happy', 'glad', 'love', 'miss you'])) return { pose: 'happy', confidence: 0.68, intensity: 0.62 };
  return { pose: 'idle', confidence: 0.5, intensity: 0 };
}

const AMBIENT_POSES = ['greeting', 'happy', 'cheer', 'concerned', 'comfort', 'shy', 'surprised', 'sleepy', 'annoyed'];

export function ambientEmotionDelay(random = Math.random) {
  return 55_000 + Math.floor(Math.max(0, Math.min(1, random())) * 95_000);
}

export function chooseAmbientEmotion({
  hour = new Date().getHours(), personality = '', tags = [], recentPose = 'idle', excludedPoses = [], random = Math.random,
} = {}) {
  const weights = {
    greeting: 10, happy: 22, cheer: 8, concerned: 10, comfort: 12,
    shy: 12, surprised: 13, sleepy: 6, annoyed: 7,
  };
  if (hour >= 5 && hour < 10) Object.assign(weights, { greeting: 20, happy: 24, cheer: 10, sleepy: 3 });
  else if (hour >= 10 && hour < 18) Object.assign(weights, { happy: 25, cheer: 12, surprised: 16, sleepy: 2 });
  else if (hour >= 18 && hour < 23) Object.assign(weights, { happy: 20, comfort: 16, shy: 17, surprised: 14, sleepy: 7 });
  else Object.assign(weights, { greeting: 7, happy: 12, cheer: 3, concerned: 12, comfort: 18, shy: 14, surprised: 8, sleepy: 20, annoyed: 6 });

  const persona = `${personality} ${(Array.isArray(tags) ? tags : []).join(' ')}`.toLowerCase();
  const boost = (poses, amount) => poses.forEach((pose) => { weights[pose] += amount; });
  if (/(明快|热情|乐观|活泼|坦率|运动|energetic|cheerful)/u.test(persona)) boost(['happy', 'cheer', 'surprised'], 8);
  if (/(温柔|体贴|沉稳|耐心|细腻|gentle|caring)/u.test(persona)) boost(['comfort', 'concerned', 'shy'], 6);
  if (/(浪漫|创作|想象|敏感|romantic|creative)/u.test(persona)) boost(['shy', 'surprised', 'happy'], 6);
  if (/(冷静|理性|克制|学院|calm|rational)/u.test(persona)) boost(['concerned', 'surprised', 'greeting'], 5);

  const related = {
    happy: ['happy', 'cheer', 'shy'], cheer: ['cheer', 'happy', 'surprised'],
    concerned: ['concerned', 'comfort'], comfort: ['comfort', 'concerned', 'shy'],
    shy: ['shy', 'happy'], surprised: ['surprised', 'happy'], annoyed: ['annoyed', 'concerned'],
    sleepy: ['sleepy', 'comfort'], greeting: ['greeting', 'happy'],
  };
  boost(related[recentPose] || [], 7);
  for (const pose of excludedPoses) weights[pose] = 0;

  const choices = AMBIENT_POSES.filter((pose) => weights[pose] > 0);
  const total = choices.reduce((sum, pose) => sum + weights[pose], 0);
  let cursor = Math.max(0, Math.min(0.999999, random())) * total;
  for (const pose of choices) {
    cursor -= weights[pose];
    if (cursor < 0) return pose;
  }
  return 'happy';
}

export function shouldReplyBeforeDraft(reaction) {
  const thresholds = { cheer: 0.72, comfort: 0.68, concerned: 0.64, surprised: 0.6, annoyed: 0.5 };
  return reaction?.pose in thresholds && Number(reaction?.intensity) >= thresholds[reaction.pose];
}
