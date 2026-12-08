import path from 'node:path';
import sharp from 'sharp';

const [, , inputArg, outputArg = inputArg] = process.argv;
if (!inputArg) throw new Error('Usage: node scripts/stabilize-role-sprite.mjs <input> [output]');

const input = path.resolve(inputArg);
const output = path.resolve(outputArg);
const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
if (info.width !== 768 || info.height !== 512 || info.channels !== 4) {
  throw new Error(`Expected a 768x512 RGBA sheet, got ${info.width}x${info.height}x${info.channels}`);
}

const frames = [];
for (let frame = 0; frame < 6; frame += 1) {
  const left = (frame % 3) * 256;
  const top = Math.floor(frame / 3) * 256;
  const frameBuffer = await sharp(data, { raw: info }).extract({ left, top, width: 256, height: 256 }).png().toBuffer();
  const { data: pixels } = await sharp(frameBuffer).raw().toBuffer({ resolveWithObject: true });
  let bottom = -1;
  for (let y = 0; y < 256; y += 1) {
    for (let x = 0; x < 256; x += 1) if (pixels[(y * 256 + x) * 4 + 3] > 32) bottom = y;
  }
  const footXs = [];
  for (let y = Math.max(0, bottom - 18); y <= bottom; y += 1) {
    for (let x = 0; x < 256; x += 1) if (pixels[(y * 256 + x) * 4 + 3] > 96) footXs.push(x);
  }
  footXs.sort((a, b) => a - b);
  frames.push({ input: frameBuffer, anchorX: footXs[Math.floor(footXs.length / 2)] ?? 128, bottom });
}

const targetX = 128;
const targetBottom = Math.round(frames.map(({ bottom }) => bottom).sort((a, b) => a - b)[2]);
await sharp({ create: { width: 768, height: 512, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite(frames.map(({ input: frameInput, anchorX, bottom }, frame) => ({
    input: frameInput,
    left: (frame % 3) * 256 + targetX - anchorX,
    top: Math.floor(frame / 3) * 256 + targetBottom - bottom,
  })))
  .png({ compressionLevel: 9 })
  .toFile(`${output}.stabilized.png`);

await sharp(`${output}.stabilized.png`).toFile(output);
await import('node:fs/promises').then(({ unlink }) => unlink(`${output}.stabilized.png`));
console.log(`Stabilized ${input}`);
