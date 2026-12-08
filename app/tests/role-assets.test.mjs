import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

const themes = ['linche', 'xiazhi', 'suwanqing', 'guxingmian'];
const poses = ['idle', 'greeting', 'listening', 'thinking', 'happy', 'cheer', 'concerned', 'comfort', 'shy', 'surprised', 'sleepy', 'annoyed'];
const assetsRoot = path.resolve('src/assets');

describe('role sprite assets', () => {
  it('provides a complete transparent 3x2 state sheet for every role and pose', async () => {
    const idleHashes = new Set();
    for (const theme of themes) {
      const stateHashes = new Set();
      for (const pose of poses) {
        const file = path.join(assetsRoot, 'roles', theme, `pixel-companion-${pose}-v7.png`);
        expect(fs.existsSync(file), `${theme}/${pose}`).toBe(true);
        const image = sharp(file);
        const metadata = await image.metadata();
        expect(metadata).toMatchObject({ width: 768, height: 512, channels: 4 });
        const stats = await image.stats();
        expect(stats.isOpaque).toBe(false);
        expect(stats.channels[3].max).toBe(255);
        const hash = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
        stateHashes.add(hash);
        if (pose === 'idle') idleHashes.add(hash);

        for (let frame = 0; frame < 6; frame += 1) {
          const { data } = await sharp(file)
            .extract({ left: (frame % 3) * 256, top: Math.floor(frame / 3) * 256, width: 256, height: 256 })
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
          let visiblePixels = 0;
          for (let offset = 3; offset < data.length; offset += 4) {
            if (data[offset] > 16) visiblePixels += 1;
          }
          expect(visiblePixels, `${theme}/${pose}/frame-${frame}`).toBeGreaterThan(1_500);
          expect(visiblePixels, `${theme}/${pose}/frame-${frame}`).toBeLessThan(32_000);
        }
      }
      expect(stateHashes.size, `${theme} distinct state sheets`).toBe(poses.length);
    }
    expect(idleHashes.size).toBe(themes.length);
  });

  it('keeps the feet anchored while idle and greeting frames change', async () => {
    for (const theme of themes) {
      for (const pose of ['idle', 'greeting']) {
        const file = path.join(assetsRoot, 'roles', theme, `pixel-companion-${pose}-v7.png`);
        const anchors = [];
        for (let frame = 0; frame < 6; frame += 1) {
          const { data } = await sharp(file)
            .extract({ left: (frame % 3) * 256, top: Math.floor(frame / 3) * 256, width: 256, height: 256 })
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
          let bottom = -1;
          for (let y = 0; y < 256; y += 1) {
            for (let x = 0; x < 256; x += 1) if (data[(y * 256 + x) * 4 + 3] > 32) bottom = y;
          }
          const footXs = [];
          for (let y = bottom - 18; y <= bottom; y += 1) {
            for (let x = 0; x < 256; x += 1) if (data[(y * 256 + x) * 4 + 3] > 96) footXs.push(x);
          }
          footXs.sort((a, b) => a - b);
          anchors.push({ x: footXs[Math.floor(footXs.length / 2)], y: bottom });
        }
        expect(new Set(anchors.map(({ x }) => x)).size, `${theme}/${pose} horizontal anchor`).toBe(1);
        expect(new Set(anchors.map(({ y }) => y)).size, `${theme}/${pose} ground anchor`).toBe(1);
      }
    }
  });

  it('documents a materially different silhouette and outfit for every role', () => {
    const designs = JSON.parse(fs.readFileSync(path.join(assetsRoot, 'roles', 'designs.json'), 'utf8'));
    expect(Object.keys(designs)).toEqual(themes);
    expect(new Set(themes.map((theme) => designs[theme].silhouette)).size).toBe(themes.length);
    expect(new Set(themes.map((theme) => designs[theme].hair)).size).toBe(themes.length);
    expect(new Set(themes.map((theme) => designs[theme].outfit)).size).toBe(themes.length);
  });
});
