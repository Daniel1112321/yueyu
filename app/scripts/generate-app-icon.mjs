import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const source = path.join(root, 'src', 'assets', 'pixel-companion-idle-v7.png');
const outputDirectory = path.join(root, 'electron', 'assets');
const pngPath = path.join(outputDirectory, 'app-icon.png');
const icoPath = path.join(outputDirectory, 'app-icon.ico');

fs.mkdirSync(outputDirectory, { recursive: true });

const background = Buffer.from(`
  <svg width="256" height="256" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="g" cx="45%" cy="35%" r="70%">
        <stop offset="0" stop-color="#35406f"/>
        <stop offset="1" stop-color="#111936"/>
      </radialGradient>
    </defs>
    <circle cx="128" cy="128" r="120" fill="url(#g)" stroke="#e5a7bb" stroke-width="8"/>
    <circle cx="128" cy="128" r="108" fill="none" stroke="#8d7cc8" stroke-opacity=".6" stroke-width="3"/>
  </svg>
`);

const character = await sharp(source)
  .extract({ left: 0, top: 0, width: 256, height: 256 })
  .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .resize(202, 202, { fit: 'contain', kernel: 'nearest' })
  .png()
  .toBuffer();

const png = await sharp(background)
  .composite([{ input: character, gravity: 'south' }])
  .png()
  .toBuffer();

fs.writeFileSync(pngPath, png);

// Windows Vista and newer accept a PNG payload inside an ICO container.
const header = Buffer.alloc(22);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);
header.writeUInt8(0, 6); // 0 means 256 pixels.
header.writeUInt8(0, 7);
header.writeUInt8(0, 8);
header.writeUInt8(0, 9);
header.writeUInt16LE(1, 10);
header.writeUInt16LE(32, 12);
header.writeUInt32LE(png.length, 14);
header.writeUInt32LE(header.length, 18);
fs.writeFileSync(icoPath, Buffer.concat([header, png]));

console.log(`Generated ${pngPath} and ${icoPath}`);
