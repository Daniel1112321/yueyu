import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseEnvFile, resolveDataRoot } from '../electron/paths.mjs';

const created = [];

afterEach(() => {
  delete process.env.PORTABLE_EXECUTABLE_DIR;
  for (const directory of created.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

describe('parseEnvFile', () => {
  it('accepts whitespace and quoted values while ignoring invalid lines', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'yueyu-env-'));
    created.push(directory);
    const file = path.join(directory, '.env');
    fs.writeFileSync(file, [
      'api_key = "secret value"',
      "model='fast-model'",
      'base_url=https://example.test/v1',
      '# comment',
      '1INVALID=nope',
      '',
    ].join('\n'));

    expect(parseEnvFile(file)).toEqual({
      api_key: 'secret value',
      model: 'fast-model',
      base_url: 'https://example.test/v1',
    });
  });

  it('returns an empty object for a missing file', () => {
    expect(parseEnvFile(path.join(os.tmpdir(), 'missing-yueyu.env'))).toEqual({});
  });
});

describe('resolveDataRoot', () => {
  it('creates and registers every development data directory', () => {
    const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'yueyu-paths-'));
    const appPath = path.join(sandbox, 'app');
    fs.mkdirSync(appPath);
    created.push(sandbox);
    const setPath = vi.fn();
    const root = resolveDataRoot({ getAppPath: () => appPath, setPath });

    expect(root).toBe(path.resolve(appPath, '..', 'data'));
    for (const child of ['cache', 'session', 'logs', 'crash', 'temp', 'models', 'exports', 'assets']) {
      expect(fs.statSync(path.join(root, child)).isDirectory()).toBe(true);
    }
    expect(setPath).toHaveBeenCalledWith('userData', root);
    expect(setPath).toHaveBeenCalledWith('temp', path.join(root, 'temp'));
  });

  it('uses a sibling YueYu-Data directory in portable mode', () => {
    const portable = fs.mkdtempSync(path.join(os.tmpdir(), 'yueyu-portable-'));
    created.push(portable);
    process.env.PORTABLE_EXECUTABLE_DIR = portable;
    const root = resolveDataRoot({ getAppPath: () => 'unused', setPath: vi.fn() });
    expect(root).toBe(path.join(portable, 'YueYu-Data'));
    created.push(root);
  });
});
