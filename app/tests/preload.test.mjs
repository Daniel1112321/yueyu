import fs from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

describe('electron preload bridge', () => {
  it('loads the complete API and wires memory change notifications', () => {
    let exposed;
    const ipcRenderer = { invoke: vi.fn(), on: vi.fn(), removeListener: vi.fn(), send: vi.fn() };
    const contextBridge = { exposeInMainWorld: vi.fn((_, api) => { exposed = api; }) };
    const source = fs.readFileSync(new URL('../electron/preload.cjs', import.meta.url), 'utf8');
    vm.runInNewContext(source, {
      require: () => ({ contextBridge, ipcRenderer }), Image: class {},
      document: { addEventListener: vi.fn() }, window: { addEventListener: vi.fn() },
    });
    expect(exposed.memory.onChanged).toBeTypeOf('function');
    const handler = vi.fn();
    const dispose = exposed.memory.onChanged(handler);
    expect(ipcRenderer.on).toHaveBeenCalledWith('memory:changed', expect.any(Function));
    expect(dispose).toBeTypeOf('function');
  });
});
