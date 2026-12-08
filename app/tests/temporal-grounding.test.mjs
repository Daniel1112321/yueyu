import { describe, expect, it } from 'vitest';
import {
  buildTemporalGroundingContext,
  greetingForHour,
  repairTemporalClaims,
  temporalCorrectionInstruction,
  validateTemporalClaims,
} from '../electron/temporal-grounding.mjs';

const timeZone = 'Asia/Shanghai';
const now = new Date('2026-07-24T06:30:00.000Z');
const recentMessages = [
  { role: 'user', content: '我刚到家', createdAt: '2026-07-24T06:20:00.000Z' },
  { role: 'assistant', content: '路上辛苦了', createdAt: '2026-07-24T06:21:00.000Z' },
];

describe('temporal grounding harness', () => {
  it('builds an explicit local calendar and timestamped recent timeline', () => {
    const messages = [
      { role: 'assistant', content: '晚点聊', createdAt: '2026-07-24T02:00:00.000Z', id: 'previous' },
      ...recentMessages.map((message, index) => ({ ...message, id: `current-${index}` })),
    ];
    const context = buildTemporalGroundingContext({ now, timeZone, messages, currentTurnMessageIds: ['current-0'] });
    expect(context).toContain('2026年07月24日星期五');
    expect(context).toContain('14:30:00');
    expect(context).toContain('昨天：2026年07月23日星期四');
    expect(context).toContain('10分钟前');
    expect(context).toContain('用户：我刚到家');
    expect(context).toContain('不得自行补出时间');
    expect(context).toContain('隔开数小时后的新一轮对话');
    expect(context).toContain('不能自动延续到当前');
  });

  it('accepts time claims that agree with the fixed clock and evidence', () => {
    expect(greetingForHour(14)).toBe('下午好');
    expect(validateTemporalClaims('下午好，现在是14点。今天是7月24日，今天是星期五。刚才你说到家了。', {
      now, timeZone, messages: recentMessages,
    })).toEqual({ valid: true, violations: [] });
  });

  it.each([
    ['晚上好', 'wrong_daypart'],
    ['都凌晨了，还不睡吗', 'wrong_daypart_claim'],
    ['现在已经是凌晨2点了', 'wrong_current_hour'],
    ['今天是7月25日', 'wrong_today_date'],
    ['今天是星期六', 'wrong_today_weekday'],
    ['昨天你还说想去散步', 'unsupported_yesterday'],
    ['好久没聊，我很想你', 'false_long_absence'],
    ['你已经3小时没理我了', 'false_elapsed_time'],
  ])('flags %s as %s', (text, expectedCode) => {
    const validation = validateTemporalClaims(text, { now, timeZone, messages: recentMessages });
    expect(validation.valid).toBe(false);
    expect(validation.violations.map((item) => item.code)).toContain(expectedCode);
  });

  it('allows yesterday references only when the timeline contains evidence', () => {
    const messages = [...recentMessages, { role: 'user', content: '明天再聊', createdAt: '2026-07-23T08:00:00.000Z' }];
    expect(validateTemporalClaims('你昨天说过明天再聊。', { now, timeZone, messages }).valid).toBe(true);
  });

  it('repairs deterministic claims and removes unsupported relational time', () => {
    const draft = '晚上好。今天是7月25日。好久没聊。先说正事吧。';
    const validation = validateTemporalClaims(draft, { now, timeZone, messages: recentMessages });
    const repaired = repairTemporalClaims(draft, validation, { now, timeZone });
    expect(repaired).toBe('下午好。今天是2026年7月24日。先说正事吧。');
    expect(validateTemporalClaims(repaired, { now, timeZone, messages: recentMessages }).valid).toBe(true);
    expect(temporalCorrectionInstruction(validation.violations, { now, timeZone })).toContain('不能发送');
  });

  it('rejects just-now claims when no recent user timestamp exists', () => {
    const old = [{ role: 'user', content: '旧消息', createdAt: '2026-07-23T01:00:00.000Z' }];
    expect(validateTemporalClaims('刚才你说想喝茶。', { now, timeZone, messages: old }).violations)
      .toEqual(expect.arrayContaining([expect.objectContaining({ code: 'unsupported_just_now' })]));
  });
});
