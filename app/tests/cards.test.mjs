import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readCard, toV2, writePngCard } from '../electron/cards.mjs';

const created = [];
afterEach(() => { for (const entry of created.splice(0)) fs.rmSync(entry, { recursive: true, force: true }); });

describe('toV2', () => {
  it('maps the internal profile to Character Card V2 without losing extensions', () => {
    const result = toV2({
      id: 'companion-1',
      name: '月瑶',
      description: '温柔但有主见',
      personality: '坦率',
      scenario: '日常陪伴',
      firstMes: '晚上好',
      mesExample: '你好呀',
      creator: 'YueYu',
      tags: ['中文'],
      extensions: { theme: 'moon', character_book: { entries: [] } },
    });

    expect(result.spec).toBe('chara_card_v2');
    expect(result.data.first_mes).toBe('晚上好');
    expect(result.data.extensions).toMatchObject({ theme: 'moon', yueyu_id: 'companion-1' });
    expect(result.data.character_book).toEqual({ entries: [] });
  });

  it('round-trips a PNG Character Card V2 and preserves unknown original fields', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yueyu-card-')); created.push(dir);
    const output = path.join(dir, 'card.png');
    const source = fs.readFileSync(path.resolve('src/assets/pixel-companion-idle-v7.png'));
    const profile = { id: 'card-2', name: '月遥', description: '描述', personality: '温柔', scenario: '日常', firstMes: '晚上好', extensions: {} };
    const original = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '旧名', custom_vendor_field: { retained: true } } };
    writePngCard(source, profile, output, original);
    const imported = readCard(output);
    expect(imported.profile).toMatchObject({ id: 'card-2', name: '月遥', firstMes: '晚上好' });
    expect(imported.raw.data.custom_vendor_field).toEqual({ retained: true });
    expect(imported.avatar.subarray(1, 4).toString()).toBe('PNG');
  });
});
