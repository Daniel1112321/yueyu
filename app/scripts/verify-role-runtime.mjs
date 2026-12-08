const port = Number(process.argv[2] || 9335);
const targets = async () => fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());

async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let requestId = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const payload = JSON.parse(event.data);
    const waiter = pending.get(payload.id);
    if (!waiter) return;
    pending.delete(payload.id);
    if (payload.error) waiter.reject(new Error(payload.error.message)); else waiter.resolve(payload.result);
  });
  const send = async (method, params = {}) => {
    const id = ++requestId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  };
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.text || 'Renderer evaluation failed');
    return response.result.value;
  };
  return { socket, evaluate, send };
}

let petTarget;
for (let attempt = 0; attempt < 50 && !petTarget; attempt += 1) {
  try { petTarget = (await targets()).find((target) => target.type === 'page' && target.url.includes('mode=pet')); } catch {}
  if (!petTarget) await new Promise((resolve) => setTimeout(resolve, 300));
}
if (!petTarget) throw new Error('No packaged pet renderer found');
const pet = await connect(petTarget);
let initialSprite = '';
for (let attempt = 0; attempt < 40 && !initialSprite; attempt += 1) {
  initialSprite = await pet.evaluate("document.querySelector('.sprite-pet') ? getComputedStyle(document.querySelector('.sprite-pet')).backgroundImage : ''");
  if (!initialSprite) await new Promise((resolve) => setTimeout(resolve, 250));
}
if (!initialSprite) throw new Error('Pet sprite did not render');
const apiShape = await pet.evaluate("({ yueyu: Boolean(window.yueyu), windowApi: Boolean(window.yueyu?.window), openMain: typeof window.yueyu?.window?.openMain })");
const openResult = await pet.evaluate("Promise.resolve().then(() => window.yueyu.window.openMain()).then(() => ({ ok: true })).catch((error) => ({ ok: false, error: String(error), stack: error?.stack || '' }))");
if (!openResult.ok) throw new Error(`Opening main window failed: ${openResult.error}\n${openResult.stack}`);

let mainTarget;
for (let attempt = 0; attempt < 40 && !mainTarget; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 250));
  mainTarget = (await targets()).find((target) => target.type === 'page' && target.url.includes('mode=main'));
}
if (!mainTarget) throw new Error('No packaged main renderer found');
const main = await connect(mainTarget);
await new Promise((resolve) => setTimeout(resolve, 1_000));
const profiles = await main.evaluate('window.yueyu.character.list()');
const original = await main.evaluate('window.yueyu.character.current()');
const outputDir = path.resolve('output', 'runtime-roles');
await fs.mkdir(outputDir, { recursive: true });
const runtimeSprites = {};
for (const profile of profiles.filter((item) => item.id !== original.id)) {
  await main.evaluate(`window.yueyu.character.setActive(${JSON.stringify(profile.id)})`);
  await new Promise((resolve) => setTimeout(resolve, 350));
  runtimeSprites[profile.id] = await pet.evaluate("getComputedStyle(document.querySelector('.sprite-pet')).backgroundImage");
  const screenshot = await pet.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  await fs.writeFile(path.join(outputDir, `${profile.id}.png`), Buffer.from(screenshot.data, 'base64'));
}
await main.evaluate(`window.yueyu.character.setActive(${JSON.stringify(original.id)})`);
const birthdayMessages = await main.evaluate(`(async () => {
  const sessions = await window.yueyu.conversation.list();
  const messages = (await Promise.all(sessions.map((session) => window.yueyu.chat.list(session.id)))).flat();
  return messages.filter((message) => message.role === 'user' && message.content.includes('生日')).map((message) => message.content);
})()`);
const birthdayMemories = await main.evaluate(`(async () => (await window.yueyu.memory.list(${JSON.stringify(original.id)})).filter((memory) => memory.content.includes('生日')).map((memory) => memory.content))()`);
await main.evaluate("window.yueyu.character.setActive('companion-linche')");
await new Promise((resolve) => setTimeout(resolve, 600));
const switchedSprite = await pet.evaluate("getComputedStyle(document.querySelector('.sprite-pet')).backgroundImage");
await main.evaluate(`window.yueyu.character.setActive(${JSON.stringify(original.id)})`);
await main.evaluate("document.querySelector('nav button:nth-child(3)')?.click()")
await new Promise((resolve) => setTimeout(resolve, 400));
const scrollbar = await main.evaluate(`(() => {
  const content = document.querySelector('.role-view-content');
  const view = document.querySelector('.role-view');
  if (!content || !view) return null;
  return { contentRight: content.getBoundingClientRect().right, viewRight: view.getBoundingClientRect().right, viewportWidth: innerWidth };
})()`);
const result = {
  profileNames: profiles.map((profile) => profile.name),
  apiShape,
  initialSpriteChangedAfterRoleSwitch: initialSprite !== switchedSprite,
  runtimeSpriteCount: new Set(Object.values(runtimeSprites)).size,
  runtimeScreenshots: Object.keys(runtimeSprites).map((id) => path.join(outputDir, `${id}.png`)),
  birthdayMessages,
  birthdayMemories,
  scrollbar,
};
console.log(JSON.stringify(result, null, 2));
if (profiles.length < 5 || initialSprite === switchedSprite || new Set(Object.values(runtimeSprites)).size !== 4 || (scrollbar && Math.abs(scrollbar.contentRight - scrollbar.viewportWidth) > 2)) process.exit(2);
if (process.argv.includes('--quit')) await main.evaluate('window.yueyu.window.quit(); true');
pet.socket.close(); main.socket.close();
import fs from 'node:fs/promises';
import path from 'node:path';
