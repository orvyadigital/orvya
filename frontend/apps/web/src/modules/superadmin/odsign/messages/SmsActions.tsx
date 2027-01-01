import { useState } from 'react';
import {
  Banner,
  Button,
  Card,
  COLUMN_WIDTH,
  FormModal,
  Section,
  Switch,
  Table,
  type Column,
} from '@orvya/ui';
import { plural } from '@/lib/format';
import { useOds } from '../client';
import { OdsBadge } from '../ui';
import { Note, RunButton, TestSend, useMessageAction, VariableField } from './shared';
import { measureSms, renderSms, tag, textProblems, withoutAccents } from './text';
import { byGroup, type SmsAction, type SmsPageProps } from './types';

function stateOf(a: SmsAction): { label: string; tone: string; detail: string } {
  if (a.ready) return { label: 'Enviando', tone: 'success', detail: '' };
  if (!a.active)
    return a.fallback
      ? {
          label: `Usa “${a.fallback}”`,
          tone: 'neutral',
          detail: 'Desligada: envia com o texto da outra ação, quando ela estiver ligada.',
        }
      : { label: 'Desligada', tone: 'neutral', detail: 'Ligue para enviar' };
  return {
    label: 'Pendente',
    tone: a.issues.some((i) => /Integrações|rota|provedor/.test(i)) ? 'warning' : 'danger',
    detail: a.issues[0] ?? '',
  };
}
const size = (a: SmsAction) =>
  `${plural(a.measure.chars, 'caractere', 'caracteres')} · ${plural(a.measure.segments, 'parte', 'partes')}${a.body ? ' · texto próprio' : ''}`;

/** Ações da plataforma por grupo: texto, tamanho, situação e liga e desliga de cada uma. */
export function SmsActions({
  actions,
  variables,
  examples,
  stripAccents,
  providers,
}: Pick<SmsPageProps, 'actions' | 'variables' | 'examples' | 'stripAccents' | 'providers'>) {
  const { canWrite } = useOds();
  const { run, pending } = useMessageAction();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const open = actions.find((a) => a.key === openKey);
  const off = actions.filter((a) => !a.active).length;
  const [first, ...rest] = providers.filter((p) => p.configured && p.enabled);
  const limit = first?.max_chars
    ? {
        label: first.label,
        max: first.max_chars,
        fallback: rest.find((p) => p.max_chars === null)?.label ?? null,
      }
    : null;
  const columns: Column<SmsAction>[] = [
    {
      key: 'action',
      header: 'Ação',
      width: COLUMN_WIDTH.primary,
      render: (a) => (
        <div>
          <span className="font-medium">{a.label}</span>
          <Note>{a.description}</Note>
        </div>
      ),
    },
    {
      key: 'text',
      header: 'Texto',
      hideBelow: 'md',
      render: (a) => (
        <div>
          <p className="m-0 line-clamp-2 text-xs">{a.preview}</p>
          <Note>{size(a)}</Note>
          {a.length_note && <Note tone="warning">{a.length_note}</Note>}
        </div>
      ),
    },
    {
      key: 'state',
      header: 'Situação',
      render: (a) => {
        const s = stateOf(a);
        return (
          <div>
            <OdsBadge tone={s.tone}>{s.label}</OdsBadge>
            {s.detail && <Note>{s.detail}</Note>}
            {!a.quota && <Note>não conta na cota</Note>}
          </div>
        );
      },
    },
    {
      key: 'month',
      header: 'No mês',
      align: 'right',
      width: COLUMN_WIDTH.number,
      hideBelow: 'lg',
      render: (a) => a.sent_month.toLocaleString('pt-BR'),
    },
    {
      key: 'active',
      header: 'Ligada',
      width: COLUMN_WIDTH.number,
      render: (a) => (
        <Switch
          checked={a.active}
          disabled={!canWrite || pending}
          onChange={(active) => void run('PUT', `/sms/acoes/${a.key}`, { active, body: a.body })}
          label={<span className="sr-only">Ligar {a.label}</span>}
        />
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-5">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="m-0 min-w-48 flex-1 text-sm text-muted-foreground">
            Clique numa ação para ver o texto, a prévia com o número de partes e o envio de teste.
          </p>
          {off > 0 && <RunButton path="/sms/acoes/ligar">Ligar todas ({off})</RunButton>}
        </div>
      </Card>
      {byGroup(actions).map((g) => (
        <Section key={g.key} title={g.label}>
          <Table
            caption={g.label}
            columns={columns}
            rows={g.items}
            rowKey={(a) => a.key}
            onRowClick={(a) => setOpenKey(a.key)}
            rowLabel={(a) => `Configurar ${a.label}`}
          />
        </Section>
      ))}
      {open && (
        <SmsActionDrawer
          key={open.key}
          action={open}
          variables={variables}
          examples={examples}
          stripAccents={stripAccents}
          limit={limit}
          onClose={() => setOpenKey(null)}
        />
      )}
    </div>
  );
}

function SmsActionDrawer({
  action: a,
  variables,
  examples,
  stripAccents,
  limit,
  onClose,
}: Pick<SmsPageProps, 'variables' | 'examples' | 'stripAccents'> & {
  action: SmsAction;
  /** Limite do provedor principal e quem leva o texto maior. */
  limit: { label: string; max: number; fallback: string | null } | null;
  onClose: () => void;
}) {
  const { canWrite } = useOds();
  const { run, pending, errors } = useMessageAction();
  const [active, setActive] = useState(a.active);
  const [body, setBody] = useState(a.text);
  const [required, setRequired] = useState(!!a.required_option);
  const issues = a.issues.filter((i) => i !== 'Ação desligada.');
  const filled = renderSms(body.trim() || a.default, { ...examples, minutos: a.minutes });
  const preview = stripAccents && !a.keeps_accents ? withoutAccents(filled) : filled;
  const length = [...preview].length;
  const measure = measureSms(preview);
  /** O código da conta precisa caber num SMS só. */
  const excess = a.max_chars ? Math.max(0, length - a.max_chars) : 0;
  const { used, unknown, missing } = textProblems(body, a.variables, a.required);
  const isDefault = body.trim() === a.default.trim();
  const dirty = active !== a.active || body !== a.text || required !== !!a.required_option;
  const problem = unknown.length
    ? `Tire do texto ${unknown.map(tag).join(', ')}: esta ação não oferece.`
    : missing.length
      ? `O texto precisa ter ${missing.map(tag).join(', ')}.`
      : excess
        ? `O código precisa caber num SMS de ${a.max_chars} caracteres: tire ${excess} do texto.`
        : null;
  // Desligada, a ação pode ser salva com o texto incompleto.
  const blocked = unknown.length > 0 || (active && missing.length > 0) || excess > 0;
  const save = async () => {
    const ok = await run('PUT', `/sms/acoes/${a.key}`, {
      active,
      // Igual ao padrão vai vazio: a ação acompanha as melhorias do texto padrão.
      body: isDefault ? null : body,
      required,
    });
    if (ok) onClose();
  };
  return (
    <FormModal
      open
      placement="drawer"
      title={a.label}
      confirmLabel="Salvar"
      loading={pending}
      disabled={!canWrite || blocked}
      onClose={onClose}
      onConfirm={() => void save()}
    >
      <p className="m-0 text-sm text-muted-foreground">{a.description}</p>
      {issues.map((i) => (
        <Banner key={i} tone="warning">
          {i}
        </Banner>
      ))}
      <div>
        <Switch checked={active} disabled={!canWrite} onChange={setActive} label="Ação ligada" />
        <Note>
          {a.fallback
            ? `Desligada, usa o texto de “${a.fallback}”.`
            : 'Desligada, nada é enviado por SMS nesta ação.'}
        </Note>
      </div>
      {a.key === 'phone_verification' && (
        <div>
          <Switch
            checked={required}
            disabled={!canWrite}
            onChange={setRequired}
            label="Exigir antes de liberar o app"
          />
          <Note>
            Pedida no próximo acesso, menos à equipe do ODSign. Desligada, o Início só convida a confirmar.
          </Note>
        </div>
      )}
      <VariableField
        label="Texto"
        rows={5}
        max={640}
        value={body}
        onChange={setBody}
        variables={variables.filter((v) => a.variables.includes(v.key))}
        used={used}
        error={errors.body ?? problem}
      />
      {!isDefault && canWrite && (
        <div>
          <Button size="sm" variant="ghost" onClick={() => setBody(a.default)}>
            Restaurar o texto padrão
          </Button>
        </div>
      )}
      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-sm font-semibold">Prévia</h3>
        <p className="m-0 whitespace-pre-line rounded-lg rounded-tl-none bg-muted px-4 py-3 text-sm [overflow-wrap:anywhere]">
          {preview}
        </p>
        <Note tone={measure.segments > 2 ? 'warning' : undefined}>
          {plural(measure.chars, 'caractere', 'caracteres')} · {plural(measure.segments, 'parte', 'partes')}{' '}
          de até {measure.per_segment}
          {measure.unicode && ' (com acentos ou símbolos)'}. Cada parte é cobrada como um SMS.
        </Note>
        {limit && !a.max_chars && length > limit.max && (
          <Note tone="warning">
            Acima de {limit.max} caracteres: a {limit.label} (sem SMS longo contratado) não aceita, então{' '}
            {limit.fallback
              ? `este texto sai pela ${limit.fallback}`
              : 'ele não sai (o envio falha com a explicação)'}
            . Com links e nomes reais o texto pode ficar maior que a prévia.
          </Note>
        )}
      </section>
      {canWrite && (
        <TestSend
          path={`/sms/acoes/${a.key}/testar`}
          blocked={dirty ? 'Salve as alterações antes de testar: o teste usa o texto salvo.' : null}
          description="Envia o texto salvo com os valores de exemplo (e um código aleatório, nas ações de código). Funciona com a ação desligada."
        />
      )}
    </FormModal>
  );
}
