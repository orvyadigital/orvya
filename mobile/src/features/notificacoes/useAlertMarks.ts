import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import type { MenuIcon } from '@/components/Menu';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { plural } from '@/lib/format';
import { haptics } from '@/lib/haptics';
import type { AlertFilter } from './filters';
import { iphone } from './iphone';
import type { AlertRow } from './types';

type Changes = ReadonlyMap<string, AlertRow>;
const NONE: Changes = new Map();
/** Notificações num pedido, nas ações que o servidor faz em lote. */
const BATCH = 500;
/** Pedidos ao mesmo tempo, nas que ele só faz uma a uma. */
const PARALLEL = 4;

/** Lista do servidor com as notificações alteradas aqui no mesmo lugar, já na nova situação. */
export function withChanges(rows: AlertRow[], changes: Changes): AlertRow[] {
  if (!changes.size) return rows;
  const listed = new Set(rows.map((row) => row.id));
  const merged = rows.map((row) => {
    const change = changes.get(row.id);
    // Um novo andamento renova o mesmo aviso, com outra data e não lido: aí vale o que o servidor mandou.
    return change?.createdAt === row.createdAt
      ? { ...row, readAt: change.readAt, important: change.important }
      : row;
  });
  const left = [...changes.values()].filter((row) => !listed.has(row.id));
  return left.length ? [...merged, ...left].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : merged;
}

/** Em lote, a versão vista vai junto, e o aviso que ganhou um andamento depois dela fica como está. */
const sendMany = (action: 'READ' | 'UNREAD' | 'TRASH' | 'RESTORE', rows: AlertRow[]) =>
  api.post('/alerts/bulk', { action, items: rows.map(({ id, createdAt }) => ({ id, createdAt })) });

const requests = {
  // A data vista na tela vai junto: o servidor não marca como lido o andamento que chegou depois dela.
  read: ({ id, createdAt }: AlertRow) => api.post(`/alerts/${id}/read`, { createdAt }),
  unread: ({ id }: AlertRow) => api.post(`/alerts/${id}/unread`),
  important: ({ id }: AlertRow) => api.patch(`/alerts/${id}/important`, { important: true }),
  ordinary: ({ id }: AlertRow) => api.patch(`/alerts/${id}/important`, { important: false }),
  trash: (row: AlertRow) => sendMany('TRASH', [row]),
  restore: (row: AlertRow) => sendMany('RESTORE', [row]),
};
export type AlertAction = keyof typeof requests;
/** As que o servidor faz em lote. */
const BULK: Partial<Record<AlertAction, Parameters<typeof sendMany>[0]>> = {
  read: 'READ',
  unread: 'UNREAD',
  trash: 'TRASH',
  restore: 'RESTORE',
};

export const ACTION_LABELS: Record<AlertAction, { one: string; many: string }> = {
  read: { one: 'Marcar como lida', many: 'Marcar como lidas' },
  unread: { one: 'Marcar como não lida', many: 'Marcar como não lidas' },
  important: { one: 'Marcar como importante', many: 'Marcar como importantes' },
  ordinary: { one: 'Remover dos importantes', many: 'Remover dos importantes' },
  trash: { one: 'Excluir', many: 'Excluir' },
  restore: { one: 'Restaurar', many: 'Restaurar' },
};

/** Desenho de cada ação nos menus. */
export const ACTION_ICONS: Record<AlertAction, MenuIcon> = {
  read: 'envelope-open',
  unread: 'envelope',
  important: 'star',
  ordinary: 'times-circle',
  trash: 'trash-alt',
  restore: 'undo',
};

/** A ação muda alguma coisa nesta notificação. */
export const applies = (action: AlertAction, { readAt, important, trashedAt }: AlertRow) =>
  // Na lixeira, a única ação é tirar de lá.
  trashedAt
    ? action === 'restore'
    : {
        read: !readAt,
        unread: !!readAt,
        important: !important,
        ordinary: important,
        trash: true,
        restore: false,
      }[action];

/** Ações que tiram a notificação da lista aberta. */
type Leaving = 'trash' | 'restore';
const leaves = (action: AlertAction): action is Leaving => action === 'trash' || action === 'restore';
/** O aviso que ganha outro andamento recebe outra data: para a lista, é outro. */
const versionOf = ({ id, createdAt }: AlertRow) => `${id}:${createdAt}`;

type Mark = Partial<Pick<AlertRow, 'readAt' | 'important'>>;
const markOf = (action: Exclude<AlertAction, Leaving>): Mark => {
  if (action === 'read') return { readAt: new Date().toISOString() };
  return action === 'unread' ? { readAt: null } : { important: action === 'important' };
};

/**
 * Lida, não lida e importante. A notificação muda na hora e continua no lugar até a aba ou o filtro (`scope`) mudar, mesmo
 * que saia da lista do servidor, para desfazer com outro toque; se a API recusar, volta como estava.
 */
export function useAlertMarks(rows: AlertRow[], scope: string) {
  const client = useQueryClient();
  const toast = useToast();
  const [changes, setChanges] = useState(NONE);
  /** As que saíram desta lista, para a lixeira ou dela, na hora, sem esperar o servidor. */
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const [current, setCurrent] = useState(scope);
  const [busy, setBusy] = useState(false);
  const pending = useRef(new Set<string>());
  if (current !== scope) {
    setCurrent(scope);
    setChanges(NONE);
    setGone(new Set());
  }

  const refresh = () => client.invalidateQueries({ queryKey: ['alerts'] });
  const reset = () => setChanges(NONE);

  const away = (targets: AlertRow[], out: boolean) =>
    setGone((current) => {
      const next = new Set(current);
      for (const row of targets) {
        if (out) next.add(versionOf(row));
        else next.delete(versionOf(row));
      }
      return next;
    });

  /** Exclui ou restaura uma. Excluir se desfaz pelo próprio aviso, além da lixeira. */
  const move = async (action: Leaving, row: AlertRow) => {
    away([row], true);
    try {
      await requests[action](row);
      if (action === 'trash') void iphone.dismiss(row.id);
      toast.success(action === 'trash' ? 'Notificação movida para a lixeira.' : 'Notificação restaurada.', {
        action: action === 'trash' ? { label: 'Desfazer', onPress: () => void undo(row) } : undefined,
      });
      void refresh();
    } catch (error) {
      away([row], false);
      toast.error(error);
    }
  };
  const undo = async (row: AlertRow) => {
    try {
      await requests.restore(row);
      // Excluir também marca como lida: a que não estava volta a ficar por ler.
      if (!row.readAt) await requests.unread(row);
      away([row], false);
      void refresh();
    } catch (error) {
      toast.error(error);
    }
  };

  const apply = async (action: Exclude<AlertAction, Leaving>, row: AlertRow) => {
    const mark = markOf(action);
    // Leitura e importância são independentes: uma não espera a outra, e a recusa de uma não desfaz a outra.
    const key = `${row.id}:${Object.keys(mark)[0]}`;
    if (pending.current.has(key)) return;
    pending.current.add(key);
    setChanges((map) => new Map(map).set(row.id, { ...(map.get(row.id) ?? row), ...mark }));
    try {
      await requests[action](row);
      if (action === 'read') void iphone.dismiss(row.id);
      void refresh();
    } catch (error) {
      const before: Mark = 'readAt' in mark ? { readAt: row.readAt } : { important: row.important };
      setChanges((map) => {
        const changed = map.get(row.id);
        return changed ? new Map(map).set(row.id, { ...changed, ...before }) : map;
      });
      toast.error(error);
    } finally {
      pending.current.delete(key);
    }
  };

  /** A mesma ação em várias. Devolve as que falharam, que continuam selecionadas. */
  const applyAll = async (action: AlertAction, chosen: AlertRow[]): Promise<string[]> => {
    const targets = chosen.filter((row) => applies(action, row));
    if (busy || !targets.length) return [];
    setBusy(true);
    let sent = 0;
    const progress = () => `${ACTION_LABELS[action].many}… ${sent} de ${targets.length}`;
    const id = toast.loading(progress());
    const failed: string[] = [];
    let reason: unknown;
    const run = async (rows: AlertRow[], request: Promise<unknown>) => {
      try {
        await request;
        if (action === 'read' || action === 'trash') rows.forEach((row) => void iphone.dismiss(row.id));
        if (leaves(action)) away(rows, true);
      } catch (error) {
        failed.push(...rows.map((row) => row.id));
        reason ??= error;
      }
      sent += rows.length;
      toast.loading(progress(), { id });
    };
    const bulk = BULK[action];
    const size = bulk ? BATCH : PARALLEL;
    for (let start = 0; start < targets.length; start += size) {
      const group = targets.slice(start, start + size);
      if (bulk) await run(group, sendMany(bulk, group));
      else await Promise.all(group.map((row) => run([row], requests[action](row))));
    }
    const done = targets.length - failed.length;
    const message = `${done} de ${plural(targets.length, 'registro processado', 'registros processados')}.`;
    if (!failed.length) toast.success(message, { id });
    else if (done)
      toast.warning(message, {
        id,
        description: `${errorMessage(reason)} Os registros com falha continuam selecionados.`,
      });
    else toast.error(reason, { id });
    reset();
    setBusy(false);
    void refresh();
    return failed;
  };

  /** Todas da aba aberta, de uma vez. */
  const markAll = async (read: boolean, filter: Pick<AlertFilter, 'important' | 'category'>) => {
    if (busy) return;
    setBusy(true);
    const id = toast.loading(
      read ? 'Marcando notificações como lidas…' : 'Marcando notificações como não lidas…',
    );
    try {
      await api.post(read ? '/alerts/read-all' : '/alerts/unread-all', filter);
      toast.success(read ? 'Notificações marcadas como lidas.' : 'Notificações marcadas como não lidas.', {
        id,
      });
      reset();
      void refresh();
    } catch (error) {
      toast.error(error, { id });
    } finally {
      setBusy(false);
    }
  };

  return {
    items: withChanges(rows, changes).filter((row) => !gone.has(versionOf(row))),
    busy,
    reset,
    refresh,
    apply,
    move,
    applyAll,
    markAll,
    toggleRead: (row: AlertRow) => {
      haptics.tap();
      void apply(row.readAt ? 'unread' : 'read', row);
    },
    toggleImportant: (row: AlertRow) => {
      haptics.tap();
      void apply(row.important ? 'ordinary' : 'important', row);
    },
  };
}
