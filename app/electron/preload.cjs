const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const PET_INTERACTIVE_SELECTOR = '.pet-bubble, .pet-menu, button:not(.sprite-pet), input, textarea, select, [data-pet-interactive]';
let petDragActive = false;
let petPointerHeld = false;
let petManagedClickThrough = null;
let petLastTarget = null;
let petLastPointer = null;
let petSpritePixels = null;
let petSpriteLoadingUrl = null;

function loadPetSpritePixels(element) {
  const match = getComputedStyle(element).backgroundImage.match(/^url\(["']?(.*?)["']?\)$/);
  const url = match?.[1];
  if (!url || petSpriteLoadingUrl === url || petSpritePixels?.url === url) return;
  petSpriteLoadingUrl = url;
  const image = new Image();
  image.onload = () => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      petSpritePixels = { url, width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
    } catch { petSpritePixels = null; }
    petSpriteLoadingUrl = null;
  };
  image.onerror = () => { petSpriteLoadingUrl = null; };
  image.src = url;
}

function isOpaqueSpritePixel(element, event) {
  loadPetSpritePixels(element);
  if (!petSpritePixels || !Number.isFinite(event?.clientX) || !Number.isFinite(event?.clientY)) return true;
  const rect = element.getBoundingClientRect();
  let localX = event.clientX - rect.left;
  const localY = event.clientY - rect.top;
  if (localX < 0 || localY < 0 || localX >= rect.width || localY >= rect.height) return false;
  if (Number.parseFloat(getComputedStyle(element).getPropertyValue('--frame-flip')) < 0) localX = rect.width - localX - 0.001;
  const [positionX = '0%', positionY = '0%'] = element.style.backgroundPosition.split(/\s+/);
  const xPercent = Number.parseFloat(positionX) / 100 || 0;
  const yPercent = Number.parseFloat(positionY) / 100 || 0;
  const [sizeX = '100%', sizeY = '100%'] = element.style.backgroundSize.split(/\s+/);
  const renderedWidth = rect.width * (Number.parseFloat(sizeX) / 100 || 1);
  const renderedHeight = rect.height * (Number.parseFloat(sizeY) / 100 || 1);
  const sourceX = Math.floor((localX - (rect.width - renderedWidth) * xPercent) * petSpritePixels.width / renderedWidth);
  const sourceY = Math.floor((localY - (rect.height - renderedHeight) * yPercent) * petSpritePixels.height / renderedHeight);
  if (sourceX < 0 || sourceY < 0 || sourceX >= petSpritePixels.width || sourceY >= petSpritePixels.height) return false;
  return petSpritePixels.data[(sourceY * petSpritePixels.width + sourceX) * 4 + 3] >= 24;
}

function isInteractivePetTarget(target, event) {
  if (!target || typeof target.closest !== 'function') return false;
  const sprite = target.closest('.sprite-pet');
  if (sprite) return isOpaqueSpritePixel(sprite, event);
  return Boolean(target.closest(PET_INTERACTIVE_SELECTOR));
}

function setManagedClickThrough(value) {
  const next = petDragActive || petPointerHeld ? false : Boolean(value);
  if (petManagedClickThrough === next) return;
  petManagedClickThrough = next;
  void ipcRenderer.invoke('pet:click-through', next).catch(() => {});
}

function refreshPetHitTesting(target, event) {
  petLastTarget = target;
  if (Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY)) petLastPointer = { clientX: event.clientX, clientY: event.clientY };
  setManagedClickThrough(!isInteractivePetTarget(target, event));
}

function installPetHitTesting() {
  if (new URLSearchParams(location.search).get('mode') !== 'pet') return;
  document.addEventListener('mousemove', (event) => refreshPetHitTesting(event.target, event), true);
  document.addEventListener('pointerdown', (event) => {
    petPointerHeld = isInteractivePetTarget(event.target, event);
    refreshPetHitTesting(event.target, event);
  }, true);
  document.addEventListener('pointerup', (event) => {
    petPointerHeld = false;
    refreshPetHitTesting(event.target, event);
  }, true);
  document.addEventListener('pointercancel', () => {
    petPointerHeld = false;
    refreshPetHitTesting(petLastTarget, petLastPointer);
  }, true);
  window.addEventListener('blur', () => {
    petPointerHeld = false;
    if (petDragActive) void ipcRenderer.invoke('pet:drag-end').catch(() => {});
    petDragActive = false;
    setManagedClickThrough(true);
  });
}

window.addEventListener('DOMContentLoaded', installPetHitTesting, { once: true });

async function beginPetDrag(point) {
  setManagedClickThrough(false);
  const started = await ipcRenderer.invoke('pet:drag-start', point);
  petDragActive = Boolean(started);
  return petDragActive;
}

async function endPetDrag() {
  try { return await ipcRenderer.invoke('pet:drag-end'); }
  finally {
    petDragActive = false;
    refreshPetHitTesting(petLastTarget, petLastPointer);
  }
}

contextBridge.exposeInMainWorld('yueyu', {
  window: {
    openMain: invoke('window:open-main'),
    isMainVisible: invoke('window:is-main-visible'),
    hidePet: invoke('window:hide-pet'),
    quit: invoke('window:quit'),
  },
  pet: {
    setMood: invoke('pet:set-mood'),
    getVisualState: invoke('pet:get-visual-state'),
    setIntent: invoke('pet:set-intent'),
    getCursorRatio: invoke('pet:get-cursor-ratio'),
    setClickThrough(value) { petManagedClickThrough = Boolean(value); return ipcRenderer.invoke('pet:click-through', value); },
    getClickThrough: invoke('pet:get-click-through'),
    getScale: invoke('pet:get-scale'),
    setScale: invoke('pet:set-scale'),
    beginDrag: beginPetDrag,
    dragTo: invoke('pet:drag-to'),
    endDrag: endPetDrag,
    onMood(handler) {
      const listener = (_, mood) => handler(mood);
      ipcRenderer.on('pet:mood', listener);
      return () => ipcRenderer.removeListener('pet:mood', listener);
    },
    onVisualState(handler) {
      const listener = (_, state) => handler(state);
      ipcRenderer.on('pet:visual-state', listener);
      return () => ipcRenderer.removeListener('pet:visual-state', listener);
    },
    onProactive(handler) {
      const listener = (_, message) => handler(message);
      ipcRenderer.on('proactive:message', listener);
      return () => ipcRenderer.removeListener('proactive:message', listener);
    },
    onScaleChanged(handler) {
      const listener = (_, scale) => handler(scale);
      ipcRenderer.on('pet:scale-changed', listener);
      return () => ipcRenderer.removeListener('pet:scale-changed', listener);
    },
    onMainOpened(handler) {
      const listener = () => handler();
      ipcRenderer.on('pet:main-opened', listener);
      return () => ipcRenderer.removeListener('pet:main-opened', listener);
    },
    onMainClosed(handler) {
      const listener = () => handler();
      ipcRenderer.on('pet:main-closed', listener);
      return () => ipcRenderer.removeListener('pet:main-closed', listener);
    },
  },
  conversation: {
    list: invoke('conversation:list'),
    create: invoke('conversation:create'),
    rename: invoke('conversation:rename'),
    remove: invoke('conversation:remove'),
    getActive: invoke('conversation:get-active'),
    setActive: invoke('conversation:set-active'),
    onActiveChanged(handler) {
      const listener = (_, session) => handler(session);
      ipcRenderer.on('conversation:active-changed', listener);
      return () => ipcRenderer.removeListener('conversation:active-changed', listener);
    },
  },
  chat: {
    list: invoke('chat:list'),
    send: invoke('chat:send'),
    stop: invoke('chat:stop'),
    retry: invoke('chat:retry'),
    remove: invoke('chat:remove'),
    setComposerState: invoke('chat:composer-state'),
    onChunk(handler) {
      const listener = (_, payload) => handler(payload);
      ipcRenderer.on('chat:chunk', listener);
      return () => ipcRenderer.removeListener('chat:chunk', listener);
    },
  },
  memory: {
    list: invoke('memory:list'),
    listMap: invoke('memory:list-map'),
    getCluster: invoke('memory:get-cluster'),
    updateCluster: invoke('memory:update-cluster'),
    removeCluster: invoke('memory:remove-cluster'),
    update: invoke('memory:update'),
    remove: invoke('memory:remove'),
    onChanged(handler) {
      const listener = (_, payload) => handler(payload);
      ipcRenderer.on('memory:changed', listener);
      return () => ipcRenderer.removeListener('memory:changed', listener);
    },
  },
  relationship: {
    overview: invoke('relationship:overview'),
    onChanged(handler) {
      const listener = (_, payload) => handler(payload);
      ipcRenderer.on('relationship:changed', listener);
      return () => ipcRenderer.removeListener('relationship:changed', listener);
    },
  },
  character: {
    list: invoke('character:list'),
    current: invoke('character:current'),
    setActive: invoke('character:set-active'),
    save: invoke('character:save'),
    import: invoke('character:import'),
    export: invoke('character:export'),
    onActiveChanged(handler) {
      const listener = (_, profile) => handler(profile);
      ipcRenderer.on('character:active-changed', listener);
      return () => ipcRenderer.removeListener('character:active-changed', listener);
    },
  },
  settings: {
    get: invoke('settings:get'),
    save: invoke('settings:save'),
  },
  data: {
    backup: invoke('data:backup'),
    restore: invoke('data:restore'),
  },
});
