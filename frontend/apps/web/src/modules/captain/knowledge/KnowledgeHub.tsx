import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Banner, Button, Dropdown, EmptyState, Icon, Skeleton, type IconName } from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { captainConfigHref } from '@/modules/captain/configLinks';
import { useIaName } from '@/modules/captain/brand';
import {
  ASSISTANTS_KEY,
  customToolsKey,
  documentsKey,
  knowledgeApi,
  mcpServersKey,
  scenariosKey,
  type DocumentKind,
} from './api';
import { KnowledgePreview } from './KnowledgePreview';
import type { KnowledgePlace } from './KnowledgePage';

const KnowledgePage = lazy(() => import('./KnowledgePage'));

interface Row {
  label: string;
  /** Nulo enquanto carrega ou se não deu para contar. */
  count: number | null;
  noun: [one: string, many: string];
  /** Aonde leva quando já há algo. */
  place: KnowledgePlace;
  /** E quando não há nada: já abre o formulário. Sem ele, a linha só mostra a contagem. */
  add?: KnowledgePlace;
}

interface Source {
  key: string;
  icon: IconName;
  title: string;
  description: string;
  rows: Row[];
}

/**
 * Conhecimento, dentro do chat do Orvya IA (02/01/2027, pedido do dono), no layout de Fontes da Intercom: um cartão por tipo de
 * fonte, com o que já existe e o botão de adicionar ou gerenciar, e a prévia ao lado. As telas de cada parte são as de
 * Configurações › Orvya IA (KnowledgePage). Só para administradores.
 */
export default function KnowledgeHub({
  enabled,
  place,
  onPlace,
}: {
  /** A base de conhecimento está ligada no escritório. */
  enabled: boolean;
  /** Parte aberta; nula nas Fontes. */
  place: KnowledgePlace | null;
  onPlace: (place: KnowledgePlace | null) => void;
}) {
  const [preview, setPreview] = useState(() => window.innerWidth >= 1280);
  if (!enabled)
    return (
      <div className="p-6">
        <Banner tone="info">
          A Base de conhecimento está desligada. Ligue em{' '}
          <Link to={captainConfigHref('features')}>Funcionalidades</Link> para usar o que o escritório
          cadastrar aqui.
        </Banner>
      </div>
    );
  return (
    <div className="captain-knowledge">
      <div className="captain-knowledge-main visible-scrollbar">
        {place ? (
          <Suspense fallback={<Skeleton height={240} />}>
            <KnowledgePage key={`${place.section}:${place.create ?? place.filter ?? ''}`} {...place} />
          </Suspense>
        ) : (
          <Sources onPlace={onPlace} preview={preview} onPreview={() => setPreview((v) => !v)} />
        )}
      </div>
      {preview && <KnowledgePreview onClose={() => setPreview(false)} />}
    </div>
  );
}

function Sources({
  onPlace,
  preview,
  onPreview,
}: {
  onPlace: (place: KnowledgePlace) => void;
  preview: boolean;
  onPreview: () => void;
}) {
  const ia = useIaName();
  const assistants = useQuery({
    queryKey: ASSISTANTS_KEY,
    queryFn: ({ signal }) => knowledgeApi.assistants(signal),
  });
  const items = assistants.data?.items ?? [];
  // Nas conversas, quem responde é o assistente padrão: as contagens são dele.
  const assistant = items.find((a) => a.isDefault) ?? items[0] ?? null;
  const id = assistant?.id ?? '';
  const enabled = !!assistant;
  const documents = useQuery({
    queryKey: documentsKey(id),
    queryFn: ({ signal }) => knowledgeApi.documents(id, signal),
    enabled,
  });
  const scenarios = useQuery({
    queryKey: scenariosKey(id),
    queryFn: ({ signal }) => knowledgeApi.scenarios(id, signal),
    enabled,
  });
  const tools = useQuery({
    queryKey: customToolsKey(id),
    queryFn: ({ signal }) => knowledgeApi.customTools(id, signal),
    enabled,
  });
  const servers = useQuery({
    queryKey: mcpServersKey(id),
    queryFn: ({ signal }) => knowledgeApi.mcpServers(id, signal),
    enabled,
  });

  if (assistants.isLoading) return <Skeleton height={240} />;
  if (assistants.isError)
    return (
      <ErrorCard
        title="Não foi possível carregar a base de conhecimento."
        error={assistants.error}
        onRetry={() => void assistants.refetch()}
      />
    );
  if (!assistant)
    return (
      <EmptyState
        illustration="team"
        title="Comece criando um assistente"
        description={`É ele que guarda como o ${ia} responde e o que ele sabe sobre o escritório.`}
        action={
          <Button onClick={() => onPlace({ section: 'assistants', create: 'assistant' })}>
            Criar assistente
          </Button>
        }
      />
    );

  const files = documents.data?.items;
  const full = !!documents.data && documents.data.items.length >= documents.data.limit;
  const fileRow = (label: string, kind: DocumentKind, noun: Row['noun']): Row => ({
    label,
    count: files ? files.filter((d) => d.kind === kind).length : null,
    noun,
    place: { section: 'documents' },
    add: full ? undefined : { section: 'documents', create: kind },
  });
  const sources: Source[] = [
    {
      key: 'documents',
      icon: 'file-alt',
      title: 'Documentos',
      description: `O que o ${ia} lê para propor perguntas e respostas.`,
      rows: [
        fileRow('Arquivos', 'UPLOAD', ['arquivo', 'arquivos']),
        fileRow('Páginas da internet', 'URL', ['página', 'páginas']),
        fileRow('Textos', 'TEXT', ['texto', 'textos']),
      ],
    },
    {
      key: 'responses',
      icon: 'question-circle',
      title: 'Perguntas e respostas',
      description: 'O que ele usa para responder, só depois da aprovação da equipe.',
      rows: [
        {
          label: 'No ar',
          count: assistant.approvedResponses,
          noun: ['pergunta', 'perguntas'],
          place: { section: 'responses', filter: 'APPROVED' },
          add: { section: 'responses', create: 'response' },
        },
        {
          label: 'A revisar',
          count: assistant.pendingResponses,
          noun: ['pergunta', 'perguntas'],
          place: { section: 'responses', filter: 'PENDING' },
        },
      ],
    },
    {
      key: 'guidance',
      icon: 'sliders-h',
      title: 'Orientação',
      description: 'O jeito de responder, o que não fazer e o passo a passo de cada situação.',
      rows: [
        {
          label: 'Assistentes',
          count: items.length,
          noun: ['assistente', 'assistentes'],
          place: { section: 'assistants' },
        },
        {
          label: 'Cenários',
          count: scenarios.data?.items.length ?? null,
          noun: ['cenário', 'cenários'],
          place: { section: 'scenarios' },
          add: { section: 'scenarios', create: 'scenario' },
        },
      ],
    },
    {
      key: 'tools',
      icon: 'bolt',
      title: 'Ferramentas',
      description: 'Sistemas de fora do Orvya. Por enquanto, só a prévia as usa; o chat ainda não.',
      rows: [
        {
          label: 'Ferramentas próprias',
          count: tools.data?.items.length ?? null,
          noun: ['ferramenta', 'ferramentas'],
          place: { section: 'tools' },
          add: { section: 'tools', create: 'tool' },
        },
        {
          label: 'Servidores',
          count: servers.data?.items.length ?? null,
          noun: ['servidor', 'servidores'],
          place: { section: 'tools' },
          add: { section: 'tools', create: 'server' },
        },
      ],
    },
  ];

  return (
    <>
      <div className="captain-knowledge-top">
        <p className="m-0 min-w-0 flex-1 text-sm text-muted-foreground">
          O que o {ia} sabe sobre o escritório e como ele responde.
        </p>
        {!preview && (
          <Button variant="outline" onClick={onPreview}>
            Prévia
          </Button>
        )}
        <Dropdown
          align="end"
          trigger={(p) => (
            <Button {...p}>
              <Icon name="plus" aria-hidden /> Novo conteúdo
            </Button>
          )}
          items={[
            {
              label: 'Arquivo',
              icon: <Icon name="file-alt" aria-hidden />,
              disabled: full,
              onClick: () => onPlace({ section: 'documents', create: 'UPLOAD' }),
            },
            {
              label: 'Página da internet',
              icon: <Icon name="link" aria-hidden />,
              disabled: full,
              onClick: () => onPlace({ section: 'documents', create: 'URL' }),
            },
            {
              label: 'Texto',
              icon: <Icon name="align-left" aria-hidden />,
              disabled: full,
              onClick: () => onPlace({ section: 'documents', create: 'TEXT' }),
            },
            {
              label: 'Pergunta e resposta',
              icon: <Icon name="question-circle" aria-hidden />,
              onClick: () => onPlace({ section: 'responses', create: 'response' }),
            },
            {
              label: 'Cenário',
              icon: <Icon name="sliders-h" aria-hidden />,
              onClick: () => onPlace({ section: 'scenarios', create: 'scenario' }),
            },
          ]}
        />
      </div>
      <div className="captain-sources">
        {sources.map((source) => (
          <section key={source.key} aria-label={source.title} className="captain-source">
            <span aria-hidden className="captain-source-icon">
              <Icon name={source.icon} />
            </span>
            <h3 className="captain-source-title">{source.title}</h3>
            <p className="m-0 text-sm text-muted-foreground">{source.description}</p>
            <ul className="m-0 mt-3 list-none p-0">
              {source.rows.map((row) => (
                <SourceRow key={row.label} row={row} onPlace={onPlace} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function SourceRow({ row, onPlace }: { row: Row; onPlace: (place: KnowledgePlace) => void }) {
  const has = !!row.count;
  const target = has ? row.place : row.add;
  return (
    <li className="captain-source-row">
      <span aria-hidden className="captain-source-check" data-on={has || undefined}>
        {has && <Icon name="check" />}
      </span>
      <span className="min-w-0 flex-1 truncate text-sm">
        {row.label}{' '}
        <span className="text-muted-foreground">
          {row.count === null
            ? ''
            : has
              ? `${row.count} ${row.count === 1 ? row.noun[0] : row.noun[1]}`
              : 'Nada ainda'}
        </span>
      </span>
      {target && row.count !== null && (
        <Button
          size="sm"
          variant="secondary"
          aria-label={`${has ? 'Gerenciar' : 'Adicionar'}: ${row.label}`}
          onClick={() => onPlace(target)}
        >
          {has ? 'Gerenciar' : 'Adicionar'}
        </Button>
      )}
    </li>
  );
}
