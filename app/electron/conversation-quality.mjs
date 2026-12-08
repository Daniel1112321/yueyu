const CANNED_PATTERNS = [
  /(?:我)?稳稳(?:地)?(?:把[^，。！？!?]{0,30})?接住(?:你)?(?:了)?/u,
  /(?:我)?把[^，。！？!?]{0,28}?(?:稳稳地?)?(?:收到|放到|收进)(?:了)?(?:心里|心底)/u,
  /我收到(?:你|了)?(?:这份|你的)?[^，。！？!?]{0,18}(?:情绪|心意|想念|真心|表达)/u,
  /谢谢你愿意(?:把这些|和我|向我)?(?:说|告诉|分享)/u,
  /这份[^，。！？!?]{0,18}(?:很珍贵|值得被珍惜)/u,
];

const compact = (value) => String(value || '').replace(/[\s\p{P}\p{S}]/gu, '');

export function conversationQualityIssues(value) {
  const text = String(value || '').trim();
  if (!text) return ['empty'];
  const issues = [];
  if (CANNED_PATTERNS.some((pattern) => pattern.test(text))) issues.push('canned-empathy');
  const clauses = text.split(/(?<=[。！？!?；;\n])/u).map((item) => compact(item)).filter((item) => item.length >= 4);
  const repeated = clauses.some((item, index) => clauses.slice(0, index).some((previous) => (
    item === previous || (Math.min(item.length, previous.length) >= 6 && (item.includes(previous) || previous.includes(item)))
  )));
  if (repeated) issues.push('repetition');
  if (clauses.length >= 9 && clauses.filter((item) => item.length <= 12).length >= 7) issues.push('fragmented-excess');
  return issues;
}

export function conversationalRepairPrompt(text, issues) {
  return [
    { role: 'system', content: `你是即时聊天文本的保真修订器。只修复指定问题，不增加事实、经历、承诺、关系判断或新问题，不改变原意和情绪强度。删掉复述、空泛表态和治疗式套话，直接回应具体内容。允许完整长句自然连贯，不为追求短而切碎；标点按中文口语需要正常保留，引号只在引用或强调某个说法时使用。避免“我收到了”“稳稳地放在心里”“我接住你了”“这份心意很珍贵”“谢谢你愿意告诉我”等训练腔。输出 JSON：{"text":"修订后的完整回复"}。` },
    { role: 'user', content: `问题：${issues.join(', ')}\n原文：${text}` },
  ];
}

export function removeCannedEmpathy(value) {
  let text = String(value || '').trim();
  for (const pattern of CANNED_PATTERNS) text = text.replace(pattern, '');
  text = text.replace(/^[，,。；;：:\s]+|[，,；;：:\s]+(?=[。！？!?])/gu, '').replace(/([。！？!?])\1+/gu, '$1').trim();
  return text || '嗯，我在听。';
}
