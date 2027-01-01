import { useState } from 'react';
import {
  Badge,
  Banner,
  Button,
  DescriptionList,
  EmptyState,
  Field,
  FormModal,
  Modal,
  RadioGroup,
  SearchBox,
  Segmented,
  Select,
  Switch,
  Table,
  TextInput,
  Toolbar,
  type Column,
} from '@orvya/ui';
import { dateTime, plural, relative } from '@/lib/format';
import { useOds } from '../client';
import { OdsBadge, useOdsConfirm } from '../ui';
import { Note, useMessageAction, VariableField } from './shared';
import {
  OPT_OUT_BUTTON,
  QUALITY,
  TEMPLATE_TONE,
  type WaCategory,
  type WaPageProps,
  type WaPreviewData,
  type WaTemplate,
  type WaTemplateForm,
} from './types';
import { WaPreview } from './WaPreview';

export type TemplateMode = 'create' | 'edit' | 'duplicate';
export interface TemplateEditing {
  mode: TemplateMode;
  source: WaTemplate | null;
  category: WaCategory;
}

const GROUPS: Record<string, string[]> = {
  approved: ['APPROVED'],
  pending: ['PENDING', 'IN_APPEAL'],
  rejected: ['REJECTED'],
  paused: ['PAUSED', 'DISABLED', 'LIMIT_EXCEEDED', 'LOCKED', 'ARCHIVED'],
};
const VIEWS = [
  { key: 'approved', label: 'Aprovados' },
  { key: 'pending', label: 'Em análise' },
  { key: 'rejected', label: 'Rejeitados' },
  { key: 'paused', label: 'Pausados ou desativados' },
];
const NOT_CONNECTED = 'Conecte o WhatsApp na aba Conexão para criar modelos.';
const editable = (t: WaTemplate) => !!t.form && ['APPROVED', 'REJECTED', 'PAUSED'].includes(t.status);

/** Modelos da conta: busca, filtro por situação, prévia, editar, duplicar e excluir. */
export function WaTemplates({
  templates,
  actions,
  configured,
  missing,
  onOpen,
  onRecommended,
}: Pick<WaPageProps, 'templates' | 'actions'> & {
  configured: boolean;
  /** Modelos recomendados que ainda não existem. */
  missing: number;
  onOpen: (mode: TemplateMode, source?: WaTemplate) => void;
  onRecommended: () => void;
}) {
  const { canWrite } = useOds();
  const { run } = useMessageAction();
  const ask = useOdsConfirm();
  const [view, setView] = useState('all');
  const [q, setQ] = useState('');
  const [viewingId, setViewingId] = useState<number | null>(null);
  const live = templates.filter((t) => t.status !== 'DELETED');
  const term = q.trim().toLowerCase();
  const rows = live.filter(
    (t) =>
      (view === 'all' || GROUPS[view].includes(t.status)) &&
      (!term || t.name.includes(term) || t.preview.body.toLowerCase().includes(term)),
  );
  const viewing = templates.find((t) => t.id === viewingId);
  const usedBy = (t: WaTemplate) => t.used_by.map((k) => actions.find((a) => a.key === k)?.label ?? k);
  const reason = configured ? undefined : NOT_CONNECTED;
  const remove = async (t: WaTemplate) => {
    if (
      !(await ask({
        title: `Excluir ${t.name}?`,
        details: [
          { label: 'Idioma', value: t.language_label },
          { label: 'Usado em', value: usedBy(t).join(', ') || 'nenhuma ação' },
        ],
        body: [
          'O modelo é excluído na Meta neste idioma e as ações que o usam deixam de enviar pelo WhatsApp (o e-mail continua). Não dá para desfazer.',
          ...(t.status === 'APPROVED'
            ? ['A Meta não deixa criar outro modelo com o mesmo nome por 30 dias.']
            : []),
        ],
        confirm: 'Excluir modelo',
        danger: true,
      }))
    )
      return;
    if (await run('DELETE', `/whatsapp/modelos/${t.id}`)) setViewingId(null);
  };
  const open = (mode: TemplateMode, t: WaTemplate) => {
    setViewingId(null);
    onOpen(mode, t);
  };
  const columns: Column<WaTemplate>[] = [
    {
      key: 'name',
      header: 'Modelo',
      width: '36%',
      render: (t) => (
        <div>
          <span className="font-medium [overflow-wrap:anywhere]">{t.name}</span>
          <p className="m-0 line-clamp-2 text-xs text-muted-foreground">
            {t.language_label} · {t.preview.body}
          </p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Categoria',
      hideBelow: 'lg',
      render: (t) => (
        <Badge tone={t.category === 'MARKETING' ? 'warning' : 'neutral'}>{t.category_label}</Badge>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      render: (t) => {
        const why = [t.rejected_reason, t.status_detail].filter(Boolean).join(' · ');
        return (
          <div>
            <OdsBadge tone={TEMPLATE_TONE[t.status] ?? 'neutral'}>{t.status_label}</OdsBadge>
            {why && <Note>{why}</Note>}
          </div>
        );
      },
    },
    {
      key: 'quality',
      header: 'Qualidade',
      hideBelow: 'xl',
      render: (t) =>
        t.quality ? <OdsBadge tone={QUALITY[t.quality]?.tone ?? 'neutral'}>{t.quality_label}</OdsBadge> : '—',
    },
    { key: 'used', header: 'Usado em', hideBelow: 'xl', render: (t) => usedBy(t).join(', ') || '—' },
    {
      key: 'updated',
      header: 'Atualizado',
      hideBelow: 'lg',
      render: (t) =>
        t.updated_at ? <span title={dateTime(t.updated_at)}>{relative(t.updated_at)}</span> : '—',
    },
  ];
  return (
    <>
      <Toolbar>
        <SearchBox inputLabel="Pesquisar modelos" placeholder="Nome ou texto" value={q} onCommit={setQ} />
        <Segmented
          ariaLabel="Situação dos modelos"
          value={view}
          onChange={setView}
          options={[
            { value: 'all', label: `Todos (${live.length})` },
            ...VIEWS.map((v) => ({
              value: v.key,
              label: `${v.label} (${live.filter((t) => GROUPS[v.key].includes(t.status)).length})`,
            })),
          ]}
        />
        {missing > 0 && canWrite && live.length > 0 && (
          <Button variant="outline" disabled={!configured} title={reason} onClick={onRecommended}>
            Criar recomendados ({missing})
          </Button>
        )}
      </Toolbar>
      <Table
        caption="Modelos de mensagem"
        columns={columns}
        rows={rows}
        rowKey={(t) => String(t.id)}
        getRowLabel={(t) => t.name}
        onRowClick={(t) => setViewingId(t.id)}
        rowLabel={(t) => `Ver ${t.name}`}
        rowMenuLabel={(t) => `Ações para ${t.name}`}
        rowMenu={(t) => [
          { label: 'Ver modelo', onClick: () => setViewingId(t.id) },
          { label: 'Editar', hidden: !canWrite || !editable(t), onClick: () => open('edit', t) },
          { label: 'Duplicar', hidden: !canWrite || !t.form, onClick: () => open('duplicate', t) },
          { separator: true, hidden: !canWrite },
          {
            label: 'Excluir',
            danger: true,
            hidden: !canWrite,
            disabled: t.status === 'DISABLED',
            onClick: () => void remove(t),
          },
        ]}
        empty={
          live.length ? (
            <EmptyState
              filtered
              title="Nenhum modelo neste filtro"
              description="Troque o filtro ou a pesquisa."
            />
          ) : (
            <EmptyState
              title="Nenhum modelo ainda"
              description="Crie os modelos recomendados com um clique (a Meta aprova em minutos a algumas horas) ou crie o seu."
              action={
                canWrite && (
                  <div className="flex flex-wrap justify-center gap-2">
                    {missing > 0 && (
                      <Button disabled={!configured} title={reason} onClick={onRecommended}>
                        Criar modelos recomendados
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      disabled={!configured}
                      title={reason}
                      onClick={() => onOpen('create')}
                    >
                      Adicionar modelo
                    </Button>
                  </div>
                )
              }
            />
          )
        }
      />
      <div className="mt-3">
        <Note>
          Só modelos aprovados são enviados. A Meta avisa pelo webhook quando aprova, recusa, pausa ou muda a
          categoria de um modelo.
        </Note>
      </div>
      {viewing && (
        <Modal
          open
          placement="drawer"
          title={viewing.name}
          onClose={() => setViewingId(null)}
          footer={
            canWrite && (
              <div className="flex w-full flex-wrap justify-end gap-2">
                <Button
                  variant="destructive"
                  disabled={viewing.status === 'DISABLED'}
                  onClick={() => void remove(viewing)}
                >
                  Excluir
                </Button>
                {viewing.form && (
                  <Button variant="outline" onClick={() => open('duplicate', viewing)}>
                    Duplicar
                  </Button>
                )}
                {editable(viewing) && <Button onClick={() => open('edit', viewing)}>Editar</Button>}
              </div>
            )
          }
        >
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-3">
              <OdsBadge tone={TEMPLATE_TONE[viewing.status] ?? 'neutral'}>{viewing.status_label}</OdsBadge>
              <Badge>{viewing.category_label}</Badge>
              {viewing.quality && (
                <OdsBadge tone={QUALITY[viewing.quality]?.tone ?? 'neutral'}>
                  Qualidade {viewing.quality_label?.toLowerCase()}
                </OdsBadge>
              )}
              <Note>{viewing.language_label}</Note>
            </div>
            {viewing.rejected_reason && (
              <Banner tone="danger" title="Motivo da recusa">
                {viewing.rejected_reason}
              </Banner>
            )}
            {viewing.status_detail && (
              <p className="m-0 text-sm text-muted-foreground">{viewing.status_detail}</p>
            )}
            <WaPreview preview={viewing.preview} />
            <DescriptionList
              items={[
                ['Parâmetros', viewing.parameters.map((p) => p.label).join(', ') || 'nenhum'],
                ['Usado em', usedBy(viewing).join(', ') || 'nenhuma ação'],
                ['ID na Meta', viewing.meta_id ?? '—'],
                ['Atualizado', dateTime(viewing.updated_at)],
              ]}
            />
            {!viewing.form && (
              <Note>
                Este modelo usa recursos que o editor não monta (mídia, vários botões ou outro link): edite-o
                pelo WhatsApp Manager.
              </Note>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}

const FOOTER = 'Link pessoal: não encaminhe esta mensagem.';
const SIGN_BUTTON = 'Revisar e assinar';
const CODE_BUTTON = 'Copiar código';
/** Por que a pessoa recebe, em toda mensagem de marketing. */
const MARKETING_FOOTER = 'Você aceitou receber novidades do ODSign.';
const CATEGORIES: { value: WaCategory; label: string; description: string }[] = [
  {
    value: 'UTILITY',
    label: 'Utilidade',
    description: 'Avisos ligados a um documento: convite, lembrete e conclusão.',
  },
  {
    value: 'MARKETING',
    label: 'Marketing',
    description: 'Novidades e ofertas da aba Marketing, só a quem aceitou receber.',
  },
  {
    value: 'AUTHENTICATION',
    label: 'Autenticação',
    description: 'Códigos de verificação: celular, senha e assinatura. Texto padrão da Meta.',
  },
];
const TEMPLATE_VAR = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi;
const CODE_VAR = /\{\{\s*codigo\s*\}\}/i;

/** Nome como a Meta exige: minúsculas, números e _. */
const slug = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 512);

type Draft = Omit<Required<WaTemplateForm>, 'code_expiration_minutes'> & { code_expiration_minutes: string };
function initial({ mode, source, category }: TemplateEditing): Draft {
  const f = source?.form;
  const marketing = !f && category === 'MARKETING';
  return {
    name: mode === 'duplicate' ? `${f?.name ?? 'modelo'}_copia` : (f?.name ?? ''),
    language: f?.language ?? 'pt_BR',
    category: f?.category ?? category,
    header: f?.header ?? '',
    body: f?.body ?? '',
    footer: f ? (f.footer ?? '') : marketing ? MARKETING_FOOTER : FOOTER,
    button_text: f ? (f.button_text ?? '') : marketing ? '' : SIGN_BUTTON,
    button_url: f?.button_url ?? '',
    image_from: f?.image_from ?? null,
    security_recommendation: f?.security_recommendation ?? true,
    code_expiration_minutes: String(f?.code_expiration_minutes ?? 10),
  };
}
/** A categoria mudou num modelo novo: os textos sugeridos acompanham. */
function withCategory(d: Draft, category: WaCategory): Draft {
  let { button_text, footer } = d;
  if (category === 'AUTHENTICATION' && button_text === SIGN_BUTTON) button_text = CODE_BUTTON;
  if (category === 'UTILITY' && ['', CODE_BUTTON].includes(button_text)) button_text = SIGN_BUTTON;
  if (category === 'MARKETING' && [SIGN_BUTTON, CODE_BUTTON].includes(button_text)) button_text = '';
  if (category === 'MARKETING' && footer === FOOTER) footer = MARKETING_FOOTER;
  if (category === 'UTILITY' && footer === MARKETING_FOOTER) footer = FOOTER;
  return { ...d, category, button_text, footer };
}

/** Criar, duplicar ou editar um modelo. As variáveis têm nome aqui; o ODSign as numera ao enviar para a Meta. */
export function WaTemplateDrawer({
  editing: target,
  variables,
  languages,
  linkBase,
  appName,
  onClose,
}: Pick<WaPageProps, 'variables' | 'languages' | 'linkBase' | 'appName'> & {
  editing: TemplateEditing;
  onClose: () => void;
}) {
  const { mode, source } = target;
  const { run, pending, errors } = useMessageAction();
  const [form, setForm] = useState(() => initial(target));
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setForm((f) => ({ ...f, [key]: value }));
  const editing = mode === 'edit';
  const auth = form.category === 'AUTHENTICATION';
  const marketing = form.category === 'MARKETING';
  const allowed = variables.filter((v) => (marketing ? ['nome', 'empresa'].includes(v.key) : !v.button));
  const example = (key: string) => variables.find((v) => v.key === key)?.example;
  const fill = (text: string) => text.replace(TEMPLATE_VAR, (m, k: string) => example(k) ?? m);
  const preview: WaPreviewData = auth
    ? {
        header: null,
        // Texto padrão da Meta em português; nos outros idiomas ela traduz.
        body: `Seu código de verificação é *${example('codigo') ?? '123456'}*.${form.security_recommendation ? ' Para sua segurança, não o compartilhe.' : ''}`,
        footer: `Expira em ${plural(Number(form.code_expiration_minutes) || 10, 'minuto', 'minutos')}.`,
        buttons: [{ type: 'OTP', text: form.button_text || CODE_BUTTON }],
      }
    : {
        header: form.header ? fill(form.header) : null,
        image: marketing && form.image_from ? source?.preview.image : null,
        body: fill(form.body),
        footer: form.footer || null,
        buttons: [
          ...(form.button_text.trim() ? [{ type: 'URL', text: form.button_text }] : []),
          ...(marketing ? [{ type: 'QUICK_REPLY', text: OPT_OUT_BUTTON }] : []),
        ],
      };
  /** "Código" num aviso que não leva o código de acesso: a Meta confunde com autenticação. */
  const codeHint = (text: string) =>
    form.category === 'UTILITY' &&
    !CODE_VAR.test(form.header + form.body) &&
    /\bc[oó]digos?\b/i.test(text.replace(/\{\{[^}]*\}\}/g, ''))
      ? 'A Meta lê “código” como código de acesso, da categoria Autenticação, e pode recusar ou reclassificar o modelo. Use outra palavra, como “identificação”.'
      : undefined;
  const bodyHint = () => {
    const t = form.body.trim();
    if (!t) return undefined;
    if (/^\{\{/.test(t) || /\}\}[\s.!?…]*$/.test(t))
      return 'Comece e termine com texto: a Meta recusa variável no começo ou no fim.';
    if (/\}\}\s*\{\{/.test(t)) return 'Separe as variáveis com texto: a Meta recusa duas variáveis seguidas.';
    const unknown = [...t.matchAll(TEMPLATE_VAR)].find((m) => !allowed.some((v) => v.key === m[1]));
    return unknown ? `Variável desconhecida: ${unknown[0]}. Use os botões abaixo do texto.` : undefined;
  };
  const save = async () => {
    const body = {
      ...form,
      code_expiration_minutes: form.code_expiration_minutes ? Number(form.code_expiration_minutes) : null,
    };
    const ok =
      editing && source
        ? await run('PUT', `/whatsapp/modelos/${source.id}`, body)
        : await run('POST', '/whatsapp/modelos', body);
    if (ok) onClose();
  };
  const short = (key: 'header' | 'footer' | 'button_text', label: string, max: number) => (
    <Field
      label={label}
      error={errors[key] ?? (auth ? undefined : codeHint(form[key]))}
      counter={{ value: form[key].length, max }}
    >
      <TextInput maxLength={max} value={form[key]} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );
  return (
    <FormModal
      open
      placement="drawer"
      size="wide"
      title={
        editing ? `Editar modelo · ${source?.name}` : mode === 'duplicate' ? 'Duplicar modelo' : 'Novo modelo'
      }
      confirmLabel={editing ? 'Enviar alterações' : 'Enviar para análise'}
      loading={pending}
      disabled={!form.name || (!auth && !form.body.trim())}
      onClose={onClose}
      onConfirm={() => void save()}
    >
      {errors.meta && (
        <Banner tone="danger" title="A Meta recusou o modelo">
          {errors.meta}
        </Banner>
      )}
      {editing && (
        <Banner>
          A edição volta para a análise da Meta. Modelos aprovados podem ser editados 1 vez por dia (10 vezes
          em 30 dias); o nome, o idioma e a categoria não mudam.
        </Banner>
      )}
      <Field label="Categoria" error={errors.category}>
        <RadioGroup
          variant="cards"
          ariaLabel="Categoria"
          disabled={editing}
          value={form.category}
          options={CATEGORIES}
          onChange={(c) => setForm((f) => (editing ? f : withCategory(f, c)))}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <Field
            label="Nome do modelo"
            required
            error={errors.name}
            hint="Minúsculas, números e _. Não aparece para quem recebe."
          >
            <TextInput
              placeholder="lembrete_assinatura"
              disabled={editing}
              value={form.name}
              onChange={(e) => set('name', slug(e.target.value))}
            />
          </Field>
        </div>
        <Field label="Idioma" error={errors.language}>
          <Select
            disabled={editing}
            value={form.language}
            options={languages}
            onChange={(e) => set('language', e.target.value)}
          />
        </Field>
      </div>
      <WaPreview preview={preview} sender={appName} />
      {auth ? (
        <>
          <div>
            <Switch
              checked={form.security_recommendation}
              onChange={(v) => set('security_recommendation', v)}
              label="Aviso de segurança"
            />
            <Note>Acrescenta “Para sua segurança, não o compartilhe.”</Note>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Validade do código (min)"
              error={errors.code_expiration_minutes}
              hint="Os códigos do app valem 10 minutos."
            >
              <TextInput
                type="number"
                min={1}
                max={90}
                value={form.code_expiration_minutes}
                onChange={(e) => set('code_expiration_minutes', e.target.value)}
              />
            </Field>
            {short('button_text', 'Texto do botão', 25)}
          </div>
          <Note>
            O texto dos códigos é padrão da Meta (sem links, mídia ou emojis) e o botão copia o código.
            Modelos de autenticação costumam ser aprovados em minutos.
          </Note>
        </>
      ) : (
        <>
          {(!marketing || !form.image_from) && short('header', 'Cabeçalho (opcional)', 60)}
          <VariableField
            label="Texto"
            required
            byName
            max={1024}
            value={form.body}
            onChange={(v) => set('body', v)}
            variables={allowed}
            error={errors.body ?? bodyHint() ?? codeHint(form.body)}
            hint="*negrito*, _itálico_ e ~riscado~ como no WhatsApp."
          />
          {form.category === 'UTILITY' && CODE_VAR.test(form.body) && (
            <Banner tone="warning">
              Código em modelo de Utilidade: a Meta exige a categoria Autenticação para códigos e pode recusar
              ou reclassificar este modelo. Prefira a categoria Autenticação; use Utilidade só se ela não
              estiver disponível para a sua conta.
            </Banner>
          )}
          {short('footer', 'Rodapé (opcional)', 60)}
          {short('button_text', 'Texto do botão (opcional)', 25)}
          {marketing ? (
            <>
              <Field
                label="Endereço do botão"
                error={errors.button_url}
                hint="Começa com https. É o mesmo para todas as pessoas."
              >
                <TextInput
                  type="url"
                  maxLength={2000}
                  value={form.button_url}
                  onChange={(e) => set('button_url', e.target.value)}
                />
              </Field>
              <Note>
                O botão {OPT_OUT_BUTTON} entra em todo modelo e tira a pessoa da lista na hora. A Meta cobra
                mais por mensagem de marketing e pausa o modelo que muita gente bloqueia ou denuncia.
              </Note>
            </>
          ) : (
            <Note>
              O botão abre o link pessoal de assinatura ({linkBase}…). Em branco, a mensagem sai sem botão.
              Utilidade é para avisos sobre um documento: texto promocional faz a Meta reclassificar o modelo,
              com custo maior e regras próprias.
            </Note>
          )}
        </>
      )}
    </FormModal>
  );
}
