import { SettingsSection } from '@/components/SettingsSection';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banner,
  Button,
  Checkbox,
  Field,
  FormStack,
  Icon,
  ProgressBar,
  Skeleton,
  Switch,
  TextInput,
  SecondarySidebar,
  useToast,
} from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { api, errorMessage } from '@/lib/api';
import {
  STATUS_KEY,
  formatCredits,
  type CaptainAccountView,
  type CaptainFeature,
  type CaptainUsageView,
} from '@/modules/captain/api';
import {
  CAPTAIN_CONFIG_SECTIONS,
  KNOWLEDGE_SECTIONS,
  captainConfigHref,
} from '@/modules/captain/configLinks';

import { OfficeLegalSection } from './OfficeLegalCard';
import { useIaName } from '@/modules/captain/brand';

// A base de conhecimento é uma área por si: carrega só quando o escritório a tem ligada.
const KnowledgePage = lazy(() => import('@/modules/captain/knowledge/KnowledgePage'));

const KEY = ['captain', 'account'] as const;

const FEATURES: { key: CaptainFeature; label: string; hint: string }[] = [
  {
    key: 'editor',
    label: 'Botão Orvya IA nos textos',
    hint: 'Linguagem simples, mais formal, mais curto, corrigir e traduzir.',
  },
  {
    key: 'publications',
    label: 'Publicações',
    hint: 'Resumo, providência e prazo sugerido com os feriados do escritório.',
  },
  {
    key: 'triage',
    label: 'Triagem automática das publicações',
    hint: 'Cada publicação que chega é lida sozinha: urgência, resumo e prazo calculado, para conferir. Para quando acabam os créditos do mês que ela pode usar, somando o chat e os outros usos, e volta no dia 1º. Publicação com mais de 3 dias não é lida sozinha: use o botão na página dela.',
  },
  { key: 'matters', label: 'Processos', hint: 'Resumo, situação atual, linha do tempo e próximos passos.' },
  {
    key: 'copilot',
    label: 'Orvya IA',
    hint: 'Perguntar ao Orvya IA sobre prazos, processos, publicações, clientes e financeiro.',
  },
  {
    key: 'research',
    label: 'Pesquisa em fontes oficiais',
    hint: 'No chat, o Orvya IA pesquisa jurisprudência e leis em sites de tribunais, do governo e do Legislativo, com o link de cada fonte.',
  },
  {
    key: 'knowledge',
    label: 'Base de conhecimento',
    hint: 'O Orvya IA aprende com os documentos do escritório e responde pelas perguntas que a equipe aprovou.',
  },
  {
    key: 'chatgpt',
    label: 'ChatGPT de cada pessoa',
    hint: 'Cada pessoa pode conectar a própria assinatura do ChatGPT em Integrações e usá-la no lugar do Orvya IA. Os dados que ela consultar vão para a conta dela na OpenAI.',
  },
  {
    key: 'whatsapp',
    label: 'Conversas do WhatsApp',
    hint: 'Sugere respostas ou responde sozinho, como cada número escolher em Integrações. Sozinho, o cliente recebe o que está na base do assistente do número: use um assistente só com o que pode ser dito a qualquer pessoa.',
  },
];

const FEATURE_USAGE: Record<string, string> = {
  EDITOR: 'Textos',
  PUBLICATIONS: 'Publicações',
  MATTERS: 'Processos',
  COPILOT: 'Perguntas',
  KNOWLEDGE: 'Base de conhecimento',
  WHATSAPP: 'WhatsApp',
};

const TriagePaused = () => (
  <Banner tone="warning">
    A triagem automática parou: acabaram os créditos do mês que ela pode usar. Ela volta no dia 1º; até lá, as
    publicações chegam sem urgência, resumo nem prazo sugerido.
  </Banner>
);

/** A base jurídica do Orvya IA, comum a todos os escritórios: só a versão e a data. */
function LegalBaseCard() {
  const ia = useIaName();
  const q = useQuery({
    queryKey: ['captain', 'legal-base'],
    queryFn: ({ signal }) =>
      api.get<{ legalBase: { version: number; label: string | null; baseDate: string } | null }>(
        '/captain/legal-base',
        undefined,
        { signal },
      ),
  });
  const b = q.data?.legalBase;
  if (!b) return null;
  return (
    <SettingsSection title={`Base jurídica do ${ia}`}>
      <p className="m-0 text-sm">
        O {ia} redige e analisa peças seguindo a própria base jurídica, versão {b.version}, de{' '}
        {b.baseDate}. As instruções, diretrizes e limites do assistente do escritório valem mais que ela.
      </p>
      <p className="mb-0 text-xs text-muted-foreground">
        Os dados usados nas peças (razão social, signatários, preposto e conta para alvará) ficam em{' '}
        <Link to={captainConfigHref('pieces')}>Peças e assinaturas</Link>.
      </p>
    </SettingsSection>
  );
}

/**
 * Configurações › Orvya IA: uma página para cada parte — o que o Orvya IA faz no escritório, quem pode usar e o teto de
 * créditos, os créditos do mês, os dados das peças e o assistente do escritório (a base de conhecimento). É tela de
 * administrador.
 */
export default function CaptainTab() {
  const ia = useIaName();
  const comNome = (texto: string) => texto.replaceAll('Orvya IA', ia);
  const path = (useParams()['*'] ?? '').split('/').filter(Boolean);
  const section = CAPTAIN_CONFIG_SECTIONS.find((s) => s.key === path[0])?.key ?? null;
  const sub = KNOWLEDGE_SECTIONS.find((s) => s.key === path[1])?.key ?? null;
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => api.get<CaptainAccountView>('/captain/account', undefined, { signal }),
  });
  const usage = useQuery({
    queryKey: ['captain', 'usage'],
    queryFn: ({ signal }) => api.get<CaptainUsageView>('/captain/usage', undefined, { signal }),
  });
  const [limit, setLimit] = useState('');
  const [saving, setSaving] = useState(false);
  const a = q.data;
  useEffect(() => {
    if (a) setLimit(a.monthlyCreditLimit != null ? String(a.monthlyCreditLimit) : '');
  }, [a]);

  const save = async (body: Record<string, unknown>, message: string) => {
    setSaving(true);
    try {
      qc.setQueryData(KEY, await api.put<CaptainAccountView>('/captain/account', body));
      void qc.invalidateQueries({ queryKey: STATUS_KEY });
      toast.success(message);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (!section) return <Navigate to={captainConfigHref('features')} replace />;
  if (section === 'assistant' && !sub)
    return <Navigate to={captainConfigHref('assistant', 'assistants')} replace />;
  if (section !== 'assistant' && path.length > 1) return <Navigate to={captainConfigHref(section)} replace />;
  if (q.isLoading) return <Skeleton height={140} count={2} />;
  if (q.isError || !a)
    return (
      <ErrorCard
        title={`Não foi possível carregar o ${ia}.`}
        error={q.error}
        onRetry={() => void q.refetch()}
      />
    );
  if (!a.available)
    return (
      <Banner tone="info">
        O {ia} não está disponível no plano do escritório. Fale com o suporte do Orvya para saber como
        incluir.
      </Banner>
    );

  const u = a.usage;
  return (
    // As seções são subitens do menu das configurações (AdminLayout, 28/12/2026): as partes da configuração e, depois de
    // uma linha, os subitens da base de conhecimento.
    <SecondarySidebar<string>
      ariaLabel={`Configurações do ${ia}`}
      value={section === 'assistant' ? `assistant/${sub}` : section}
      items={[
        ...CAPTAIN_CONFIG_SECTIONS.filter((item) => item.key !== 'assistant').map((item) => ({
          key: item.key as string,
          label: item.label,
          icon: <Icon name={item.icon} />,
        })),
        ...KNOWLEDGE_SECTIONS.map((item, index) => ({
          key: `assistant/${item.key}`,
          label: item.label,
          divider: index === 0,
        })),
      ]}
      renderLink={(item, props, content) => (
        <Link to={`/app/config/captain/${item.key}`} {...props}>
          {content}
        </Link>
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-5">
        {!a.ready && (
          <Banner tone="warning">
            O {ia} está indisponível no momento. Tente mais tarde. Se continuar, fale com o suporte do
            Orvya.
          </Banner>
        )}
        {section === 'features' && (
          <div className="flex flex-col gap-8">
            {a.triagePaused && <TriagePaused />}
            <SettingsSection className="captain-card">
              <FormStack>
                {FEATURES.filter((f) => f.key !== 'chatgpt' || a.chatgptAvailable).map((f) => (
                  <div key={f.key}>
                    <Switch
                      checked={a.features[f.key]}
                      onChange={(v) =>
                        void save(
                          { features: { [f.key]: v } },
                          v ? `${comNome(f.label)}: ligado.` : `${comNome(f.label)}: desligado.`,
                        )
                      }
                      label={comNome(f.label)}
                    />
                    <p className="m-0 ml-12 text-xs text-muted-foreground">{comNome(f.hint)}</p>
                  </div>
                ))}
                <p className="m-0 text-xs text-muted-foreground">
                  Processos em segredo de justiça ficam sempre de fora.
                </p>
              </FormStack>
            </SettingsSection>
            <LegalBaseCard />
          </div>
        )}
        {section === 'access' && (
          <div>
            <SettingsSection>
              <FormStack>
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium">Quem pode usar o {ia}</span>
                  {/* Dois checkboxes que se excluem: um dos dois fica sempre marcado. */}
                  <div
                    className="flex flex-wrap gap-x-6 gap-y-2"
                    role="group"
                    aria-label={`Quem pode usar o ${ia}`}
                  >
                    <Checkbox
                      id="captain-members-all"
                      label="Toda a equipe"
                      checked={a.members === 'ALL'}
                      onCheckedChange={(v) => {
                        if (v === true && a.members !== 'ALL')
                          void save({ members: 'ALL' }, `Toda a equipe pode usar o ${ia}.`);
                      }}
                    />
                    <Checkbox
                      id="captain-members-admins"
                      label="Só administradores"
                      checked={a.members === 'ADMINS'}
                      onCheckedChange={(v) => {
                        if (v === true && a.members !== 'ADMINS')
                          void save({ members: 'ADMINS' }, `Só os administradores usam o ${ia}.`);
                      }}
                    />
                  </div>
                  <p className="m-0 text-xs text-muted-foreground">
                    Mudar estas opções e ver o uso é sempre só para administradores.
                  </p>
                </div>
                <Field label="Teto de créditos por mês" htmlFor="captain-limit">
                  <div className="flex items-center gap-2">
                    <TextInput
                      id="captain-limit"
                      inputMode="numeric"
                      className="w-28"
                      placeholder="Sem teto"
                      value={limit}
                      onChange={(e) => setLimit(e.target.value.replace(/\D/g, ''))}
                    />
                    <span className="text-sm text-muted-foreground">créditos</span>
                    <Button
                      variant="outline"
                      className="ml-auto"
                      loading={saving}
                      disabled={limit === (a.monthlyCreditLimit ? String(a.monthlyCreditLimit) : '')}
                      onClick={() =>
                        void save({ monthlyCreditLimit: limit ? Number(limit) : null }, 'Teto salvo.')
                      }
                    >
                      Salvar
                    </Button>
                  </div>
                </Field>
                <p className="mb-0 -mt-2 text-[12px] text-muted-foreground">
                  Em branco: valem só os créditos do plano. Cada pergunta gasta créditos conforme o tamanho do
                  trabalho; acabados os do mês, o {ia} para até o dia 1º.
                </p>
              </FormStack>
            </SettingsSection>
          </div>
        )}
        {section === 'usage' && (
          <div>
            <SettingsSection description={`${u.month.slice(5)}/${u.month.slice(0, 4)}`}>
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <p className="m-0 text-xs text-muted-foreground">Créditos do mês</p>
                  <p className="m-0 text-2xl font-semibold">
                    {formatCredits(u.left)}
                    <span className="text-sm font-normal text-muted-foreground">
                      {' '}
                      de {formatCredits(u.total)} restantes
                    </span>
                  </p>
                  <ProgressBar
                    label="Créditos do mês usados"
                    value={u.total > 0 ? Math.min(100, Math.round((u.used / u.total) * 100)) : 100}
                    tone={u.blocked ? 'danger' : u.low ? 'warning' : 'success'}
                  />
                  <p className="m-0 text-xs text-muted-foreground">
                    {u.actions} {u.actions === 1 ? 'resposta' : 'respostas'} no mês
                    {a.monthlyCreditLimit && a.monthlyCreditLimit < u.planCredits
                      ? ` · teto do escritório: ${formatCredits(a.monthlyCreditLimit)} de ${formatCredits(u.planCredits)} do plano`
                      : ''}
                    .
                  </p>
                  {u.blocked ? (
                    <Banner tone="danger">
                      Os créditos deste mês acabaram. O {ia} volta a responder no dia 1º.
                    </Banner>
                  ) : u.low ? (
                    <Banner tone="warning">Restam menos de 20% dos créditos do mês.</Banner>
                  ) : null}
                  {a.triagePaused && <TriagePaused />}
                </div>
                {usage.data && (
                  <>
                    <div className="border-t border-border pt-3 text-sm">
                      <p className="m-0 mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        Por funcionalidade
                      </p>
                      <ul className="m-0 list-none space-y-0.5 p-0">
                        {Object.entries(FEATURE_USAGE).map(([k, label]) => (
                          <li key={k} className="flex justify-between">
                            <span>{label}</span>
                            <span className="tabular-nums">
                              {formatCredits(
                                usage.data.byFeature[k as keyof CaptainUsageView['byFeature']] ?? 0,
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="border-t border-border pt-3 text-sm">
                      <p className="m-0 mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        Por pessoa
                      </p>
                      {usage.data.byUser.length ? (
                        <ul className="m-0 list-none space-y-0.5 p-0">
                          {usage.data.byUser.map((p) => (
                            <li key={p.userId} className="flex justify-between gap-2">
                              <span className="truncate">{p.name}</span>
                              <span className="tabular-nums">{formatCredits(p.credits)}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="m-0 text-muted-foreground">Ninguém usou o {ia} neste mês.</p>
                      )}
                      {usage.data.failed > 0 && (
                        <p className="m-0 mt-2 text-xs text-muted-foreground">
                          {usage.data.failed === 1
                            ? '1 pedido falhou e não gastou créditos.'
                            : `${usage.data.failed} pedidos falharam e não gastaram créditos.`}
                        </p>
                      )}
                    </div>
                  </>
                )}
              </div>
            </SettingsSection>
          </div>
        )}
        {section === 'pieces' && <OfficeLegalSection />}
        {section === 'assistant' &&
          (a.features.knowledge ? (
            <Suspense fallback={<Skeleton height={240} />}>
              <KnowledgePage section={sub ?? 'assistants'} />
            </Suspense>
          ) : (
            <Banner tone="info">
              A Base de conhecimento está desligada: o {ia} não consulta os documentos nem as perguntas do
              escritório. As instruções e os cenários do assistente continuam valendo; para mudá-los, ligue a
              base em <Link to={captainConfigHref('features')}>Funcionalidades</Link>.
            </Banner>
          ))}
      </div>
    </SecondarySidebar>
  );
}
