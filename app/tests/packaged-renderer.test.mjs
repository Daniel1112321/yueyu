import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');

describe('packaged Electron renderer', () => {
  it('uses relative Vite assets for file:// pages', () => {
    const config = fs.readFileSync(path.join(root, 'vite.config.mjs'), 'utf8');
    expect(config).toMatch(/base:\s*["']\.\/["']/);
  });

  it('uses a sandbox-compatible CommonJS preload bridge', () => {
    const main = fs.readFileSync(path.join(root, 'electron', 'main.mjs'), 'utf8');
    const preload = fs.readFileSync(path.join(root, 'electron', 'preload.cjs'), 'utf8');
    expect(main).toContain("preload.cjs");
    expect(preload).toContain("require('electron')");
    expect(preload).toContain("contextBridge.exposeInMainWorld('yueyu'");
  });

  it('finds the workspace .env one level above a portable executable', () => {
    const main = fs.readFileSync(path.join(root, 'electron', 'main.mjs'), 'utf8');
    expect(main).toContain("path.resolve(process.env.PORTABLE_EXECUTABLE_DIR, '..', '.env')");
  });

  it('ships a real Windows icon and exposes only trusted IPC handlers', () => {
    const main = fs.readFileSync(path.join(root, 'electron', 'main.mjs'), 'utf8');
    const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    expect(fs.statSync(path.join(root, 'electron', 'assets', 'app-icon.png')).size).toBeGreaterThan(1024);
    expect(fs.statSync(path.join(root, 'electron', 'assets', 'app-icon.ico')).size).toBeGreaterThan(1024);
    expect(packageJson.build.win.icon).toBe('electron/assets/app-icon.ico');
    expect(main.match(/ipcMain\.handle\(/g)).toHaveLength(1);
    expect(main).toContain("const handle = (channel, handler) => ipcMain.handle(channel, trusted(handler))");
  });

  it('uses frameless fixed bounds and automatic transparent hit testing for the pet', () => {
    const main = fs.readFileSync(path.join(root, 'electron', 'main.mjs'), 'utf8');
    const preload = fs.readFileSync(path.join(root, 'electron', 'preload.cjs'), 'utf8');
    expect(main).toMatch(/resizable:\s*false/);
    expect(main).toMatch(/thickFrame:\s*false/);
    expect(main).not.toContain('setAspectRatio(');
    expect(main).not.toContain("petWindow.on('resize'");
    expect(main).toContain('screen.getCursorScreenPoint()');
    expect(main).toContain('nextPetDragPosition(bounds, petDragSession.pointer, point, area)');
    expect(main).toContain('petWindow.webContents.setZoomFactor(1)');
    expect(main).not.toContain('petWindow.webContents.setZoomFactor(nextScale)');
    expect(main).not.toContain('wander');
    expect(main).not.toContain('pet:walk-phase');
    expect(preload).not.toContain('pet:set-wander');
    expect(main).toContain("petWindow.setIgnoreMouseEvents(true, { forward: true })");
    expect(preload).toContain('installPetHitTesting');
    expect(preload).toContain('PET_INTERACTIVE_SELECTOR');
    expect(preload).toContain('isOpaqueSpritePixel');
    expect(preload).toContain("getImageData(0, 0, canvas.width, canvas.height)");
    expect(preload).toContain("getPropertyValue('--frame-flip')");
    expect(preload).toContain("ipcRenderer.invoke('pet:click-through', next)");
    expect(preload).toContain("ipcRenderer.on('pet:main-opened', listener)");
    expect(preload).toContain("ipcRenderer.on('pet:main-closed', listener)");
    expect(preload).toContain("ipcRenderer.on('character:active-changed', listener)");
    expect(main).toContain('saved.placementVersion === 2');
    expect(main).toContain("mainWindow.on('hide'");
  });
});
