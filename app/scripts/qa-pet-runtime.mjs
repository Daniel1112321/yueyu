const targets = await fetch('http://127.0.0.1:9333/json').then((response) => response.json());
const target = targets.find((item) => item.url.includes('mode=pet'));
if (!target) throw new Error('Pet renderer target not found');

const socket = new WebSocket(target.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  const callback = pending.get(message.id);
  if (callback) { pending.delete(message.id); callback(message); }
});
await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
const send = (method, params = {}) => new Promise((resolve) => {
  const id = ++nextId;
  pending.set(id, resolve);
  socket.send(JSON.stringify({ id, method, params }));
});

const evaluated = await send('Runtime.evaluate', {
  expression: `JSON.stringify({
    mode: new URLSearchParams(location.search).get('mode'),
    pet: Boolean(document.querySelector('.sprite-pet')),
    bubble: Boolean(document.querySelector('.pet-bubble')),
    petRect: document.querySelector('.sprite-pet')?.getBoundingClientRect().toJSON(),
    bubbleRect: document.querySelector('.pet-bubble')?.getBoundingClientRect().toJSON(),
    bodyText: document.body.innerText.slice(0, 160)
  })`,
  returnByValue: true
});
console.log(evaluated.result.result.value);

const screenshot = await send('Page.captureScreenshot', {
  format: 'png',
  fromSurface: true,
  captureBeyondViewport: false
});
const { mkdir, writeFile } = await import('node:fs/promises');
const { resolve } = await import('node:path');
const artifactDirectory = resolve('artifacts');
const screenshotPath = resolve(artifactDirectory, 'pet-e2e.png');
await mkdir(artifactDirectory, { recursive: true });
await writeFile(screenshotPath, Buffer.from(screenshot.result.data, 'base64'));
console.log(JSON.stringify({ screenshotPath }));
socket.close();
