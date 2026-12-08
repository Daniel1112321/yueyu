import path from 'node:path';
import sharp from 'sharp';

const args = Object.fromEntries(process.argv.slice(2).map((entry) => {
  const separator = entry.indexOf('=');
  return [entry.slice(0, separator), entry.slice(separator + 1)];
}));

if (!args.role || !args.primary || !args.emotions) {
  throw new Error('Usage: node scripts/build-role-sprites-from-pose-sheets.mjs role=<id> primary=<png> emotions=<png>');
}

const outputDir = path.resolve('src/assets/roles', args.role);
const sheetPaths = { primary: path.resolve(args.primary), emotions: path.resolve(args.emotions) };
const primaryStates = ['listening', 'thinking', 'happy', 'cheer', 'concerned', 'comfort'];
const stateSources = {
  listening: [['primary', 0]],
  thinking: [['primary', 1]],
  happy: [['primary', 2]],
  cheer: [['primary', 3]],
  concerned: [['primary', 4]],
  comfort: [['primary', 5]],
  shy: [['emotions', 0]],
  surprised: [['emotions', 1]],
  sleepy: [['emotions', 2], ['emotions', 4]],
  annoyed: [['emotions', 3], ['emotions', 5]],
};
const stableOffsets = Array.from({ length: 6 }, () => [0, 0]);

for (const [kind, input] of Object.entries(sheetPaths)) {
  const metadata = await sharp(input).metadata();
  if (metadata.width !== 1536 || metadata.height !== 1024) {
    throw new Error(`${kind} sheet must be 1536x1024, got ${metadata.width}x${metadata.height}`);
  }
}

async function extractSprite(kind, index) {
  const cell = await sharp(sheetPaths[kind])
    .extract({ left: (index % 3) * 512, top: Math.floor(index / 3) * 512, width: 512, height: 512 })
    .png()
    .toBuffer();
  const trimmed = await sharp(cell)
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 8 })
    .png()
    .toBuffer({ resolveWithObject: true });
  const scale = Math.min(216 / trimmed.info.width, 226 / trimmed.info.height, 1);
  const width = Math.max(1, Math.round(trimmed.info.width * scale));
  const height = Math.max(1, Math.round(trimmed.info.height * scale));
  return {
    input: await sharp(trimmed.data).resize(width, height, { kernel: sharp.kernel.nearest }).png().toBuffer(),
    width,
    height,
  };
}

for (const [state, sources] of Object.entries(stateSources)) {
  const sprites = await Promise.all(sources.map(([kind, index]) => extractSprite(kind, index)));
  const composites = stableOffsets.map(([dx, dy], frame) => {
    const sprite = sprites[state === 'sleepy' || state === 'annoyed' ? [0, 0, 1, 1, 0, 1][frame] : 0];
    return {
      input: sprite.input,
      left: (frame % 3) * 256 + Math.round((256 - sprite.width) / 2) + dx,
      top: Math.floor(frame / 3) * 256 + 246 - sprite.height + dy,
    };
  });
  await sharp({ create: { width: 768, height: 512, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(composites)
    .png({ compressionLevel: 9 })
    .toFile(path.join(outputDir, `pixel-companion-${state}-v7.png`));
}

console.log(`Built ${primaryStates.length + 4} state sheets for ${args.role}`);
