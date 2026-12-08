import { buildTemporalGroundingContext, repairTemporalClaims, validateTemporalClaims } from '../electron/temporal-grounding.mjs';

const now = new Date('2026-07-24T06:30:00.000Z');
const timeZone = 'Asia/Shanghai';
const messages = [
  { role: 'user', content: '刚到家', createdAt: '2026-07-24T06:20:00.000Z' },
  { role: 'assistant', content: '辛苦了', createdAt: '2026-07-24T06:21:00.000Z' },
];
const cases = [
  { name: 'grounded current time', text: '下午好，现在是14点。', valid: true },
  { name: 'wrong daypart', text: '晚上好。', code: 'wrong_daypart' },
  { name: 'implicit wrong daypart', text: '都凌晨了，还不睡吗？', code: 'wrong_daypart_claim' },
  { name: 'wrong current hour', text: '现在已经凌晨2点了。', code: 'wrong_current_hour' },
  { name: 'wrong date', text: '今天是7月25日。', code: 'wrong_today_date' },
  { name: 'wrong weekday', text: '今天是星期六。', code: 'wrong_today_weekday' },
  { name: 'invented yesterday', text: '昨天你还说过这件事。', code: 'unsupported_yesterday' },
  { name: 'invented absence', text: '好久没聊，我一直在等你。', code: 'false_long_absence' },
  { name: 'inflated elapsed time', text: '你已经3小时没理我了。', code: 'false_elapsed_time' },
];

let failures = 0;
for (const scenario of cases) {
  const result = validateTemporalClaims(scenario.text, { now, timeZone, messages });
  const passed = scenario.valid ? result.valid : result.violations.some((item) => item.code === scenario.code);
  if (!passed) failures += 1;
  const repaired = result.valid ? scenario.text : repairTemporalClaims(scenario.text, result, { now, timeZone });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${scenario.name}: ${JSON.stringify({ input: scenario.text, violations: result.violations, repaired })}`);
}
console.log(`\nTemporal context fixture:\n${buildTemporalGroundingContext({ now, timeZone, messages })}`);
console.log(`\n${cases.length - failures}/${cases.length} temporal scenarios passed.`);
if (failures) process.exitCode = 1;
