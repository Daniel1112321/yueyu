const port = Number(process.argv[2] || 9333);
const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
const target = targets.find((candidate) => candidate.type === 'page' && candidate.url.includes('mode=pet'));
if (!target?.webSocketDebuggerUrl) throw new Error('No running YueYu pet renderer was found');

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
  if (payload.error) waiter.reject(new Error(payload.error.message));
  else waiter.resolve(payload.result);
});

function command(method, params = {}) {
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const response = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.text || 'Renderer evaluation failed');
  return response.result.value;
}

const initialScale = await evaluate('window.yueyu.pet.getScale()');
// Normalize the native frameless window before measuring. On Windows the first
// BrowserWindow paint can briefly report a 4-DIP non-client rounding residue.
await evaluate(`window.yueyu.pet.setScale(${JSON.stringify(initialScale)})`);
await new Promise((resolve) => setTimeout(resolve, 250));
const initialViewport = await evaluate('({ width: innerWidth, height: innerHeight, pixelRatio: devicePixelRatio })');
await evaluate("document.querySelector('.pet-shell').dispatchEvent(new MouseEvent('mousemove', { bubbles: true }))");
await new Promise((resolve) => setTimeout(resolve, 100));
const transparentRegionPassesThrough = await evaluate('window.yueyu.pet.getClickThrough()');
await evaluate("(() => { const element = document.querySelector('.sprite-pet'); const rect = element.getBoundingClientRect(); element.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: rect.left + 1, clientY: rect.top + 1 })); })()");
await new Promise((resolve) => setTimeout(resolve, 300));
await evaluate("(() => { const element = document.querySelector('.sprite-pet'); const rect = element.getBoundingClientRect(); element.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: rect.left + 1, clientY: rect.top + 1 })); })()");
await new Promise((resolve) => setTimeout(resolve, 100));
const spriteTransparentPixelPassesThrough = await evaluate('window.yueyu.pet.getClickThrough()');
await evaluate("(() => { const element = document.querySelector('.sprite-pet'); const rect = element.getBoundingClientRect(); element.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 })); })()");
await new Promise((resolve) => setTimeout(resolve, 100));
const characterRemainsInteractive = !(await evaluate('window.yueyu.pet.getClickThrough()'));
const changedScale = await evaluate('window.yueyu.pet.setScale(0.8)');
await new Promise((resolve) => setTimeout(resolve, 250));
const changedViewport = await evaluate('({ width: innerWidth, height: innerHeight, pixelRatio: devicePixelRatio })');
await evaluate("window.yueyu.pet.setMood('thinking')");
const thinkingFrames = [];
for (let index = 0; index < 26; index += 1) {
  thinkingFrames.push(await evaluate("document.querySelector('.sprite-pet')?.dataset.frame"));
  await new Promise((resolve) => setTimeout(resolve, 150));
}
const heldChinIndex = thinkingFrames.findIndex((frame) => frame === 'thinking-2');
const thinkingSustainFrames = heldChinIndex >= 0 ? thinkingFrames.slice(heldChinIndex) : [];
await evaluate("window.yueyu.pet.setMood('idle')");
const dragStarted = await evaluate('window.yueyu.pet.beginDrag({ x: 0, y: 0 })');
await evaluate('window.yueyu.pet.dragTo({ x: 40, y: 20 })');
await evaluate('window.yueyu.pet.endDrag()');
await new Promise((resolve) => setTimeout(resolve, 100));
const scaleAfterDrag = await evaluate('window.yueyu.pet.getScale()');
await evaluate(`window.yueyu.pet.setScale(${JSON.stringify(initialScale)})`);
await evaluate('window.yueyu.pet.setClickThrough(false)');
socket.close();

console.log(JSON.stringify({
  initialScale,
  initialViewport,
  transparentRegionPassesThrough,
  spriteTransparentPixelPassesThrough,
  characterRemainsInteractive,
  changedScale,
  changedViewport,
  thinkingFrames,
  dragStarted,
  scaleAfterDrag,
  restoredScale: initialScale,
}, null, 2));

if (changedScale !== 0.8) throw new Error(`Expected scale 0.8, received ${changedScale}`);
if (heldChinIndex < 0 || !thinkingSustainFrames.includes('thinking-3') || thinkingSustainFrames.some((frame) => frame === 'thinking-0' || frame === 'thinking-1')) {
  throw new Error(`Thinking animation raised its hand again after reaching the chin: ${thinkingFrames.join(', ')}`);
}
if (!transparentRegionPassesThrough || !spriteTransparentPixelPassesThrough || !characterRemainsInteractive) throw new Error('Dynamic pet hit testing did not switch click-through state correctly');
if (!dragStarted || scaleAfterDrag !== 0.8) throw new Error(`Dragging changed the pet scale from 0.8 to ${scaleAfterDrag}`);
if (Math.abs(changedViewport.width - initialViewport.width) > 3 || Math.abs(changedViewport.height - initialViewport.height) > 3) {
  throw new Error('Renderer viewport did not preserve its logical layout while scaling');
}
