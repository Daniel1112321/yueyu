const port = Number(process.argv[2] || 9334);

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
    if (payload.error) waiter.reject(new Error(payload.error.message));
    else waiter.resolve(payload.result);
  });
  const evaluate = async (expression) => {
    const id = ++requestId;
    const response = await new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
    });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.text || 'Renderer evaluation failed');
    return response.result.value;
  };
  return { socket, evaluate };
}

const petTarget = (await targets()).find((target) => target.type === 'page' && target.url.includes('mode=pet'));
if (!petTarget) throw new Error('No packaged pet renderer found');
const pet = await connect(petTarget);
await pet.evaluate('window.yueyu.window.openMain()');
pet.socket.close();

let mainTarget = null;
for (let attempt = 0; attempt < 30 && !mainTarget; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 200));
  mainTarget = (await targets()).find((target) => target.type === 'page' && target.url.includes('mode=main'));
}
if (!mainTarget) throw new Error('No packaged main renderer found');
const main = await connect(mainTarget);

let composerReady = false;
for (let attempt = 0; attempt < 40 && !composerReady; attempt += 1) {
  composerReady = await main.evaluate("Boolean(document.querySelector('.main-composer textarea'))");
  if (!composerReady) await new Promise((resolve) => setTimeout(resolve, 150));
}
if (!composerReady) throw new Error('Packaged chat composer did not become ready');

const setDraft = (value) => main.evaluate(`(() => {
  const input = document.querySelector('.main-composer textarea');
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  setter.call(input, ${JSON.stringify(value)});
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return input.value;
})()`);

await setDraft('普通测试消息');
await new Promise((resolve) => setTimeout(resolve, 100));
await main.evaluate("document.querySelector('.main-composer > button').click()");
let generationStarted = false;
for (let attempt = 0; attempt < 50 && !generationStarted; attempt += 1) {
  generationStarted = await main.evaluate("document.querySelector('.reply-status > span')?.textContent?.includes('正在回复') || false");
  if (!generationStarted) await new Promise((resolve) => setTimeout(resolve, 150));
}
if (!generationStarted) throw new Error('Ordinary reply did not enter the background generation phase');
await setDraft('我还在继续输入');
await new Promise((resolve) => setTimeout(resolve, 1_200));

const result = await main.evaluate(`(() => ({
  draft: document.querySelector('.main-composer textarea')?.value,
  status: document.querySelector('.reply-status > span')?.textContent || '',
  sendDisabled: document.querySelector('.main-composer > button')?.disabled,
  helper: document.querySelector('.main-composer small')?.textContent || '',
  latestMessages: [...document.querySelectorAll('.message p')].slice(-3).map((node) => node.textContent)
}))()`);
main.socket.close();
console.log(JSON.stringify(result, null, 2));

if (!result.status.includes('在等你把话说完')) throw new Error(`Draft did not hold the ordinary reply: ${result.status}`);
if (result.sendDisabled) throw new Error('Send button became disabled while the user was still typing');
if (!result.latestMessages.includes('普通测试消息')) throw new Error('The queued user message was not rendered');
