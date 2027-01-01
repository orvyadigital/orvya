import { describe, expect, it } from 'vitest';
import { pairIntegrations } from './integrationPairs';

const o = (key: string) => ({ key, name: `${key} dos escritórios`, description: 'Do Orvya.' });
const d = (type: string) => ({ type, name: `${type} do ODSign`, description: 'Do ODSign.' });

describe('integrações dos dois apps', () => {
  it('junta o mesmo serviço numa linha, antes dos que só um deles usa', () => {
    const rows = pairIntegrations([o('indices'), o('smtp'), o('asaas')], [d('asaas'), d('apple'), d('mail')]);
    expect(rows.map((r) => [r.orvya?.key ?? null, r.odsign?.type ?? null])).toEqual([
      ['smtp', 'mail'],
      ['asaas', 'asaas'],
      ['indices', null],
      [null, 'apple'],
    ]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
  });

  it('o que os dois usam tem nome e descrição que valem para ambos', () => {
    const [both, one] = pairIntegrations([o('asaas'), o('indices')], [d('asaas')]);
    expect([both.name, both.description]).toEqual(['Asaas', 'Cobrança das assinaturas.']);
    expect([one.name, one.description]).toEqual(['indices dos escritórios', 'Do Orvya.']);
  });

  it('sem o ODSign, mostra só as do Orvya, com as palavras dele', () => {
    const asaas = o('asaas');
    expect(pairIntegrations([asaas], [])).toEqual([
      { key: 'orvya:asaas', name: asaas.name, description: asaas.description, orvya: asaas, odsign: null },
    ]);
  });
});
