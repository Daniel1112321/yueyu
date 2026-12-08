import type { CompanionProfile, Conversation, MemoryCluster, MemoryRecord, Message, PetVisualState, ProactiveSettings, ProviderConfig, YueYuAPI } from '../types';

const companion: CompanionProfile = {
  id: 'companion-yueyao', name: '月遥', creator: '月语', description: '一位温柔、敏锐而有自己生活节律的成年数字伴侣。',
  personality: '温柔但不刻意讨好，善于倾听，会记住细小的事情。', scenario: '你们在长期相处中慢慢建立信任。',
  firstMes: '你好，我刚刚还在想你。今天过得怎么样？', tags: ['恋爱陪伴', '温柔', '日常'], extensions: {}
};
const timeGreeting = () => {
  const hour = new Date().getHours();
  if (hour < 5) return '夜深了';
  if (hour < 9) return '早上好';
  if (hour < 12) return '上午好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  if (hour < 22) return '晚上好';
  return '夜深了';
};
const greetingForTime = (template = companion.firstMes) => template.replace(/^(早上好|上午好|中午好|下午好|傍晚好|晚上好|夜深了|你好|嗨|哈喽)/u, timeGreeting());
let mockMessages: Message[] = [
  { id: 'm1', sessionId: 'default', role: 'assistant', content: greetingForTime(), createdAt: new Date(Date.now() - 180000).toISOString(), status: 'done', origin: 'greeting' },
  { id: 'm2', sessionId: 'default', role: 'user', content: '有点累，不过看到晚霞的时候心情好多了。', createdAt: new Date(Date.now() - 120000).toISOString(), status: 'done', origin: 'chat' },
  { id: 'm3', sessionId: 'default', role: 'assistant', content: '晚霞总是很温柔呢。要不要告诉我，是什么让你这么累？', createdAt: new Date(Date.now() - 60000).toISOString(), status: 'done', origin: 'chat' }
];
let mockConversations: Conversation[] = [{
  id: 'default', companionId: companion.id, companionName: companion.name, title: '我们的日常',
  createdAt: new Date(Date.now() - 180000).toISOString(), updatedAt: new Date().toISOString(),
  messageCount: mockMessages.length, preview: mockMessages.at(-1)?.content || ''
}];
let mockMemories: MemoryRecord[] = [
  { id: 'r1', companionId: companion.id, kind: 'profile', content: '用户喜欢夏天傍晚的风和晚霞。', importance: 0.82, locked: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  { id: 'r2', companionId: companion.id, kind: 'relationship', content: '疲惫时更希望先被倾听，而不是立刻得到建议。', importance: 0.9, locked: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
];
let mockClusters: MemoryCluster[] = mockMemories.map((memory) => ({ id: `cluster-${memory.id}`, companionId: memory.companionId, kind: memory.kind,
  title: memory.kind === 'profile' ? '关于你的偏好' : '相处方式', summary: memory.content, importance: memory.importance,
  confidence: 0.9, locked: memory.locked, memberCount: 1, updatedAt: memory.updatedAt }));
const listeners = new Set<(event: { requestId: string; sessionId: string; delta: string; queued?: boolean; started?: boolean; done?: boolean; error?: string; message?: Message }) => void>();
const moodListeners = new Set<(mood: import('../types').PetMood) => void>();
const visualStateListeners = new Set<(state: PetVisualState) => void>();
const proactiveListeners = new Set<(message: string) => void>();
const activeConversationListeners = new Set<(session: Conversation | null) => void>();
const activeCompanionListeners = new Set<(profile: CompanionProfile) => void>();
const mockTimers = new Map<string, Array<ReturnType<typeof setTimeout>>>();
let mockVisualState: PetVisualState = { pose: 'idle', activity: 'stationary', version: 0 };
let mockActiveSessionId = 'default';

const mockApi: YueYuAPI = {
  window: { openMain: async () => { location.href = '/?mode=main'; }, isMainVisible: async () => new URLSearchParams(location.search).get('mode') !== 'pet', hidePet: async () => {}, quit: async () => {} },
  pet: {
    setMood: async (mood) => { moodListeners.forEach((listener) => listener(mood)); mockVisualState = { pose: mood, activity: 'stationary', version: mockVisualState.version + 1 }; visualStateListeners.forEach((listener) => listener(mockVisualState)); },
    getVisualState: async () => mockVisualState,
    setIntent: async (_, active) => { mockVisualState = { pose: active ? 'listening' : 'idle', activity: 'stationary', version: mockVisualState.version + 1 }; visualStateListeners.forEach((listener) => listener(mockVisualState)); return mockVisualState; },
    getCursorRatio: async () => 0,
    setClickThrough: async (value) => value,
    getClickThrough: async () => false,
    getScale: async () => 1,
    setScale: async (value) => value,
    beginDrag: async () => true,
    dragTo: async () => true,
    endDrag: async () => true,
    onMood(handler) { moodListeners.add(handler); return () => { moodListeners.delete(handler); }; },
    onVisualState(handler) { visualStateListeners.add(handler); return () => { visualStateListeners.delete(handler); }; },
    onProactive(handler) { proactiveListeners.add(handler); return () => { proactiveListeners.delete(handler); }; },
    onScaleChanged() { return () => {}; },
    onMainOpened() { return () => {}; },
    onMainClosed() { return () => {}; }
  },
  conversation: {
    list: async () => [...mockConversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    create: async (title = '新消息') => {
      const stamp = new Date().toISOString();
      const greeting = greetingForTime();
      const session: Conversation = { id: crypto.randomUUID(), companionId: companion.id, companionName: companion.name, title: title.trim() || '新消息', createdAt: stamp, updatedAt: stamp, messageCount: 1, preview: greeting };
      mockConversations = [session, ...mockConversations];
      mockMessages.push({ id: crypto.randomUUID(), sessionId: session.id, role: 'assistant', content: greeting, createdAt: stamp, status: 'done', origin: 'greeting' });
      mockActiveSessionId = session.id;
      activeConversationListeners.forEach((listener) => listener(session));
      return session;
    },
    rename: async (sessionId, title) => {
      mockConversations = mockConversations.map((session) => session.id === sessionId ? { ...session, title: title.trim(), updatedAt: new Date().toISOString() } : session);
      const session = mockConversations.find((item) => item.id === sessionId); if (!session) throw new Error('会话不存在'); return session;
    },
    remove: async (sessionId) => {
      mockConversations = mockConversations.filter((session) => session.id !== sessionId); mockMessages = mockMessages.filter((message) => message.sessionId !== sessionId);
      if (!mockConversations.length) return mockApi.conversation.create('新的消息');
      if (mockActiveSessionId === sessionId) mockActiveSessionId = mockConversations[0].id;
      const active = mockConversations.find((session) => session.id === mockActiveSessionId) || mockConversations[0];
      activeConversationListeners.forEach((listener) => listener(active));
      return active;
    },
    getActive: async () => mockConversations.find((session) => session.id === mockActiveSessionId) || null,
    setActive: async (sessionId) => {
      const session = mockConversations.find((item) => item.id === sessionId);
      if (!session) throw new Error('会话不存在');
      mockActiveSessionId = session.id;
      activeConversationListeners.forEach((listener) => listener(session));
      return session;
    },
    onActiveChanged(handler) { activeConversationListeners.add(handler); return () => { activeConversationListeners.delete(handler); }; }
  },
  chat: {
    list: async (sessionId = 'default') => mockMessages.filter((message) => message.sessionId === sessionId),
    send: async ({ sessionId, content }) => {
      const requestId = crypto.randomUUID(); const user: Message = { id: crypto.randomUUID(), sessionId, role: 'user', content, createdAt: new Date().toISOString(), status: 'done', origin: 'chat' }; mockMessages.push(user);
      const reply = `我在听。${content.length > 18 ? '你愿意把这些告诉我，已经很不容易了。' : '慢慢说就好，我会陪着你。'}`;
      const message: Message = { id: crypto.randomUUID(), sessionId, role: 'assistant', content: reply, createdAt: new Date().toISOString(), status: 'done', origin: 'chat' };
      const timers = [
        setTimeout(() => { listeners.forEach((fn) => fn({ requestId, sessionId, delta: '', started: true })); }, 350),
        setTimeout(() => { listeners.forEach((fn) => fn({ requestId, sessionId, delta: reply.slice(0, 6) })); }, 700),
        setTimeout(() => { mockTimers.delete(requestId); mockMessages.push(message); listeners.forEach((fn) => fn({ requestId, sessionId, delta: reply.slice(6), done: true, message })); }, 3000)
      ];
      mockTimers.set(requestId, timers);
      return { requestId, user };
    },
    stop: async (requestId) => { mockTimers.get(requestId)?.forEach(clearTimeout); mockTimers.delete(requestId); }, retry: async () => null,
    remove: async (messageId) => {
      const removed = mockMessages.find((message) => message.id === messageId);
      if (!removed) return false;
      mockMessages = mockMessages.filter((message) => message.id !== messageId);
      const remaining = mockMessages.filter((message) => message.sessionId === removed.sessionId);
      mockConversations = mockConversations.map((session) => session.id === removed.sessionId ? {
        ...session,
        messageCount: remaining.length,
        preview: remaining.at(-1)?.content || '',
        updatedAt: remaining.at(-1)?.createdAt || new Date().toISOString()
      } : session);
      return true;
    },
    setComposerState: async () => {},
    onChunk(handler) { listeners.add(handler); return () => { listeners.delete(handler); }; }
  },
  memory: {
    list: async (companionId) => mockMemories.filter((item) => !companionId || item.companionId === companionId),
    listMap: async (companionId) => mockClusters.filter((item) => !companionId || item.companionId === companionId),
    getCluster: async (clusterId) => { const cluster = mockClusters.find((item) => item.id === clusterId); if (!cluster) return null; const sourceId = clusterId.replace('cluster-', ''); return { cluster, members: mockMemories.filter((item) => item.id === sourceId).map((item) => ({ ...item, status: 'active' as const, sourceMessageIds: [] })), events: [] }; },
    updateCluster: async (cluster) => { mockClusters = mockClusters.map((item) => item.id === cluster.id ? { ...item, ...cluster, locked: cluster.locked ?? true } : item); },
    removeCluster: async (id) => { mockClusters = mockClusters.filter((item) => item.id !== id); },
    update: async (m) => { mockMemories = mockMemories.map((x) => x.id === m.id ? { ...x, ...m } : x); },
    remove: async (id) => { mockMemories = mockMemories.filter((x) => x.id !== id); }, onChanged: () => () => {}
  },
  relationship: { overview: async () => ({ stage: 'familiar', stageLabel: '逐渐信任', trend: '平稳相处', recentEvents: [] }), onChanged: () => () => {} },
  character: { list: async () => [companion], current: async () => companion, setActive: async () => { activeCompanionListeners.forEach((listener) => listener(companion)); return companion; }, save: async (p) => { Object.assign(companion, p); return companion; }, import: async () => companion, export: async (format) => `F:\\lianyu\\data\\exports\\月遥.${format}`, onActiveChanged(handler) { activeCompanionListeners.add(handler); return () => { activeCompanionListeners.delete(handler); }; } },
  settings: { get: async () => ({ provider: { baseUrl: 'https://api.example.com/v1', model: 'companion-model', modelFast: 'fast-model', hasApiKey: true, temperature: 0.82, maxTokens: 1200 }, proactive: { enabled: true, quietStart: 23, quietEnd: 8, maxPerDay: 3, minGapHours: 4 }, dataRoot: 'F:\\lianyu\\data' }), save: async () => {} },
  data: { backup: async () => 'F:\\lianyu\\data\\exports\\YueYu-Backup.zip', restore: async () => true }
};

export const api = window.yueyu || mockApi;
export type SettingsState = { provider: ProviderConfig; proactive: ProactiveSettings; dataRoot: string };
