import fs from 'node:fs';
import crypto from 'node:crypto';
import extract from 'png-chunks-extract';
import encode from 'png-chunks-encode';
import textChunk from 'png-chunk-text';

function fromV2(card) {
  if (!card || typeof card !== 'object') throw new Error('角色卡内容无效');
  if (card.spec && card.spec !== 'chara_card_v2') throw new Error('仅支持 Character Card V2');
  const d = card.data || card;
  if (!d || typeof d !== 'object' || typeof d.name !== 'string' || !d.name.trim()) throw new Error('角色卡缺少有效名称');
  return {
    id: d.extensions?.yueyu_id || crypto.randomUUID(), name: d.name || '未命名伴侣', creator: d.creator || '',
    description: d.description || '', personality: d.personality || '', scenario: d.scenario || '',
    firstMes: d.first_mes || '你好。', mesExample: d.mes_example || '', systemPrompt: d.system_prompt || '',
    postHistoryInstructions: d.post_history_instructions || '', tags: d.tags || [], extensions: d.extensions || {}
  };
}

export function toV2(profile, original = null) {
  const originalData = original?.data && typeof original.data === 'object' ? original.data : {};
  return { spec: 'chara_card_v2', spec_version: '2.0', data: { ...originalData,
    name: profile.name, description: profile.description, personality: profile.personality, scenario: profile.scenario,
    first_mes: profile.firstMes, mes_example: profile.mesExample || '', creator_notes: '', system_prompt: profile.systemPrompt || '',
    post_history_instructions: profile.postHistoryInstructions || '', alternate_greetings: [], character_book: profile.extensions?.character_book || undefined,
    tags: profile.tags || [], creator: profile.creator || '', character_version: '1.0', extensions: { ...(profile.extensions || {}), yueyu_id: profile.id }
  }};
}

export function readCard(file) {
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > 25 * 1024 * 1024) throw new Error('角色卡文件无效或超过 25 MB');
  const buffer = fs.readFileSync(file);
  if (file.toLowerCase().endsWith('.json')) { const raw = JSON.parse(buffer.toString('utf8')); return { profile: fromV2(raw), raw, avatar: null }; }
  const chunks = extract(buffer); const chara = chunks.find((c) => c.name === 'tEXt' && textChunk.decode(c.data).keyword === 'chara');
  if (!chara) throw new Error('PNG 中没有找到 Character Card V2 数据');
  const raw = JSON.parse(Buffer.from(textChunk.decode(chara.data).text, 'base64').toString('utf8'));
  return { profile: fromV2(raw), raw, avatar: buffer };
}

export function writePngCard(source, profile, output, original = null) {
  if (!source) throw new Error('当前角色没有可用于 PNG 导出的原始头像，请改用 JSON 导出');
  const chunks = extract(source).filter((c) => !(c.name === 'tEXt' && textChunk.decode(c.data).keyword === 'chara'));
  const iend = chunks.findIndex((c) => c.name === 'IEND');
  if (iend < 0) throw new Error('PNG 文件结构无效');
  chunks.splice(iend, 0, textChunk.encode('chara', Buffer.from(JSON.stringify(toV2(profile, original))).toString('base64')));
  fs.writeFileSync(output, Buffer.from(encode(chunks)));
}
