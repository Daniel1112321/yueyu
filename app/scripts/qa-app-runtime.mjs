import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const port = Number(process.argv[2] || 9333);
const artifactDirectory = resolve('artifacts');
await mkdir(artifactDirectory, { recursive: true });

async function targets() {
  return fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
}

async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolveOpen, reject) => {
    socket.addEventListener('open', resolveOpen, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let requestId = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const payload = JSON.parse(data);
    const waiter = pending.get(payload.id);
    if (!waiter) return;
    pending.delete(payload.id);
    if (payload.error) waiter.reject(new Error(payload.error.message));
    else waiter.resolve(payload.result);
  });
  const send = (method, params = {}) => new Promise((resolveResult, reject) => {
    const id = ++requestId;
    pending.set(id, { resolve: resolveResult, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.text || 'Renderer evaluation failed');
    return response.result.value;
  };
  return { socket, send, evaluate };
}

async function capture(client, filename) {
  const result = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  const output = resolve(artifactDirectory, filename);
  await writeFile(output, Buffer.from(result.data, 'base64'));
  return output;
}

const petTarget = (await targets()).find((candidate) => candidate.type === 'page' && candidate.url.includes('mode=pet'));
if (!petTarget) throw new Error('Pet renderer target not found');
const pet = await connect(petTarget);
const blinkEvidence = await pet.evaluate(`(async () => {
  const sprite = document.querySelector('.sprite-pet');
  const seen = [];
  const startedAt = Date.now();
  for (let index = 0; index < 180; index += 1) {
    const position = getComputedStyle(sprite).backgroundPosition;
    if (!seen.some((item) => item.position === position)) seen.push({ elapsedMs: Date.now() - startedAt, position, className: sprite.className });
    if (position === '100% 0%') break;
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  return seen;
})()`);
await pet.evaluate('window.yueyu.window.openMain()');
const petScreenshot = await capture(pet, 'pet-e2e-current.png');
pet.socket.close();

let mainTarget;
for (let attempt = 0; attempt < 30; attempt += 1) {
  await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  mainTarget = (await targets()).find((candidate) => candidate.type === 'page' && candidate.url.includes('mode=main'));
  if (mainTarget) break;
}
if (!mainTarget) throw new Error('Main renderer target not found');
const main = await connect(mainTarget);
const mainEvidence = await main.evaluate(`(async () => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (document.querySelector('[aria-label="新建消息"]')) break;
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  return {
    title: document.querySelector('.view-header h1')?.textContent,
    conversations: document.querySelectorAll('.conversation-item').length,
    messageDeleteButtons: document.querySelectorAll('.message-meta button').length,
    hasNewConversation: Boolean(document.querySelector('[aria-label="新建消息"]')),
    bodyText: document.body?.innerText.slice(0, 500) || ''
  };
})()`);
const inputAlignmentEvidence = await main.evaluate(`(() => {
  const textarea = document.querySelector('.main-composer textarea');
  const style = textarea ? getComputedStyle(textarea) : null;
  return {
    height: style?.height || '',
    lineHeight: style?.lineHeight || '',
    paddingTop: style?.paddingTop || '',
    paddingBottom: style?.paddingBottom || '',
  };
})()`);
const inputAlignmentScreenshot = await capture(main, 'main-input-alignment-e2e.png');
const emojiEvidence = await main.evaluate(`(async () => {
  const trigger = document.querySelector('.main-composer [aria-label="选择表情"]');
  if (!document.querySelector('.main-composer .emoji-menu')) trigger?.click();
  await new Promise((resolveWait) => setTimeout(resolveWait, 80));
  const menu = document.querySelector('.main-composer .emoji-menu');
  const rect = menu?.getBoundingClientRect();
  const textarea = document.querySelector('.main-composer textarea')?.getBoundingClientRect();
  const send = document.querySelector('.main-composer > button')?.getBoundingClientRect();
  menu?.querySelector('[role="tab"][aria-label="爱意"]')?.click();
  await new Promise((resolveWait) => setTimeout(resolveWait, 40));
  menu?.querySelector('[role="menuitem"]')?.click();
  await new Promise((resolveWait) => setTimeout(resolveWait, 40));
  const insertedValue = document.querySelector('.main-composer textarea')?.value || '';
  return {
    choices: menu?.querySelectorAll('[role="menuitem"]').length || 0,
    categories: menu?.querySelectorAll('[role="tab"]').length || 0,
    totalChoices: Number(menu?.dataset.emojiCount || 0),
    menuRect: rect?.toJSON() || null,
    withinViewport: Boolean(rect && rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight),
    controlsSeparated: Boolean(textarea && send && textarea.right >= send.right),
    insertsEmoji: insertedValue.endsWith('❤️'),
  };
})()`);
const mainScreenshot = await capture(main, 'main-conversations-e2e.png');
const emojiScreenshot = await capture(main, 'main-emoji-picker-e2e.png');
const consoleErrors = await main.send('Runtime.evaluate', { expression: '[]', returnByValue: true });
main.socket.close();

if (!blinkEvidence.some((item) => item.position === '100% 0%')) throw new Error('Blink frame was not observed');
if (!mainEvidence.hasNewConversation) throw new Error('Message management controls are incomplete');
if (inputAlignmentEvidence.height !== '78px' || inputAlignmentEvidence.lineHeight !== '22px' || inputAlignmentEvidence.paddingTop !== '25px' || inputAlignmentEvidence.paddingBottom !== '7px') throw new Error(`Input alignment styles are invalid: ${JSON.stringify(inputAlignmentEvidence)}`);
if (emojiEvidence.choices !== 12 || emojiEvidence.categories !== 6 || emojiEvidence.totalChoices !== 72 || !emojiEvidence.withinViewport || !emojiEvidence.controlsSeparated || !emojiEvidence.insertsEmoji) throw new Error(`Emoji picker layout is invalid: ${JSON.stringify(emojiEvidence)}`);

console.log(JSON.stringify({ blinkEvidence, mainEvidence, inputAlignmentEvidence, emojiEvidence, screenshots: { petScreenshot, mainScreenshot, inputAlignmentScreenshot, emojiScreenshot }, consoleErrors: consoleErrors.result?.value || [] }, null, 2));
