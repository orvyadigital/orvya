import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  CORNER_COUNTER,
  Counter,
  EmptyState,
  Icon,
  IconButton,
  Modal,
  Skeleton,
  StatusDot,
  type StatusTone,
} from '@orvya/ui';
import { api } from '@/lib/api';
import { dateTime, relative } from '@/lib/format';
import { ErrorCard, useSaPerms } from '../ui';
import { ODS_KEY, odsData, openTab, useOdsConnection } from './client';
import { fromOdsign } from './paths';

export interface OdsNotice {
  id: number;
  type: string;
  tone: string;
  title: string;
  body: string | null;
  url: string | null;
  /** O endereço é de fora do ODSign: abre em outra aba. */
  external: boolean;
  read: boolean;
  created_at: string;
}
interface NoticePage {
  items: OdsNotice[];
  next: string | null;
  unread: number;
}

/** Os avisos da equipe do ODSign (filas, segurança, integrações, cobranças): os da própria pessoa, só com a conta dela ligada. */
export function useOdsNotices() {
  const on = useOdsConnection().data?.state === 'on';
  const q = useInfiniteQuery({
    queryKey: [...ODS_KEY, 'notices'],
    queryFn: ({ pageParam, signal }) =>
      api.get<NoticePage>(odsData('/avisos'), pageParam ? { cursor: pageParam } : undefined, { signal }),
    initialPageParam: '',
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: on,
    refetchInterval: 60_000,
  });
  return { ...q, on, items: q.data?.pages.flatMap((page) => page.items) ?? [] };
}

const TONES = ['danger', 'warning', 'success', 'info'];
const dot = (tone: string) => (TONES.includes(tone) ? tone : 'neutral') as StatusTone;

/** Sino do console. */
export function OdsNoticesBell() {
  const q = useOdsNotices();
  const { canOpen } = useSaPerms();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  if (!q.on) return null;
  const unread = q.data?.pages[0]?.unread ?? 0;
  const read = async (ids?: number[]) => {
    await api.post('/superadmin/odsign/notices/read', ids ? { ids } : {}).catch(() => undefined);
    void client.invalidateQueries({ queryKey: [...ODS_KEY, 'notices'] });
  };
  const follow = (notice: OdsNotice) => {
    if (!notice.read) void read([notice.id]);
    if (notice.url && notice.external) return openTab(notice.url);
    const to = fromOdsign(notice.url);
    if (!to || !canOpen(to)) return;
    setOpen(false);
    void navigate(to);
  };
  return (
    <>
      <IconButton
        label="Avisos"
        aria-label={unread ? `Avisos, ${unread} ${unread === 1 ? 'não lido' : 'não lidos'}` : 'Avisos'}
        aria-haspopup="dialog"
        className="relative"
        onClick={() => setOpen(true)}
      >
        <Icon name="bell" />
        {unread > 0 && (
          <span aria-hidden className="pointer-events-none absolute -top-0.5 -right-0.5 z-10 flex">
            <Counter value={unread} tone="danger" solid className={CORNER_COUNTER} />
          </span>
        )}
      </IconButton>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        placement="drawer"
        size="narrow"
        unpadded
        title="Avisos do ODSign"
        headerActions={
          unread > 0 && (
            <Button size="sm" variant="ghost" onClick={() => void read()}>
              Marcar todos como lidos
            </Button>
          )
        }
      >
        {q.isError && !q.data ? (
          <ErrorCard error={q.error} onRetry={q.refetch} />
        ) : q.isPending ? (
          <div className="p-5">
            <Skeleton height={56} count={5} />
          </div>
        ) : q.items.length ? (
          <ul className="m-0 list-none divide-y divide-border p-0">
            {q.items.map((notice) => (
              <li key={notice.id}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-start gap-3 border-0 bg-transparent px-5 py-3 text-left text-foreground hover:bg-muted/50"
                  onClick={() => follow(notice)}
                >
                  <StatusDot tone={dot(notice.tone)} className="mt-1.5" />
                  <span className="min-w-0 flex-1">
                    <span className={notice.read ? 'block text-sm' : 'block text-sm font-semibold'}>
                      {notice.title}
                      {!notice.read && <span className="sr-only"> (não lido)</span>}
                    </span>
                    {notice.body && (
                      <span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">
                        {notice.body}
                      </span>
                    )}
                    <span
                      className="mt-0.5 block text-xs text-muted-foreground"
                      title={dateTime(notice.created_at)}
                    >
                      {relative(notice.created_at)}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState compact illustration="alerts-ok" title="Nenhum aviso" />
        )}
        {q.hasNextPage && (
          <div className="flex justify-center p-4">
            <Button
              size="sm"
              variant="outline"
              loading={q.isFetchingNextPage}
              onClick={() => void q.fetchNextPage()}
            >
              Ver mais
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
}
