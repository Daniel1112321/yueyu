const port = Number(process.argv[2] || 9333);
const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
const target = targets.find((candidate) => candidate.type === 'page' && candidate.url.includes('mode=pet'));
if (!target) throw new Error('Pet renderer target not found');
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
let id = 0;
const pending = new Map();
socket.addEventListener('message', ({ data }) => {
  const payload = JSON.parse(data); const waiter = pending.get(payload.id); if (!waiter) return;
  pending.delete(payload.id); payload.error ? waiter.reject(new Error(payload.error.message)) : waiter.resolve(payload.result.result.value);
});
const evaluate = (expression) => new Promise((resolve, reject) => {
  const requestId = ++id; pending.set(requestId, { resolve, reject });
  socket.send(JSON.stringify({ id: requestId, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
});

const result = await evaluate(`(async () => {
  await window.yueyu.pet.setMood('listening');
  await new Promise((resolve) => setTimeout(resolve, 500));
  const pet = document.querySelector('.sprite-pet');
  const firstRect = pet.getBoundingClientRect().toJSON();
  const bodyPosition = getComputedStyle(pet).backgroundPosition;
  const overlay = getComputedStyle(pet, '::after');
  const cursorRatio = await window.yueyu.pet.getCursorRatio();
  await new Promise((resolve) => setTimeout(resolve, 500));
  const secondRect = pet.getBoundingClientRect().toJSON();
  await window.yueyu.pet.setMood('idle');
  return { firstRect, secondRect, bodyPosition, cursorRatio, gazeImage: overlay.backgroundImage, gazePosition: overlay.backgroundPosition };
})()`);
socket.close();
console.log(JSON.stringify(result, null, 2));

if (!Number.isFinite(result.cursorRatio) || result.cursorRatio < -1 || result.cursorRatio > 1) throw new Error('Global cursor ratio is invalid');
if (result.bodyPosition !== '50% 0%') throw new Error(`Listening body is not pinned to its fixed frame: ${result.bodyPosition}`);
if (!result.gazeImage || result.gazeImage === 'none') throw new Error('Listening eye overlay is missing');
if (result.firstRect.x !== result.secondRect.x || result.firstRect.y !== result.secondRect.y) throw new Error('Listening translated the pet');
