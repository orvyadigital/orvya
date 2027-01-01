import {
  Badge,
  Card,
  COLUMN_WIDTH,
  EmptyState,
  Field,
  Table,
  TextInput,
  useDraftGuard,
  type Column,
} from '@orvya/ui';
import { useOds, useOdsAction, useOdsPage } from '../client';
import { OdsLoad, SaveBar } from '../ui';
import { useOdsDraft } from '../integrations/useOdsDraft';

type Platform = 'ios' | 'android';
interface Usage {
  platform: Platform;
  version: string;
  devices: number;
  active: number;
}
interface Props {
  minimum: Record<Platform, string | null>;
  usage: Usage[];
  activeDays: number;
}
const LABELS: Record<Platform, string> = { ios: 'iPhone', android: 'Android' };
const PLATFORMS = ['ios', 'android'] as const;

/** Compara versões numéricas (1.10.0 > 1.9.2); versão ilegível conta como mais antiga, como no ODSign. */
function older(version: string, minimum: string) {
  if (!/^\d+(\.\d+)*$/.test(version)) return true;
  const a = version.split('.').map(Number);
  const b = minimum.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff < 0;
  }
  return false;
}
const valid = (value: string) => /^\d{1,3}(\.\d{1,3}){0,3}$/.test(value);

/** Versão mínima de cada app do celular e as versões em uso. */
export function MobilePanel() {
  const q = useOdsPage<Props>('/configuracoes/apps');
  return <OdsLoad query={q}>{(p) => <AppsForm {...p} refetch={() => q.refetch()} />}</OdsLoad>;
}

function AppsForm({ minimum, usage, activeDays, refetch }: Props & { refetch: () => Promise<unknown> }) {
  const { canWrite } = useOds();
  const { run, pending, errors, clearError } = useOdsAction();
  const { values, dirty, set, reset } = useOdsDraft(minimum);
  useDraftGuard(dirty, pending);
  const wanted = (platform: Platform) => (values[platform] ?? '').trim();
  const blocked = (row: Usage) => {
    const min = wanted(row.platform);
    return min !== '' && valid(min) && older(row.version, min);
  };
  const hint = (platform: Platform) => {
    const min = wanted(platform);
    if (!min) return 'Vazio: todas as versões entram.';
    if (!valid(min)) return 'Use o número da versão, como 1.4.0.';
    const count = usage
      .filter((row) => row.platform === platform && blocked(row))
      .reduce((sum, row) => sum + row.active, 0);
    if (!count) return 'Nenhum aparelho em uso será barrado.';
    return `${count.toLocaleString('pt-BR')} ${count === 1 ? 'aparelho em uso precisará' : 'aparelhos em uso precisarão'} atualizar.`;
  };
  const save = async () => {
    if (
      !(await run('PUT', '/configuracoes/apps', {
        ios: wanted('ios') || null,
        android: wanted('android') || null,
      }))
    )
      return;
    await refetch();
    reset();
  };
  const columns: Column<Usage>[] = [
    { key: 'app', header: 'App', render: (r) => LABELS[r.platform] ?? r.platform },
    { key: 'version', header: 'Versão', render: (r) => <span className="tabular-nums">{r.version}</span> },
    {
      key: 'active',
      header: 'Em uso',
      align: 'right',
      width: COLUMN_WIDTH.number,
      render: (r) => r.active.toLocaleString('pt-BR'),
    },
    {
      key: 'devices',
      header: 'Conectados',
      align: 'right',
      width: COLUMN_WIDTH.number,
      hideBelow: 'md',
      render: (r) => r.devices.toLocaleString('pt-BR'),
    },
    {
      key: 'status',
      header: 'Situação',
      render: (r) => (blocked(r) ? <Badge tone="warning">Precisa atualizar</Badge> : 'Entra'),
    },
  ];
  return (
    <div className="flex flex-col gap-5">
      <Card
        title="Versão mínima"
        footer={
          canWrite ? (
            <div className="ml-auto">
              <SaveBar dirty={dirty} loading={pending} onSave={() => void save()} onReset={reset} />
            </div>
          ) : undefined
        }
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (canWrite && dirty && !pending) void save();
          }}
        >
          <p className="m-0 text-sm text-muted-foreground">
            Abaixo dela, o app mostra a mensagem para atualizar na loja e não entra. As versões publicadas já
            mostram essa mensagem.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            {PLATFORMS.map((platform) => (
              <Field
                key={platform}
                label={`App do ${LABELS[platform]}`}
                error={errors[platform]}
                hint={hint(platform)}
              >
                <TextInput
                  inputMode="decimal"
                  placeholder="Sem exigência"
                  disabled={!canWrite}
                  value={values[platform] ?? ''}
                  onChange={(event) => {
                    clearError(platform);
                    set({ [platform]: event.target.value });
                  }}
                />
              </Field>
            ))}
          </div>
          {/* Sem ele, Enter num campo não envia: o Salvar visível fica fora do envio. */}
          <button type="submit" hidden />
        </form>
      </Card>
      <section aria-label="Versões em uso">
        <h2 className="m-0 text-lg font-medium">Versões em uso</h2>
        <p className="mt-1 mb-3 text-sm text-muted-foreground">
          Aparelhos conectados aos apps; em uso, os vistos nos últimos {activeDays} dias.
        </p>
        <Table
          caption="Versões em uso"
          columns={columns}
          rows={usage}
          rowKey={(r) => `${r.platform}-${r.version}`}
          empty={<EmptyState compact title="Nenhum aparelho conectado aos apps" />}
        />
      </section>
    </div>
  );
}
