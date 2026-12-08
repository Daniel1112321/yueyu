const DAYPART_GREETINGS = ['夜深了', '早上好', '上午好', '中午好', '下午好', '晚上好'];

function systemTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'system-local';
}

function partsFor(date, timeZone) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(date);
  const value = (type) => Number(parts.find((part) => part.type === type)?.value || 0);
  return { year: value('year'), month: value('month'), day: value('day'), hour: value('hour') % 24, minute: value('minute'), second: value('second') };
}

function dateLabel(date, timeZone) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'long',
  }).format(date);
}

function weekdayFor(date, timeZone) {
  const label = new Intl.DateTimeFormat('zh-CN', { timeZone, weekday: 'short' }).format(date);
  const value = label.at(-1);
  return value === '天' ? '日' : value;
}

function daypartForHour(hour) {
  if (hour < 5) return '深夜';
  if (hour < 9) return '早上';
  if (hour < 12) return '上午';
  if (hour < 14) return '中午';
  if (hour < 18) return '下午';
  if (hour < 22) return '晚上';
  return '夜间';
}

function compatibleDayparts(hour) {
  if (hour < 5) return new Set(['凌晨', '深夜', '夜里']);
  if (hour < 9) return new Set(['早上']);
  if (hour < 12) return new Set(['上午']);
  if (hour < 14) return new Set(['中午']);
  if (hour < 18) return new Set(['下午']);
  if (hour < 22) return new Set(['晚上']);
  return new Set(['晚上', '深夜', '夜里']);
}

export function greetingForHour(hour) {
  if (hour < 5) return '夜深了';
  if (hour < 9) return '早上好';
  if (hour < 12) return '上午好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  if (hour < 22) return '晚上好';
  return '夜深了';
}

function ageLabel(milliseconds) {
  const value = Math.max(0, milliseconds);
  if (value < 10_000) return '几秒前';
  if (value < 60_000) return `${Math.max(1, Math.floor(value / 1_000))}秒前`;
  if (value < 60 * 60_000) return `${Math.floor(value / 60_000)}分钟前`;
  if (value < 24 * 60 * 60_000) {
    const hours = Math.floor(value / (60 * 60_000));
    const minutes = Math.floor((value % (60 * 60_000)) / 60_000);
    return minutes ? `${hours}小时${minutes}分钟前` : `${hours}小时前`;
  }
  return `${Math.floor(value / (24 * 60 * 60_000))}天前`;
}

function localTimestamp(date, timeZone) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).format(date);
}

function turnGapDescription(milliseconds) {
  const value = Math.max(0, milliseconds);
  if (value < 2 * 60_000) return `${ageLabel(value).replace(/前$/u, '')}，属于同一段连续对话`;
  if (value < 30 * 60_000) return `${ageLabel(value).replace(/前$/u, '')}，是短暂间隔后的继续`;
  if (value < 2 * 60 * 60_000) return `${ageLabel(value).replace(/前$/u, '')}，对话已间隔一阵`;
  if (value < 24 * 60 * 60_000) return `${ageLabel(value).replace(/前$/u, '')}，这是隔开数小时后的新一轮对话`;
  return `${ageLabel(value).replace(/前$/u, '')}，这是跨日后的新一轮对话`;
}

export function buildTemporalGroundingContext({ now = new Date(), timeZone = systemTimeZone(), messages = [], currentTurnMessageIds = [] } = {}) {
  const current = partsFor(now, timeZone);
  const yesterday = new Date(now.getTime() - 24 * 60 * 60_000);
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60_000);
  const timeline = messages
    .filter((message) => message?.createdAt && Number.isFinite(Date.parse(message.createdAt)))
    .slice(-12)
    .map((message) => {
      const stamp = new Date(message.createdAt);
      const local = localTimestamp(stamp, timeZone);
      const speaker = message.role === 'user' ? '用户' : '角色';
      return `- ${local}（${ageLabel(now.getTime() - stamp.getTime())}）${speaker}：${String(message.content || '').slice(0, 120)}`;
    });
  const currentIds = new Set(currentTurnMessageIds);
  const currentTurn = messages.filter((message) => currentIds.has(message.id) && Number.isFinite(Date.parse(message.createdAt)));
  const turnStart = currentTurn.length ? Math.min(...currentTurn.map((message) => Date.parse(message.createdAt))) : null;
  const previous = turnStart === null ? null : [...messages].reverse().find((message) => (
    !currentIds.has(message.id) && Number.isFinite(Date.parse(message.createdAt)) && Date.parse(message.createdAt) <= turnStart
  ));
  const turnGap = previous ? turnGapDescription(turnStart - Date.parse(previous.createdAt)) : '没有上一轮可核验消息，不能推测等待时长';
  return `时间事实（优先级高于角色设定、记忆中的相对时间措辞和语言习惯）：
- 当前：${dateLabel(now, timeZone)} ${String(current.hour).padStart(2, '0')}:${String(current.minute).padStart(2, '0')}:${String(current.second).padStart(2, '0')}，${daypartForHour(current.hour)}，时区 ${timeZone}
- 昨天：${dateLabel(yesterday, timeZone)}
- 明天：${dateLabel(tomorrow, timeZone)}
- 只有下方带时间戳的消息能证明“刚才、昨天、几天前、很久没聊”等关系时间；记忆或角色设定没有时间证据时，不得自行补出时间。
- 本轮用户输入与此前最后一条会话的真实间隔：${turnGap}。
- 历史消息中的“今天、刚才、正在、刚刚”等词属于该消息自己的 sent_at 时刻，不能自动延续到当前。
- 间隔超过2小时或跨日后，不得假定用户在旧消息中提到的活动、地点、身体状态或情绪仍在持续；除非用户本轮重新确认。
- 上面的“本轮真实间隔”和下方时间线是系统提供的可信状态，只用于判断先后和流速，不属于任何一条用户或角色消息。不要复述内部时间状态，也不要在用户没问时间时生硬报时。
- 不确定经过多久就不用时间副词，直接回应内容；不要假装等待过用户，也不要把模型生成耗时描述成现实中经过了很久。
近期消息时间线：
${timeline.length ? timeline.join('\n') : '- 没有可核验的历史时间线'}`;
}

function localDateKey(date, timeZone) {
  const { year, month, day } = partsFor(date, timeZone);
  return `${year}-${month}-${day}`;
}

function hasMessageOn(messages, target, timeZone, role = 'user') {
  const key = localDateKey(target, timeZone);
  return messages.some((message) => message.role === role && message.createdAt && localDateKey(new Date(message.createdAt), timeZone) === key);
}

export function validateTemporalClaims(text, { now = new Date(), timeZone = systemTimeZone(), messages = [] } = {}) {
  const value = String(text || '');
  const current = partsFor(now, timeZone);
  const violations = [];
  const add = (code, match, detail) => {
    if (!violations.some((item) => item.code === code && item.match === match)) violations.push({ code, match, detail });
  };

  for (const match of value.matchAll(/夜深了|早上好|上午好|中午好|下午好|晚上好/gu)) {
    const expected = greetingForHour(current.hour);
    if (match[0] !== expected) add('wrong_daypart', match[0], `当前应使用“${expected}”`);
  }

  for (const match of value.matchAll(/(?:现在|这会儿|已经|都)(?:是|到)?\s*(凌晨|早上|上午|中午|下午|晚上|深夜|夜里)(?:了|啦)?/gu)) {
    if (!compatibleDayparts(current.hour).has(match[1])) add('wrong_daypart_claim', match[0], `当前时段是${daypartForHour(current.hour)}`);
  }

  for (const match of value.matchAll(/(?:现在|这会儿)(?:已经)?(?:是|都)?\s*(凌晨|早上|上午|中午|下午|晚上)?\s*(\d{1,2})(?:[:：](\d{2})|点(?:钟)?)/gu)) {
    const period = match[1] || '';
    let claimedHour = Number(match[2]) % 24;
    if (['中午', '下午', '晚上'].includes(period) && claimedHour < 12) claimedHour += 12;
    if (period === '凌晨' && claimedHour === 12) claimedHour = 0;
    const distance = Math.min(Math.abs(claimedHour - current.hour), 24 - Math.abs(claimedHour - current.hour));
    if (distance > 1) add('wrong_current_hour', match[0], `当前小时是 ${current.hour}`);
  }

  for (const match of value.matchAll(/今天(?:是|已经是)?\s*(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]?/gu)) {
    const year = match[1] ? Number(match[1]) : current.year;
    if (year !== current.year || Number(match[2]) !== current.month || Number(match[3]) !== current.day) {
      add('wrong_today_date', match[0], `今天是 ${current.year}年${current.month}月${current.day}日`);
    }
  }

  for (const match of value.matchAll(/今天(?:是)?(?:星期|周)([一二三四五六日天])/gu)) {
    const expected = weekdayFor(now, timeZone);
    const claimed = match[1] === '天' ? '日' : match[1];
    if (claimed !== expected) add('wrong_today_weekday', match[0], `今天是星期${expected}`);
  }

  const yesterday = new Date(now.getTime() - 24 * 60 * 60_000);
  const dayBefore = new Date(now.getTime() - 48 * 60 * 60_000);
  for (const match of value.matchAll(/昨天你|你昨天|我们昨天|昨晚你|你昨晚|我们昨晚/gu)) {
    if (!hasMessageOn(messages, yesterday, timeZone)) add('unsupported_yesterday', match[0], '昨天没有用户消息作为依据');
  }
  for (const match of value.matchAll(/前天你|你前天|我们前天/gu)) {
    if (!hasMessageOn(messages, dayBefore, timeZone)) add('unsupported_day_before', match[0], '前天没有用户消息作为依据');
  }

  const latestUser = [...messages].reverse().find((message) => message.role === 'user' && message.createdAt);
  const latestAge = latestUser ? now.getTime() - Date.parse(latestUser.createdAt) : Infinity;
  for (const match of value.matchAll(/刚才你(?:说|提到)|你刚才(?:说|提到)/gu)) {
    if (latestAge > 2 * 60 * 60_000) add('unsupported_just_now', match[0], '两小时内没有用户消息作为依据');
  }
  for (const match of value.matchAll(/好久没聊|好久不见|等了你(?:好)?(?:几天|很久)|已经(?:有)?[一二两三四五六七八九十\d]+天没(?:见|聊)/gu)) {
    if (latestAge < 24 * 60 * 60_000) add('false_long_absence', match[0], '最近一次用户消息距今不足一天');
  }
  for (const match of value.matchAll(/你(?:已经)?(?:有)?(\d+)(分钟|小时|天)(?:没回|没理我|不理我|消失了)/gu)) {
    const claimed = Number(match[1]) * (match[2] === '天' ? 24 * 60 * 60_000 : match[2] === '小时' ? 60 * 60_000 : 60_000);
    if (latestAge < claimed * 0.8) add('false_elapsed_time', match[0], `实际可核验间隔只有${ageLabel(latestAge)}`);
  }
  return { valid: violations.length === 0, violations };
}

export function temporalCorrectionInstruction(violations, { now = new Date(), timeZone = systemTimeZone() } = {}) {
  const facts = partsFor(now, timeZone);
  const details = violations.map((item) => `- ${item.match}：${item.detail}`).join('\n');
  return `\n上一版草稿触发时间事实校验，不能发送。请重新作答并保持原本语气与内容重点，不要解释校验过程。当前确定时间是 ${facts.year}年${facts.month}月${facts.day}日 ${String(facts.hour).padStart(2, '0')}:${String(facts.minute).padStart(2, '0')}。必须修正：\n${details}`;
}

export function repairTemporalClaims(text, validation, { now = new Date(), timeZone = systemTimeZone() } = {}) {
  let result = String(text || '');
  const facts = partsFor(now, timeZone);
  const expectedGreeting = greetingForHour(facts.hour);
  const priorities = { wrong_current_hour: 0, wrong_today_date: 1, wrong_today_weekday: 2, wrong_daypart: 3, wrong_daypart_claim: 4 };
  const violations = [...(validation?.violations || [])].sort((left, right) => (priorities[left.code] ?? 10) - (priorities[right.code] ?? 10));
  for (const violation of violations) {
    if (violation.code === 'wrong_daypart') result = result.replaceAll(violation.match, expectedGreeting);
    else if (violation.code === 'wrong_daypart_claim') result = result.replaceAll(violation.match, `现在还是${daypartForHour(facts.hour)}`);
    else if (violation.code === 'wrong_current_hour') result = result.replaceAll(violation.match, `现在是${String(facts.hour).padStart(2, '0')}:${String(facts.minute).padStart(2, '0')}`);
    else if (violation.code === 'wrong_today_date') result = result.replaceAll(violation.match, `今天是${facts.year}年${facts.month}月${facts.day}日`);
    else if (violation.code === 'wrong_today_weekday') result = result.replaceAll(violation.match, `今天是星期${weekdayFor(now, timeZone)}`);
    else result = result.split(/(?<=[。！？!?\n])/u).filter((sentence) => !sentence.includes(violation.match)).join('');
  }
  result = result.trim();
  return result || '嗯，我在听。你接着说。';
}

export const TEMPORAL_GREETINGS = DAYPART_GREETINGS;
