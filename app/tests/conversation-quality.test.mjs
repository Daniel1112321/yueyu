import { describe, expect, it } from 'vitest';
import { conversationQualityIssues, removeCannedEmpathy } from '../electron/conversation-quality.mjs';

describe('conversation realism quality gate', () => {
  it('detects canned emotional acknowledgement without rejecting ordinary replies', () => {
    expect(conversationQualityIssues('我把你的这份心意稳稳地收到心里了。')).toContain('canned-empathy');
    expect(conversationQualityIssues('……你这么说，我会开心很久。')).toEqual([]);
  });

  it('has a local fallback when the repair model is unavailable', () => {
    expect(removeCannedEmpathy('我稳稳地接住你了。今晚先早点休息。')).toBe('今晚先早点休息。');
  });
});
