import path from 'node:path';
import sharp from 'sharp';

const [, , inputArg, outputArg] = process.argv;
if (!inputArg || !outputArg) {
  throw new Error('Usage: node scripts/remove-magenta-chroma.mjs <input> <output>');
}

const input = path.resolve(inputArg);
const output = path.resolve(outputArg);
const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

for (let offset = 0; offset < data.length; offset += 4) {
  const r = data[offset];
  const g = data[offset + 1];
  const b = data[offset + 2];
  const magentaStrength = Math.min(r, b) - g;
  // Only key the bright, flat backdrop. Purple clothing and hair can have a
  // strong magenta component too, but they are substantially darker/greener.
  if (r > 220 && b > 190 && g < 80 && magentaStrength > 140) {
    data[offset + 3] = 0;
  } else if (r > 190 && b > 160 && g < 120 && magentaStrength > 100) {
    const matte = 1 - (magentaStrength - 100) / 40;
    data[offset + 3] = Math.max(0, Math.round(data[offset + 3] * matte));
  }
}

await sharp(data, { raw: info }).png({ compressionLevel: 9 }).toFile(output);
console.log(`Removed magenta chroma: ${input} -> ${output}`);
