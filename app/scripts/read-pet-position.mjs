const port = Number(process.argv[2] || 9333);
const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
const target = targets.find((candidate) => candidate.type === 'page' && candidate.url.includes('mode=pet'));
if (!target) throw new Error('Pet renderer target not found');
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
socket.addEventListener('message', ({ data }) => {
  const payload = JSON.parse(data);
  if (payload.id !== 1) return;
  console.log(JSON.stringify(payload.result.result.value, null, 2));
  socket.close();
});
socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: '(async () => ({ x: screenX, y: screenY, width: outerWidth, height: outerHeight, scale: await window.yueyu.pet.getScale() }))()', awaitPromise: true, returnByValue: true } }));
