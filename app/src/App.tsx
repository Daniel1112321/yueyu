import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  ArrowClockwise, ArrowRight, Brain, ChatCircleDots, Check, DownloadSimple, Export, GearSix, Heart,
  UploadSimple, LockKey, MoonStars, PaperPlaneTilt, PencilSimple, PushPin, Sparkle, Trash, UserCircle, X,
  EyeSlash, Plus, ChatsCircle, WarningCircle, ArrowsOut, SidebarSimple, Smiley, MagnifyingGlass, CaretDown
} from '@phosphor-icons/react';
import { api, type SettingsState } from './lib/api';
import type { CompanionProfile, Conversation, MemoryCluster, MemoryClusterDetail, Message, PetPose, PetVisualState, RelationshipOverview } from './types';
import { PET_VISUAL_LEFT, resolvePetFrame, type PosePhase } from './petFrames';
import { POSE_ANIMATION, type PoseAnimationStage } from './poseAnimation';
import idleSpriteUrl from './assets/pixel-companion-idle-v7.png';
import greetingSpriteUrl from './assets/pixel-companion-greeting-v7.png';
import listeningSpriteUrl from './assets/pixel-companion-listening-v7.png';
import thinkingSpriteUrl from './assets/pixel-companion-thinking-v7.png';
import happySpriteUrl from './assets/pixel-companion-happy-v7.png';
import cheerSpriteUrl from './assets/pixel-companion-cheer-v7.png';
import concernedSpriteUrl from './assets/pixel-companion-concerned-v7.png';
import comfortSpriteUrl from './assets/pixel-companion-comfort-v7.png';
import shySpriteUrl from './assets/pixel-companion-shy-v7.png';
import surprisedSpriteUrl from './assets/pixel-companion-surprised-v7.png';
import sleepySpriteUrl from './assets/pixel-companion-sleepy-v7.png';
import annoyedSpriteUrl from './assets/pixel-companion-annoyed-v7.png';

const INITIAL_VISUAL_STATE: PetVisualState = { pose: 'idle', activity: 'stationary', version: 0 };
const POSE_SPRITES: Record<PetPose, string> = {
  idle: idleSpriteUrl, greeting: greetingSpriteUrl, listening: listeningSpriteUrl, thinking: thinkingSpriteUrl,
  happy: happySpriteUrl, cheer: cheerSpriteUrl, concerned: concernedSpriteUrl, comfort: comfortSpriteUrl,
  shy: shySpriteUrl, surprised: surprisedSpriteUrl, sleepy: sleepySpriteUrl, annoyed: annoyedSpriteUrl,
};
type SpriteTheme = 'yueyao' | 'linche' | 'xiazhi' | 'suwanqing' | 'guxingmian';
const roleSpriteModules = import.meta.glob('./assets/roles/*/pixel-companion-*-v7.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const spriteThemeFor = (profile?: CompanionProfile | null): SpriteTheme => {
  const value = profile?.extensions?.spriteTheme;
  return ['linche', 'xiazhi', 'suwanqing', 'guxingmian'].includes(String(value)) ? value as SpriteTheme : 'yueyao';
};
const spriteFor = (theme: SpriteTheme, pose: PetPose) => theme === 'yueyao'
  ? POSE_SPRITES[pose]
  : roleSpriteModules[`./assets/roles/${theme}/pixel-companion-${pose}-v7.png`] || POSE_SPRITES[pose];
const isStickerText = (value: string) => /^(?:\s|\p{Extended_Pictographic}|\p{Emoji_Presentation}|\uFE0F|\u200D)+$/u.test(value);
const messageRenderKey = (message: Message) => message.clientMessageId
  || (message.role === 'assistant' && message.requestId ? `${message.requestId}:${message.chunkIndex || 0}` : message.id);
const EMOJI_CATEGORIES = [
  { id: 'common', label: '常用', icon: '😊', emojis: ['😊', '😂', '🤣', '🥹', '🥰', '😳', '🤭', '😭', '🤔', '👀', '👍', '✨'] },
  { id: 'love', label: '爱意', icon: '❤️', emojis: ['❤️', '🩷', '🧡', '💛', '💚', '🩵', '💙', '💜', '💕', '💖', '💗', '🫶'] },
  { id: 'mood', label: '情绪', icon: '🥺', emojis: ['😆', '😅', '😌', '🥺', '😔', '😢', '😤', '😡', '😮‍💨', '😶', '🙄', '🫠'] },
  { id: 'reaction', label: '回应', icon: '🫡', emojis: ['👏', '🙌', '👌', '🤝', '🙏', '💪', '🫡', '🤷', '🤦', '🫂', '💡', '💯'] },
  { id: 'daily', label: '日常', icon: '☕', emojis: ['☀️', '🌙', '⭐', '🌧️', '☕', '🍵', '🍜', '🍉', '🎂', '🎧', '💤', '🛠️'] },
  { id: 'fun', label: '热闹', icon: '🎉', emojis: ['🎉', '🥳', '🎊', '🎈', '🔥', '🌈', '🌸', '🍀', '🎁', '🏆', '🚀', '💀'] },
] as const;
const kindNames: Record<string, string> = { profile: '关于你', preference: '偏好', relationship: '我们的关系', event: '共同经历', reflection: '角色理解' };
const relationshipEventNames: Record<string, string> = { trust_given: '给予信任', vulnerability_shared: '分享脆弱', attention_received: '感受到重视', felt_ignored: '感到被忽略', promise_made: '作出承诺', promise_kept: '兑现承诺', promise_broken: '承诺落空', conflict: '发生冲突', repair: '关系修复', boundary_respected: '边界被尊重', boundary_violated: '边界被侵犯', affection_expressed: '表达喜欢', intimacy_advanced: '关系更进一步' };
const nav = [
  { id: 'chat', label: '消息', icon: ChatCircleDots }, { id: 'memory', label: '记忆', icon: Brain },
  { id: 'character', label: '角色', icon: UserCircle }, { id: 'settings', label: '设置', icon: GearSix }
] as const;

function EmojiPickerButton({ onPick, disabled = false }: { onPick: (emoji: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [categoryId, setCategoryId] = useState<(typeof EMOJI_CATEGORIES)[number]['id']>('common');
  const category = EMOJI_CATEGORIES.find((item) => item.id === categoryId) || EMOJI_CATEGORIES[0];
  const emojiCount = EMOJI_CATEGORIES.reduce((total, item) => total + item.emojis.length, 0);
  return <div className="emoji-control" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button type="button" disabled={disabled} onClick={() => setOpen((value) => !value)} title="选择表情" aria-label="选择表情" aria-expanded={open}><Smiley /></button>
    {open && <div className="emoji-menu" role="menu" aria-label="表情面板" data-emoji-count={emojiCount}>
      <div className="emoji-categories" role="tablist" aria-label="表情分类">
        {EMOJI_CATEGORIES.map((item) => <button type="button" role="tab" key={item.id} aria-selected={item.id === categoryId} title={item.label} aria-label={item.label} onClick={() => setCategoryId(item.id)}>{item.icon}</button>)}
      </div>
      <div className="emoji-grid" aria-label={category.label}>
        {category.emojis.map((emoji) => <button type="button" role="menuitem" key={emoji} onClick={() => onPick(emoji)} aria-label={`输入 ${emoji}`}>{emoji}</button>)}
      </div>
    </div>}
  </div>;
}

function SpritePet({ visualState, spriteTheme = 'yueyao', onClick }: { visualState: PetVisualState; spriteTheme?: SpriteTheme; onClick?: () => void }) {
  const [posePhase, setPosePhase] = useState<PosePhase>(0);
  // Idle opens on frame 0. Starting on frame 2 briefly exposed atlas-edge pixels
  // before the gaze layout effect corrected it on the first interaction.
  const [gazePhase, setGazePhase] = useState<PosePhase>(0);
  const dragOrigin = useRef<{ x: number; y: number } | null>(null);
  const latestPointer = useRef<{ x: number; y: number } | null>(null);
  const dragPhase = useRef<'idle' | 'starting' | 'dragging'>('idle');
  const dragEnded = useRef(false);
  const dragGeneration = useRef(0);
  const moved = useRef(false);
  useEffect(() => {
    const profile = POSE_ANIMATION[visualState.pose];
    const initialStage = profile.entry || profile.sustain;
    setPosePhase(initialStage.frames[0]);
    if (visualState.activity !== 'stationary') return;
    if (visualState.pose === 'listening') return;
    let disposed = false;
    let timer = 0;
    const play = (animationStage: PoseAnimationStage, index: number, loop: boolean) => {
      const delay = animationStage.delays[index] + (visualState.pose === 'idle' ? Math.random() * 180 : 0);
      timer = window.setTimeout(() => {
        if (disposed) return;
        const nextIndex = index + 1;
        if (nextIndex < animationStage.frames.length) {
          setPosePhase(animationStage.frames[nextIndex]);
          play(animationStage, nextIndex, loop);
          return;
        }
        if (profile.entry === animationStage && !profile.oneShot) {
          if (profile.sustain.frames.length > 1) {
            play(profile.sustain, 0, true);
          }
          return;
        }
        if (loop && animationStage.frames.length > 1) {
          setPosePhase(animationStage.frames[0]);
          play(animationStage, 0, true);
        }
      }, delay);
    };
    play(initialStage, 0, !profile.oneShot && !profile.entry);
    return () => { disposed = true; window.clearTimeout(timer); };
  }, [visualState.pose, visualState.activity, visualState.version]);
  useLayoutEffect(() => {
    if (visualState.activity !== 'stationary' || !['idle', 'listening'].includes(visualState.pose)) return;
    let disposed = false;
    let pollTimer = 0;
    let blinkTimer = 0;
    let reopenTimer = 0;
    const followsPointer = visualState.pose === 'listening';
    const openPhase: PosePhase = followsPointer ? 2 : 0;
    const blinkPhase: PosePhase = followsPointer ? 5 : 2;
    let gaze: PosePhase = openPhase;
    let candidate: PosePhase = openPhase;
    let candidateSince = performance.now();
    const pollPointer = async () => {
      if (disposed) return;
      try {
        if (!followsPointer) { pollTimer = window.setTimeout(pollPointer, 250); return; }
        const ratio = await api.pet.getCursorRatio();
        const next: PosePhase = ratio < (gaze === 0 ? 0.02 : -0.16) ? 0 : ratio > (gaze === 3 ? -0.02 : 0.16) ? 3 : 2;
        if (next !== candidate) { candidate = next; candidateSince = performance.now(); }
        if (next !== gaze && performance.now() - candidateSince >= 150) { gaze = next; setGazePhase(gaze); }
      } catch { /* Browser preview has no global cursor source. */ }
      pollTimer = window.setTimeout(pollPointer, 90);
    };
    const scheduleBlink = () => {
      blinkTimer = window.setTimeout(() => {
        if (disposed) return;
        setGazePhase(blinkPhase);
        reopenTimer = window.setTimeout(() => {
          if (disposed) return;
          setGazePhase(gaze);
          scheduleBlink();
        }, 210 + Math.random() * 70);
      }, 4500 + Math.random() * 3500);
    };
    setGazePhase(gaze);
    void pollPointer();
    scheduleBlink();
    return () => {
      disposed = true;
      window.clearTimeout(pollTimer);
      window.clearTimeout(blinkTimer);
      window.clearTimeout(reopenTimer);
    };
  }, [visualState.pose, visualState.activity, visualState.version]);
  const finishDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    dragGeneration.current += 1;
    dragOrigin.current = null;
    latestPointer.current = null;
    dragEnded.current = true;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (dragPhase.current === 'dragging') void api.pet.endDrag();
    if (dragPhase.current !== 'starting') dragPhase.current = 'idle';
  };
  const movePet = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const origin = dragOrigin.current;
    if (!origin) return;
    const point = { x: event.screenX, y: event.screenY };
    latestPointer.current = point;
    if (dragPhase.current === 'dragging') { void api.pet.dragTo(point); return; }
    if (dragPhase.current === 'starting' || Math.hypot(point.x - origin.x, point.y - origin.y) <= 4) return;
    moved.current = true;
    dragPhase.current = 'starting';
    const generation = dragGeneration.current;
    void api.pet.beginDrag(origin).then((started) => {
      if (generation !== dragGeneration.current) { if (started) void api.pet.endDrag(); return; }
      if (!started) { dragPhase.current = 'idle'; return; }
      if (dragEnded.current) { dragPhase.current = 'idle'; void api.pet.endDrag(); return; }
      dragPhase.current = 'dragging';
      if (latestPointer.current) void api.pet.dragTo(latestPointer.current);
    });
  };
  const visualFrame = resolvePetFrame(visualState, posePhase);
  const eyeSheet: PetPose = visualState.pose === 'listening' ? 'listening' : 'idle';
  const gazeFrame = resolvePetFrame({ ...visualState, pose: eyeSheet }, gazePhase);
  const gazeEnabled = visualState.activity === 'stationary' && ['idle', 'listening'].includes(visualState.pose);
  const renderedFrame = gazeEnabled ? gazeFrame : visualFrame;
  const frameStyle = {
    backgroundPosition: renderedFrame.backgroundPosition,
    backgroundSize: renderedFrame.backgroundSize,
    backgroundImage: `url(${spriteFor(spriteTheme, renderedFrame.sheet)})`,
    '--frame-x': `${renderedFrame.shiftX}px`,
    '--frame-y': `${renderedFrame.shiftY}px`,
    '--frame-flip': renderedFrame.flip,
  } as CSSProperties;
  return <button className={`sprite-pet pose-${visualState.pose} activity-${visualState.activity} ${gazeEnabled ? 'gaze-enabled' : ''}`} style={frameStyle} data-frame={renderedFrame.name} data-gait="still" data-pose={visualState.pose} data-activity={visualState.activity}
    onPointerDown={(event) => { if (event.button !== 0) return; dragGeneration.current += 1; event.currentTarget.setPointerCapture(event.pointerId); dragOrigin.current = { x: event.screenX, y: event.screenY }; latestPointer.current = dragOrigin.current; dragPhase.current = 'idle'; dragEnded.current = false; moved.current = false; }}
    onPointerMove={movePet} onPointerUp={finishDrag} onPointerCancel={finishDrag}
    onClick={() => { if (moved.current) { moved.current = false; return; } onClick?.(); }} aria-label="月遥桌宠" />;
}

function PetApp() {
  const [open, setOpen] = useState(false); const [menu, setMenu] = useState(false); const [visualState, setVisualState] = useState<PetVisualState>(INITIAL_VISUAL_STATE);
  const [scale, setScale] = useState(1);
  const [spriteTheme, setSpriteTheme] = useState<SpriteTheme>('yueyao');
  const [visualReady, setVisualReady] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState('');
  const [text, setText] = useState(''); const [message, setMessage] = useState(''); const [queued, setQueued] = useState(false); const [sending, setSending] = useState(false); const [composerFocused, setComposerFocused] = useState(false);
  const activeRequest = useRef<string | null>(null);
  const activeDispose = useRef<(() => void) | null>(null);
  const mainVisible = useRef(false);
  const sendLocked = useRef(false); const composerRevision = useRef(0);
  const showLatestAssistant = async (session: Conversation | null) => {
    if (!session) { setActiveSessionId(''); setMessage(''); setOpen(false); return; }
    setActiveSessionId(session.id);
    const messages = await api.chat.list(session.id);
    const latest = [...messages].reverse().find((item) => item.role === 'assistant' && item.content.trim());
    setMessage(latest?.content || '');
    setOpen(!mainVisible.current && Boolean(latest));
  };
  const send = async () => {
    if (sendLocked.current || !text.trim() || !activeSessionId) return;
    sendLocked.current = true;
    setQueued(true); setMessage('我在听 你可以接着说…'); const content = text.trim(); const clientMessageId = crypto.randomUUID(); setText((current) => current.trim() === content ? '' : current);
    try {
      const { requestId } = await api.chat.send({ sessionId: activeSessionId, content, clientMessageId }); activeRequest.current = requestId;
      const dispose = api.chat.onChunk((event) => {
        if (event.requestId !== requestId) return;
        if (event.queued) { setQueued(true); setSending(false); setMessage('我在听，你可以接着说。'); }
        if (event.started) { setQueued(false); setSending(true); setMessage('让我想一想…'); }
        if (event.message?.content) setMessage(event.message.content);
        else if (event.delta) setMessage(event.delta);
        if (event.done) {
          setMessage(event.message?.content || event.error || '');
          setQueued(false); setSending(false); activeRequest.current = null; dispose();
          activeDispose.current = null;
        }
      });
      activeDispose.current = dispose;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '暂时没有发送成功，再试一次好吗？');
      setQueued(false); setSending(false);
    } finally { sendLocked.current = false; }
  };
  useEffect(() => {
    const disposeVisual = api.pet.onVisualState(setVisualState);
    const disposeActive = api.conversation.onActiveChanged((session) => {
      void showLatestAssistant(session);
      void api.character.current().then((profile) => setSpriteTheme(spriteThemeFor(profile)));
    });
    const disposeProactive = api.pet.onProactive((nextMessage) => { setMessage(nextMessage); if (!mainVisible.current) setOpen(true); });
    const disposeScale = api.pet.onScaleChanged(setScale);
    const disposeMainOpened = api.pet.onMainOpened(() => { mainVisible.current = true; setOpen(false); setMenu(false); });
    const disposeMainClosed = api.pet.onMainClosed(() => { mainVisible.current = false; });
    void api.pet.getVisualState().then(setVisualState);
    void api.pet.getScale().then(setScale);
    void api.window.isMainVisible().then((visible) => { mainVisible.current = visible; if (visible) setOpen(false); });
    void api.character.current().then((profile) => setSpriteTheme(spriteThemeFor(profile)));
    void (async () => { let active = await api.conversation.getActive(); if (!active) active = await api.conversation.create(); await showLatestAssistant(active); })();
    return () => { disposeVisual(); disposeActive(); disposeProactive(); disposeScale(); disposeMainOpened(); disposeMainClosed(); activeDispose.current?.(); };
  }, []);
  useEffect(() => {
    let disposed = false;
    let revealTimer = 0;
    const earliestReveal = performance.now() + 160;
    setVisualReady(false);
    const image = new Image();
    image.src = spriteFor(spriteTheme, 'idle');
    const reveal = () => {
      const afterMinimumDelay = () => requestAnimationFrame(() => requestAnimationFrame(() => { if (!disposed) setVisualReady(true); }));
      revealTimer = window.setTimeout(afterMinimumDelay, Math.max(0, earliestReveal - performance.now()));
    };
    if (image.complete) void image.decode().catch(() => {}).then(reveal);
    else { image.onload = reveal; image.onerror = reveal; }
    return () => { disposed = true; window.clearTimeout(revealTimer); image.onload = null; image.onerror = null; };
  }, [spriteTheme]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void api.pet.setIntent('listening', composerFocused && !sending); }, 150);
    return () => window.clearTimeout(timer);
  }, [composerFocused, text, sending]);
  useEffect(() => {
    if (!activeSessionId) return;
    const revision = ++composerRevision.current; const timer = window.setTimeout(() => { void api.chat.setComposerState({ sessionId: activeSessionId, hasDraft: Boolean(text.trim()), revision, updatedAt: Date.now() }); }, 60);
    return () => window.clearTimeout(timer);
  }, [activeSessionId, text]);
  useEffect(() => {
    if (!activeSessionId) return;
    return () => { void api.chat.setComposerState({ sessionId: activeSessionId, hasDraft: false, revision: ++composerRevision.current, updatedAt: Date.now() }); };
  }, [activeSessionId]);
  const visualKey = visualState.pose;
  return <main className="pet-shell" style={{ '--pet-menu-right': `${Math.round(3 + 183 * scale)}px` } as CSSProperties} onContextMenu={(e) => { e.preventDefault(); setMenu(true); }}>
    <div className={`pet-companion ${visualReady ? 'pet-ready' : ''}`} style={{ '--pet-scale': scale, '--pet-visual-left': `${PET_VISUAL_LEFT[visualKey]}px` } as CSSProperties}>
    {open && <section className="pet-bubble">
      <button className="bubble-close" onClick={() => setOpen(false)} aria-label="收起"><X size={16} /></button>
      <p className={`${queued || sending ? 'is-thinking' : ''} ${isStickerText(message) ? 'is-sticker' : ''}`}>{message}{(queued || sending) && <i className="pet-thinking-dots"><span /><span /><span /></i>}</p>
      <div className="pet-composer"><EmojiPickerButton disabled={!activeSessionId} onPick={(emoji) => setText((current) => `${current}${emoji}`)} /><input value={text} onFocus={() => setComposerFocused(true)} onBlur={() => setComposerFocused(false)} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="和她说点什么…" disabled={!activeSessionId} /><button onClick={send} aria-label="发送"><ArrowRight /></button></div>
      <button className="open-main" onClick={() => { setOpen(false); void api.window.openMain(); }}>打开消息 <Export size={15} /></button>
    </section>}
    <div className="pet-stage"><SpritePet visualState={visualState} spriteTheme={spriteTheme} onClick={() => { setMenu(false); if (!mainVisible.current) setOpen((v) => !v); }} /><span className="online-dot" /></div>
    </div>
    <AnimatePresence>{menu && <motion.div className="pet-menu" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} onMouseLeave={() => setMenu(false)}>
      <button onClick={() => { setOpen(false); setMenu(false); void api.window.openMain(); }}><ChatCircleDots />消息</button><button onClick={() => { if (!mainVisible.current) setOpen(true); setMenu(false); }}><Sparkle />和我说话</button>
      <div className="pet-size-picker"><span><ArrowsOut />桌宠大小</span><div>{[{ label: '大', value: 1 }, { label: '中', value: .8 }, { label: '小', value: .5 }].map((preset) => <button key={preset.label} className={Math.abs(scale - preset.value) < .03 ? 'active' : ''} onClick={async () => { setScale(await api.pet.setScale(preset.value)); setMenu(false); }}>{preset.label}<small>{Math.round(preset.value * 100)}%</small></button>)}</div></div>
      <button onClick={() => api.window.hidePet()}><EyeSlash />暂时隐藏</button><button onClick={() => api.window.quit()}><X />退出月语</button>
    </motion.div>}</AnimatePresence>
  </main>;
}

type DeleteTarget = { kind: 'conversation'; id: string; title: string } | { kind: 'message'; id: string; summary: string };
type ChatRequestPhase = 'queued' | 'replying';
type ChatRequests = Record<string, Record<string, ChatRequestPhase>>;

const updateChatRequest = (current: ChatRequests, sessionId: string, requestId: string, phase: ChatRequestPhase): ChatRequests => ({
  ...current,
  [sessionId]: { ...(current[sessionId] || {}), [requestId]: phase },
});

const removeChatRequest = (current: ChatRequests, sessionId: string, requestId: string): ChatRequests => {
  const sessionRequests = { ...(current[sessionId] || {}) };
  delete sessionRequests[requestId];
  if (Object.keys(sessionRequests).length) return { ...current, [sessionId]: sessionRequests };
  const next = { ...current };
  delete next[sessionId];
  return next;
};

function ConfirmDelete({ target, busy, onCancel, onConfirm }: { target: DeleteTarget; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const conversation = target.kind === 'conversation';
  useEffect(() => { const close = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onCancel(); }; window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close); }, [busy, onCancel]);
  return <motion.div className="dialog-backdrop" role="presentation" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: .14 }} onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}>
    <motion.section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="delete-title" initial={{ opacity: 0, scale: .97, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 460, damping: 34 }}>
      <WarningCircle weight="fill" />
      <div><h2 id="delete-title">{conversation ? '删除这组消息？' : '删除这条消息？'}</h2><p>{conversation ? `“${target.title}”中的聊天记录将被永久删除。由这些消息自动形成、且未锁定的记忆也会一并清理。` : `“${target.summary}”将从聊天记录中移除，相关的自动记忆来源会同步更新。`}</p></div>
      <footer><button onClick={onCancel} disabled={busy}>取消</button><button autoFocus className="danger" onClick={onConfirm} disabled={busy}>{busy ? '正在删除…' : '确认删除'}</button></footer>
    </motion.section>
  </motion.div>;
}

function ChatView({ companion }: { companion: CompanionProfile }) {
  const [conversations, setConversations] = useState<Conversation[]>([]); const [activeSessionId, setActiveSessionId] = useState('');
  const [messages, setMessages] = useState<Message[]>([]); const [draft, setDraft] = useState(''); const [requests, setRequests] = useState<ChatRequests>({});
  const [visualState, setVisualState] = useState<PetVisualState>(INITIAL_VISUAL_STATE); const [composerFocused, setComposerFocused] = useState(false);
  const [conversationCollapsed, setConversationCollapsed] = useState(true);
  const [editing, setEditing] = useState<string | null>(null); const [renameDraft, setRenameDraft] = useState(''); const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null); const [deleting, setDeleting] = useState(false);
  const end = useRef<HTMLDivElement>(null); const activeSession = useRef(''); const loadSequence = useRef(0); const instantScroll = useRef(true); const sendLocked = useRef(false); const retryingMessages = useRef(new Set<string>()); const composerRevision = useRef(0);
  const refreshConversations = async () => { const items = await api.conversation.list(); setConversations(items); return items; };
  useEffect(() => {
    const disposeActive = api.conversation.onActiveChanged((session) => { if (!session || session.companionId !== companion.id) return; const sequence = ++loadSequence.current; void api.conversation.list().then((items) => { if (sequence !== loadSequence.current) return; setConversations(items); setActiveSessionId(session.id); }); });
    const disposeVisual = api.pet.onVisualState(setVisualState);
    void (async () => { let items = await refreshConversations(); let active = await api.conversation.getActive(); if (!active) { active = await api.conversation.create(); items = await refreshConversations(); } setConversations(items); setActiveSessionId(active.id); })();
    void api.pet.getVisualState().then(setVisualState);
    return () => { disposeActive(); disposeVisual(); void api.pet.setIntent('listening', false); };
  }, [companion.id]);
  useEffect(() => { activeSession.current = activeSessionId; if (!activeSessionId) return; instantScroll.current = true; const sequence = ++loadSequence.current; api.chat.list(activeSessionId).then((items) => { if (sequence === loadSequence.current) setMessages(items); }); }, [activeSessionId]);
  useEffect(() => { const dispose = api.chat.onChunk((event) => {
    if (event.queued) setRequests((current) => updateChatRequest(current, event.sessionId, event.requestId, 'queued'));
    if (event.started) setRequests((current) => updateChatRequest(current, event.sessionId, event.requestId, 'replying'));
    if (event.done) { setRequests((current) => removeChatRequest(current, event.sessionId, event.requestId)); void refreshConversations(); }
    if (event.sessionId !== activeSession.current) return;
    setMessages((current) => {
      if (event.message) {
        const message = { ...event.message, status: event.error ? 'error' as const : event.message.status };
        const index = current.findIndex((item) => item.id === message.id);
        if (index >= 0) return current.map((item) => item.id === message.id ? message : item);
        const temporaryId = `stream-${event.requestId}`;
        if (current.some((item) => item.id === temporaryId)) return current.map((item) => item.id === temporaryId ? message : item);
        return [...current, message];
      }
      if (!event.delta) return current;
      const temporaryId = `stream-${event.requestId}`;
      const existing = current.find((message) => message.id === temporaryId);
      if (!existing) return [...current, { id: temporaryId, sessionId: event.sessionId, role: 'assistant', content: event.delta, requestId: event.requestId, chunkIndex: 0, createdAt: new Date().toISOString(), status: 'streaming' }];
      return current.map((message) => message.id === temporaryId ? { ...message, content: message.content + event.delta } : message);
    });
  }); return dispose; }, []);
  useLayoutEffect(() => { end.current?.scrollIntoView({ behavior: instantScroll.current ? 'auto' : 'smooth', block: 'end' }); instantScroll.current = false; }, [messages]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void api.pet.setIntent('listening', composerFocused && !Object.keys(requests[activeSessionId] || {}).length); }, 150);
    return () => window.clearTimeout(timer);
  }, [composerFocused, draft, requests, activeSessionId]);
  useEffect(() => {
    if (!activeSessionId) return;
    const revision = ++composerRevision.current; const timer = window.setTimeout(() => { void api.chat.setComposerState({ sessionId: activeSessionId, hasDraft: Boolean(draft.trim()), revision, updatedAt: Date.now() }); }, 60);
    return () => window.clearTimeout(timer);
  }, [activeSessionId, draft]);
  useEffect(() => {
    if (!activeSessionId) return;
    return () => { void api.chat.setComposerState({ sessionId: activeSessionId, hasDraft: false, revision: ++composerRevision.current, updatedAt: Date.now() }); };
  }, [activeSessionId]);
  const activeRequestPhases = Object.values(requests[activeSessionId] || {});
  const hasPendingRequest = activeRequestPhases.length > 0;
  const isReplying = activeRequestPhases.includes('replying');
  const currentConversation = conversations.find((conversation) => conversation.id === activeSessionId);
  const selectConversation = async (conversationId: string) => { const selected = await api.conversation.setActive(conversationId); if (selected.companionId === companion.id) setActiveSessionId(selected.id); };
  const createConversation = async () => { const created = await api.conversation.create(); setConversations((current) => [created, ...current.filter((item) => item.id !== created.id)]); setActiveSessionId(created.id); setDraft(''); };
  const saveRename = async (conversationId: string) => { const title = renameDraft.trim(); if (!title) return; const updated = await api.conversation.rename(conversationId, title); setConversations((current) => current.map((conversation) => conversation.id === conversationId ? { ...conversation, ...updated } : conversation)); setEditing(null); };
  const send = async () => {
    const content = draft.trim(); if (sendLocked.current || !content || !activeSessionId) return;
    sendLocked.current = true;
    const targetSessionId = activeSessionId; const clientMessageId = crypto.randomUUID(); const optimisticId = `local-${clientMessageId}`; setDraft((current) => current.trim() === content ? '' : current); setMessages((current) => [...current, { id: optimisticId, sessionId: targetSessionId, role: 'user', content, contentType: isStickerText(content) ? 'sticker' : 'text', clientMessageId, createdAt: new Date().toISOString(), status: 'done' }]);
    try { const result = await api.chat.send({ sessionId: targetSessionId, content, clientMessageId }); setRequests((current) => updateChatRequest(current, targetSessionId, result.requestId, 'queued')); if (result.user && activeSession.current === targetSessionId) setMessages((current) => current.map((message) => message.id === optimisticId ? result.user! : message)); void refreshConversations(); }
    catch (error) { if (activeSession.current === targetSessionId) setMessages((current) => [...current.filter((message) => message.id !== optimisticId), { id: crypto.randomUUID(), sessionId: targetSessionId, role: 'assistant', content: error instanceof Error ? error.message : '发送失败，请检查设置后重试。', createdAt: new Date().toISOString(), status: 'error' }]); }
    finally { sendLocked.current = false; }
  };
  const retry = async (messageId: string) => {
    if (retryingMessages.current.has(messageId)) return;
    retryingMessages.current.add(messageId);
    try { const result = await api.chat.retry(messageId); if (result) setRequests((current) => updateChatRequest(current, activeSessionId, result.requestId, 'replying')); }
    finally { retryingMessages.current.delete(messageId); }
  };
  const confirmDelete = async () => {
    if (!deleteTarget) return; setDeleting(true);
    try {
      if (deleteTarget.kind === 'message') { await api.chat.remove(deleteTarget.id); setMessages((current) => current.filter((message) => message.id !== deleteTarget.id)); await refreshConversations(); }
      else { const pending = Object.keys(requests[deleteTarget.id] || {}); for (const requestId of pending) await api.chat.stop(requestId); const next = await api.conversation.remove(deleteTarget.id); const items = await refreshConversations(); if (activeSessionId === deleteTarget.id) setActiveSessionId(next?.id || items[0]?.id || ''); }
      setDeleteTarget(null);
    } finally { setDeleting(false); }
  };
  const poseLabels: Record<PetPose, string> = { idle: '平静', greeting: '问候', listening: '倾听', thinking: '思考', happy: '开心', cheer: '欢呼', concerned: '担忧', comfort: '安慰', shy: '害羞', surprised: '惊讶', sleepy: '困倦', annoyed: '有点不悦' };
  const presenceLabel = visualState.activity === 'dragging' ? '被你抱起' : poseLabels[visualState.pose];
  return <section className="view chat-view">
    <header className="view-header"><div><span className="eyebrow">正在陪伴你</span><h1>{companion.name}</h1><p>{currentConversation?.title || '正在打开消息…'}</p></div><div className="presence"><span />在线 · {presenceLabel}</div></header>
    <div className={`chat-workspace ${conversationCollapsed ? 'conversation-collapsed' : ''}`}>
      <aside className="conversation-panel" aria-label="消息列表"><div className="conversation-heading"><div><ChatsCircle /><strong>消息</strong></div><div><button onClick={() => setConversationCollapsed(true)} title="折叠消息" aria-label="折叠消息"><SidebarSimple /></button><button onClick={createConversation} title="新建消息" aria-label="新建消息"><Plus /></button></div></div>
        <div className="conversation-list">{conversations.map((conversation) => <article className={`conversation-item ${conversation.id === activeSessionId ? 'active' : ''}`} key={conversation.id}>
          {editing === conversation.id ? <form onSubmit={(event) => { event.preventDefault(); void saveRename(conversation.id); }}><input autoFocus value={renameDraft} maxLength={60} onChange={(event) => setRenameDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') setEditing(null); }} aria-label="消息名称" /><button type="submit" disabled={!renameDraft.trim()} aria-label="保存名称"><Check /></button><button type="button" onClick={() => setEditing(null)} aria-label="取消重命名"><X /></button></form> : <>
            <button className="conversation-select" onClick={() => void selectConversation(conversation.id)}><strong>{conversation.title}</strong><span>{conversation.preview || '还没有聊天内容'}</span><small>{conversation.companionName || '角色'} · {conversation.messageCount} 条消息</small></button>
            <div className="conversation-actions"><button onClick={() => { setEditing(conversation.id); setRenameDraft(conversation.title); }} title="重命名" aria-label={`重命名 ${conversation.title}`}><PencilSimple /></button><button onClick={() => setDeleteTarget({ kind: 'conversation', id: conversation.id, title: conversation.title })} title="删除消息" aria-label={`删除 ${conversation.title}`}><Trash /></button></div>
          </>}
        </article>)}</div>
      </aside>
      <div className="chat-thread">
        {conversationCollapsed && <button className="conversation-restore" onClick={() => setConversationCollapsed(false)} aria-label="展开消息"><SidebarSimple /><span>消息</span></button>}
        <div className="message-list">{messages.length === 0 && <div className="empty chat-empty"><ChatCircleDots size={36} /><h3>从这一刻开始聊吧</h3><p>聊天内容会独立保存在当前消息中。</p></div>}{messages.map((message) => <motion.article className={`message ${message.role} ${(message.contentType === 'sticker' || isStickerText(message.content)) ? 'sticker' : ''}`} key={messageRenderKey(message)} initial={instantScroll.current ? false : { opacity: 0, y: 7, scale: .992 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: .2, ease: [0.22, 1, 0.36, 1] }}>
          {message.role === 'assistant' && <div className="mini-avatar"><MoonStars weight="fill" /></div>}
          <div><p>{message.content}{message.status === 'streaming' && <i className="typing-caret" />}</p><div className="message-meta"><time>{new Date(message.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time><button disabled={message.status === 'streaming' || message.id.startsWith('local-') || message.id.startsWith('stream-')} onClick={() => setDeleteTarget({ kind: 'message', id: message.id, summary: message.content.slice(0, 36) })} title="删除消息" aria-label="删除这条消息"><Trash /></button></div>{message.status === 'error' && <button className="inline-action" onClick={() => retry(message.id)}><ArrowClockwise />重试</button>}</div>
        </motion.article>)}<AnimatePresence initial={false}>{hasPendingRequest && <motion.div className={`reply-status ${isReplying ? 'is-replying' : 'is-waiting'}`} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -3 }}><i className="pet-thinking-dots"><span /><span /><span /></i><span>{isReplying ? `${companion.name}正在回复` : draft.trim() ? `${companion.name}在等你把话说完` : `${companion.name}正在想`}</span></motion.div>}</AnimatePresence><div ref={end} /></div>
        <div className="main-composer"><textarea value={draft} disabled={!activeSessionId} onFocus={() => setComposerFocused(true)} onBlur={() => setComposerFocused(false)} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); } }} placeholder="把此刻告诉她…" /><EmojiPickerButton disabled={!activeSessionId} onPick={(emoji) => setDraft((current) => `${current}${emoji}`)} /><button onClick={() => void send()} aria-label="发送消息" disabled={!draft.trim() || !activeSessionId}><PaperPlaneTilt weight="fill" /></button><small>{hasPendingRequest ? '可以继续发消息，她会按新的上下文接着回复' : 'Enter 发送 · Shift + Enter 换行'}</small></div>
      </div>
    </div>
    {deleteTarget && <ConfirmDelete target={deleteTarget} busy={deleting} onCancel={() => setDeleteTarget(null)} onConfirm={() => void confirmDelete()} />}
  </section>;
}

function RolePanel({ companions, activeId, onSelect }: { companions: CompanionProfile[]; activeId: string; onSelect: (companionId: string) => void }) {
  return <aside className="role-panel" aria-label="角色列表"><div className="role-panel-heading"><UserCircle /><strong>角色</strong></div><div className="role-list">
    {companions.map((profile) => <button key={profile.id} className={profile.id === activeId ? 'active' : ''} onClick={() => onSelect(profile.id)}>
      <span className={`role-initial theme-${spriteThemeFor(profile)}`}>{profile.name.trim().slice(0, 1)}</span><span><strong>{profile.name}</strong><small>{profile.tags.slice(0, 2).join(' · ') || '陪伴角色'}</small></span>
    </button>)}
  </div></aside>;
}

function MemoryView({ companion, companions, onSelect }: { companion: CompanionProfile; companions: CompanionProfile[]; onSelect: (companionId: string) => void }) {
  const [items, setItems] = useState<MemoryCluster[]>([]); const [overview, setOverview] = useState<RelationshipOverview | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null); const [detail, setDetail] = useState<MemoryClusterDetail | null>(null);
  const [editing, setEditing] = useState<string | null>(null); const [query, setQuery] = useState(''); const [filter, setFilter] = useState('all');
  const reload = () => Promise.all([api.memory.listMap(companion.id), api.relationship.overview(companion.id)]).then(([clusters, relation]) => { setItems(clusters); setOverview(relation); });
  useEffect(() => {
    setEditing(null); setExpanded(null); setDetail(null); void reload();
    const offMemory = api.memory.onChanged((payload) => { if (payload.companionId === companion.id) void reload(); });
    const offRelationship = api.relationship.onChanged((payload) => { if (payload.companionId === companion.id) void reload(); });
    return () => { offMemory(); offRelationship(); };
  }, [companion.id]);
  const visible = items.filter((item) => (filter === 'all' || item.kind === filter) && (!query.trim() || `${item.title} ${item.summary}`.toLowerCase().includes(query.trim().toLowerCase())));
  const toggle = async (clusterId: string) => { if (expanded === clusterId) { setExpanded(null); setDetail(null); return; } setExpanded(clusterId); setDetail(await api.memory.getCluster(clusterId)); };
  return <section className="view role-view"><RolePanel companions={companions} activeId={companion.id} onSelect={onSelect} /><div className="role-view-content"><header className="view-header"><div><span className="eyebrow">{companion.name}记住的点滴</span><h1>记忆星图</h1><p>相近的记忆会逐渐汇成主题，原始证据仍可展开查看。</p></div></header>
    {overview && <div className="relationship-overview"><span><Heart weight="fill" /></span><div><strong>{overview.stageLabel}</strong><small>{overview.trend}</small></div>{overview.recentEvents.length > 0 && <p>近期有 {overview.recentEvents.length} 个重要的相处片段</p>}</div>}
    <div className="memory-tools"><div className="memory-filters">{[['all', '全部'], ['profile', '关于你'], ['preference', '偏好'], ['relationship', '我们的关系'], ['event', '共同经历'], ['reflection', '角色理解']].map(([id, label]) => <button key={id} className={filter === id ? 'active' : ''} onClick={() => setFilter(id)}>{label}</button>)}</div><label className="memory-search"><MagnifyingGlass /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索记忆" /></label></div>
    <div className="memory-map">{visible.length === 0 && <div className="empty"><Brain size={40} /><h3>记忆会从消息中慢慢生长</h3><p>完整的对话段落会悄悄整理到这里。</p></div>}{visible.map((item) => <article className={`memory-topic ${expanded === item.id ? 'expanded' : ''}`} key={item.id}>
      <div className="memory-topic-head"><button className="memory-expand" onClick={() => void toggle(item.id)} aria-expanded={expanded === item.id}><CaretDown /><span><small>{kindNames[item.kind]}</small><strong>{item.title}</strong></span></button><div className="memory-topic-actions"><span>{item.memberCount} 条证据</span><button title={item.locked ? '解除锁定' : '锁定主题'} onClick={async () => { await api.memory.updateCluster({ id: item.id, locked: !item.locked }); void reload(); }}>{item.locked ? <LockKey weight="fill" /> : <PushPin />}</button></div></div>
      {editing === item.id ? <textarea className="memory-summary-editor" autoFocus defaultValue={item.summary} onBlur={async (event) => { await api.memory.updateCluster({ id: item.id, summary: event.target.value, locked: true }); setEditing(null); void reload(); }} /> : <p className="memory-summary">{item.summary}</p>}
      <footer><time>{item.lastSeenAt ? new Date(item.lastSeenAt).toLocaleDateString('zh-CN') : ''}</time><div><button title="编辑总结" onClick={() => setEditing(item.id)}><PencilSimple /></button><button title="删除主题" disabled={item.locked} onClick={async () => { await api.memory.removeCluster(item.id); void reload(); }}><Trash /></button></div></footer>
      <AnimatePresence initial={false}>{expanded === item.id && <motion.div className="memory-details" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: .22, ease: [0.22, 1, 0.36, 1] }}>{!detail && <p>正在读取证据…</p>}{detail?.members.map((member) => <div className={`memory-evidence ${member.status}`} key={member.id}><span>{member.status === 'active' ? '当前' : '已替代'}</span><p>{member.content}</p><time>{new Date(member.updatedAt).toLocaleString('zh-CN')}</time></div>)}{detail?.events.map((event) => <div className="memory-evidence relation" key={event.id}><span>关系事件</span><p>{relationshipEventNames[event.type] || event.type}</p><time>{new Date(event.occurredAt).toLocaleString('zh-CN')}</time></div>)}</motion.div>}</AnimatePresence>
    </article>)}</div></div>
  </section>;
}

function CharacterView({ profile, companions, onSelect, onChange }: { profile: CompanionProfile; companions: CompanionProfile[]; onSelect: (companionId: string) => void; onChange: (p: CompanionProfile) => void }) {
  const [draft, setDraft] = useState(profile); const [saved, setSaved] = useState(false);
  useEffect(() => { setDraft(profile); }, [profile]);
  const field = (key: keyof CompanionProfile, value: string) => setDraft((d) => ({ ...d, [key]: value }));
  return <section className="view role-view"><RolePanel companions={companions} activeId={profile.id} onSelect={onSelect} /><div className="role-view-content"><header className="view-header"><div><span className="eyebrow">她是谁，由你们共同书写</span><h1>角色档案</h1></div><div className="header-actions"><button onClick={async () => { const p = await api.character.import(); if (p) { onChange(p); setDraft(p); } }}><UploadSimple />导入角色卡</button><button onClick={() => api.character.export('json')}><DownloadSimple />导出 V2</button></div></header>
    <div className="profile-form"><label>名字<input value={draft.name} onChange={(e) => field('name', e.target.value)} /></label><label>角色标签<input value={draft.tags.join('、')} onChange={(e) => setDraft({ ...draft, tags: e.target.value.split(/[、,]/).filter(Boolean) })} /></label>
      <label className="wide">角色描述<textarea value={draft.description} onChange={(e) => field('description', e.target.value)} /></label><label className="wide">人格与语气<textarea value={draft.personality} onChange={(e) => field('personality', e.target.value)} /></label><label className="wide">相处情境<textarea value={draft.scenario} onChange={(e) => field('scenario', e.target.value)} /></label><label className="wide">初次问候<textarea value={draft.firstMes} onChange={(e) => field('firstMes', e.target.value)} /></label>
      <button className="primary-save" onClick={async () => { const savedProfile = await api.character.save(draft); onChange(savedProfile); setSaved(true); setTimeout(() => setSaved(false), 1800); }}>{saved ? <Check /> : <Heart weight="fill" />}{saved ? '已保存' : '保存她的设定'}</button></div></div>
  </section>;
}

function SettingsView() {
  const [state, setState] = useState<SettingsState | null>(null); const [apiKey, setApiKey] = useState(''); const [saved, setSaved] = useState(false); const [notice, setNotice] = useState('');
  useEffect(() => { api.settings.get().then(setState); }, []); if (!state) return <section className="view loading">正在读取设置…</section>;
  const provider = state.provider; const proactive = state.proactive;
  const save = async () => { await api.settings.save({ provider: { ...provider, apiKey: apiKey || undefined }, proactive }); setSaved(true); setTimeout(() => setSaved(false), 1800); };
  return <section className="view"><header className="view-header"><div><span className="eyebrow">连接与隐私</span><h1>设置</h1><p>密钥只在主进程中加密保存，不会暴露给聊天界面。</p></div></header>
    <div className="settings-sections"><section><h2>模型服务</h2><div className="settings-grid"><label>Base URL<input value={provider.baseUrl} onChange={(e) => setState({ ...state, provider: { ...provider, baseUrl: e.target.value } })} /></label><label>主模型<input value={provider.model} onChange={(e) => setState({ ...state, provider: { ...provider, model: e.target.value } })} /></label><label>快速模型<input value={provider.modelFast} onChange={(e) => setState({ ...state, provider: { ...provider, modelFast: e.target.value } })} /></label><label>API Key<input type="password" value={apiKey} placeholder={provider.hasApiKey ? '已安全保存；留空不修改' : '请输入 API Key'} onChange={(e) => setApiKey(e.target.value)} /></label><label>温度 <b>{provider.temperature.toFixed(2)}</b><input type="range" min="0" max="1.5" step="0.01" value={provider.temperature} onChange={(e) => setState({ ...state, provider: { ...provider, temperature: Number(e.target.value) } })} /></label><label>最大输出<input type="number" value={provider.maxTokens} onChange={(e) => setState({ ...state, provider: { ...provider, maxTokens: Number(e.target.value) } })} /></label></div></section>
      <section><h2>主动陪伴</h2><div className="setting-row"><div><strong>允许她主动来找你</strong><p>基于时间、纪念日、近期情绪和未完话题。</p></div><button className={`toggle ${proactive.enabled ? 'on' : ''}`} onClick={() => setState({ ...state, proactive: { ...proactive, enabled: !proactive.enabled } })}><span /></button></div><div className="settings-grid"><label>安静时段开始<input type="number" min="0" max="23" value={proactive.quietStart} onChange={(e) => setState({ ...state, proactive: { ...proactive, quietStart: Number(e.target.value) } })} /></label><label>安静时段结束<input type="number" min="0" max="23" value={proactive.quietEnd} onChange={(e) => setState({ ...state, proactive: { ...proactive, quietEnd: Number(e.target.value) } })} /></label><label>每日最多次数<input type="number" min="0" max="12" value={proactive.maxPerDay} onChange={(e) => setState({ ...state, proactive: { ...proactive, maxPerDay: Number(e.target.value) } })} /></label><label>最短间隔（小时）<input type="number" min="1" max="24" value={proactive.minGapHours} onChange={(e) => setState({ ...state, proactive: { ...proactive, minGapHours: Number(e.target.value) } })} /></label></div></section>
      <section><h2>便携数据</h2><p className="data-path">{state.dataRoot}</p><div className="backup-actions"><button onClick={async () => { const p = await api.data.backup(); if (p) setNotice(`备份已保存：${p}`); }}><DownloadSimple />完整备份</button><button onClick={async () => { if (await api.data.restore()) setNotice('恢复完成，重启应用后生效。'); }}><UploadSimple />恢复备份</button></div>{notice && <p className="notice">{notice}</p>}</section>
      <button className="primary-save" onClick={save}>{saved ? <Check /> : <GearSix />}{saved ? '已保存' : '保存设置'}</button></div>
  </section>;
}

function MainApp() {
  const [active, setActive] = useState<(typeof nav)[number]['id']>('chat'); const [companion, setCompanion] = useState<CompanionProfile | null>(null); const [companions, setCompanions] = useState<CompanionProfile[]>([]);
  useEffect(() => { const dispose = api.character.onActiveChanged((profile) => { setCompanion(profile); setCompanions((current) => [profile, ...current.filter((item) => item.id !== profile.id)]); }); void Promise.all([api.character.current(), api.character.list()]).then(([current, profiles]) => { setCompanion(current); setCompanions(profiles); }); return dispose; }, []);
  const updateCompanion = (profile: CompanionProfile) => { setCompanion(profile); setCompanions((current) => [profile, ...current.filter((item) => item.id !== profile.id)]); };
  const selectCompanion = (companionId: string) => { if (companionId === companion?.id) return; void api.character.setActive(companionId).then(updateCompanion); };
  const view = useMemo(() => { if (!companion) return null; if (active === 'chat') return <ChatView key={companion.id} companion={companion} />; if (active === 'memory') return <MemoryView companion={companion} companions={companions} onSelect={selectCompanion} />; if (active === 'character') return <CharacterView profile={companion} companions={companions} onSelect={selectCompanion} onChange={updateCompanion} />; return <SettingsView />; }, [active, companion, companions]);
  return <main className="main-shell"><aside className="rail"><div className="brand"><MoonStars weight="fill" /><span>月语</span></div><nav>{nav.map(({ id, label, icon: Icon }) => <button className={active === id ? 'active' : ''} onClick={() => setActive(id)} key={id}>{active === id && <motion.i className="nav-active-indicator" layoutId="nav-active" transition={{ type: 'spring', stiffness: 430, damping: 36 }} />}<Icon weight={active === id ? 'fill' : 'regular'} /><span>{label}</span></button>)}</nav><div className="rail-foot"><span className="status-dot" />本地陪伴中</div></aside><AnimatePresence mode="wait" initial={false}><motion.div className="content" key={active} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: .18, ease: [0.22, 1, 0.36, 1] }}>{view}</motion.div></AnimatePresence></main>;
}

export function App() { const mode = new URLSearchParams(location.search).get('mode') || 'main'; return <MotionConfig reducedMotion="user">{mode === 'pet' ? <PetApp /> : <MainApp />}</MotionConfig>; }
