export type Role = 'user' | 'assistant' | 'system';
export type MessageOrigin = 'chat' | 'greeting' | 'proactive';
export type MemoryKind = 'profile' | 'preference' | 'relationship' | 'event' | 'reflection';
export type PetPose = 'idle' | 'greeting' | 'listening' | 'thinking' | 'happy' | 'cheer' | 'concerned' | 'comfort' | 'shy' | 'surprised' | 'sleepy' | 'annoyed';
export type PetActivity = 'stationary' | 'dragging';
export type PetMood = PetPose;
export interface PetVisualState { pose: PetPose; activity: PetActivity; version: number; requestId?: string; expiresAt?: number }
export interface EmotionClassification { pose: 'idle' | 'happy' | 'cheer' | 'concerned' | 'comfort' | 'shy' | 'surprised' | 'annoyed'; confidence: number; intensity: number }

export interface Message { id: string; sessionId: string; role: Role; content: string; createdAt: string; status?: 'streaming' | 'done' | 'error'; origin?: MessageOrigin; requestId?: string | null; chunkIndex?: number; contentType?: 'text' | 'sticker'; clientMessageId?: string | null }
export interface Conversation { id: string; companionId: string; companionName?: string; title: string; createdAt: string; updatedAt: string; messageCount: number; preview: string }
export interface MemoryRecord { id: string; companionId: string; kind: MemoryKind; content: string; importance: number; locked: boolean; createdAt: string; updatedAt: string }
export interface MemoryCluster { id: string; companionId: string; kind: MemoryKind; title: string; summary: string; importance: number; confidence: number; locked: boolean; memberCount: number; firstSeenAt?: string; lastSeenAt?: string; updatedAt: string }
export interface RelationshipEvent { id: string; type: string; intensity: number; occurredAt: string }
export interface MemoryClusterDetail { cluster: MemoryCluster; members: Array<MemoryRecord & { status: 'active' | 'superseded'; supersededBy?: string; sourceMessageIds: string[] }>; events: RelationshipEvent[] }
export interface RelationshipOverview { stage: 'intro' | 'familiar' | 'close' | 'intimate'; stageLabel: string; trend: string; recentEvents: RelationshipEvent[] }
export interface CompanionProfile {
  id: string; name: string; creator?: string; description: string; personality: string; scenario: string;
  firstMes: string; mesExample?: string; systemPrompt?: string; postHistoryInstructions?: string; tags: string[];
  extensions?: Record<string, unknown>;
}
export interface ProviderConfig { baseUrl: string; model: string; modelFast: string; hasApiKey: boolean; temperature: number; maxTokens: number }
export interface ProactiveSettings { enabled: boolean; quietStart: number; quietEnd: number; maxPerDay: number; minGapHours: number }
export interface YueYuAPI {
  window: { openMain(): Promise<void>; isMainVisible(): Promise<boolean>; hidePet(): Promise<void>; quit(): Promise<void> };
  pet: {
    setMood(mood: PetMood): Promise<void>;
    getVisualState(): Promise<PetVisualState>;
    setIntent(intent: 'listening', active: boolean): Promise<PetVisualState>;
    getCursorRatio(): Promise<number>;
    setClickThrough(value: boolean): Promise<boolean>;
    getClickThrough(): Promise<boolean>;
    getScale(): Promise<number>;
    setScale(value: number): Promise<number>;
    beginDrag(point: { x: number; y: number }): Promise<boolean>;
    dragTo(point: { x: number; y: number }): Promise<boolean>;
    endDrag(): Promise<boolean>;
    onMood(handler: (mood: PetMood) => void): () => void;
    onVisualState(handler: (state: PetVisualState) => void): () => void;
    onProactive(handler: (message: string) => void): () => void;
    onScaleChanged(handler: (scale: number) => void): () => void;
    onMainOpened(handler: () => void): () => void;
    onMainClosed(handler: () => void): () => void;
  };
  conversation: {
    list(): Promise<Conversation[]>;
    create(title?: string): Promise<Conversation>;
    rename(sessionId: string, title: string): Promise<Conversation>;
    remove(sessionId: string): Promise<Conversation | null>;
    getActive(): Promise<Conversation | null>;
    setActive(sessionId: string): Promise<Conversation>;
    onActiveChanged(handler: (session: Conversation | null) => void): () => void;
  };
  chat: { list(sessionId?: string): Promise<Message[]>; send(input: { sessionId: string; content: string; clientMessageId: string }): Promise<{ requestId: string; user?: Message; pending?: boolean }>; stop(requestId: string): Promise<void>; retry(messageId: string): Promise<{ requestId: string; user?: Message } | null>; remove(messageId: string): Promise<boolean>; setComposerState(input: { sessionId: string; hasDraft: boolean; revision: number; updatedAt: number }): Promise<void>; onChunk(handler: (event: { requestId: string; sessionId: string; delta: string; queued?: boolean; started?: boolean; done?: boolean; error?: string; message?: Message; messageId?: string; chunkIndex?: number }) => void): () => void };
  memory: { list(companionId?: string): Promise<MemoryRecord[]>; listMap(companionId?: string): Promise<MemoryCluster[]>; getCluster(clusterId: string): Promise<MemoryClusterDetail | null>; updateCluster(cluster: Partial<MemoryCluster> & { id: string }): Promise<void>; removeCluster(clusterId: string): Promise<void>; update(memory: Partial<MemoryRecord> & { id: string }): Promise<void>; remove(id: string): Promise<void>; onChanged(callback: (payload: { companionId: string; memoryIds: string[] }) => void): () => void };
  relationship: { overview(companionId?: string): Promise<RelationshipOverview>; onChanged(callback: (payload: { companionId: string }) => void): () => void };
  character: { list(): Promise<CompanionProfile[]>; current(): Promise<CompanionProfile>; setActive(companionId: string): Promise<CompanionProfile>; save(profile: CompanionProfile): Promise<CompanionProfile>; import(): Promise<CompanionProfile | null>; export(format: 'json' | 'png'): Promise<string | null>; onActiveChanged(handler: (profile: CompanionProfile) => void): () => void };
  settings: { get(): Promise<{ provider: ProviderConfig; proactive: ProactiveSettings; dataRoot: string }>; save(payload: Record<string, unknown>): Promise<void> };
  data: { backup(): Promise<string | null>; restore(): Promise<boolean> };
}
declare global { interface Window { yueyu?: YueYuAPI } }
