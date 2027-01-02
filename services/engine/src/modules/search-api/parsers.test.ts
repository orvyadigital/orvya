import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MATTER_ROLE_PAIRS } from '@orvya/shared';
import { describe, expect, it } from 'vitest';
import {
  parseEprocDetail,
  parseEsajDetail,
  parseProjudiDetail,
  parseCaptcha,
  classifyEsajResult,
  fullPartyDocument,
  poleOfRole,
} from './engine/server/publicCourts/parsers';
import { parseRegionalHtml } from './engine/server/publicCourts/regional';
import { parseTjpaResponse } from './engine/server/publicCourts/tjpa';
import { publicProcessSchema } from './engine/server/publicCourts/payload';
import { maskDocument, scrubDocuments } from './engine/server/admin/credentials';
import { parseSearchPage } from './engine/server/jusbr/client';
import { allowedHost, parseDailyListLine } from './engine/server/cnj/dailyList';
import { publicCollectionKey } from './engine/server/publicCourts/shared';
const fixture = (name: string) =>
  readFileSync(join(__dirname, '../../../test/fixtures/search-api', name), 'utf8');
describe('parsers judiciais adaptados do repositório original', () => {
  it('lê capa, partes e andamentos do eproc sem inventar dados', () => {
    const p = parseEprocDetail(fixture('eproc-detail.html'), 'TJPR', '60012342020268160021');
    expect(p.digits).toBe('60012342020268160021');
    expect(p.parties.length).toBeGreaterThan(0);
    expect(p.movements.length).toBeGreaterThan(0);
    expect(p.movementsComplete).toBe(true);
  });
  it('lê os eventos do eproc pela conta, numerados com &nbsp sem ponto e vírgula', () => {
    // Formato da sessão autenticada do TJPR (01/11/2026): `<span>22&nbsp</span>` e `id="trEvento…"`.
    const html = fixture('eproc-detail.html')
      .replace('<tr class="infraTrClara"><td>2</td>', '<tr id="trEvento2" class="infraTrClara"><td ><span style="display:flex;">2&nbsp</span></td>')
      .replace('<tr class="infraTrEscura"><td>1</td>', '<tr id="trEvento1" class="infraTrEscura"><td ><span style="display:flex;">1&nbsp</span></td>');
    const p = parseEprocDetail(html, 'TJPR', '60012342020268160021');
    expect(p.movements.map((m) => m.sequence)).toEqual([2, 1]);
    // Linhas de evento que o leitor não entende falham, em vez de virar histórico vazio e completo.
    expect(() =>
      parseEprocDetail(html.replace(/>(\d)&nbsp</g, '>Ev.$1<'), 'TJPR', '60012342020268160021'),
    ).toThrow(/formato da tabela de eventos/);
  });
  it('lê resultados do e-SAJ e reconhece ausência de processo', () => {
    const p = parseEsajDetail(fixture('esaj-detail.html'), '10001230620228260100');
    expect(p.parties.length).toBeGreaterThan(0);
    expect(p.classe).toBeTruthy();
    expect(classifyEsajResult(fixture('esaj-not-found.html')).kind).toBe('NOT_FOUND');
  });
  it('e-SAJ: a parte do recurso fica no seu polo, no masculino, no feminino e abreviada', () => {
    /** O quadro de partes da página de exemplo, com outros tipos no lugar de "Exeqte", "Exectda" e "Exectdo". */
    const poles = (active: string, passive: string) =>
      parseEsajDetail(
        fixture('esaj-detail.html')
          .replace(/Exeqte&nbsp;/g, `${active}&nbsp;`)
          .replace(/Exectd[ao]&nbsp;/g, `${passive}&nbsp;`),
        '10001230620228260100',
      ).parties.map((party) => party.pole);
    for (const [active, passive] of [
      ['Exeqte', 'Exectdo'],
      ['Agravante', 'Agravada'],
      ['Apelante', 'Apelada'],
      ['Recorrente', 'Recorrido'],
      ['Embargte', 'Embargda'],
      ['Apte/Apdo', 'Apda/Apte'],
    ])
      expect(poles(active, passive), active).toEqual(['ACTIVE', 'ACTIVE', 'PASSIVE', 'PASSIVE']);
    expect(poles('Interessado', 'Representante Legal')).toEqual(['THIRD', 'THIRD', 'THIRD', 'THIRD']);
  });
  it('as qualificações do cadastro têm o mesmo polo nos portais', () => {
    for (const [active, passive] of MATTER_ROLE_PAIRS) {
      expect(poleOfRole(active, 'THIRD'), active).toBe('ACTIVE');
      expect(poleOfRole(passive, 'THIRD'), passive).toBe('PASSIVE');
    }
    for (const role of ['AUTOR(A)', 'EXEQUENTES', 'Assistente de Acusação'])
      expect(poleOfRole(role, 'THIRD'), role).toBe('ACTIVE');
    for (const role of ['RÉU(RÉ)', 'Réu Preso', 'EXECUTADOS', 'Autor do Fato', 'Autoridade coatora'])
      expect(poleOfRole(role, 'THIRD'), role).toBe('PASSIVE');
    for (const role of ['Vítima', '', null]) expect(poleOfRole(role, 'THIRD')).toBe('THIRD');
  });
  it('TJPA e TJSE: o recurso e a execução também têm os dois polos', () => {
    const party = (role: string) =>
      `<partes><nome>${role}</nome><tpparticipacao><detpparticipacao>${role}</detpparticipacao></tpparticipacao></partes>`;
    const answer = parseTjpaResponse(
      `<ns2:dadosProcessoCNJResponse><return><classe>APELAÇÃO</classe><numeroCNJ>0000001-20.2016.8.14.0301</numeroCNJ>${['AGRAVANTE', 'AGRAVADA', 'AUTOR DO FATO', 'VITIMA'].map(party).join('')}<status><resultado>SUCESSO</resultado></status></return></ns2:dadosProcessoCNJResponse>`,
      '00000012020168140301',
    );
    expect(answer.kind === 'PROCESS' && answer.process.parties.map((item) => item.pole)).toEqual(['ACTIVE', 'PASSIVE', 'PASSIVE', 'THIRD']);

    const line = (label: string, value: string) => `<tr><td>${label}:</td><td>${value}</td></tr>`;
    const page = `<table>${line('Processo', '1000123-06.2022.8.26.0100')}${line('Classe', 'Execução')}${line('Réu preso', 'Não')}${line('Exequente', 'Ana')}${line('Executada', 'Bia')}${line('Interessada', 'Caio')}</table>`;
    expect(parseRegionalHtml(page, '10001230620228260100', { court: 'TJSE' }).parties.map((item) => [item.name, item.role, item.pole])).toEqual([
      ['Ana', 'Exequente', 'ACTIVE'],
      ['Bia', 'Executada', 'PASSIVE'],
      ['Caio', 'Interessada', 'THIRD'],
    ]);
  });
  it('TJSE: a data de distribuição da capa não conta como andamento ilegível', () => {
    const line = (...cells: string[]) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;
    const read = (movements: string) =>
      parseRegionalHtml(
        `<table>${line('Processo:', '1000123-06.2022.8.26.0100')}${line('Classe:', 'Execução')}${line('Data de distribuição:', '10/05/2026')}</table><table>${movements}</table>`,
        '10001230620228260100',
        { court: 'TJSE' },
      );
    const process = read(line('24/05/2026 10:00', 'Conclusos') + line('10/05/2026 09:00', 'Distribuído'));
    expect(process.movements.map((movement) => movement.description)).toEqual(['Conclusos', 'Distribuído']);
    expect(process).toMatchObject({ filedAt: '2026-05-10', movementsComplete: true, partialReason: null });
    // Andamento sem o texto continua contando.
    expect(read(line('24/05/2026', 'Conclusos') + line('23/05/2026', ''))).toMatchObject({
      movementsComplete: false, partialReason: '1 andamento sem data ou texto',
    });
  });
  it('preserva sequência, segundos e autoria dos atos do Projudi', () => {
    const p = parseProjudiDetail(fixture('projudi-detail-sintetico.html'), '00350000620258160021');
    expect(p.movements.length).toBeGreaterThan(0);
    expect(p.movements.some((m) => m.sequence !== null)).toBe(true);
    expect(p.movements.some((m) => m.movedBy)).toBe(true);
  });
  it('aceita o CNPJ alfanumérico das partes, inteiro ou mascarado', () => {
    // Exemplo da Receita Federal (IN RFB 2.229/2024).
    expect(fullPartyDocument('12.ABC.345/01DE-35')).toBe('12ABC34501DE35');
    expect(fullPartyDocument('12.ABC.345/01DE-35 - Pessoa Jurídica')).toBe('12ABC34501DE35');
    expect(fullPartyDocument('12.ABC.345/01DE-36')).toBeNull();
    expect(fullPartyDocument('11.222.333/0001-81')).toBe('11222333000181');
    expect(fullPartyDocument('123.456.789-09')).toBe('12345678909');
    const html = fixture('eproc-detail.html').replace('(12.3**************)', '(12.A**************)');
    const p = parseEprocDetail(html, 'TJPR', '60012342020268160021');
    expect(p.parties[0]).toMatchObject({ name: 'COMERCIAL EXEMPLO LTDA', kind: 'COMPANY', documentPrefix: '12A' });
    const party = { ...p.parties[0], document: '12ABC34501DE35' };
    expect(publicProcessSchema.shape.parties.parse([party])[0].document).toBe('12ABC34501DE35');
    expect(maskDocument('12ABC34501DE35')).toBe('12.•••.•••/••••-35');
    expect(scrubDocuments('Usuário 12.ABC.345/01DE-35 recusado')).toBe('Usuário 12.•••.•••/••••-35 recusado');
  });
  it('identifica Turnstile e recusa dados sigilosos no JUS.BR', () => {
    expect(parseCaptcha(fixture('eproc-form-turnstile.html'))?.kind).toBe('TURNSTILE');
    expect(
      parseSearchPage(
        { content: [{ numeroProcesso: '10001230620228260100', nivelSigilo: 1, tramitacoes: [] }] },
        { publicOnly: true },
      ).rows,
    ).toHaveLength(0);
  });
  it('no JUS.BR, a capa sai da tramitação de origem, e não do recurso mais recente no tribunal superior', () => {
    const phase = (sigla: string, grau: string, at: string, [active, passive]: string[]) => ({
      nivelSigilo: 0, tribunal: { sigla }, grau: { sigla: grau }, classe: [{ descricao: `Classe do ${sigla}` }],
      orgaoJulgador: { nome: `Órgão do ${sigla}` }, ultimoMovimento: { dataHora: at, descricao: 'Ato' },
      partes: [{ polo: 'ATIVO', nome: active }, { polo: 'PASSIVO', nome: passive }],
    });
    const origin = phase('TJSP', 'G1', '2025-03-10T10:00:00', ['Autora', 'Banco']);
    const appeal = phase('STJ', 'SUP', '2026-12-01T10:00:00', ['Banco', 'Autora']);
    const read = (numeroProcesso: string, tramitacoes: unknown[], court?: string) =>
      parseSearchPage({ content: [{ numeroProcesso, nivelSigilo: 0, tramitacoes }] }, { publicOnly: true, court }).rows[0];
    const row = read('10001230620228260100', [origin, appeal]);
    expect(row).toMatchObject({ court: { acronym: 'TJSP' }, classe: { name: 'Classe do TJSP' }, division: { name: 'Órgão do TJSP' } });
    expect(row.parties.map((party) => [party.name, party.pole])).toEqual([['Autora', 'ACTIVE'], ['Banco', 'PASSIVE']]);
    // O processo não está parado: o último andamento é o do recurso.
    expect(row.lastMovementAt).toBe('2026-12-01T10:00');
    expect(read('10001230620228260100', [origin, appeal], 'STJ').court.acronym).toBe('STJ');
    expect(read('10001230620228260100', [appeal]).court.acronym).toBe('STJ');
    // Ação do próprio STJ, com recurso ao STF.
    const supreme = phase('STF', 'SUP', '2026-12-20T10:00:00', ['Autora', 'União']);
    expect(read('00000012020263000000', [appeal, supreme]).court.acronym).toBe('STJ');
  });
  it('valida a allowlist do arquivo diário', () => {
    expect(allowedHost(new URL('https://evil.example/file'), [])).toBe(false);
    expect(allowedHost(new URL('http://cnj.jus.br/file'), [])).toBe(false);
    expect(allowedHost(new URL('https://cnj-public.s3-sa-east-1.amazonaws.com/file'), [])).toBe(true);
    expect(allowedHost(new URL('https://user:pass@cnj.jus.br/file'), [])).toBe(false);
  });
  it('reconhece apenas linhas válidas e mantém a identidade da coleta estável', () => {
    expect(parseDailyListLine('[')).toBeNull();
    expect(parseDailyListLine('{broken}')).toBeNull();
    expect(
      parseDailyListLine(
        JSON.stringify({ numeroProcesso: '1000123-06.2022.8.26.0100', operacao: 'ALTERACAO_MOVIM' }),
      )?.digits,
    ).toBe('10001230620228260100');
    expect(publicCollectionKey('TJSP', '123', { b: 2, a: 1 })).toBe(
      publicCollectionKey('TJSP', '123', { a: 1, b: 2 }),
    );
  });
});
