import path from 'node:path';
import sharp from 'sharp';

const [, , inputArg, outputArg, widthArg = '768', heightArg = '512'] = process.argv;

if (!inputArg || !outputArg) {
  throw new Error('Usage: node scripts/normalize-role-sprite.mjs <input> <output>');
}

const input = path.resolve(inputArg);
const output = path.resolve(outputArg);
const width = Number.parseInt(widthArg, 10);
const height = Number.parseInt(heightArg, 10);

await sharp(input)
  .ensureAlpha()
  .resize(width, height, { fit: 'fill', kernel: sharp.kernel.nearest })
  .png({ compressionLevel: 9 })
  .toFile(output);

const metadata = await sharp(output).metadata();
if (metadata.width !== width || metadata.height !== height || metadata.channels !== 4) {
  throw new Error(`Invalid normalized sprite: ${JSON.stringify(metadata)}`);
}

console.log(`Normalized ${input} -> ${output}`);
