import { app, BrowserWindow, Menu, Tray, ipcMain, dialog, safeStorage, screen, nativeImage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import AdmZip from 'adm-zip';
import { resolveDataRoot, parseEnvFile } from './paths.mjs';
import { YueYuDatabase } from './database.mjs';
import { AiClient, AiTimeoutError, ContextLengthError } from './ai.mjs';
import { MemoryEngine } from './memory.mjs';
import { readCard, toV2, writePngCard } from './cards.mjs';
import { buildEnvironmentContext, WEATHER_ATTRIBUTION_INSTRUCTION, WEATHER_RELEVANCE_INSTRUCTION } from './environment-context.mjs';
import { addOccasionalEmoji, dedupeAssistantBubbles, isStickerBubble, messageTypingDelay, splitChatBubbles, splitPunctuationlessChat } from './sentence-stream.mjs';
import { conversationQualityIssues, conversationalRepairPrompt, removeCannedEmpathy } from './conversation-quality.mjs';
import { activeSubconsciousResidue, buildSubconsciousPrompt, parseSubconsciousEnvelope, subconsciousResidue } from './subconscious.mjs';
import { applyRelationshipEvents, deriveRelationshipState, inferRelationshipEvents, normalizeRelationshipEvents, normalizeRelationshipState, relationshipDriveInstruction, relationshipOverview, selectDesireActivation } from './relationship-drive.mjs';
import { normalizeProactivePlan, PROACTIVE_POSES } from './proactive-plan.mjs';
import {
  PET_BASE_SIZE,
  PET_SCALE_PRESETS,
  clampPetScale,
  keepBottomRight,
  nextPetDragPosition,
} from './pet-window.mjs';
import { ambientEmotionDelay, chooseAmbientEmotion, emotionExpressionInstruction, PetStateController, PET_STATE_PRIORITY, fallbackEmotionClassification, normalizeEmotionClassification, shouldReplyBeforeDraft } from './pet-state.mjs';
import { groundedSystemPrompt, historyTokenBudget, selectMessagesWithinTokenBudget, selectOlderSessionContext } from './grounding.mjs';
import { buildTemporalGroundingContext, repairTemporalClaims, temporalCorrectionInstruction, validateTemporalClaims } from './temporal-grounding.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = resolveDataRoot(app);
let db, ai, memories, petWindow, mainWindow, splashWindow, tray, proactiveTimer, petMoveTimer, petDragSession, petState, idleTimer;
const pendingChatBatches = new Map();
const activeChatRequests = new Map();
const activeChatRuns = new Map();
const composerStates = new Map();
const composerStateSources = new Set();
const acceptedClientMessages = new Map();
const characterExpressionEmotions = new Map();
let petScale = 1;
let petClickThrough = false;
let recentConversationPose = 'idle';
const recentAmbientPoses = [];

function rememberExpressionEmotion(companionId, reaction, duration = 90_000) {
  if (!companionId || !reaction?.pose || reaction.pose === 'idle' || reaction.pose === 'greeting') {
    if (companionId) characterExpressionEmotions.delete(companionId);
    return;
  }
  characterExpressionEmotions.set(companionId, {
    pose: reaction.pose,
    intensity: Math.max(0.2, Math.min(1, Number(reaction.intensity) || 0.35)),
    expiresAt: Date.now() + duration,
  });
}

function currentExpressionEmotion(companionId) {
  const transient = characterExpressionEmotions.get(companionId);
  if (transient?.expiresAt > Date.now()) return transient;
  if (transient) characterExpressionEmotions.delete(companionId);
  const stored = db.getSetting(`pet_emotion_state:${companionId}`, null);
  if (stored?.expiresAt > Date.now()) return stored;
  return { pose: 'idle', intensity: 0, expiresAt: 0 };
}
const devUrl = process.env.VITE_DEV_SERVER_URL || (!app.isPackaged ? 'http://127.0.0.1:5173' : null);
const envCandidates = [
  process.env.PORTABLE_EXECUTABLE_DIR && path.join(process.env.PORTABLE_EXECUTABLE_DIR, '.env'),
  process.env.PORTABLE_EXECUTABLE_DIR && path.resolve(process.env.PORTABLE_EXECUTABLE_DIR, '..', '.env'),
  path.join(path.dirname(process.execPath), '.env'),
  path.join(process.cwd(), '.env'),
  path.resolve(app.getAppPath(), '..', '.env'),
  path.resolve(process.cwd(), '..', '.env'),
].filter(Boolean);
const envFile = envCandidates.find(fs.existsSync); const envConfig = envFile ? parseEnvFile(envFile) : {};

const defaultProvider = {
  baseUrl: envConfig.base_url || '', model: envConfig.model || '', modelFast: envConfig.model_fast || envConfig.model || '',
  apiKey: envConfig.api_key || '', temperature: 0.82, maxTokens: 1200
};
const defaultProactive = { enabled: true, quietStart: 23, quietEnd: 8, maxPerDay: 3, minGapHours: 4 };

function sendToRenderers(channel, payload) {
  for (const win of [mainWindow, petWindow]) if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function syncRecentConversationEmotion(sessionId) {
  recentAmbientPoses.length = 0;
  const recent = sessionId ? db.listMessages(sessionId).slice(-6) : [];
  const latestUser = [...recent].reverse().find((message) => message.role === 'user')?.content || '';
  const latestAssistant = [...recent].reverse().find((message) => message.role === 'assistant')?.content || '';
  recentConversationPose = fallbackEmotionClassification(latestUser, latestAssistant).pose;
}

function resetIdleTimer() {
  if (!petState) return;
  if (idleTimer) clearTimeout(idleTimer);
  petState.clear('ambient-cue');
  idleTimer = setTimeout(() => {
    const visual = petState.snapshot();
    if (petDragSession || visual.activity !== 'stationary' || ['thinking', 'listening'].includes(visual.pose)) {
      resetIdleTimer();
      return;
    }
    const companion = db?.currentCompanion?.();
    const pose = chooseAmbientEmotion({
      hour: new Date().getHours(),
      personality: companion?.personality || '',
      tags: companion?.tags || [],
      recentPose: recentConversationPose,
      excludedPoses: recentAmbientPoses.slice(-2),
    });
    recentAmbientPoses.push(pose);
    if (recentAmbientPoses.length > 4) recentAmbientPoses.shift();
    const duration = ['greeting', 'cheer', 'surprised'].includes(pose) ? 2_800 : 4_600;
    rememberExpressionEmotion(companion?.id, { pose, intensity: 0.32 }, 90_000);
    petState.request('ambient-cue', { pose, priority: PET_STATE_PRIORITY.ambientCue, duration });
    idleTimer = setTimeout(resetIdleTimer, duration + 120);
  }, ambientEmotionDelay());
}

async function classifyReaction(userText, assistantText, evidence = {}, companionId = null) {
  const fallback = fallbackEmotionClassification(userText, assistantText);
  const localRelationshipEvents = inferRelationshipEvents({ userText, userMessageId: evidence.userMessageId });
  try {
    const companion = (companionId && db.getCompanion(companionId)) || db.currentCompanion();
    const localTime = new Intl.DateTimeFormat('zh-CN', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    let modelResult = null;
    let firstError = null;
    try {
      modelResult = await ai.completeJson([
        { role: 'system', content: `根据聊天内容、${companion.name}的性格和当前时段，为桌宠选择最贴切的情绪反应。聊天表达是主要依据，时段只能作为轻微倾向；除非对话明确涉及疲惫、睡眠或深夜感受，否则不要仅因时间选择 sleepy。允许角色自然产生开心、欢呼、担忧、安慰、害羞、惊讶和适度不悦，不要总选 idle 或 sleepy。只输出 JSON：{"pose":"idle|greeting|happy|cheer|concerned|comfort|shy|surprised|sleepy|annoyed","confidence":0到1,"intensity":0到1}。不要把普通礼貌误判为强烈情绪。` },
        { role: 'user', content: `当前本地时间：${localTime}\n角色性格：${companion.personality}\n用户：${userText}\n助手：${assistantText}` },
        { role: 'system', content: `同时从本轮真实消息中提取关系事件，并在同一个 JSON 中加入 relationshipEvents 数组。事件 type 只能是 trust_given、vulnerability_shared、attention_received、felt_ignored、promise_made、promise_kept、promise_broken、conflict、repair、boundary_respected、boundary_violated、affection_expressed、intimacy_advanced。每项包含 intensity、confidence 和 evidence；evidence 格式为 {"role":"user|assistant","quote":"消息中的连续逐字原文"}。没有明确事件时返回空数组。离开一段时间本身不算 felt_ignored，除非存在明确约定或未完成期待。` },
      ], { timeoutMs: 15_000, maxTokens: 650 });
    } catch (error) {
      firstError = error;
    }
    const validModelResult = () => modelResult && !Array.isArray(modelResult) && typeof modelResult === 'object'
      && (typeof modelResult.pose === 'string' || Array.isArray(modelResult.relationshipEvents));
    if (!validModelResult()) {
      if (firstError instanceof AiTimeoutError) console.warn(`[fast-model] reaction classification timed out after ${firstError.timeoutMs}ms; retrying compact request`);
      modelResult = await ai.completeJson([
        { role: 'system', content: 'Analyze this turn and output one JSON object only. Fields: pose (idle|greeting|happy|cheer|concerned|comfort|shy|surprised|sleepy|annoyed), confidence, intensity, relationshipEvents. Relationship events must quote exact contiguous text from this turn. Use an empty array when none exists. Do not choose sleepy merely because it is nighttime.' },
        { role: 'user', content: `Local time: ${localTime}\nCharacter: ${companion.name}; ${companion.personality}\nUser: ${userText}\nAssistant: ${assistantText}` },
      ], { timeoutMs: 9_000, maxTokens: 420 });
    }
    if (!validModelResult()) return { reaction: fallback, relationshipEvents: localRelationshipEvents };
    const normalized = normalizeEmotionClassification(modelResult);
    const reaction = normalized.confidence >= 0.65 ? normalized : fallback;
    const relationshipEvents = normalizeRelationshipEvents(modelResult.relationshipEvents, { userText, assistantText, ...evidence }).slice(0, 3);
    return { reaction, relationshipEvents };
  } catch { return { reaction: fallback, relationshipEvents: localRelationshipEvents }; }
}

const AMBIENT_EMOTION_MS = Object.freeze({
  happy: 7 * 60_000, concerned: 5 * 60_000, comfort: 6 * 60_000,
  shy: 4 * 60_000, sleepy: 3 * 60_000, annoyed: 3 * 60_000,
});

const petEmotionSettingKey = () => `pet_emotion_state:${db.currentCompanion()?.id || 'default'}`;

function setAmbientEmotion(reaction, { persist = true } = {}) {
  const mappedPose = reaction.pose === 'cheer' || reaction.pose === 'greeting' ? 'happy'
    : reaction.pose === 'surprised' ? 'idle' : reaction.pose;
  petState.clear('ambient-emotion');
  if (mappedPose === 'idle' || !AMBIENT_EMOTION_MS[mappedPose]) {
    rememberExpressionEmotion(db.currentCompanion()?.id, { pose: 'idle' });
    if (persist) db.setSetting(petEmotionSettingKey(), { pose: 'idle', intensity: 0, expiresAt: 0, updatedAt: new Date().toISOString() });
    return;
  }
  const duration = Math.round(AMBIENT_EMOTION_MS[mappedPose] * (0.7 + Math.max(0, Math.min(1, reaction.intensity || 0)) * 0.6));
  const expiresAt = Date.now() + duration;
  rememberExpressionEmotion(db.currentCompanion()?.id, { ...reaction, pose: mappedPose }, duration);
  petState.request('ambient-emotion', { pose: mappedPose, priority: PET_STATE_PRIORITY.ambient, duration });
  if (persist) db.setSetting(petEmotionSettingKey(), { pose: mappedPose, intensity: reaction.intensity || 0.5, expiresAt, updatedAt: new Date().toISOString() });
}

function restorePetEmotion({ showReaction = true } = {}) {
  petState.clear('ambient-emotion');
  const stored = db.getSetting(petEmotionSettingKey(), null);
  if (stored?.pose && stored.expiresAt > Date.now() && AMBIENT_EMOTION_MS[stored.pose]) {
    const duration = Math.min(stored.expiresAt - Date.now(), AMBIENT_EMOTION_MS[stored.pose]);
    petState.request('ambient-emotion', { pose: stored.pose, priority: PET_STATE_PRIORITY.ambient, duration });
    recentConversationPose = stored.pose;
    if (showReaction) petState.request('startup-reaction', { pose: stored.pose, priority: PET_STATE_PRIORITY.reaction, duration: 2_400 });
    return;
  }
  const active = db.getActiveSession();
  const recent = active ? db.listMessages(active.id).slice(-6) : [];
  const latestUser = [...recent].reverse().find((message) => message.role === 'user')?.content || '';
  const latestAssistant = [...recent].reverse().find((message) => message.role === 'assistant')?.content || '';
  const inferred = fallbackEmotionClassification(latestUser, latestAssistant);
  recentConversationPose = inferred.pose;
  if (inferred.pose !== 'idle' && inferred.pose !== 'greeting') {
    setAmbientEmotion(inferred);
    if (showReaction) petState.request('startup-reaction', { pose: inferred.pose, priority: PET_STATE_PRIORITY.reaction, duration: 2_400 });
    return;
  }
  if (!showReaction) return;
  const hour = new Date().getHours();
  const startupPose = hour >= 23 || hour < 5 ? (Math.random() < 0.35 ? 'sleepy' : 'greeting') : 'greeting';
  petState.request('startup-reaction', { pose: startupPose, priority: PET_STATE_PRIORITY.reaction, duration: 3_200 });
}

async function finishChatReaction({ requestId, sessionId, userText, assistantText }) {
  const thinkingKey = `thinking:${requestId}`;
  const session = db.getSession(sessionId);
  const userMessageId = [...db.listMessages(sessionId)].reverse().find((message) => message.role === 'user' && userText.includes(message.content))?.id || '';
  const assistantMessageIds = db.listMessages(sessionId).filter((message) => message.requestId === requestId && message.role === 'assistant').map((message) => message.id);
  const classified = await classifyReaction(userText, assistantText, { userMessageId, assistantMessageIds }, session?.companionId);
  const reaction = classified.reaction;
  if (session && classified.relationshipEvents.length) {
    const recent = db.listRelationshipEvents(session.companionId, 30);
    const added = db.addRelationshipEvents(session.companionId, sessionId, classified.relationshipEvents);
    if (added.length) {
      const current = normalizeRelationshipState(db.getRelationshipState(session.companionId) || deriveRelationshipState(db.listUserMessagesForCompanion(session.companionId)));
      const updated = applyRelationshipEvents(current, added, recent, { countInteraction: false });
      db.saveRelationshipState(session.companionId, updated.state);
      db.markRelationshipEventsProcessed(updated.applied.map((event) => event.id));
      sendToRenderers('relationship:changed', { companionId: session.companionId });
      sendToRenderers('memory:changed', { companionId: session.companionId, memoryIds: added.map((event) => event.id) });
    }
  }
  if (db.getActiveSession()?.id !== sessionId) { petState.clear(thinkingKey); return; }
  recentConversationPose = reaction.pose;
  petState.clear(thinkingKey);
  setAmbientEmotion(reaction);
  if (reaction.pose === 'idle') { resetIdleTimer(); return; }
  petState.request('reaction', {
    pose: reaction.pose,
    priority: PET_STATE_PRIORITY.reaction,
    duration: Math.round(2_400 + reaction.intensity * 1_800),
  });
  resetIdleTimer();
}

function broadcastActiveSession(session = db?.getActiveSession?.() || null) {
  sendToRenderers('conversation:active-changed', session);
  return session;
}

function broadcastActiveCompanion(companion = db?.currentCompanion?.() || null) {
  sendToRenderers('character:active-changed', companion);
  return companion;
}

function getProvider() {
  const stored = db.getSetting('provider', {}); let apiKey = envConfig.api_key || '';
  if (stored.apiKeyEncrypted && safeStorage.isEncryptionAvailable()) { try { apiKey = safeStorage.decryptString(Buffer.from(stored.apiKeyEncrypted, 'base64')); } catch {} }
  return { ...defaultProvider, ...stored, apiKey };
}

function migrateRelationshipContinuity() {
  const marker = 'relationship_continuity_v3_migrated';
  if (db.getSetting(marker, false)) return [];
  const changed = [];
  for (const companion of db.listCompanions()) {
    const stored = db.getRelationshipState(companion.id);
    if (stored) {
      const derived = normalizeRelationshipState({ ...stored, attachment: null, safety: null });
      const attachment = Math.abs(Number(stored.attachment) - 0.12) < 0.000001 && stored.interactionCount > 0 ? derived.attachment : stored.attachment;
      const safety = Math.abs(Number(stored.safety) - 0.42) < 0.000001 && stored.interactionCount > 0 ? derived.safety : stored.safety;
      db.saveRelationshipState(companion.id, normalizeRelationshipState({ ...stored, attachment, safety }));
    }
    const evidenceMessages = db.listSessions(companion.id).flatMap((session) => db.listMessages(session.id)
      .filter((message) => message.role === 'user' && message.status === 'done' && message.content.trim())
      .map((message) => ({ ...message, sessionId: session.id })))
      .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt)).slice(-120);
    for (const message of evidenceMessages) {
      const inferred = inferRelationshipEvents({ userText: message.content, userMessageId: message.id, now: new Date(message.createdAt) });
      const added = db.addRelationshipEvents(companion.id, message.sessionId, inferred);
      if (added.length) changed.push(...added.map((event) => event.id));
    }
  }
  db.setSetting(marker, true);
  return changed;
}

function pageUrl(mode, preferDev = true) {
  if (preferDev && devUrl) return `${devUrl}/?mode=${mode}`;
  const url = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html'));
  url.searchParams.set('mode', mode);
  return url.toString();
}

async function loadRenderer(win, mode) {
  if (devUrl) {
    try {
      await win.loadURL(pageUrl(mode));
      return;
    } catch (error) {
      console.warn(`[renderer] development server unavailable for ${mode}; loading dist fallback`, error.message);
    }
  }
  await win.loadURL(pageUrl(mode, false));
}

function isTrustedUrl(url) {
  try {
    const candidate = new URL(url);
    const localEntry = candidate.protocol === 'file:' && path.normalize(fileURLToPath(candidate)) === path.normalize(path.join(__dirname, '..', 'dist', 'index.html'));
    return localEntry || Boolean(devUrl && candidate.origin === new URL(devUrl).origin);
  } catch { return false; }
}

function secureWindow(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => { if (!isTrustedUrl(url)) event.preventDefault(); });
}

function appIcon() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'app-icon.png'));
  return icon.isEmpty() ? undefined : icon;
}

async function createSplashWindow() {
  const iconUrl = appIcon()?.resize({ width: 72, height: 72, quality: 'best' }).toDataURL() || '';
  splashWindow = new BrowserWindow({
    width: 390, height: 244, frame: false, resizable: false, movable: true, show: false,
    center: true, alwaysOnTop: true, skipTaskbar: false, backgroundColor: '#0a1023',
    icon: appIcon(), webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;height:100vh;display:grid;place-items:center;background:#0a1023;color:#eef3ff;font-family:"Microsoft YaHei UI",sans-serif;letter-spacing:0;user-select:none}
    main{width:100%;padding:30px 34px 26px;text-align:center}img{width:68px;height:68px;image-rendering:auto;filter:drop-shadow(0 8px 18px #0008)}
    h1{font-size:22px;line-height:1.3;margin:10px 0 7px;font-weight:650}.stage{height:24px;color:#aebbd6;font-size:13px;margin:0 0 18px}
    .track{height:4px;background:#27314b;overflow:hidden}.bar{width:12%;height:100%;background:linear-gradient(90deg,#63d7c6,#f0b36c);transition:width .28s ease}
    .foot{display:flex;justify-content:space-between;margin-top:9px;color:#71809f;font-size:11px}.pulse{animation:pulse 1.3s ease-in-out infinite}@keyframes pulse{50%{opacity:.62}}
  </style></head><body><main><img src="${iconUrl}" alt=""><h1>月语</h1><p class="stage pulse" id="stage">正在启动...</p><div class="track"><div class="bar" id="bar"></div></div><div class="foot"><span>正在准备你的陪伴空间</span><span id="percent">12%</span></div></main><script>window.setStage=(text,progress)=>{document.querySelector('#stage').textContent=text;document.querySelector('#bar').style.width=progress+'%';document.querySelector('#percent').textContent=progress+'%'}</script></body></html>`;
  await splashWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  splashWindow.show();
}

function updateSplash(text, progress) {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  void splashWindow.webContents.executeJavaScript(`window.setStage(${JSON.stringify(text)},${Number(progress)})`).catch(() => {});
}

function finishSplash() {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  updateSplash('准备好了', 100);
  setTimeout(() => { splashWindow?.close(); splashWindow = null; }, 260);
}

function rememberPetWindow() {
  if (!db || !petWindow || petWindow.isDestroyed()) return;
  const bounds = petWindow.getBounds();
  db.setSetting('petWindow', { placementVersion: 2, scale: petScale, x: bounds.x, y: bounds.y });
}

function showPetWindow() {
  if (!petWindow || petWindow.isDestroyed()) return;
  petDragSession = null;
  // Start transparent and forward pointer movement so the invisible part of the
  // window never covers the taskbar or nearby applications while the renderer
  // determines whether the pointer is over an opaque, interactive pixel.
  petClickThrough = true;
  petWindow.setIgnoreMouseEvents(true, { forward: true });
  petWindow.show();
}

function hidePetWindow() {
  if (!petWindow || petWindow.isDestroyed()) return;
  petDragSession = null;
  petClickThrough = false;
  petWindow.setIgnoreMouseEvents(false);
  petWindow.hide();
}

function rebuildTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开消息', click: createMainWindow },
    { label: '显示桌宠', click: showPetWindow },
    { label: '暂时隐藏桌宠', click: hidePetWindow },
    {
      label: '桌宠大小',
      submenu: PET_SCALE_PRESETS.map((preset) => ({
        type: 'radio',
        label: preset.label,
        checked: Math.abs(petScale - preset.value) < 0.02,
        click: () => setPetScale(preset.value),
      })),
    },
    { type: 'separator' },
    { label: '退出月语', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

function setPetScale(value, { persist = true } = {}) {
  const nextScale = clampPetScale(value);
  petScale = nextScale;
  if (!petWindow || petWindow.isDestroyed()) return petScale;
  petDragSession = null;
  petState?.clear('dragging');

  const bounds = petWindow.getBounds();
  // Keep one coordinate system for dragging. Older builds resized the native
  // window and zoomed the renderer at the same time; at 80% that amplified
  // Windows pointer rounding and made the left bubble diverge from the pet.
  if (bounds.width !== PET_BASE_SIZE.width || bounds.height !== PET_BASE_SIZE.height) {
    petWindow.setBounds(keepBottomRight(bounds, PET_BASE_SIZE), false);
  }
  petWindow.webContents.setZoomFactor(1);
  petWindow.webContents.send('pet:scale-changed', petScale);
  if (persist) rememberPetWindow();
  rebuildTrayMenu();
  return petScale;
}

function setPetClickThrough(event, value) {
  if (!petWindow || petWindow.isDestroyed() || event.sender !== petWindow.webContents) return false;
  petClickThrough = petDragSession ? false : Boolean(value);
  petWindow.setIgnoreMouseEvents(petClickThrough, petClickThrough ? { forward: true } : undefined);
  return petClickThrough;
}

function beginPetDrag(event) {
  if (!petWindow || petWindow.isDestroyed() || event.sender !== petWindow.webContents) return false;
  const point = screen.getCursorScreenPoint();
  petDragSession = { senderId: event.sender.id, pointer: point };
  petClickThrough = false;
  petWindow.setIgnoreMouseEvents(false);
  petState?.request('dragging', { activity: 'dragging', priority: PET_STATE_PRIORITY.dragging });
  resetIdleTimer();
  return true;
}

function dragPetTo(event) {
  if (!petDragSession || !petWindow || petWindow.isDestroyed() || petDragSession.senderId !== event.sender.id) return false;
  // Electron window coordinates and getCursorScreenPoint() are both DIP values.
  // Renderer screenX/screenY may be CSS pixels after zoom and must not be mixed in.
  const point = screen.getCursorScreenPoint();
  const bounds = petWindow.getBounds();
  const delta = {
    x: point.x - petDragSession.pointer.x,
    y: point.y - petDragSession.pointer.y,
  };
  // Use cursor deltas instead of repeatedly projecting from the initial press.
  // Moving the window can itself enqueue pointermove on Windows; a stationary
  // cursor then has a zero delta and cannot create cumulative drift.
  if (delta.x === 0 && delta.y === 0) return true;
  const area = screen.getDisplayNearestPoint(point).workArea;
  const constrained = nextPetDragPosition(bounds, petDragSession.pointer, point, area);
  petWindow.setPosition(constrained.x, constrained.y, false);
  petDragSession.pointer = point;
  return true;
}

function endPetDrag(event) {
  if (!petDragSession || petDragSession.senderId !== event.sender.id) return false;
  petDragSession = null;
  petState?.clear('dragging');
  resetIdleTimer();
  rememberPetWindow();
  return true;
}

function createPetWindow() {
  const saved = db.getSetting('petWindow', {});
  petScale = clampPetScale(saved.scale);
  const initialSize = PET_BASE_SIZE;
  petWindow = new BrowserWindow({
    ...initialSize,
    minWidth: PET_BASE_SIZE.width,
    minHeight: PET_BASE_SIZE.height,
    maxWidth: PET_BASE_SIZE.width,
    maxHeight: PET_BASE_SIZE.height,
    transparent: true,
    show: false,
    frame: false,
    resizable: false,
    movable: true,
    thickFrame: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    icon: appIcon(),
    title: '月语桌宠',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  secureWindow(petWindow);
  const area = screen.getPrimaryDisplay().workArea;
  const fallback = { x: area.x + area.width - initialSize.width - 15, y: area.y + area.height - initialSize.height - 15 };
  const hasCurrentPlacement = saved.placementVersion === 2 && Number.isFinite(saved.x) && Number.isFinite(saved.y);
  const requested = hasCurrentPlacement ? { x: saved.x, y: saved.y } : fallback;
  const display = screen.getDisplayNearestPoint(requested).workArea;
  const x = Math.min(Math.max(requested.x, display.x), display.x + display.width - initialSize.width);
  const y = Math.min(Math.max(requested.y, display.y), display.y + display.height - initialSize.height);
  petWindow.setPosition(Math.round(x), Math.round(y));
  rememberPetWindow();
  petWindow.webContents.on('did-finish-load', () => {
    if (!petWindow || petWindow.isDestroyed()) return;
    petWindow.webContents.setZoomFactor(1);
    petClickThrough = true;
    petWindow.setIgnoreMouseEvents(true, { forward: true });
    petWindow.webContents.send('pet:visual-state', petState?.snapshot());
    petWindow.webContents.send('conversation:active-changed', db.getActiveSession());
    showPetWindow();
    finishSplash();
  });
  void loadRenderer(petWindow, 'pet').catch((error) => console.error('[renderer] pet load failed', error));
  petWindow.on('move', () => {
    if (petMoveTimer) clearTimeout(petMoveTimer);
    petMoveTimer = setTimeout(rememberPetWindow, 180);
  });
  petWindow.on('blur', () => { petDragSession = null; petState?.clear('dragging'); });
  petWindow.on('closed', () => { petDragSession = null; petWindow = null; });
}

function createMainWindow() {
  if (petWindow && !petWindow.isDestroyed()) petWindow.webContents.send('pet:main-opened');
  if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); return; }
  mainWindow = new BrowserWindow({ width: 1100, height: 780, minWidth: 900, minHeight: 650, show: false, title: '月语', icon: appIcon(), backgroundColor: '#090f24', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
  secureWindow(mainWindow);
  void loadRenderer(mainWindow, 'main').catch((error) => console.error('[renderer] main load failed', error)); mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow?.webContents.send('pet:visual-state', petState?.snapshot());
    mainWindow?.webContents.send('conversation:active-changed', db.getActiveSession());
  });
  mainWindow.on('show', () => petWindow?.webContents.send('pet:main-opened'));
  mainWindow.on('hide', () => petWindow?.webContents.send('pet:main-closed'));
  mainWindow.on('close', (event) => { if (!app.isQuitting) { event.preventDefault(); mainWindow.hide(); } });
}

function setupTray() {
  const icon = appIcon();
  if (!icon) throw new Error('桌宠图标资源缺失');
  tray = new Tray(icon.resize({ width: 32, height: 32, quality: 'best' }));
  tray.setToolTip('月语');
  rebuildTrayMenu();
  tray.on('double-click', createMainWindow);
}

async function buildAssistantMessageChain(rawText) {
  return splitPunctuationlessChat(rawText);
}

async function repairConversationalDraft(rawText) {
  const issues = conversationQualityIssues(rawText);
  if (!issues.length) return rawText;
  try {
    const repaired = await ai.completeJson(conversationalRepairPrompt(rawText, issues), {
      timeoutMs: 6_000,
      maxTokens: 500,
    });
    const candidate = typeof repaired?.text === 'string' ? repaired.text.trim() : '';
    if (candidate && !conversationQualityIssues(candidate).includes('empty')) return candidate;
  } catch {}
  return removeCannedEmpathy(rawText);
}

const randomReplyDelay = () => 1_000 + Math.floor(Math.random() * 4_001);
const DRAFT_WAIT_POLL_MS = 650;
const DRAFT_EMPTY_GRACE_MS = 900;

function isIntenseUserBatch(messages) {
  const text = messages.map((message) => message.content).join('\n');
  return shouldReplyBeforeDraft(fallbackEmotionClassification(text, ''));
}

function composerWaitMs(sessionId) {
  const sources = composerStates.get(sessionId);
  if (!sources?.size) return 0;
  let wait = 0;
  const stamp = Date.now();
  for (const state of sources.values()) {
    if (state.hasDraft) return DRAFT_WAIT_POLL_MS;
    wait = Math.max(wait, state.updatedAt + DRAFT_EMPTY_GRACE_MS - stamp);
  }
  return Math.max(0, wait);
}

function clearComposerSource(sourceId) {
  const changedSessions = [];
  for (const [sessionId, sources] of composerStates) {
    if (!sources.delete(sourceId)) continue;
    changedSessions.push(sessionId);
    if (!sources.size) composerStates.delete(sessionId);
  }
  for (const sessionId of changedSessions) {
    const batch = pendingChatBatches.get(sessionId);
    if (batch) scheduleChatBatch(batch, { minDelay: 120 });
  }
}

function markComposerState(sourceId, sessionId, payload = {}) {
  if (!sessionId) { clearComposerSource(sourceId); return; }
  for (const [otherSessionId, sources] of composerStates) {
    if (otherSessionId === sessionId || !sources.delete(sourceId)) continue;
    if (!sources.size) composerStates.delete(otherSessionId);
  }
  let sources = composerStates.get(sessionId);
  if (!sources) {
    sources = new Map();
    composerStates.set(sessionId, sources);
  }
  const revision = Number.isSafeInteger(payload.revision) ? payload.revision : 0;
  const previous = sources.get(sourceId);
  if (previous && revision < previous.revision) return;
  const hasDraft = Boolean(payload.hasDraft);
  sources.set(sourceId, { hasDraft, revision, updatedAt: Date.now() });
  const batch = pendingChatBatches.get(sessionId);
  if (batch) scheduleChatBatch(batch, { minDelay: hasDraft ? DRAFT_WAIT_POLL_MS : DRAFT_EMPTY_GRACE_MS });
  const activeRun = activeChatRuns.get(sessionId);
  if (hasDraft && activeRun?.canRequeue && !activeRun.intense && !activeRun.delivering && !activeRun.requeueForDraft) {
    activeRun.requeueForDraft = true;
    ai.abort(activeRun.requestId);
  }
}

function requeueInterruptedRun(run) {
  const pending = pendingChatBatches.get(run.sessionId);
  if (pending) clearTimeout(pending.timer);
  const seen = new Set();
  const users = [...run.users, ...(pending?.users || [])].filter((message) => {
    if (seen.has(message.id)) return false;
    seen.add(message.id);
    return true;
  });
  if (pending && pending.requestId !== run.requestId) {
    sendToRenderers('chat:chunk', { requestId: pending.requestId, sessionId: run.sessionId, delta: '', done: true, superseded: true });
  }
  const batch = { sessionId: run.sessionId, requestId: run.requestId, users, timer: null, firstQueuedAt: run.firstQueuedAt };
  pendingChatBatches.set(run.sessionId, batch);
  sendToRenderers('chat:chunk', { requestId: run.requestId, sessionId: run.sessionId, delta: '', queued: true });
  scheduleChatBatch(batch, { minDelay: DRAFT_WAIT_POLL_MS });
}

function scheduleChatBatch(batch, { minDelay = randomReplyDelay() } = {}) {
  clearTimeout(batch.timer);
  batch.timer = setTimeout(() => {
    if (pendingChatBatches.get(batch.sessionId) !== batch) return;
    if (activeChatRequests.has(batch.sessionId)) {
      scheduleChatBatch(batch, { minDelay: DRAFT_WAIT_POLL_MS });
      return;
    }
    const draftWait = composerWaitMs(batch.sessionId);
    if (draftWait > 0 && !isIntenseUserBatch(batch.users)) {
      scheduleChatBatch(batch, { minDelay: Math.max(80, draftWait) });
      return;
    }
    pendingChatBatches.delete(batch.sessionId);
    sendToRenderers('chat:chunk', { requestId: batch.requestId, sessionId: batch.sessionId, delta: '', started: true });
    void runChat({
      sessionId: batch.sessionId,
      content: batch.users.map((message) => message.content).join('\n'),
      requestId: batch.requestId,
      userMessages: batch.users
    });
  }, minDelay);
}

function enqueueChat({ sessionId = 'default', content, clientMessageId = null }) {
  if (!db.getSession(sessionId)) throw new Error('会话不存在或已被删除');
  const normalized = String(content || '').trim();
  if (!normalized) throw new Error('消息不能为空');
  const idempotencyKey = String(clientMessageId || '').trim() || null;
  const accepted = idempotencyKey ? acceptedClientMessages.get(`${sessionId}:${idempotencyKey}`) : null;
  if (accepted) return accepted;
  const user = db.addMessage({ sessionId, role: 'user', content: normalized, contentType: isStickerBubble(normalized) ? 'sticker' : 'text', clientMessageId: idempotencyKey });
  const immediateMemoryIds = memories.captureImmediate(sessionId, [user]);
  if (immediateMemoryIds.length) sendToRenderers('memory:changed', { companionId: db.getSession(sessionId).companionId, memoryIds: immediateMemoryIds });
  let batch = pendingChatBatches.get(sessionId);
  if (!batch) {
    batch = { sessionId, requestId: crypto.randomUUID(), users: [], timer: null, firstQueuedAt: Date.now() };
    pendingChatBatches.set(sessionId, batch);
  }
  batch.users.push(user);
  scheduleChatBatch(batch);
  const result = { requestId: batch.requestId, user, pending: true };
  if (idempotencyKey) {
    acceptedClientMessages.set(`${sessionId}:${idempotencyKey}`, result);
    if (acceptedClientMessages.size > 500) acceptedClientMessages.delete(acceptedClientMessages.keys().next().value);
  }
  return result;
}

async function runChat({ sessionId = 'default', content, retryOf = null, requestId: suppliedRequestId = null, userMessages = null }) {
  const session = db.getSession(sessionId);
  if (!session) throw new Error('会话不存在或已被删除');
  const normalized = String(content || '').trim();
  if (!normalized) throw new Error('消息不能为空');
  const requestId = suppliedRequestId || crypto.randomUUID();
  const users = retryOf ? [] : (userMessages || [db.addMessage({ sessionId, role: 'user', content: normalized, contentType: isStickerBubble(normalized) ? 'sticker' : 'text' })]);
  const user = users.at(-1) || null;
  const fullHistorySnapshot = db.listMessages(sessionId);
  const completedHistorySnapshot = fullHistorySnapshot.filter((message) => message.status === 'done' && message.content.trim());
  const recentHistorySnapshot = completedHistorySnapshot.slice(-24);
  const assistant = db.addMessage({ sessionId, role: 'assistant', content: '', status: 'streaming', parentId: retryOf, requestId, chunkIndex: 0 });
  const activeRun = {
    sessionId, requestId, users, firstQueuedAt: Date.now(), canRequeue: !retryOf && users.length > 0,
    intense: isIntenseUserBatch(users), delivering: false, requeueForDraft: false,
  };
  activeChatRequests.set(sessionId, requestId);
  activeChatRuns.set(sessionId, activeRun);
  const responseEmotion = currentExpressionEmotion(session.companionId);
  if (db.getActiveSession()?.id === sessionId) {
    petState.request(`thinking:${requestId}`, { pose: 'thinking', priority: PET_STATE_PRIORITY.thinking, requestId });
    resetIdleTimer();
  }
  queueMicrotask(async () => {
    let accumulated = '';
    let visibleAccumulated = '';
    try {
      const context = await memories.contextFor(sessionId, normalized);
      const generationNow = new Date();
      const environmentContext = await buildEnvironmentContext(normalized, { date: generationNow });
      const temporalContext = buildTemporalGroundingContext({
        now: generationNow,
        messages: completedHistorySnapshot,
        currentTurnMessageIds: users.map((message) => message.id),
      });
      const storedCompanion = db.getCompanion(session.companionId);
      if (!storedCompanion) throw new Error('会话所属角色不存在');
      let relationshipState = db.getRelationshipState(session.companionId);
      if (!relationshipState) {
        relationshipState = deriveRelationshipState(db.listUserMessagesForCompanion(session.companionId));
      }
      if (!retryOf) relationshipState = applyRelationshipEvents(relationshipState, []).state;
      relationshipState = db.saveRelationshipState(session.companionId, normalizeRelationshipState(relationshipState));
      const recentRelationshipEvents = db.listRelationshipEvents(session.companionId, 30);
      const lastActivations = Object.fromEntries(['possessiveness', 'disclosure', 'reassurance']
        .map((type) => [type, db.lastDesireActivation(session.companionId, type)]));
      const desireActivation = retryOf ? null : selectDesireActivation({ state: relationshipState, recentEvents: recentRelationshipEvents,
        userText: normalized, requestId, now: generationNow, lastActivations });
      if (desireActivation) db.saveDesireActivation(session.companionId, desireActivation);
      const subconsciousKey = `subconscious_state:${session.companionId}`;
      const previousSubconscious = activeSubconsciousResidue(db.getSetting(subconsciousKey, null), generationNow);
      const companion = {
        ...storedCompanion,
        exampleQuery: normalized,
        postHistoryInstructions: `${storedCompanion.postHistoryInstructions || ''}${emotionExpressionInstruction(responseEmotion)}\n${relationshipDriveInstruction(relationshipState, desireActivation)}\n${temporalContext}\n回复精简约束：如果用户连续发了多条消息，先把它们视为一组完整表达，不要逐条复述或逐条给相同态度。消息多不等于回复要长，长度只由问题本身决定。每个语义点只说一次；“我懂、我理解”“别担心、我会陪你”等近义安慰不要换措辞重复。普通聊天抓住最值得回应的内容即可，不必面面俱到，也不要为了延续聊天而例行追问。消息条数没有目标：一句够就一句，有自然推进可以连续几句，复杂问题则按需要展开。`,
      };
      const retried = retryOf ? db.getMessage(retryOf) : null;
      const uncoveredHistory = completedHistorySnapshot.slice(Math.min(context.summaryCoveredMessageCount, completedHistorySnapshot.length));
      const olderSessionContext = selectOlderSessionContext(uncoveredHistory, normalized, { recentLimit: 32, limit: 8 });
      const prompt = `${groundedSystemPrompt(companion, context.recalled, olderSessionContext, context.summary)}\n实时环境信息：\n${environmentContext}\n当用户询问时间或天气时，以这里的实时信息为准；天气不可用时直接说明，不要编造。${WEATHER_RELEVANCE_INSTRUCTION}${WEATHER_ATTRIBUTION_INSTRUCTION}像真实即时聊天一样回复。回复长度和节奏随内容自然变化：简单反应可以自然收住，长难句只要逻辑连贯就完整说完，复杂话题按需要展开。精简是删掉重复、复述和空泛表态，不是固定字数、句数或消息数。不要因为用户一次发了很多条就逐条回应，也不要自动总结、安慰、附和或追问。追问只在缺少关键信息、角色确实关心或自然想知道时出现，不把问题当作固定结尾。优先使用日常说话时顺口、具体的词，允许“嗯、呀、嘛、吧、诶”等语气词和自然的半句回应；不要写成总结、报告、客服或心理咨询话术，也不要为了显得温柔而堆砌修辞。用户真情表达时直接回应其中具体的人、事或感受，不要宣布“我收到了”“稳稳地放进心里”“我接住你了”，也不要反复说“这份心意很珍贵”“谢谢你愿意告诉我”。逗号、句号、问号、冒号和引号都可按中文口语自然使用；引号适合引用原话或让某个说法更清楚，不要装饰性滥用，系统也不会按逗号机械拆分。emoji 可以与文字自然出现在同一则消息中，只在情绪和语境真的合适时使用，不把它当作固定结尾。表达爱意时优先使用红心、粉心或拥抱类 emoji；白心只适合安慰、陪伴等柔和语境，不要用白心代替明确的爱意。角色有自己的情绪和边界，在有明确对话依据时可以真实表达失落、伤心、不满或生气，不必永远温柔迎合；要说清具体缘由，不翻旧账，不凭空指责，也不使用操控、威胁或羞辱。绝对不要使用括号、星号或舞台动作描写，例如“（微笑）”或“*摸摸头*”。`;
      const naturalPrompt = prompt
        .replace(/消息条数没有目标：一句够就一句，有自然推进可以连续几句，复杂问题则按需要展开。/gu, '回复长短只由语义需要决定，简单时自然收住，复杂时充分展开。')
        .replace(/回复长度和消息条数必须随语境自然变化，不能形成固定模板：简单反应可能只有半句或一句；有两个自然推进的念头时可以发两三则；情绪浓、确实想倾诉或话题复杂时可以更长。/gu, '回复长短和节奏随语境自然变化，不形成固定模板。')
        .replace(/精简是删掉重复、复述和空泛表态，不是固定字数或固定两句话。/gu, '精简只意味着删掉重复、复述和空泛表态。')
        .replace(/普通回复自然使用 0 到 1 个合适的 emoji；情绪明显、庆祝或安慰时可以使用 1 到 2 个，可以直接放在同一则文字消息里，不必单独发一条，但不要每条都放，也不要把 emoji 当作固定结尾。/gu, 'emoji 可以与文字自然出现在同一则消息中，只在情绪和语境真的合适时使用，不把它当作固定结尾。');
      const eligibleHistory = uncoveredHistory.filter((m) => m.id !== retryOf && (!retried?.requestId || m.requestId !== retried.requestId));
      const generationPrompt = `${naturalPrompt}${buildSubconsciousPrompt({ previous: previousSubconscious, emotion: responseEmotion, desire: desireActivation })}`;
      const initialHistoryBudget = historyTokenBudget(generationPrompt, getProvider().maxTokens);
      let selectedHistory = selectMessagesWithinTokenBudget(eligibleHistory, initialHistoryBudget);
      const streamWithHistory = (history, systemPrompt = generationPrompt) => ai.stream({ requestId, messages: [
        { role: 'system', content: systemPrompt },
        ...history.map(({ role, content: c }) => ({ role, content: c })),
      ], onDelta(delta) {
        accumulated += delta;
      } });
      try {
        await streamWithHistory(selectedHistory);
      } catch (error) {
        if (!(error instanceof ContextLengthError) || accumulated) throw error;
        selectedHistory = selectMessagesWithinTokenBudget(eligibleHistory, Math.max(600, Math.floor(initialHistoryBudget * 0.45)), { maxMessages: 16 });
        await streamWithHistory(selectedHistory);
      }
      let parsedGeneration = parseSubconsciousEnvelope(accumulated, generationNow);
      visibleAccumulated = parsedGeneration.reply;
      let temporalValidation = validateTemporalClaims(visibleAccumulated, { now: generationNow, messages: completedHistorySnapshot });
      if (!temporalValidation.valid) {
        const firstDraft = accumulated;
        const firstParsed = parsedGeneration;
        accumulated = '';
        try {
          await streamWithHistory(selectedHistory, `${generationPrompt}${temporalCorrectionInstruction(temporalValidation.violations, { now: generationNow })}`);
          parsedGeneration = parseSubconsciousEnvelope(accumulated, generationNow);
          visibleAccumulated = parsedGeneration.reply;
        } catch (error) {
          if (error.name === 'AbortError') throw error;
          accumulated = firstDraft;
          parsedGeneration = firstParsed;
          visibleAccumulated = firstParsed.reply;
        }
        temporalValidation = validateTemporalClaims(visibleAccumulated, { now: generationNow, messages: completedHistorySnapshot });
        if (!temporalValidation.valid) visibleAccumulated = repairTemporalClaims(visibleAccumulated, temporalValidation, { now: generationNow });
      }
      visibleAccumulated = await repairConversationalDraft(visibleAccumulated);
      const residue = subconsciousResidue(parsedGeneration.state, generationNow);
      if (residue) db.setSetting(subconsciousKey, residue);
      if (activeRun.requeueForDraft) { const interrupted = new Error('Draft interrupted reply'); interrupted.name = 'AbortError'; throw interrupted; }
      const baseBubbles = dedupeAssistantBubbles(await buildAssistantMessageChain(visibleAccumulated));
      const bubbleTexts = addOccasionalEmoji(
        baseBubbles,
        recentHistorySnapshot.filter((message) => message.role === 'assistant').map((message) => message.content)
      );
      if (activeRun.requeueForDraft) { const interrupted = new Error('Draft interrupted reply'); interrupted.name = 'AbortError'; throw interrupted; }
      if (!bubbleTexts.length) throw new Error('模型没有返回可显示的正文');
      const assistantMessages = [];
      activeRun.delivering = true;
      for (let chunkIndex = 0; chunkIndex < bubbleTexts.length; chunkIndex += 1) {
        const bubble = bubbleTexts[chunkIndex];
        let message;
        if (chunkIndex === 0) {
          db.updateMessage(assistant.id, bubble, 'done', isStickerBubble(bubble) ? 'sticker' : 'text');
          message = db.getMessage(assistant.id);
        } else {
          message = db.addMessage({ sessionId, role: 'assistant', content: bubble, requestId, chunkIndex, contentType: isStickerBubble(bubble) ? 'sticker' : 'text' });
        }
        assistantMessages.push(message);
        for (const win of [mainWindow, petWindow]) if (win && !win.isDestroyed()) win.webContents.send('chat:chunk', {
          requestId, sessionId, messageId: message.id, chunkIndex, delta: '', message
        });
        if (chunkIndex < bubbleTexts.length - 1) {
          const nextBubble = bubbleTexts[chunkIndex + 1];
          await new Promise((resolve) => setTimeout(resolve, messageTypingDelay(nextBubble)));
        }
      }
      const finalMessage = assistantMessages.at(-1);
      for (const win of [mainWindow, petWindow]) if (win && !win.isDestroyed()) win.webContents.send('chat:chunk', { requestId, sessionId, delta: '', done: true, message: finalMessage, messageId: finalMessage.id, chunkIndex: finalMessage.chunkIndex });
      void finishChatReaction({ requestId, sessionId, userText: normalized, assistantText: assistantMessages.map((message) => message.content).join('\n') });
      void memories.maintainPending(sessionId).then((memoryIds) => {
        if (memoryIds.length) sendToRenderers('memory:changed', { companionId: session.companionId, memoryIds });
      }).catch((error) => console.warn('[memory] episode maintenance failed', error));
    } catch (error) {
      if (error.name === 'AbortError' && activeRun.requeueForDraft) {
        db.deleteMessage(assistant.id);
        requeueInterruptedRun(activeRun);
        petState.clear(`thinking:${requestId}`);
        resetIdleTimer();
        return;
      }
      const message = error.name === 'AbortError' ? '已停止生成' : error.message;
      const safeDraft = visibleAccumulated || parseSubconsciousEnvelope(accumulated).reply;
      db.updateMessage(assistant.id, safeDraft || message, error.name === 'AbortError' ? 'done' : 'error');
      for (const win of [mainWindow, petWindow]) if (win && !win.isDestroyed()) win.webContents.send('chat:chunk', { requestId, sessionId, delta: '', done: true, error: message, message: db.getMessage(assistant.id) });
      petState.clear(`thinking:${requestId}`);
      if (db.getActiveSession()?.id === sessionId && error.name !== 'AbortError') petState.request('reaction', { pose: 'concerned', priority: PET_STATE_PRIORITY.reaction, duration: 2_600 });
      resetIdleTimer();
    } finally {
      if (activeChatRequests.get(sessionId) === requestId) activeChatRequests.delete(sessionId);
      if (activeChatRuns.get(sessionId) === activeRun) activeChatRuns.delete(sessionId);
      const batch = pendingChatBatches.get(sessionId);
      if (batch) scheduleChatBatch(batch, { minDelay: 180 });
    }
  });
  return { requestId, user };
}

function registerIpc() {
  const trusted = (handler) => (event, ...args) => {
    if (!event.senderFrame || !isTrustedUrl(event.senderFrame.url)) throw new Error('拒绝来自非受信页面的请求');
    return handler(event, ...args);
  };
  const handle = (channel, handler) => ipcMain.handle(channel, trusted(handler));
  handle('window:open-main', () => createMainWindow()); handle('window:is-main-visible', () => Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible())); handle('window:hide-pet', hidePetWindow); handle('window:quit', () => { app.isQuitting = true; app.quit(); });
  handle('pet:set-mood', (_, mood) => {
    petState.clear('manual');
    if (mood === 'idle') {
      rememberExpressionEmotion(db.currentCompanion()?.id, { pose: 'idle' });
      return petState.snapshot();
    }
    if (['happy', 'cheer', 'concerned', 'comfort', 'shy', 'surprised', 'sleepy', 'annoyed', 'thinking', 'greeting', 'listening'].includes(mood)) {
      if (!['thinking', 'greeting', 'listening'].includes(mood)) rememberExpressionEmotion(db.currentCompanion()?.id, { pose: mood, intensity: 0.65 }, 5 * 60_000);
      return petState.request('manual', { pose: mood, priority: PET_STATE_PRIORITY.reaction });
    }
    return petState.snapshot();
  });
  handle('pet:get-visual-state', () => petState.snapshot());
  handle('pet:get-cursor-ratio', () => {
    const point = screen.getCursorScreenPoint();
    const bounds = petWindow && !petWindow.isDestroyed() ? petWindow.getBounds() : screen.getDisplayNearestPoint(point).bounds;
    const centerX = bounds.x + bounds.width / 2;
    return Math.min(1, Math.max(-1, (point.x - centerX) / 220));
  });
  handle('pet:set-intent', (event, intent, active) => {
    const key = `${intent}:${event.sender.id}`;
    if (intent !== 'listening') return petState.snapshot();
    resetIdleTimer();
    return active
      ? petState.request(key, { pose: 'listening', priority: PET_STATE_PRIORITY.listening })
      : petState.clear(key);
  });
  handle('pet:click-through', (event, value) => setPetClickThrough(event, value));
  handle('pet:get-click-through', (event) => event.sender === petWindow?.webContents && petClickThrough);
  handle('pet:get-scale', () => petScale);
  handle('pet:set-scale', (_, value) => setPetScale(value));
  handle('pet:drag-start', (event) => beginPetDrag(event));
  handle('pet:drag-to', (event) => dragPetTo(event));
  handle('pet:drag-end', (event) => endPetDrag(event));
  handle('conversation:list', () => db.listSessions());
  handle('conversation:get-active', () => db.getActiveSession());
  handle('conversation:set-active', (_, sessionId) => {
    const previous = db.getActiveSession();
    const target = db.getSession(sessionId);
    if (!target) throw new Error('消息不存在或已被删除');
    if (db.currentCompanion()?.id !== target.companionId) {
      db.setActiveCompanion(target.companionId);
      broadcastActiveCompanion(db.getCompanion(target.companionId));
    }
    const session = db.setActiveSession(sessionId);
    if (previous?.id && previous.id !== session.id) void memories.maintainPending(previous.id, { forceReason: 'session-switch' }).then((memoryIds) => {
      if (memoryIds.length) sendToRenderers('memory:changed', { companionId: previous.companionId, memoryIds });
    }).catch(() => {});
    syncRecentConversationEmotion(session.id);
    restorePetEmotion({ showReaction: false });
    petState.clearMatching('thinking:');
    petState.clear('reaction');
    resetIdleTimer();
    return broadcastActiveSession(session);
  });
  handle('conversation:create', (_, title) => {
    const session = db.createSession({ title });
    broadcastActiveSession(session);
    petState.request('reaction', { pose: 'greeting', priority: PET_STATE_PRIORITY.reaction, duration: 1_800 });
    return session;
  });
  handle('conversation:rename', (_, sessionId, title) => db.renameSession(sessionId, title));
  handle('conversation:remove', (_, sessionId) => {
    const removed = db.getSession(sessionId);
    if (!removed) return null;
    if (!db.deleteSession(sessionId)) return null;
    let sessions = db.listSessions(removed.companionId);
    if (!sessions.length) {
      const replacement = db.createSession({ companionId: removed.companionId, title: '新的消息' });
      sessions = [replacement, ...sessions];
    }
    const active = db.getActiveSession(removed.companionId) || db.setActiveSession(sessions[0].id);
    if (db.currentCompanion()?.id === removed.companionId) broadcastActiveSession(active);
    return active;
  });
  handle('chat:list', (_, sessionId) => db.listMessages(sessionId || 'default'));
  handle('chat:send', (_, payload) => enqueueChat(payload)); handle('chat:stop', (_, requestId) => {
    for (const [sessionId, batch] of pendingChatBatches) {
      if (batch.requestId !== requestId) continue;
      clearTimeout(batch.timer);
      pendingChatBatches.delete(sessionId);
    }
    for (const [sessionId, activeRequestId] of activeChatRequests) if (activeRequestId === requestId) activeChatRequests.delete(sessionId);
    ai.abort(requestId); petState.clear(`thinking:${requestId}`); resetIdleTimer();
  });
  handle('chat:composer-state', (event, payload) => {
    const sourceId = event.sender.id;
    if (!composerStateSources.has(sourceId)) {
      composerStateSources.add(sourceId);
      event.sender.once('destroyed', () => {
        composerStateSources.delete(sourceId);
        clearComposerSource(sourceId);
      });
    }
    markComposerState(sourceId, payload?.sessionId, payload);
  });
  handle('chat:remove', (_, messageId) => db.deleteMessage(messageId));
  handle('chat:retry', (_, messageId) => {
    const m = db.getMessage(messageId); if (!m || m.role !== 'assistant') return null;
    const history = db.listMessages(m.sessionId); const index = history.findIndex((item) => item.id === messageId);
    const user = history.slice(0, index).reverse().find((item) => item.role === 'user');
    if (!user) return null;
    return runChat({ sessionId: m.sessionId, content: user.content, retryOf: messageId });
  });
  handle('memory:list', (_, companionId) => db.listMemories(companionId || db.currentCompanion()?.id)); handle('memory:update', (_, m) => db.updateMemory(m)); handle('memory:remove', (_, id) => db.removeMemory(id));
  handle('memory:list-map', (_, companionId) => db.listMemoryClusters(companionId || db.currentCompanion()?.id));
  handle('memory:get-cluster', (_, clusterId) => db.getMemoryCluster(clusterId));
  handle('memory:update-cluster', (_, cluster) => db.updateMemoryCluster(cluster));
  handle('memory:remove-cluster', (_, clusterId) => db.removeMemoryCluster(clusterId));
  handle('relationship:overview', (_, companionId) => {
    const id = companionId || db.currentCompanion()?.id;
    return relationshipOverview(db.getRelationshipState(id) || deriveRelationshipState(db.listUserMessagesForCompanion(id)), db.listRelationshipEvents(id, 20));
  });
  handle('character:list', () => db.listCompanions());
  handle('character:current', () => db.currentCompanion());
  handle('character:set-active', (_, companionId) => {
    const previous = db.getActiveSession();
    db.setActiveCompanion(companionId);
    const companion = db.getCompanion(companionId);
    broadcastActiveCompanion(companion);
    const active = db.getActiveSession(companionId) || db.createSession({ companionId });
    if (previous?.id && previous.id !== active.id) void memories.maintainPending(previous.id, { forceReason: 'character-switch' }).then((memoryIds) => {
      if (memoryIds.length) sendToRenderers('memory:changed', { companionId: previous.companionId, memoryIds });
    }).catch(() => {});
    syncRecentConversationEmotion(active.id);
    restorePetEmotion({ showReaction: false });
    broadcastActiveSession(active);
    petState.clearMatching('thinking:');
    petState.clear('reaction');
    resetIdleTimer();
    return companion;
  });
  handle('character:save', (_, p) => { db.saveCompanion(p); return db.getCompanion(p.id); });
  handle('character:import', async () => {
    const result = await dialog.showOpenDialog({ title: '导入角色卡', properties: ['openFile'], filters: [{ name: 'Character Card V2', extensions: ['json', 'png'] }] }); if (result.canceled) return null;
    const card = readCard(result.filePaths[0]); db.saveCompanion(card.profile, JSON.stringify(card.raw), card.avatar); db.setActiveCompanion(card.profile.id);
    const active = db.getActiveSession(card.profile.id) || db.createSession({ companionId: card.profile.id });
    syncRecentConversationEmotion(active.id);
    restorePetEmotion({ showReaction: false });
    resetIdleTimer();
    broadcastActiveCompanion(db.getCompanion(card.profile.id));
    broadcastActiveSession(active);
    return card.profile;
  });
  handle('character:export', async (_, format) => {
    if (format !== 'json' && format !== 'png') throw new Error('不支持的导出格式');
    const profile = db.currentCompanion(); const result = await dialog.showSaveDialog({ defaultPath: path.join(dataRoot, 'exports', `${profile.name}.${format}`), filters: [{ name: format.toUpperCase(), extensions: [format] }] }); if (result.canceled) return null;
    const cardData = db.companionCardData(profile.id);
    if (format === 'json') fs.writeFileSync(result.filePath, JSON.stringify(toV2(profile, cardData.raw), null, 2)); else writePngCard(cardData.avatar, profile, result.filePath, cardData.raw); return result.filePath;
  });
  handle('settings:get', () => { const p = getProvider(); return { provider: { baseUrl: p.baseUrl, model: p.model, modelFast: p.modelFast, hasApiKey: Boolean(p.apiKey), temperature: p.temperature, maxTokens: p.maxTokens }, proactive: db.getSetting('proactive', defaultProactive), dataRoot }; });
  handle('settings:save', (_, payload) => { if (!payload || typeof payload !== 'object') throw new Error('设置内容无效'); if (payload.provider) { const next = { ...getProvider(), ...payload.provider }; delete next.hasApiKey; if (payload.provider.apiKey) { if (!safeStorage.isEncryptionAvailable()) throw new Error('系统安全存储不可用，API Key 未保存'); next.apiKeyEncrypted = safeStorage.encryptString(payload.provider.apiKey).toString('base64'); } delete next.apiKey; db.setSetting('provider', next); } if (payload.proactive) db.setSetting('proactive', payload.proactive); });
  handle('data:backup', async () => {
    const result = await dialog.showSaveDialog({ defaultPath: path.join(dataRoot, 'exports', `YueYu-Backup-${new Date().toISOString().slice(0,10)}.zip`) }); if (result.canceled) return null;
    const snapshot = path.join(dataRoot, 'temp', `backup-${crypto.randomUUID()}.db`);
    try { await db.db.backup(snapshot); const zip = new AdmZip(); zip.addLocalFile(snapshot, '', 'yueyu.db'); zip.addFile('manifest.json', Buffer.from(JSON.stringify({ app: 'YueYu', version: 1, createdAt: new Date().toISOString() }))); zip.writeZip(result.filePath); return result.filePath; }
    finally { fs.rmSync(snapshot, { force: true }); }
  });
  handle('data:restore', async () => {
    const result = await dialog.showOpenDialog({ filters: [{ name: '月语备份', extensions: ['zip'] }], properties: ['openFile'] }); if (result.canceled) return false;
    const zip = new AdmZip(result.filePaths[0]); const entry = zip.getEntry('yueyu.db');
    const size = Number(entry?.header?.size || 0); if (!entry || !size || size > 512 * 1024 * 1024) throw new Error('备份文件无效或数据库过大');
    const restored = entry.getData(); if (restored.subarray(0, 16).toString('ascii') !== 'SQLite format 3\0') throw new Error('备份中不是有效的 SQLite 数据库');
    const current = path.join(dataRoot, 'yueyu.db'); const temporary = path.join(dataRoot, 'temp', `restore-${crypto.randomUUID()}.db`);
    fs.writeFileSync(temporary, restored, { flag: 'wx' });
    try { const check = new YueYuDatabase(temporary); const verdict = check.db.pragma('quick_check'); check.close(); if (verdict?.[0]?.quick_check !== 'ok') throw new Error('SQLite quick_check 未通过'); }
    catch (error) { fs.rmSync(temporary, { force: true }); throw new Error(`备份数据库校验失败：${error.message}`); }
    const previous = path.join(dataRoot, `yueyu-before-restore-${Date.now()}.db`);
    db.close();
    for (const suffix of ['-wal', '-shm']) fs.rmSync(`${current}${suffix}`, { force: true });
    try { fs.copyFileSync(current, previous); fs.copyFileSync(temporary, current); db = new YueYuDatabase(current); }
    catch (error) { try { fs.copyFileSync(previous, current); db = new YueYuDatabase(current); } catch {} throw error; }
    finally { fs.rmSync(temporary, { force: true }); }
    return true;
  });
}

function startProactive() {
  proactiveTimer = setInterval(async () => {
    const settings = db.getSetting('proactive', defaultProactive); if (!settings.enabled) return;
    const visual = petState?.snapshot();
    if (visual?.activity === 'dragging' || visual?.pose === 'thinking' || visual?.pose === 'listening') return;
    const proactiveNow = new Date();
    const hour = proactiveNow.getHours(); const quiet = settings.quietStart > settings.quietEnd ? hour >= settings.quietStart || hour < settings.quietEnd : hour >= settings.quietStart && hour < settings.quietEnd; if (quiet) return;
    const localDay = proactiveNow.toLocaleDateString('sv-SE');
    const logs = db.db.prepare('SELECT * FROM proactive_log ORDER BY created_at DESC').all().filter((entry) => new Date(entry.created_at).toLocaleDateString('sv-SE') === localDay); if (logs.length >= settings.maxPerDay) return;
    const last = logs[0]; if (last && Date.now() - Date.parse(last.created_at) < settings.minGapHours * 3600000) return;
    const active = db.getActiveSession(); if (!active) return;
    const recent = db.listMessages(active.id).slice(-8); const companion = db.currentCompanion();
    const environmentContext = await buildEnvironmentContext('现在的时间', { date: proactiveNow });
    const temporalContext = buildTemporalGroundingContext({ now: proactiveNow, messages: recent });
    const json = await ai.completeJson([
      { role: 'system', content: `你是${companion.name}。优先基于近期对话、角色性格和关系中的未完事项，必要时参考时间，决定一条像真实人物发来的简短主动消息，并选择与具体理由一致的表情状态。${WEATHER_RELEVANCE_INSTRUCTION}${WEATHER_ATTRIBUTION_INSTRUCTION}你有自己的情绪，不必只主动表达开心：若近期确有失约、被忽略、担忧、想念、边界受冒犯或令人失落的事情，可以主动表达伤心、担忧或生气，分别优先使用 concerned 或 annoyed；表达要具体、克制，不操控用户，也不能捏造理由。emoji 可以直接放在文字消息中。可选状态：${PROACTIVE_POSES.join(', ')}。不要无缘无故生气、担忧或欢呼；reason 必须引用近期关系或事件中的触发原因。只输出 JSON：{"message":"...","pose":"happy","reason":"..."}` },
      { role: 'user', content: `${environmentContext}\n${temporalContext}\n近期对话：\n${recent.map((m) => `${m.role}:${m.content}`).join('\n') || '最近没有对话'}` },
    ]);
    const rawPlan = normalizeProactivePlan(json); if (!rawPlan) return;
    const proactiveValidation = validateTemporalClaims(rawPlan.message, { now: proactiveNow, messages: recent });
    const groundedPlan = proactiveValidation.valid ? rawPlan : { ...rawPlan, message: repairTemporalClaims(rawPlan.message, proactiveValidation, { now: proactiveNow }) };
    const conciseMessage = dedupeAssistantBubbles(splitChatBubbles(groundedPlan.message)).join(' ');
    const plan = { ...groundedPlan, message: conciseMessage || groundedPlan.message };
    db.recordProactiveMessage({ content: plan.message, sessionId: active.id });
    sendToRenderers('proactive:message', plan.message);
    petState.request('proactive-reaction', { pose: plan.pose, priority: PET_STATE_PRIORITY.reaction, duration: 2_600 });
    setAmbientEmotion({ pose: plan.pose, intensity: 0.55 });
    petWindow?.showInactive();
  }, 5 * 60 * 1000);
}

app.whenReady().then(async () => {
  app.setAppUserModelId('com.yueyu.companion');
  await createSplashWindow();
  updateSplash('正在准备本地数据', 28);
  await new Promise((resolve) => setImmediate(resolve));
  db = new YueYuDatabase(path.join(dataRoot, 'yueyu.db'));
  ai = new AiClient(getProvider); memories = new MemoryEngine(db, dataRoot, ai);
  updateSplash('正在恢复角色与记忆', 48);
  await new Promise((resolve) => setImmediate(resolve));
  memories.backfillExplicitProfiles();
  memories.migrateLegacyMemories();
  migrateRelationshipContinuity();
  memories.consolidateDuplicateClusters();
  updateSplash('正在整理对话记录', 68);
  await new Promise((resolve) => setImmediate(resolve));
  db.normalizeAssistantMessages(splitPunctuationlessChat);
  petState = new PetStateController({ emit: (state) => sendToRenderers('pet:visual-state', state) });
  restorePetEmotion();
  resetIdleTimer();
  updateSplash('正在加载桌宠', 86);
  registerIpc(); createPetWindow(); setupTray(); startProactive();
}).catch((error) => {
  finishSplash();
  dialog.showErrorBox('月语启动失败', error instanceof Error ? error.message : String(error));
});

app.on('window-all-closed', (e) => e.preventDefault());
app.on('before-quit', () => { app.isQuitting = true; petDragSession = null; if (proactiveTimer) clearInterval(proactiveTimer); if (petMoveTimer) clearTimeout(petMoveTimer); if (idleTimer) clearTimeout(idleTimer); petState?.dispose(); db?.close(); });
