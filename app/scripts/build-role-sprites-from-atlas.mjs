import path from 'node:path';
import sharp from 'sharp';

const args = Object.fromEntries(
  process.argv.slice(2).map((entry) => {
    const separator = entry.indexOf('=');
    return separator === -1 ? [entry, true] : [entry.slice(0, separator), entry.slice(separator + 1)];
  }),
);

const role = args.role;
const atlasPath = args.atlas && path.resolve(args.atlas);
const outputDir = role && path.resolve('src/assets/roles', role);

if (!role || !atlasPath) {
  throw new Error('Usage: node scripts/build-role-sprites-from-atlas.mjs role=<id> atlas=<alpha.png>');
}

const states = [
  'idle',
  'greeting',
  'listening',
  'thinking',
  'happy',
  'cheer',
  'concerned',
  'comfort',
  'shy',
  'surprised',
  'sleepy',
  'annoyed',
];

const stableOffsets = Array.from({ length: 6 }, () => [0, 0]);

const metadata = await sharp(atlasPath).metadata();
if (metadata.width !== 1536 || metadata.height !== 1024) {
  throw new Error(`Expected a 1536x1024 atlas, got ${metadata.width}x${metadata.height}`);
}

const xEdges = [0, 384, 768, 1152, 1536];
const yRanges = [
  { top: 0, height: 332 },
  { top: 342, height: 318 },
  { top: 666, height: 358 },
];

for (let index = 2; index < states.length; index += 1) {
  const state = states[index];
  const column = index % 4;
  const row = Math.floor(index / 4);
  const cell = await sharp(atlasPath)
    .extract({
      left: xEdges[column],
      top: yRanges[row].top,
      width: xEdges[column + 1] - xEdges[column],
      height: yRanges[row].height,
    })
    .png()
    .toBuffer();
  const extracted = await sharp(cell)
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 8 })
    .png()
    .toBuffer({ resolveWithObject: true });

  const scale = Math.min(216 / extracted.info.width, 226 / extracted.info.height, 1);
  const width = Math.max(1, Math.round(extracted.info.width * scale));
  const height = Math.max(1, Math.round(extracted.info.height * scale));
  const sprite = await sharp(extracted.data)
    .resize(width, height, { kernel: sharp.kernel.nearest })
    .png()
    .toBuffer();
  const composites = stableOffsets.map(([dx, dy], frame) => ({
    input: sprite,
    left: (frame % 3) * 256 + Math.round((256 - width) / 2) + dx,
    top: Math.floor(frame / 3) * 256 + 246 - height + dy,
  }));

  await sharp({
    create: { width: 768, height: 512, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite(composites)
    .png({ compressionLevel: 9 })
    .toFile(path.join(outputDir, `pixel-companion-${state}-v7.png`));
}

console.log(`Built 10 state sheets for ${role} from ${atlasPath}`);
