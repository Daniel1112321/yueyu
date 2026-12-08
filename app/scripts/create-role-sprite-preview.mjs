import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const role = process.argv[2];
if (!role) throw new Error('Usage: node scripts/create-role-sprite-preview.mjs <role>');

const states = ['idle', 'greeting', 'listening', 'thinking', 'happy', 'cheer', 'concerned', 'comfort', 'shy', 'surprised', 'sleepy', 'annoyed'];
const roleDir = path.resolve('src/assets/roles', role);
const outputDir = path.resolve('output');
await fs.mkdir(outputDir, { recursive: true });

const frames = await Promise.all(states.map((state) => sharp(path.join(roleDir, `pixel-companion-${state}-v7.png`))
  .extract({ left: 0, top: 0, width: 256, height: 256 })
  .png()
  .toBuffer()));

await sharp({
  create: { width: 1024, height: 768, channels: 4, background: { r: 22, g: 29, b: 42, alpha: 1 } },
})
  .composite(frames.map((input, index) => ({ input, left: (index % 4) * 256, top: Math.floor(index / 4) * 256 })))
  .png({ compressionLevel: 9 })
  .toFile(path.join(outputDir, `${role}-states-preview.png`));

console.log(`Created output/${role}-states-preview.png`);
