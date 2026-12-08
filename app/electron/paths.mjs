import fs from 'node:fs';
import path from 'node:path';

export function resolveDataRoot(app) {
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  const root = portableDir
    ? path.join(portableDir, 'YueYu-Data')
    : path.resolve(app.getAppPath(), '..', 'data');
  for (const child of ['', 'cache', 'session', 'logs', 'crash', 'temp', 'models', 'exports', 'assets']) {
    fs.mkdirSync(path.join(root, child), { recursive: true });
  }
  app.setPath('userData', root);
  app.setPath('cache', path.join(root, 'cache'));
  app.setPath('sessionData', path.join(root, 'session'));
  app.setPath('logs', path.join(root, 'logs'));
  app.setPath('crashDumps', path.join(root, 'crash'));
  app.setPath('temp', path.join(root, 'temp'));
  return root;
}

export function parseEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) return [];
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    return [[match[1], value]];
  }));
}
