import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CliCommands } from '../components/CliCommands';
import { CliFiles } from '../components/CliFiles';
import { CliContext } from '../components/context';
import { pastedOf } from './clipboard';
import type { Connection } from './connection';
import type { SavedCommand } from './protocol';
import { nextTick, observer, reactive, shallowRef, watch } from './reactive';
import { dateAndTime, matches, parentOf, pastedName, quoted, sizeOf } from './text';
import { createTransfers } from './transfers';
import type { Cli } from './workspace';

afterEach(cleanup);

describe('estado da CLI no React', () => {
  it('a tela acompanha só o que leu, também em listas', async () => {
    const state = reactive({ list: [1], other: 0 });
    const drawn = vi.fn();
    const View = observer(function View() {
      drawn();
      return <p>{state.list.join(', ')}</p>;
    });
    render(<View />);
    await act(async () => void state.list.push(2));
    expect(screen.getByText('1, 2')).toBeTruthy();
    const before = drawn.mock.calls.length;
    await act(async () => void state.other++);
    expect(drawn.mock.calls.length).toBe(before);
  });

  it('o observador junta as mudanças seguidas e para quando mandado', async () => {
    const state = reactive({ n: 0 });
    const seen = vi.fn();
    const stop = watch(() => state.n, seen);
    state.n = 1;
    state.n = 2;
    await nextTick();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen.mock.calls[0].slice(0, 2)).toEqual([2, 0]);
    stop();
    state.n = 3;
    await nextTick();
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('textos da CLI', () => {
  it('protege o caminho para o shell e acha a pasta acima', () => {
    expect(quoted("/tmp/a b'c; rm")).toMatch(/^'.*'$/);
    expect(quoted("a'b")).not.toBe("'a'b'");
    expect(parentOf('/var/log')).toBe('/var');
    expect(parentOf('/var')).toBe('/');
  });
  it('data e hora de Brasília, tamanhos e busca sem acento', () => {
    expect(dateAndTime(Date.UTC(2026, 11, 23, 3, 5) / 1000)).toBe('23/12/2026 às 00:05');
    expect(sizeOf(2048)).toMatch(/2.*KB|2.*KiB/i);
    expect(matches('Situação do serviço', 'situacao')).toBe(true);
  });
});

describe('baixar vários pela CLI', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('o que o navegador recusa continua marcado, com um aviso; o que a pessoa dispensa, não', async () => {
    const entries = ['a', 'b', 'c'].map((name) => ({ name, kind: 'd', size: 0, at: 0, mode: '', owner: '' }));
    const connection = {
      state: { online: false },
      request: async () => ({ path: '/srv', entries, total: 3 }),
    } as unknown as Connection;
    const pick = vi.fn().mockResolvedValueOnce({});
    pick.mockRejectedValueOnce(new DOMException('fechou a janela', 'AbortError'));
    pick.mockRejectedValueOnce(new DOMException('passou tempo demais do clique', 'SecurityError'));
    vi.stubGlobal('showSaveFilePicker', pick);
    const transfers = createTransfers(connection, vi.fn(), () => () => undefined);
    const ui = reactive({ files: { path: '/srv', follow: false, hidden: false } });
    const fail = vi.fn();
    render(
      <CliContext.Provider
        value={{ ui, connection, transfers, fail, session: { value: null } } as unknown as Cli}
      >
        <CliFiles />
      </CliContext.Provider>,
    );
    for (const { name } of entries) fireEvent.click(await screen.findByLabelText(`Selecionar ${name}`));
    fireEvent.click(screen.getByRole('button', { name: 'Baixar' }));
    await waitFor(() => expect(fail).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('1 selecionado')).toBeTruthy();
    expect(screen.getByLabelText('Selecionar c')).toHaveProperty('checked', true);
    expect(transfers.list.map((item) => item.name)).toEqual(['a.tar.gz']);
  });
});

describe('comandos guardados na CLI', () => {
  it('a lista vem com a volta da conexão, e guardar mantém o que outra pessoa guardou', async () => {
    const [mine, theirs, fresh] = ['antigo', 'alheio', 'novo'].map((name) => ({ name, command: 'x' }));
    let saved = [mine];
    const state = reactive({ online: false });
    const request = vi.fn(
      async (_: string, { items }: { items?: SavedCommand[] } = {}) => (saved = items ?? saved),
    );
    const cli = { connection: { state, request }, keeping: shallowRef(null), fail: vi.fn() };
    render(
      <CliContext.Provider value={cli as unknown as Cli}>
        <CliCommands />
      </CliContext.Provider>,
    );
    expect(request).not.toHaveBeenCalled();
    await act(async () => void (state.online = true));
    expect(await screen.findByText('antigo')).toBeTruthy();
    // Com o painel aberto aqui, outra pessoa guarda um comando.
    saved = [theirs, mine];
    fireEvent.click(screen.getByRole('button', { name: 'Novo' }));
    fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: fresh.name } });
    const field = screen.getByLabelText<HTMLTextAreaElement>(/^Comando/);
    fireEvent.change(field, { target: { value: fresh.command } });
    fireEvent.submit(field.form!);
    await waitFor(() => expect(saved).toEqual([fresh, theirs, mine]));
    expect(request).toHaveBeenLastCalledWith('commands', { items: saved, before: [theirs, mine] });
  });
});

describe('colar na CLI', () => {
  const image = new File(['x'], 'image.png', { type: 'image/png' });
  const data = (text: string, ...files: File[]) =>
    ({ getData: () => text, files }) as unknown as DataTransfer;

  it('a imagem copiada vai como arquivo, e o texto como texto', () => {
    expect(pastedOf(data('', image))).toEqual({ text: '', files: [image] });
    expect(pastedOf(data('ls -la'))).toEqual({ text: 'ls -la', files: [] });
  });
  it('o texto do Word ganha da imagem dele, e o arquivo ganha do próprio nome', () => {
    expect(pastedOf(data('um parágrafo', image)).files).toEqual([]);
    expect(pastedOf(data('image.png', image))).toEqual({ text: '', files: [image] });
  });
  it('o nome no servidor não precisa de aspas', () => {
    const name = pastedName('Captura de tela às 10.30 (2).png', 'ab12');
    expect(name).toBe('colado-ab12-Captura-de-tela-as-10.30-2-.png');
    expect(quoted(name)).toBe(name);
  });
});
