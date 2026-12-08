import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(projectRoot, 'build', 'portable-splash.bmp');
const icon = fs.readFileSync(path.join(projectRoot, 'electron', 'assets', 'app-icon.png')).toString('base64');
const width = 640;
const height = 360;
const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <rect width="640" height="360" fill="#0a1023"/>
  <rect x="0" y="0" width="640" height="4" fill="#63d7c6"/>
  <image href="data:image/png;base64,${icon}" x="272" y="54" width="96" height="96"/>
  <text x="320" y="194" text-anchor="middle" fill="#eef3ff" font-family="Microsoft YaHei UI, sans-serif" font-size="34" font-weight="600">月语</text>
  <text x="320" y="235" text-anchor="middle" fill="#aebbd6" font-family="Microsoft YaHei UI, sans-serif" font-size="18">正在准备陪伴空间，请稍候...</text>
  <rect x="100" y="276" width="440" height="6" fill="#27314b"/>
  <rect x="100" y="276" width="286" height="6" fill="#f0b36c"/>
  <text x="320" y="317" text-anchor="middle" fill="#71809f" font-family="Microsoft YaHei UI, sans-serif" font-size="13">首次启动需要解压运行组件，之后会明显更快</text>
</svg>`;

const { data, info } = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const rowSize = Math.ceil((width * 3) / 4) * 4;
const pixelSize = rowSize * height;
const header = Buffer.alloc(54);
header.write('BM', 0, 'ascii');
header.writeUInt32LE(54 + pixelSize, 2);
header.writeUInt32LE(54, 10);
header.writeUInt32LE(40, 14);
header.writeInt32LE(width, 18);
header.writeInt32LE(height, 22);
header.writeUInt16LE(1, 26);
header.writeUInt16LE(24, 28);
header.writeUInt32LE(pixelSize, 34);
const pixels = Buffer.alloc(pixelSize);
for (let y = 0; y < height; y += 1) {
  const sourceRow = height - 1 - y;
  for (let x = 0; x < width; x += 1) {
    const source = (sourceRow * width + x) * info.channels;
    const target = y * rowSize + x * 3;
    pixels[target] = data[source + 2];
    pixels[target + 1] = data[source + 1];
    pixels[target + 2] = data[source];
  }
}
fs.writeFileSync(output, Buffer.concat([header, pixels]));
console.log(`Generated ${output}`);
