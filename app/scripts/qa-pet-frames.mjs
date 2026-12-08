const port = Number(process.argv[2] || 9333);
const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
const target = targets.find((item) => item.url.includes('mode=pet'));
if (!target) throw new Error('Pet renderer target not found');

const socket = new WebSocket(target.webSocketDebuggerUrl);
let nextId = 0;
const pending = new Map();
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data); const callback = pending.get(message.id);
  if (callback) { pending.delete(message.id); callback(message); }
});
await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
const send = (method, params = {}) => new Promise((resolve) => {
  const id = ++nextId; pending.set(id, resolve); socket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression, awaitPromise = false) => {
  const response = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
  if (response.result.exceptionDetails) throw new Error(response.result.exceptionDetails.text || 'Evaluation failed');
  return response.result.result.value;
};
const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const poses = ['idle', 'greeting', 'listening', 'thinking', 'happy', 'cheer', 'concerned', 'comfort', 'shy', 'surprised', 'sleepy', 'annoyed'];
const observations = [];
for (const pose of poses) {
  await evaluate(`window.yueyu.pet.setMood(${JSON.stringify(pose)})`, true);
  await wait(240);
  observations.push(JSON.parse(await evaluate(`(() => {
    const pet = document.querySelector('.sprite-pet'); const style = getComputedStyle(pet);
    return JSON.stringify({ expected: ${JSON.stringify(pose)}, pose: pet.dataset.pose, frame: pet.dataset.frame,
      activity: pet.dataset.activity, backgroundSize: style.backgroundSize,
      frameX: style.getPropertyValue('--frame-x').trim(), frameY: style.getPropertyValue('--frame-y').trim(),
      hasGazeOverlay: pet.classList.contains('gaze-enabled') });
  })()`)));
}
await evaluate("window.yueyu.pet.setMood('idle')", true);
socket.close();

for (const item of observations) {
  if (item.pose !== item.expected || item.activity !== 'stationary' || !item.frame.startsWith(`${item.expected}-`)) {
    throw new Error(`Pose state did not reach renderer: ${JSON.stringify(item)}`);
  }
  if (item.backgroundSize !== '300% 200%' || item.frameX !== '0px' || item.frameY !== '0px') {
    throw new Error(`Pose geometry changed unexpectedly: ${JSON.stringify(item)}`);
  }
  if (['idle', 'listening'].includes(item.pose) !== item.hasGazeOverlay) {
    throw new Error(`Gaze overlay state is wrong: ${JSON.stringify(item)}`);
  }
}
console.log(JSON.stringify({ observations }, null, 2));
