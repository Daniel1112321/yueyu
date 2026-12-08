import { describe, expect, it } from 'vitest';
import { estimateTextTokens, groundedSystemPrompt, historyTokenBudget, selectMessagesWithinTokenBudget, selectOlderSessionContext } from '../electron/grounding.mjs';

const companion = {
  name: '月遥', description: '温柔的陪伴者', personality: '自然克制',
  scenario: '你们在长期相处中建立信任', systemPrompt: '', postHistoryInstructions: ''
};

describe('grounded conversation prompt', () => {
  it('does not turn relationship atmosphere into invented shared history', () => {
    const prompt = groundedSystemPrompt(companion, []);
    expect(prompt).toContain('情境设定只规定角色和关系氛围，不代表任何具体往事真实发生过');
    expect(prompt).toContain('没有依据时直接说不记得或不确定');
    expect(prompt).toContain('当前检索到的长期记忆：\n- 无');
    expect(prompt).toContain('当前会话的后台压缩摘要');
  });

  it('labels retrieved records as the only available long-term memories', () => {
    expect(groundedSystemPrompt(companion, ['用户喜欢雨天'])).toContain('当前检索到的长期记忆：\n- 用户喜欢雨天');
  });

  it('selects exact older messages from the same session as supplemental evidence', () => {
    const messages = Array.from({ length: 30 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: index === 2 ? '我小时候很喜欢下雨天' : `第 ${index} 条普通消息`, status: 'done' }));
    const selected = selectOlderSessionContext(messages, '下雨的时候');
    expect(selected).toContainEqual(expect.objectContaining({ content: '我小时候很喜欢下雨天' }));
    const prompt = groundedSystemPrompt(companion, [], selected);
    expect(prompt).toContain('当前会话的较早原始消息摘录');
    expect(prompt).toContain('[speaker=user] 用户：我小时候很喜欢下雨天');
    expect(prompt).toContain('role/speaker=assistant 的内容是你（月遥）以前说的话');
  });

  it('never treats unknown history roles as assistant speech', () => {
    const prompt = groundedSystemPrompt(companion, [], [
      { role: 'assistant', content: '我猜你会喜欢这里' },
      { role: 'tool', content: '这不是角色说的话' },
    ]);
    expect(prompt).toContain('[speaker=assistant] 月遥：我猜你会喜欢这里');
    expect(prompt).not.toContain('这不是角色说的话');
    expect(prompt).toContain('替用户设想的回答，都只属于你');
  });

  it('injects a session summary separately from long-term memory', () => {
    const prompt = groundedSystemPrompt(companion, ['用户喜欢雨天'], [], '这次会话里正在讨论周末出行。');
    expect(prompt).toContain('当前检索到的长期记忆：\n- 用户喜欢雨天');
    expect(prompt).toContain('当前会话的后台压缩摘要（只用于保持本会话连续性，不属于跨会话长期记忆）：\n这次会话里正在讨论周末出行。');
  });

  it('keeps newest messages within a token budget and only truncates the request copy', () => {
    const original = '很长的内容'.repeat(2_000);
    const messages = [
      { id: 'old', role: 'user', content: '较早消息', status: 'done' },
      { id: 'latest', role: 'user', content: original, status: 'done' },
    ];
    const selected = selectMessagesWithinTokenBudget(messages, 300);
    expect(selected).toHaveLength(1);
    expect(selected[0].id).toBe('latest');
    expect(selected[0].content).toContain('[中间内容因上下文长度省略]');
    expect(messages[1].content).toBe(original);
    expect(estimateTextTokens(selected[0].content)).toBeLessThanOrEqual(330);
    expect(historyTokenBudget('系统提示', 1_200)).toBeGreaterThan(1_200);
  });
});
