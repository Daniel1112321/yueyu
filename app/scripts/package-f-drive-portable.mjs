import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const templatePath = path.join(projectRoot, 'node_modules', 'app-builder-lib', 'templates', 'nsis', 'portable.nsi');
const customTemplatePath = path.join(projectRoot, 'build', 'portable-f-drive.nsi');
const originalTemplate = fs.readFileSync(templatePath);
const buildCacheRoot = path.resolve(projectRoot, '..', '.build-cache');
const buildEnv = {
  ...process.env,
  LOCALAPPDATA: path.join(buildCacheRoot, 'local-app-data'),
  ELECTRON_CACHE: path.join(buildCacheRoot, 'electron'),
  ELECTRON_BUILDER_CACHE: path.join(buildCacheRoot, 'electron-builder'),
  TEMP: path.join(buildCacheRoot, 'temp'),
  TMP: path.join(buildCacheRoot, 'temp'),
};
for (const directory of [buildEnv.LOCALAPPDATA, buildEnv.ELECTRON_CACHE, buildEnv.ELECTRON_BUILDER_CACHE, buildEnv.TEMP]) {
  fs.mkdirSync(directory, { recursive: true });
}

const splashResult = spawnSync(process.execPath, [path.join(projectRoot, 'scripts', 'generate-portable-splash.mjs')], {
  cwd: projectRoot, env: buildEnv, stdio: 'inherit', shell: false,
});
if (splashResult.error) throw splashResult.error;
if (splashResult.status !== 0) throw new Error('便携启动加载图生成失败');

try {
  fs.copyFileSync(customTemplatePath, templatePath);
  const command = path.join(projectRoot, 'node_modules', '.bin', 'electron-builder.cmd');
  const result = spawnSync(command, [
    '--win', 'portable', '--x64',
    '--config.electronDist=node_modules/electron/dist',
    '--config.portable.artifactName=YueYu-Portable-0.2.0-${arch}-natural-paced.${ext}',
    '--config.portable.splashImage=build/portable-splash.bmp',
  ], { cwd: projectRoot, env: buildEnv, stdio: 'inherit', shell: true });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  fs.writeFileSync(templatePath, originalTemplate);
}
