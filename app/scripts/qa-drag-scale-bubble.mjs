const port = Number(process.argv[2] || 9333);
const list = () => fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
const target = (await list()).find((candidate) => candidate.type === 'page' && candidate.url.includes('mode=pet'));
if (!target) throw new Error('Pet renderer target not found');
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
let id = 0; const pending = new Map();
socket.addEventListener('message', ({ data }) => { const payload = JSON.parse(data); const waiter = pending.get(payload.id); if (!waiter) return; pending.delete(payload.id); payload.error ? waiter.reject(new Error(payload.error.message)) : waiter.resolve(payload.result); });
const evaluate = (expression) => new Promise((resolve, reject) => { const requestId = ++id; pending.set(requestId, { resolve: (result) => resolve(result.result.value), reject }); socket.send(JSON.stringify({ id: requestId, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });

await evaluate('window.yueyu.pet.setScale(0.8)');
await new Promise((resolve) => setTimeout(resolve, 150));
const beforeHold = await evaluate('(async () => ({ x: screenX, y: screenY, scale: await window.yueyu.pet.getScale() }))()');
await evaluate('window.yueyu.pet.beginDrag({ x: 0, y: 0 })');
for (let index = 0; index < 30; index += 1) await evaluate('window.yueyu.pet.dragTo({ x: 0, y: 0 })');
await new Promise((resolve) => setTimeout(resolve, 250));
const afterHold = await evaluate('(async () => ({ x: screenX, y: screenY, scale: await window.yueyu.pet.getScale() }))()');
await evaluate('window.yueyu.pet.endDrag()');

const sizes = await evaluate(`(async () => {
  const shell = document.querySelector('.pet-shell');
  shell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 80));
  const options = [...document.querySelectorAll('.pet-size-picker button')].map((button) => button.textContent.trim());
  document.querySelectorAll('.pet-size-picker button')[2].click();
  await new Promise((resolve) => setTimeout(resolve, 120));
  const small = await window.yueyu.pet.getScale();
  shell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 80));
  document.querySelectorAll('.pet-size-picker button')[0].click();
  await new Promise((resolve) => setTimeout(resolve, 120));
  const large = await window.yueyu.pet.getScale();
  await window.yueyu.pet.setScale(0.8);
  return { options, small, large };
})()`);

const menuState = await evaluate(`(async () => {
  await window.yueyu.pet.setScale(0.5);
  await new Promise((resolve) => setTimeout(resolve, 120));
  const shell = document.querySelector('.pet-shell');
  shell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 360));
  const menu = document.querySelector('.pet-menu');
  const stage = document.querySelector('.pet-stage');
  const menuRect = menu?.getBoundingClientRect();
  const stageRect = stage?.getBoundingClientRect();
  const state = {
    right: menu ? getComputedStyle(menu).right : '',
    overlapWithPet: menuRect && stageRect ? menuRect.right - stageRect.left : null,
  };
  menu?.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
  await window.yueyu.pet.setScale(0.8);
  return state;
})()`);

const bubbleState = await evaluate(`(async () => {
  if (!document.querySelector('.pet-bubble')) document.querySelector('.sprite-pet').click();
  await new Promise((resolve) => setTimeout(resolve, 120));
  const bubbleBefore = document.querySelector('.pet-bubble');
  const pet = document.querySelector('.sprite-pet');
  const companion = document.querySelector('.pet-companion');
  const bubbleRect = bubbleBefore.getBoundingClientRect();
  const petRect = pet.getBoundingClientRect();
  const companionStyle = getComputedStyle(companion);
  const visualLeft = Number.parseFloat(companionStyle.getPropertyValue('--pet-visual-left'));
  const scale = Number.parseFloat(companionStyle.getPropertyValue('--pet-scale'));
  const visualGap = bubbleRect.right - (petRect.left + visualLeft * scale);
  const computedRight = getComputedStyle(bubbleBefore).right;
  const bubbleRule = [...document.styleSheets].flatMap((sheet) => {
    try { return [...sheet.cssRules]; } catch { return []; }
  }).find((rule) => rule.selectorText === '.pet-bubble')?.cssText || '';
  document.querySelector('.open-main').click();
  await new Promise((resolve) => setTimeout(resolve, 650));
  const bubble = document.querySelector('.pet-bubble');
  return { hidden: !bubble, visualLeft, scale, visualGap, bubbleRule,
    computedRight, className: bubble?.className || '',
    style: bubble?.getAttribute('style') || '', text: bubble?.textContent || '' };
})()`);
const mainOpened = (await list()).some((candidate) => candidate.type === 'page' && candidate.url.includes('mode=main'));
socket.close();

console.log(JSON.stringify({ beforeHold, afterHold, sizes, menuState, bubbleState, mainOpened }, null, 2));
if (beforeHold.x !== afterHold.x || beforeHold.y !== afterHold.y || afterHold.scale !== 0.8) throw new Error('Holding a scaled pet still caused drift');
if (sizes.options.join('|') !== '大100%|中80%|小50%' || sizes.small !== 0.5 || sizes.large !== 1) throw new Error('Direct size choices failed');
if (menuState.right !== '95px' || menuState.overlapWithPet < 4 || menuState.overlapWithPet > 24) throw new Error(`Small-pet menu is too far from the pet: ${JSON.stringify(menuState)}`);
if (!Number.isFinite(bubbleState.visualLeft) || !bubbleState.bubbleRule.includes('right: calc(') || /(?:^|[;{])\s*left\s*:/.test(bubbleState.bubbleRule)) throw new Error('Bubble is not anchored from the pet visual-left CSS variable');
if (bubbleState.computedRight === 'auto' || bubbleState.visualGap < 0 || bubbleState.visualGap > 12) throw new Error(`Bubble tail missed the current visual left edge by ${bubbleState.visualGap}px`);
if (!bubbleState.hidden || !mainOpened) throw new Error('Opening the full chat did not hide the pet bubble');
