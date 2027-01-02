import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Connection, Handlers } from './connection';
import { preferences } from './preferences';
import { TERMINAL } from './protocol';
import { createWorkspace, type Workspace } from './workspace';

/** O prompt com as marcas do shell.bash: depois dele vem o que se digita. */
const PROMPT = '\x1b]133;A\x07root@servidor:/# \x1b]133;B\x07';

/** O terminal é o de verdade, sem ser desenhado; do outro lado da conexão, só o que o teste manda. */
describe('executar um comando na CLI', () => {
  const data = vi.fn();
  let handlers: Handlers;
  let cli: Workspace;

  /** O que o servidor manda a um terminal, até aparecer nele. */
  async function output(text: string, id = 1) {
    handlers.data(TERMINAL, id, new TextEncoder().encode(text));
    await new Promise<void>((drawn) => cli.sessions.get(id)!.term.write('', drawn));
  }
  /** O que foi digitado em cada terminal, na ordem. */
  const sent = () => data.mock.calls.map(([, id, text]) => `${id}: ${text}`);

  beforeEach(async () => {
    data.mockClear();
    // O jsdom não carrega fontes.
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load: async () => [] } });
    const connection = {
      state: { online: true, idle: preferences.idle, keep: preferences.keep },
      listen: (h: Handlers) => void (handlers = h),
      send: vi.fn(),
      data,
    };
    cli = createWorkspace(connection as unknown as Connection, vi.fn());
    const root = { direction: 'row', sizes: [0.5, 0.5], items: [{ id: 1 }, { id: 2 }] };
    handlers.message({
      t: 'attached',
      mark: 'chave',
      layout: { tabs: [{ id: 1, root, active: 1 }], active: 1 },
      terminals: [1, 2],
      server: { host: 'servidor', home: '/root' },
    });
    for (const s of cli.sessions.values()) {
      // Colar passa por um campo que só existe com o terminal desenhado.
      vi.spyOn(s.term, 'paste').mockImplementation((text) => cli.input(s, text));
      await output(PROMPT, s.id);
    }
  });
  afterEach(() => cli.dispose());

  it('com a linha vazia, no terminal em uso; com um programa rodando, numa aba nova', () => {
    cli.run('free -h');
    expect(sent()).toEqual(['1: free -h', '1: \r']);
    handlers.message({ t: 'state', id: 1, process: 'top', folder: '/', busy: true });
    cli.run('uptime');
    expect(cli.layout.tabs).toHaveLength(2);
    expect(sent()).toHaveLength(2);
    expect(cli.questions).toHaveLength(0);
  });

  it('com algo digitado, pergunta antes, e nada se junta ao texto', async () => {
    cli.type('free -h');
    cli.run('free -h'); // o texto escrito ainda não apareceu na tela
    await output('free -h');
    cli.run('uptime');
    expect(cli.questions.map((question) => question.quote)).toEqual(['free -h', 'uptime']);
    expect(cli.layout.tabs).toHaveLength(1);
    void cli.questions[1].answers[0].run('');
    expect(cli.layout.tabs).toHaveLength(2);
    expect(sent()).toEqual(['1: free -h']);
  });

  it('o texto apagado e o terminal limpo deixam a linha vazia', async () => {
    cli.type('ls');
    await output('ls');
    cli.input(cli.session.value!, '\x15');
    await output('\x1b[2D\x1b[K');
    cli.run('uptime');
    await output(`uptime\r\n10:00\r\n${PROMPT}`);
    cli.session.value!.term.clear();
    cli.run('date');
    expect(cli.questions).toHaveLength(0);
    expect(sent().slice(2)).toEqual(['1: uptime', '1: \r', '1: date', '1: \r']);
  });

  it('digitando em todos os painéis, basta um deles com algo digitado', async () => {
    cli.tab.value!.together = true;
    await output('ls /srv', 2);
    cli.run('uptime');
    expect(cli.questions).toHaveLength(1);
    expect(sent()).toEqual([]);
  });
});
