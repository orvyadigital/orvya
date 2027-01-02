import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { Play, Plus } from '../icons';
import { UiInput, UiTextarea } from '../kit/fields';
import { UiButton } from '../kit/UiButton';
import { LINE, type MenuItem } from '../kit/UiDropdown';
import { UiIconButton } from '../kit/UiIconButton';
import { UiModal } from '../kit/UiModal';
import { UiRowMenu } from '../kit/UiRowMenu';
import { UiSearchInput } from '../kit/UiSearchInput';
import type { SavedCommand } from '../lib/protocol';
import { observer } from '../lib/reactive';
import { READY } from '../lib/ready';
import { matches } from '../lib/text';
import { useCli } from './context';

/** O lugar do comando na lista, pelo conteúdo: ela pode ter sido lida de novo desde que ele apareceu na tela. */
const placeOf = (list: SavedCommand[], c: SavedCommand) =>
  list.findIndex((other) => other.name === c.name && other.command === c.command);
/** A lista com o comando no lugar do antigo; o novo, e o que não está mais nela, entra no começo. */
function placed(list: SavedCommand[], c: SavedCommand, old: SavedCommand | null): SavedCommand[] {
  const at = old ? placeOf(list, old) : -1;
  return at < 0 ? [c, ...list] : list.map((other, i) => (i === at ? c : other));
}
function raised(list: SavedCommand[], c: SavedCommand): SavedCommand[] {
  const at = placeOf(list, c);
  return at < 1 ? list : [...list.slice(0, at - 1), c, list[at - 1], ...list.slice(at + 1)];
}
function without(list: SavedCommand[], c: SavedCommand): SavedCommand[] {
  const at = placeOf(list, c);
  return list.filter((_, i) => i !== at);
}

/** Os comandos guardados no servidor e os prontos do Orvya: um clique escreve no terminal, sem executar; o ▶ executa. */
export const CliCommands = observer(function CliCommands() {
  const cli = useCli();
  const { connection, keeping, fail } = cli;
  const { online } = connection.state;
  const formId = useId();
  const [own, setOwn] = useState<SavedCommand[]>([]);
  const [text, setText] = useState('');
  const [loaded, setLoaded] = useState(false);
  const read = useCallback(async () => {
    const list = await connection.request<SavedCommand[]>('commands');
    setOwn(list);
    setLoaded(true);
    return list;
  }, [connection]);
  // Ao abrir e a cada volta da conexão.
  useEffect(() => {
    if (online) read().catch(fail);
  }, [online, read, fail]);
  /** A lista é de todos os que usam a CLI e vai inteira: cada mudança parte da que está no servidor agora. */
  const change = async (edit: (list: SavedCommand[]) => SavedCommand[]) => {
    const before = await read();
    setOwn(await connection.request<SavedCommand[]>('commands', { items: edit(before), before }));
  };

  const groups = [{ group: 'Guardados', items: own }, ...READY].map((g) => ({
    ...g,
    items: g.items.filter((c) => matches(`${c.name} ${c.command}`, text)),
  }));

  // ---------------------------------------------------------------- guardar e editar
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<SavedCommand>({ name: '', command: '' });
  const [editing, setEditing] = useState<SavedCommand | null>(null);
  const edit = useCallback((command: Partial<SavedCommand>, old: SavedCommand | null = null) => {
    setForm({ name: command.name ?? '', command: command.command ?? '' });
    setEditing(old);
    setOpen(true);
  }, []);
  const kept = keeping.value;
  useEffect(() => {
    if (kept === null) return;
    edit({ command: kept });
    keeping.value = null;
  }, [kept, keeping, edit]);
  const complete = !!form.name.trim() && !!form.command.trim();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!complete || busy) return;
    setBusy(true);
    try {
      await change((list) => placed(list, form, editing));
      setOpen(false);
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };
  const items = (c: SavedCommand): MenuItem[] => {
    const mine = own.includes(c);
    return [
      { label: 'Executar', action: () => cli.launch(c.command) },
      { label: 'Escrever no terminal', action: () => cli.write(c.command) },
      { label: 'Copiar', action: () => void cli.copy(c.command, 'Comando copiado') },
      LINE,
      { label: 'Guardar nos meus', action: () => edit(c), hidden: mine },
      { label: 'Editar', action: () => edit(c, c), hidden: !mine },
      {
        label: 'Subir',
        action: () => void change((list) => raised(list, c)).catch(fail),
        hidden: !mine || own[0] === c,
      },
      {
        label: 'Excluir',
        danger: true,
        hidden: !mine,
        action: () =>
          cli.ask({
            title: `Excluir ${c.name}?`,
            body: ['O comando sai da lista de todos os que usam a CLI deste servidor.'],
            quote: c.command,
            answers: [{ label: 'Excluir', danger: true, run: () => change((list) => without(list, c)) }],
          }),
      },
    ];
  };

  return (
    <>
      <div className="ods-cli-tray">
        <div className="ods-cli-tray-row">
          <UiSearchInput
            value={text}
            onChange={setText}
            className="min-w-0 flex-1"
            placeholder="Pesquisar"
            label="Pesquisar nos comandos"
          />
          <UiButton size="sm" variant="tonal" onClick={() => edit({})}>
            <Plus size={18} />
            Novo
          </UiButton>
        </div>
      </div>
      <div className="ods-cli-list">
        {groups.map((g) => (
          <section
            key={g.group}
            hidden={!(g.items.length || (g.group === 'Guardados' && !text && loaded))}
            aria-label={g.group}
          >
            <h3 className="ods-menu-label">{g.group}</h3>
            {!g.items.length && <p className="ods-menu-note">Guarde aqui os comandos que você mais usa.</p>}
            <ul>
              {g.items.map((c, i) => (
                <li key={i} className="ods-cli-file">
                  <button type="button" className="ods-cli-file-main" onClick={() => cli.write(c.command)}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{c.name}</span>
                      <code className="ods-list-detail truncate">{c.command}</code>
                    </span>
                  </button>
                  <UiIconButton
                    label={`Executar ${c.name}`}
                    tip="Executar"
                    side="left"
                    onClick={() => cli.launch(c.command)}
                  >
                    <Play size={20} />
                  </UiIconButton>
                  <UiRowMenu items={items(c)} label={`Ações para ${c.name}`} />
                </li>
              ))}
            </ul>
          </section>
        ))}
        {text && !groups.some((g) => g.items.length) && (
          <p className="ods-menu-note" role="status">
            Nada encontrado para “{text.trim()}”.
          </p>
        )}
      </div>
      <UiModal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? 'Editar o comando' : 'Guardar um comando'}
        dismissible={!busy}
        footer={
          <>
            <UiButton variant="ghost" disabled={busy} onClick={() => setOpen(false)}>
              Cancelar
            </UiButton>
            <UiButton variant="primary" type="submit" form={formId} loading={busy} disabled={!complete}>
              Salvar
            </UiButton>
          </>
        }
      >
        <form id={formId} className="space-y-6" onSubmit={submit}>
          <UiInput
            value={form.name}
            onChange={(name) => setForm({ ...form, name })}
            label="Nome"
            maxLength={120}
            required
            autofocus
            autoComplete="off"
          />
          <UiTextarea
            value={form.command}
            onChange={(command) => setForm({ ...form, command })}
            label="Comando"
            help="Onde ele muda a cada vez, escreva [[nome]]: a CLI pergunta o valor antes. Não guarde senhas aqui."
            rows={4}
            maxLength={8000}
            required
            spellCheck={false}
            className="font-mono"
          />
        </form>
      </UiModal>
    </>
  );
});
