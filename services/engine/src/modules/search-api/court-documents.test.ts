import { describe, expect, it, vi } from 'vitest';
import { CourtSession } from './engine/server/publicCourts/session';
import { PUBLIC_SEALED_MESSAGE } from './engine/server/publicCourts/types';

const rows = (last: number, first: number) =>
  Array.from({ length: last - first + 1 }, (_, index) => last - index)
    .map((n) => `<tr id="trEvento${n}"><td>${n}</td><td>09/10/2026 16:46:05</td><td>Ato ${n}</td><td><a href="controlador.php?acao=acessar_documento&doc=${n}" data-doc="d${n}" data-mimetype="html">PET${n}</a></td></tr>`)
    .join('');
const menu = '<a href="controlador.php?acao=sair&hash=1">Sair</a>';
const head = '<table><tr><th>Evento</th><th>Data</th><th>Descrição</th></tr>';
const more = '<a href="controlador.php?acao=processo_selecionar&todos=S&hash=2">Listar todos os eventos</a>';
const pages: string[] = [];
/** Nível de sigilo na capa. */
let level = '';
/** Página do documento, que só traz o endereço do conteúdo, e o conteúdo. */
const viewer = '<script>$.ajax({ url: "controlador.php?acao=acessar_documento_implementacao&doc=1" });</script>';
let opened = viewer;
let content = '';
const fetch = (async (url: URL, init: RequestInit) => {
  pages.push(`${init.method ?? 'GET'} ${url.search}`);
  const body =
    init.method === 'POST'
      ? `${menu}<fieldset id="fldCapa">Capa do Processo 6001234-20.2026.8.16.0021${level}</fieldset>${head}${rows(150, 51)}</table>${more}`
      : /todos=S/.test(url.search)
        ? `${menu}${head}${rows(150, 1)}</table>`
        : /acao=acessar_documento_implementacao/.test(url.search)
          ? content
          : /acao=acessar_documento&/.test(url.search)
            ? opened
            : `${menu}<form action="controlador.php?acao=pesquisa"><input type="text" name="txtNumProcesso" value=""></form>`;
  return new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
}) as never;

vi.mock('./engine/server/publicCourts/config', async (original) => ({
  ...(await original<object>()),
  getPublicCourtConfig: vi.fn(async () => ({ enabled: true, useAccount: true, intervalSeconds: 2, concurrency: 1, maxMovementPages: 60 })),
}));
vi.mock('./engine/server/publicCourts/limiter', () => ({ acquireCourtSlot: vi.fn(async () => ({ release: async () => undefined })) }));
vi.mock('./engine/server/publicCourts/courtAccount', async (original) => ({
  ...(await original<object>()),
  withCourtAccount: vi.fn(async (_key: string, task: (session: CourtSession) => unknown) =>
    task(new CourtSession('https://eproc1g.tjpr.jus.br', { fetch }))),
}));

const { listCourtDocuments, listCourtDocumentsBatch, openCourtDocument } = await import('./engine/server/publicCourts/courtDocuments');
const ref = { system: 'EPROC' as const, grade: 'G1' as const, digits: '60012342020268160021' };

describe('documentos de um evento fora da primeira página do eproc', () => {
  it('são achados nas demais páginas', async () => {
    expect((await listCourtDocuments({ ...ref, sequence: 3 })).map((item) => item.name)).toEqual(['PET3']);
    const batch = await listCourtDocumentsBatch({ ...ref, sequences: [120, 3, 999] });
    expect(batch.map((item) => item.items?.map((entry) => entry.name) ?? null)).toEqual([['PET120'], ['PET3'], null]);
  });
  it('evento da primeira página não pede as outras', async () => {
    pages.length = 0;
    await listCourtDocuments({ ...ref, sequence: 120 });
    expect(pages.some((page) => /todos=S/.test(page))).toBe(false);
  });
});

describe('documento em HTML do eproc', () => {
  const open = () => openCourtDocument({ ...ref, sequence: 120 }, 'd120');
  it('certidão que fala em sistema indisponível abre', async () => {
    content = '<html><body><p>Certifico que o sistema eproc esteve indisponível em 12/12/2026.</p></body></html>';
    const file = await open();
    expect(file.contentType).toBe('text/html; charset=utf-8');
    expect(file.bytes.toString('utf8')).toContain('esteve indisponível');
  });
  it('documento em branco e aviso de manutenção no lugar da página dele continuam sendo queda do tribunal', async () => {
    content = '<html><body></body></html>';
    await expect(open()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    opened = '<h1>Sistema temporariamente indisponível.</h1>';
    await expect(open()).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    opened = viewer;
  });
});

describe('documentos de processo em segredo de justiça', () => {
  it('não são listados nem abertos', async () => {
    level = '<dt>Nível de Sigilo do Processo: </dt><dd>Segredo de Justiça (Nível 1)</dd>';
    pages.length = 0;
    const sealed = { code: 'NOT_FOUND', message: PUBLIC_SEALED_MESSAGE };
    try {
      await expect(listCourtDocuments({ ...ref, sequence: 120 })).rejects.toMatchObject(sealed);
      await expect(listCourtDocumentsBatch({ ...ref, sequences: [120] })).rejects.toMatchObject(sealed);
      await expect(openCourtDocument({ ...ref, sequence: 120 }, 'd120')).rejects.toMatchObject(sealed);
    } finally {
      level = '';
    }
    expect(pages.some((page) => /acessar_documento/.test(page))).toBe(false);
  });
});
