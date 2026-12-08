import { describe, expect, it } from 'vitest';
import { activeSubconsciousResidue, parseSubconsciousEnvelope, subconsciousResidue } from '../electron/subconscious.mjs';

describe('hidden subconscious envelope', () => {
  it('returns only the visible reply and parses a compact state', () => {
    const parsed = parseSubconsciousEnvelope('<latent_state>{"emotion":"curious","activation":0.4,"approach":0.2,"uncertainty":0.8,"impulse":"想追问","userHypothesis":"也许还没说完","expressionBias":"留一点余地"}</latent_state><reply>你慢慢说，我还在听。</reply>');
    expect(parsed.reply).toBe('你慢慢说，我还在听。');
    expect(parsed.state).toMatchObject({ emotion: 'curious', uncertainty: 0.8, userHypothesis: '也许还没说完' });
  });

  it('never persists impulses or guesses in the fading residue', () => {
    const residue = subconsciousResidue({ emotion: 'angry', activation: 0.8, approach: -0.2, uncertainty: 0.5, impulse: '想反驳', userHypothesis: '可能在敷衍' }, new Date('2026-08-05T10:00:00Z'));
    expect(residue).not.toHaveProperty('impulse');
    expect(residue).not.toHaveProperty('userHypothesis');
    expect(activeSubconsciousResidue(residue, new Date('2026-08-05T11:00:00Z'))?.emotion).toBe('angry');
    expect(activeSubconsciousResidue(residue, new Date('2026-08-05T17:00:01Z'))).toBeNull();
  });

  it('strips malformed private tags instead of leaking them', () => {
    expect(parseSubconsciousEnvelope('<latent_state>{"emotion":"calm"}\n不确定，但先问清楚').reply).toBe('');
    expect(parseSubconsciousEnvelope('普通回复').reply).toBe('普通回复');
  });
});
