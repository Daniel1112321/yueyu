import { describe, expect, it } from 'vitest';
import { addOccasionalEmoji, areSemanticallyRepetitive, dedupeAssistantBubbles, isStickerBubble, messageTypingDelay, normalizeStructuredMessageChain, SentenceChunker, sanitizeAssistantBubble, sanitizeAssistantText, splitChatBubbles, splitPunctuationlessChat } from '../electron/sentence-stream.mjs';

describe('natural multi-bubble chat splitting', () => {
  it('keeps a coherent conversational introduction together', () => {
    expect(splitChatBubbles('小林，你好呀，我是晓月，很喜欢喝茶，你喜欢喝什么')).toEqual([
      '小林，你好呀，我是晓月，很喜欢喝茶，你喜欢喝什么'
    ]);
  });

  it('keeps commas inside a short conversational sentence', () => {
    expect(splitChatBubbles('小林，你好呀，今天过得怎么样？')).toEqual(['小林，你好呀，今天过得怎么样？']);
  });

  it('sometimes keeps a short discourse marker and its comma in one bubble', () => {
    expect(splitChatBubbles('嗯，我在听。')).toEqual(['嗯，我在听。']);
    expect(splitChatBubbles('今天很累，想早点睡。')).toEqual(['今天很累，想早点睡。']);
  });

  it('uses the upcoming message length to estimate a natural typing pause', () => {
    expect(messageTypingDelay('好', { random: () => 0 })).toBe(628);
    expect(messageTypingDelay('刚洗完澡别急着开空调', { random: () => 0 })).toBeGreaterThan(messageTypingDelay('当心着凉', { random: () => 0 }));
    expect(messageTypingDelay('🤍', { random: () => 0 })).toBe(480);
  });

  it('holds partial tokens and releases completed text', () => {
    const chunks = new SentenceChunker();
    expect(chunks.push('我在听你')).toEqual([]);
    expect(chunks.push('说。慢慢')).toEqual(['我在听你说。']);
    expect(chunks.flush()).toEqual(['慢慢']);
  });

  it('preserves an emoji-only segment as an independent sticker bubble', () => {
    expect(splitChatBubbles('做到啦！🎉\n下一句还在写。')).toEqual(['做到啦！🎉', '下一句还在写。']);
    expect(isStickerBubble('🥹🫶🏽')).toBe(true);
    expect(isStickerBubble('今天好开心 😊')).toBe(false);
  });

  it('removes action roleplay while preserving necessary explanatory parentheses', () => {
    expect(sanitizeAssistantText('（轻轻摸摸头）今天辛苦啦 😊。CPU（中央处理器）也会累哦。')).toBe('今天辛苦啦 😊。CPU（中央处理器）也会累哦。');
    expect(sanitizeAssistantBubble('（轻轻摸摸头）今天辛苦啦，😊。')).toBe('今天辛苦啦，😊。');
    expect(splitChatBubbles('（轻轻摸摸头）今天辛苦啦 😊。')).toEqual(['今天辛苦啦 😊。']);
  });

  it('never exposes complete or fragmented internal time metadata', () => {
    expect(sanitizeAssistantText('<message_time sent_at="2026-07-25 22:10:11" age="几秒前" />\n正常回复')).toBe('正常回复');
    expect(sanitizeAssistantText('<message_time sent_at="2026-07-25 22:10:11" age="几秒前"')).toBe('');
    expect(sanitizeAssistantText('/>')).toBe('');
    expect(splitChatBubbles('<message_time sent_at="2026-07-25 22:10:11" age="几秒前"\n/>')).toEqual([]);
  });

  it('adds at most one relevant emoji and respects recent-message cadence', () => {
    const deterministic = { random: () => 0 };
    expect(addOccasionalEmoji(['我刚泡了一杯白茶', '你喜欢喝什么'], [], deterministic)).toEqual(['我刚泡了一杯白茶 🍵', '你喜欢喝什么']);
    expect(addOccasionalEmoji(['今天真的好累', '可以讲给我听听吗？'], [], deterministic)).toEqual(['今天真的好累 🤍', '可以讲给我听听吗？']);
    expect(addOccasionalEmoji(['这也太离谱了', '我一时间有点无语'], [], deterministic)).toEqual(['这也太离谱了 😶', '我一时间有点无语']);
    expect(addOccasionalEmoji(['我先研究一下这个报错', '看看是不是构建脚本的问题'], [], deterministic)).toEqual(['我先研究一下这个报错 🤔', '看看是不是构建脚本的问题']);
    expect(addOccasionalEmoji(['收到', '这个我来安排'], [], deterministic)).toEqual(['收到', '这个我来安排 🫡']);
    expect(addOccasionalEmoji(['我喜欢你'], [], deterministic)).toEqual(['我喜欢你 ❤️']);
    expect(addOccasionalEmoji(['我喜欢你'], [], { random: () => 0.99 })).toEqual(['我喜欢你 💖']);
    expect(addOccasionalEmoji(['我刚泡了一杯白茶'], ['昨晚喝了咖啡 ☕'], deterministic)).toEqual(['我刚泡了一杯白茶']);
    expect(addOccasionalEmoji(['我刚泡了一杯白茶'], ['昨晚喝了咖啡 ☕', '后来聊了工作', '现在换个话题'], deterministic)).toEqual(['我刚泡了一杯白茶 🍵']);
    expect(addOccasionalEmoji(['今天真好 😊'], [], deterministic)).toEqual(['今天真好 😊']);
  });

  it('does not guess boundaries inside a coherent punctuationless sentence', () => {
    expect(splitPunctuationlessChat('那就放心了刚洗完澡别急着开空调当心着凉')).toEqual([
      '那就放心了刚洗完澡别急着开空调当心着凉'
    ]);
  });

  it('accepts only lossless structured message-chain segmentation', () => {
    const original = '那就放心了刚洗完澡别急着开空调当心着凉';
    expect(normalizeStructuredMessageChain({ messages: [
      { type: 'text', content: '那就放心了' },
      { type: 'text', content: '刚洗完澡别急着开空调' },
      { type: 'text', content: '当心着凉' }
    ] }, original)).toEqual(['那就放心了', '刚洗完澡别急着开空调', '当心着凉']);
    expect(normalizeStructuredMessageChain({ messages: [{ content: '放心吧别着凉' }] }, original)).toEqual([]);
  });

  it('removes repeated paraphrases while preserving new information and questions', () => {
    expect(areSemanticallyRepetitive('我明白你现在很难过', '我能理解你此刻的难受')).toBe(true);
    expect(dedupeAssistantBubbles([
      '我明白你现在很难过',
      '我能理解你此刻的难受',
      '我们可以先把报错日志打开看看',
      '愿意把报错内容发给我吗？',
    ])).toEqual(['我明白你现在很难过', '我们可以先把报错日志打开看看', '愿意把报错内容发给我吗？']);
  });

  it('deduplicates filler clauses inside one bubble without flattening progression', () => {
    expect(dedupeAssistantBubbles(['别担心，我会陪着你，我会一直在你身边。'])).toEqual(['别担心，我会陪着你']);
    expect(dedupeAssistantBubbles(['我在听你说', '不过这件事需要先确认时间'])).toEqual(['我在听你说', '不过这件事需要先确认时间']);
    expect(dedupeAssistantBubbles(['我会离开', '我不会离开'])).toEqual(['我会离开', '我不会离开']);
  });

});
