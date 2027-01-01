import { useState } from 'react';
import {
  Badge,
  Banner,
  Button,
  Card,
  COLUMN_WIDTH,
  Field,
  FormModal,
  Section,
  Select,
  Switch,
  Table,
  TextInput,
  type Column,
} from '@orvya/ui';
import { plural } from '@/lib/format';
import { useOds } from '../client';
import { OdsBadge } from '../ui';
import { Note, RunButton, TestSend, useMessageAction, VariableField } from './shared';
import { renderText, tag, textProblems } from './text';
import {
  byGroup,
  TEMPLATE_TONE,
  type WaAction,
  type WaMethod,
  type WaPageProps,
  type WaParameter,
  type WaTemplate,
} from './types';
import { WaPreview } from './WaPreview';

const textLabel = (a: WaAction) =>
  !a.text_template
    ? 'Só na Cloud API'
    : a.text_template !== a.text_default
      ? 'Texto editado'
      : 'Texto padrão';

function stateOf(
  a: WaAction,
  template: WaTemplate | undefined,
  qr: boolean,
): { label: string; tone: string; detail: string } {
  const issue = a.issues[0] ?? '';
  if (a.ready)
    return {
      label: 'Enviando',
      tone: 'success',
      detail: a.key === 'phone_verification' && a.required ? 'Confirmação obrigatória para usar o app' : '',
    };
  if (qr && !a.text_preview) return { label: 'Só na Cloud API', tone: 'neutral', detail: issue };
  if (!qr && !a.template_id)
    return a.fallback
      ? {
          label: `Usa “${a.fallback}”`,
          tone: 'neutral',
          detail: 'Sem modelo próprio: envia com o modelo da outra ação, quando ela estiver pronta.',
        }
      : { label: 'Sem modelo', tone: 'neutral', detail: issue };
  if (!a.active) return { label: 'Desligada', tone: 'neutral', detail: 'Ligue para enviar' };
  if (!qr && template && template.status !== 'APPROVED')
    return { label: 'Aguardando a Meta', tone: 'warning', detail: issue };
  return { label: 'Pendente', tone: 'danger', detail: issue };
}

/** Mensagens da plataforma, por grupo: o modelo (ou o texto comum), a situação e o liga e desliga de cada uma. */
export function WaActions({
  actions,
  templates,
  variables,
  method,
  sessionText,
  onCreate,
}: Pick<WaPageProps, 'actions' | 'templates' | 'variables' | 'method' | 'sessionText'> & {
  onCreate: () => void;
}) {
  const { canWrite } = useOds();
  const { run, pending } = useMessageAction();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const qr = method === 'qr';
  const open = actions.find((a) => a.key === openKey);
  const templateOf = (a: WaAction) => templates.find((t) => t.id === a.template_id);
  const suggestions = actions.filter((a) => a.suggested && a.suggested !== a.template_id && !a.ready).length;
  const toggle = (a: WaAction, active: boolean) => {
    if (active && !qr && !a.template_id) return setOpenKey(a.key);
    void run('PUT', `/whatsapp/acoes/${a.key}`, {
      template_id: a.template_id,
      mapping: a.mapping,
      active,
      required: a.required,
    });
  };
  const columns: Column<WaAction>[] = [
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
      key: 'template',
      header: qr ? 'Envio' : 'Modelo',
      render: (a) => {
        const t = templateOf(a);
        if (qr) return textLabel(a);
        if (!t) return <span className="text-muted-foreground">Nenhum</span>;
        return (
          <div className="[overflow-wrap:anywhere]">
            {t.name}
            <div>
              <OdsBadge tone={TEMPLATE_TONE[t.status] ?? 'neutral'}>{t.status_label}</OdsBadge>
            </div>
            {sessionText.enabled && a.text_template && (
              <Note>Conversa aberta: {textLabel(a).toLowerCase()}</Note>
            )}
          </div>
        );
      },
    },
    {
      key: 'state',
      header: 'Situação',
      render: (a) => {
        const s = stateOf(a, templateOf(a), qr);
        return (
          <div>
            <OdsBadge tone={s.tone}>{s.label}</OdsBadge>
            {s.detail && <Note>{s.detail}</Note>}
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
          disabled={!canWrite || pending || (qr && !a.text_preview)}
          onChange={(v) => toggle(a, v)}
          label={<span className="sr-only">Ligar {a.label}</span>}
        />
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-5">
      {qr ? (
        <Banner>
          Pelo QR Code, cada ação sai como mensagem comum, com o link por extenso no lugar do botão. As ações
          ligadas são as mesmas da Cloud API.
        </Banner>
      ) : (
        <Card
          footer={
            <RunButton path="/whatsapp/acoes/associar" variant={suggestions ? 'default' : 'outline'}>
              Associar automaticamente
            </RunButton>
          }
        >
          <div className="flex flex-col gap-4">
            <p className="m-0 text-sm text-muted-foreground">
              Cada ação usa um modelo aprovado da conta.{' '}
              {suggestions
                ? `Há ${plural(suggestions, 'ação', 'ações')} com modelo correspondente para ligar.`
                : 'Use a associação automática depois de criar ou sincronizar modelos.'}
            </p>
            <div>
              <Switch
                checked={sessionText.enabled}
                disabled={!canWrite || pending}
                onChange={(enabled) => void run('PUT', '/whatsapp/texto-comum', { enabled })}
                label="Texto comum com a conversa aberta"
              />
              <Note>
                Quem escreveu ao número nas últimas 24 horas recebe o texto comum da ação, sem custo da Meta;
                os demais, o modelo. Guarda só o número cifrado e a hora, por 24 horas. Desligar apaga as
                conversas registradas.
                {sessionText.enabled &&
                  ` ${plural(sessionText.open, 'conversa aberta', 'conversas abertas')} agora.`}
              </Note>
            </div>
          </div>
        </Card>
      )}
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
      <Note>
        Convite, lembrete, documento concluído e código de quem assina contam na cota de WhatsApp do plano.
        Confirmação do celular e recuperação de senha, não. Recusa, anulação, expiração e avisos a quem enviou
        vão só por e-mail.
      </Note>
      {open && (
        <WaActionDrawer
          key={open.key}
          action={open}
          templates={templates}
          variables={variables}
          method={method}
          sessionText={sessionText.enabled}
          onClose={() => setOpenKey(null)}
          onCreate={() => {
            setOpenKey(null);
            onCreate();
          }}
        />
      )}
    </div>
  );
}

/** O PDF, a imagem e os botões de resposta são preenchidos pelo ODSign em cada envio. */
const byApp = (p: WaParameter) => ['document', 'image', 'quick_reply'].includes(p.kind ?? '');

function WaActionDrawer({
  action: a,
  templates,
  variables,
  method,
  sessionText,
  onClose,
  onCreate,
}: {
  action: WaAction;
  templates: WaTemplate[];
  variables: WaPageProps['variables'];
  method: WaMethod;
  sessionText: boolean;
  onClose: () => void;
  onCreate: () => void;
}) {
  const qr = method === 'qr';
  const { canWrite } = useOds();
  const { run, pending, errors } = useMessageAction();
  const [templateId, setTemplateId] = useState(a.template_id);
  const [mapping, setMapping] = useState<Record<string, string>>({ ...a.mapping });
  const [active, setActive] = useState(a.active || (!a.template_id && !qr));
  const [required, setRequired] = useState(a.required ?? true);
  const [flowId, setFlowId] = useState(a.flow_id ?? '');
  const [flowDocumentId, setFlowDocumentId] = useState(a.flow_document_id ?? '');
  const [text, setText] = useState(a.text_template ?? '');
  const template = templates.find((t) => t.id === templateId);
  const compatible = a.compatible
    .map((c) => templates.find((t) => t.id === c.id))
    .filter((t): t is WaTemplate => !!t);
  const suggested =
    a.suggested && a.suggested !== templateId ? templates.find((t) => t.id === a.suggested) : undefined;
  const pick = (id: number | null) => {
    setTemplateId(id);
    setMapping({ ...a.compatible.find((c) => c.id === id)?.auto });
  };
  const isButton = (key: string) => !!variables.find((v) => v.key === key)?.button;
  /** O que cada parâmetro aceita: autenticação só recebe o código; o botão, o link ou o código; o texto, o resto. */
  const choices = (p: WaParameter) =>
    a.variables
      .filter((k) =>
        template?.category === 'AUTHENTICATION' || (p.component === 'button' && p.kind === 'copy_code')
          ? k === 'codigo'
          : p.component === 'button'
            ? isButton(k)
            : !isButton(k),
      )
      .map((k) => ({ value: k, label: variables.find((v) => v.key === k)?.label ?? k }));
  const mappable = (template?.parameters ?? []).filter((p) => !byApp(p));
  const problems = textProblems(
    text,
    a.text_variables.map((v) => v.key),
    a.text_required,
  );
  const canEnable = qr ? !!a.text_template : !!templateId;
  const isDefault = text.trim() === (a.text_default ?? '').trim();
  const textDirty = text.trim() !== (a.text_template ?? '').trim();
  const blocked = !a.text_template
    ? qr
      ? 'Esta ação só existe na Cloud API da Meta: ela não muda enquanto o QR Code está em uso.'
      : null
    : !text.trim()
      ? 'Escreva o texto da mensagem.'
      : problems.unknown.length
        ? `Tire do texto ${problems.unknown.map(tag).join(', ')}: esta ação não oferece.`
        : problems.missing.length
          ? `Inclua no texto ${problems.missing.map(tag).join(', ')}.`
          : null;
  const testBlocked =
    qr && !a.text_template
      ? 'Esta ação não sai pelo QR Code.'
      : !qr && !a.template_id
        ? 'Escolha um modelo e salve a ação antes de testar.'
        : a.text_template && textDirty
          ? 'Salve as alterações antes de testar: o teste usa o texto salvo.'
          : null;
  const save = async () => {
    const ok = await run('PUT', `/whatsapp/acoes/${a.key}`, {
      template_id: templateId,
      mapping,
      active: active && canEnable,
      required,
      ...(a.flow_id !== null
        ? { flow_id: flowId.trim() || null, flow_document_id: flowDocumentId.trim() || null }
        : {}),
      // Igual ao padrão vai vazio: a ação acompanha as melhorias do texto padrão.
      ...(a.text_template ? { text: isDefault ? null : text } : {}),
    });
    if (ok) onClose();
  };
  const error = errors.mapping || errors.template_id || errors.active;
  const editor = a.text_template && (
    <>
      <VariableField
        label="Texto da mensagem"
        rows={8}
        max={1024}
        value={text}
        onChange={setText}
        variables={a.text_variables}
        used={problems.used}
        error={errors.text ?? blocked}
        hint="*negrito*, _itálico_ e ~riscado~ como no WhatsApp. A linha só com variáveis vazias não sai."
      />
      {!isDefault && canWrite && (
        <div>
          <Button size="sm" variant="ghost" onClick={() => setText(a.text_default ?? '')}>
            Restaurar o texto padrão
          </Button>
        </div>
      )}
      <WaPreview
        preview={{ header: null, body: renderText(text, a.text_examples), footer: null, buttons: [] }}
      />
      <Note>
        {qr
          ? 'Com dados de exemplo: sai como mensagem comum pelo número conectado por QR Code, com o link por extenso. Evite texto promocional e mantenha o nome do ODSign e de quem enviou no começo: quem não reconhece a mensagem denuncia, e denúncia é o que mais derruba o número.'
          : 'Com dados de exemplo e o link por extenso, como sai pelo QR Code. Evite texto promocional e mantenha o nome do ODSign e de quem enviou no começo.'}
      </Note>
    </>
  );
  return (
    <FormModal
      open
      placement="drawer"
      title={a.label}
      confirmLabel="Salvar"
      loading={pending}
      disabled={!canWrite || !!blocked}
      onClose={onClose}
      onConfirm={() => void save()}
    >
      <p className="m-0 text-sm text-muted-foreground">{a.description}</p>
      {error && <Banner tone="danger">{error}</Banner>}
      {a.warnings.map((w) => (
        <Banner key={w} tone="warning">
          {w}
        </Banner>
      ))}
      {qr ? (
        editor || <Banner>{a.issues[0] ?? 'Esta ação só sai pela Cloud API da Meta.'}</Banner>
      ) : (
        <>
          <Field
            label="Modelo de mensagem"
            hint={
              !compatible.length
                ? `Nenhum modelo de ${a.category === 'AUTHENTICATION' ? 'autenticação' : 'utilidade'} ainda.`
                : a.category === 'AUTHENTICATION'
                  ? 'O ideal para códigos é um modelo de Autenticação; modelos de Utilidade com o código em um parâmetro também são aceitos.'
                  : 'Avisos usam modelos de Utilidade (com o botão do link, quando houver).'
            }
          >
            <Select
              value={templateId ? String(templateId) : ''}
              placeholder="Nenhum (não envia pelo WhatsApp)"
              options={compatible.map((t) => ({
                value: String(t.id),
                label: `${t.name} · ${t.language_label} · ${t.status_label}`,
              }))}
              onChange={(e) => pick(e.target.value ? Number(e.target.value) : null)}
            />
          </Field>
          {!compatible.length && canWrite && (
            <div>
              <Button size="sm" variant="outline" onClick={onCreate}>
                Criar modelo
              </Button>
            </div>
          )}
          {suggested && (
            <p className="m-0 text-sm">
              Modelo correspondente na conta: <b>{suggested.name}</b> ({suggested.status_label.toLowerCase()}
              ).{' '}
              <Button variant="link" size="inline" onClick={() => pick(suggested.id)}>
                Usar este
              </Button>
            </p>
          )}
          {a.fallback && !templateId && <Note>Sem modelo, esta ação usa o de “{a.fallback}”.</Note>}
          {template && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <OdsBadge tone={TEMPLATE_TONE[template.status] ?? 'neutral'}>
                  {template.status_label}
                </OdsBadge>
                <Badge tone={template.category === 'MARKETING' ? 'warning' : 'neutral'}>
                  {template.category_label}
                </Badge>
                {template.quality_label && <Note>Qualidade: {template.quality_label}</Note>}
              </div>
              {template.status !== 'APPROVED' && (
                <Banner tone="warning">
                  A situação do modelo é “{template.status_label}”. A ação começa a enviar quando a Meta
                  aprovar.
                </Banner>
              )}
              {a.category === 'AUTHENTICATION' && template.category !== 'AUTHENTICATION' && (
                <Banner tone="warning" title={`Código em modelo de ${template.category_label}`}>
                  A Meta exige a categoria Autenticação para códigos de verificação. Outro modelo com código
                  pode ser recusado ou reclassificado, e o uso repetido pode restringir os modelos de
                  utilidade da conta. Use um modelo de Autenticação assim que puder.
                </Banner>
              )}
              {a.category === 'UTILITY' && template.category === 'MARKETING' && (
                <Banner tone="warning">
                  A Meta classificou este modelo como Marketing: custa mais, pode não ser entregue a quem não
                  aceita promoções e deixa de funcionar pela Cloud API em 2027. Prefira um modelo de
                  Utilidade.
                </Banner>
              )}
              <WaPreview preview={template.preview} />
              {a.document && (
                <Note>
                  O PDF do cabeçalho{a.flow_id !== null && ' e os botões Assinar e Recusar'}{' '}
                  {a.flow_id !== null ? 'são preenchidos' : 'é preenchido'} pelo ODSign em cada envio.
                </Note>
              )}
              {mappable.length > 0 && (
                <fieldset className="m-0 border-0 p-0">
                  <legend className="mb-3 p-0 text-sm font-semibold">Informação em cada parâmetro</legend>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {mappable.map((p) => (
                      <Field key={p.key} label={p.label}>
                        <Select
                          value={mapping[p.key] ?? ''}
                          placeholder="Selecione"
                          options={choices(p)}
                          onChange={(e) => setMapping((m) => ({ ...m, [p.key]: e.target.value }))}
                        />
                      </Field>
                    ))}
                  </div>
                  {mappable.some((p) => !mapping[p.key]) && (
                    <Note tone="danger">Associe todos os parâmetros antes de ligar a ação.</Note>
                  )}
                </fieldset>
              )}
            </>
          )}
          {editor && (
            <section className="flex flex-col gap-4 border-0 border-t border-solid border-border pt-5">
              <div>
                <h3 className="m-0 text-sm font-semibold">Texto comum com a conversa aberta</h3>
                <p className="m-0 mt-1 text-sm text-muted-foreground">
                  {sessionText
                    ? 'Quem escreveu ao número nas últimas 24 horas recebe este texto no lugar do modelo, sem custo da Meta. Com a conversa fechada, ou se a Meta recusar, vai o modelo.'
                    : 'Desligado: na Cloud API vai sempre o modelo. Ligue o Texto comum com a conversa aberta, na lista de mensagens, para usar este texto com quem escreveu ao número nas últimas 24 horas. É o mesmo texto do QR Code.'}
                </p>
              </div>
              {editor}
            </section>
          )}
        </>
      )}
      <section className="flex flex-col gap-4 border-0 border-t border-solid border-border pt-5">
        <div>
          <Switch
            checked={active && canEnable}
            disabled={!canEnable || !canWrite}
            onChange={setActive}
            label="Ação ligada"
          />
          <Note>
            {canEnable
              ? 'Desligada, nada é enviado pelo WhatsApp para esta ação (o e-mail continua).'
              : qr
                ? 'Esta ação não sai pelo QR Code.'
                : 'Escolha um modelo de mensagem para ligar a ação.'}
          </Note>
        </div>
        {a.flow_id !== null && !qr && (
          <>
            <Field
              label="ID do Flow de confirmação"
              error={errors.flow_id}
              hint="Com o CPF e o aceite, publicado no WhatsApp Manager. Abre pelo botão Assinar."
            >
              <TextInput inputMode="numeric" value={flowId} onChange={(e) => setFlowId(e.target.value)} />
            </Field>
            <Field
              label="ID do Flow com a foto do documento"
              error={errors.flow_document_id}
              hint="Com o CPF, a foto e o aceite. Abre para quem tem também a forma Documento pessoal."
            >
              <TextInput
                inputMode="numeric"
                value={flowDocumentId}
                onChange={(e) => setFlowDocumentId(e.target.value)}
              />
            </Field>
          </>
        )}
        {a.key === 'phone_verification' && (
          <div>
            <Switch
              checked={required}
              disabled={!canWrite}
              onChange={setRequired}
              label="Confirmação obrigatória para usar o app"
            />
            <Note>
              Pedida no próximo acesso, menos à equipe do ODSign. Desligada, o Início só convida a confirmar.
            </Note>
          </div>
        )}
        <Note>
          {a.quota
            ? `Conta na cota mensal de WhatsApp do plano da conta${a.key === 'signing_code' ? ' (o código sai mesmo com a cota esgotada, para a assinatura não travar)' : ''}.`
            : 'Mensagem de segurança da conta: não conta na cota do plano.'}
        </Note>
      </section>
      {canWrite && (
        <TestSend
          path={`/whatsapp/acoes/${a.key}/testar`}
          blocked={testBlocked}
          description={
            qr
              ? 'Envia o texto salvo pelo número do QR Code (vale com a ação desligada; sem a reserva). Não conta em nenhuma cota.'
              : `Usa o modelo salvo com dados de exemplo (vale com a ação desligada; precisa de modelo aprovado).${sessionText && a.text_template ? ' Com a conversa aberta com este celular, vai o texto comum.' : ''} Não conta em nenhuma cota.`
          }
        />
      )}
    </FormModal>
  );
}
