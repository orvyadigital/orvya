import { useMemo, useState } from 'react';
import { Badge, Button, Card, Dropdown, EmptyState, Icon } from '@orvya/ui';
import { dateTime } from '@/lib/format';
import { groupErrors, type RecentError } from './errors';

const LIMIT = 5;

export interface ClearErrors {
  /** Qual registro, quando há mais de um para limpar. */
  label: string;
  run: () => void;
}

/** Últimos erros, com o mesmo erro numa linha só. `clear`: os registros que a pessoa pode limpar. */
export function RecentErrorsCard({
  errors,
  clear = [],
  clearing,
}: {
  errors: RecentError[];
  clear?: ClearErrors[];
  clearing?: boolean;
}) {
  const [all, setAll] = useState(false);
  const groups = useMemo(() => groupErrors(errors), [errors]);
  return (
    <Card
      title="Últimos erros"
      flush
      action={
        groups.length > 0 && (
          <>
            {groups.length > LIMIT && (
              <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
                {all ? 'Mostrar menos' : `Ver todos (${groups.length})`}
              </Button>
            )}
            {clear.length === 1 && (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                loading={clearing}
                onClick={clear[0].run}
              >
                Limpar
              </Button>
            )}
            {clear.length > 1 && (
              <Dropdown
                align="end"
                items={clear.map(({ label, run }) => ({ label, onClick: run, danger: true }))}
                trigger={(props) => (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    loading={clearing}
                    {...props}
                  >
                    Limpar <Icon name="angle-down" aria-hidden />
                  </Button>
                )}
              />
            )}
          </>
        )
      }
    >
      {groups.length ? (
        <ul className="m-0 list-none divide-y divide-border p-0">
          {(all ? groups : groups.slice(0, LIMIT)).map((error) => (
            <li key={error.key} className="px-5 py-2.5">
              <p className="m-0 line-clamp-3 text-sm [overflow-wrap:anywhere]" title={error.message}>
                {error.message}
              </p>
              <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                {error.source && <Badge tone="neutral">{error.source}</Badge>}
                <span className="font-medium text-destructive">{error.level}</span>
                {error.at && <span>{dateTime(error.at)}</span>}
                {error.count > 1 && <span>{error.count} vezes</span>}
                {error.exception && (
                  <span className="[overflow-wrap:anywhere]">{error.exception.split('\\').pop()}</span>
                )}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState compact illustration="alerts-ok" title="Nenhum erro registrado" />
      )}
    </Card>
  );
}
