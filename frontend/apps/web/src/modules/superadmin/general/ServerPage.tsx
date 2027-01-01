import { useState, type ReactNode } from 'react';
import {
  Badge,
  Banner,
  Button,
  Card,
  CodeBlock,
  CopyButton,
  Disclosure,
  EmptyState,
  Field,
  FormModal,
  PageHeader,
  TextInput,
  type BadgeTone,
} from '@orvya/ui';
import { dateTime, relative } from '@/lib/format';
import { Load } from '../blocks/Load';
import { useServer, useSystemAction } from '../pages/system/data';
import type { ServerData, ServerRequest } from '../pages/system/types';
import { useSaPerms } from '../ui';
import { uptime } from './uptime';

type Run = ReturnType<typeof useSystemAction>['run'];
interface EditProps {
  pending: boolean;
  errors: Record<string, string>;
  run: Run;
  onClose: () => void;
}

const INSTALL = 'sudo scripts/install-host-agents.sh';
const TONE: Record<ServerRequest['status'], BadgeTone> = {
  pending: 'neutral',
  running: 'info',
  success: 'success',
  failed: 'danger',
};
const PRESETS = [
  { label: 'Cloudflare', servers: ['1.1.1.1', '1.0.0.1'] },
  { label: 'Google', servers: ['8.8.8.8', '8.8.4.4'] },
  { label: 'Quad9', servers: ['9.9.9.9', '149.112.112.112'] },
];

/** A VPS dos dois apps: a identificação, a troca do nome do host e do DNS, e o histórico delas. */
export default function ServerPage() {
  const q = useServer();
  return (
    <>
      <PageHeader title="Servidor" />
      <Load query={q}>{(data) => <Server {...data} />}</Load>
    </>
  );
}

function Server({ vps, agent, requests }: ServerData) {
  const { canWrite } = useSaPerms();
  const { run, pending, errors } = useSystemAction();
  const [editing, setEditing] = useState<'host' | 'dns' | null>(null);
  const active = requests.find((r) => r.status === 'pending' || r.status === 'running');
  const locked = !agent.installed
    ? 'Instale o agente do servidor para editar.'
    : active
      ? 'Aguarde a alteração em andamento terminar.'
      : undefined;
  const editable = (what: 'host' | 'dns', label: string, value: ReactNode) => (
    <span className="inline-flex flex-wrap items-center gap-2.5">
      {value}
      {canWrite && (
        <Button
          size="sm"
          variant="outline"
          aria-label={label}
          disabled={!!locked}
          title={locked}
          onClick={() => setEditing(what)}
        >
          Editar
        </Button>
      )}
    </span>
  );
  const copyable = (value: string, label: string) => (
    <span className="inline-flex items-center gap-2.5">
      <span className="break-all">{value}</span>
      <CopyButton iconOnly text={value} label={`Copiar o ${label}`} />
    </span>
  );
  const network: [ReactNode, ReactNode][] = [
    [
      'Nome do host',
      editable('host', 'Editar o nome do host', vps.hostname ? copyable(vps.hostname, 'nome do host') : '—'),
    ],
    [
      'DNS',
      editable(
        'dns',
        'Editar os servidores DNS',
        vps.dns.join(', ') || <span className="text-muted-foreground">sem leitura</span>,
      ),
    ],
    ...(vps.ipv4 ? [['IPv4', copyable(vps.ipv4, 'IPv4')] as [ReactNode, ReactNode]] : []),
    ...(vps.ipv6 ? [['IPv6', copyable(vps.ipv6, 'IPv6')] as [ReactNode, ReactNode]] : []),
  ];
  const cores = vps.cores && `${vps.cores} ${vps.cores === 1 ? 'núcleo' : 'núcleos'}`;
  const machine = (
    [
      ['Sistema operacional', vps.os],
      ['Kernel', vps.kernel],
      ['Processador', [cores, vps.cpu].filter(Boolean).join(' · ')],
      ['Ligado há', uptime(vps.uptimeSeconds)],
    ] as [ReactNode, ReactNode][]
  ).filter(([, value]) => value);
  const edit: EditProps = { run, pending, errors, onClose: () => setEditing(null) };
  return (
    <div className="flex flex-col gap-5">
      {!agent.installed && (
        <Banner
          tone="warning"
          title="Agente do servidor não instalado"
          action={<CopyButton size="sm" text={INSTALL} label="Copiar o comando" />}
        >
          Sem ele, o nome do host e o DNS ficam só para leitura. No servidor, na pasta da instalação do Orvya,
          rode uma vez: <code>{INSTALL}</code>
        </Banner>
      )}
      {active && (
        <Banner tone="progress" title={`${active.label} → ${active.value}`}>
          {active.statusLabel}
          {active.log && (
            <CodeBlock variant="terminal" wrap label="Registro do pedido" className="mt-2">
              {active.log}
            </CodeBlock>
          )}
        </Banner>
      )}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-5">
          <Card title="Rede e identificação" rows={network} />
          <Card title="Máquina" rows={machine} />
        </div>
        <Card title="Histórico de alterações" flush>
          {requests.length ? (
            <ul className="m-0 list-none divide-y divide-border p-0">
              {requests.map((r) => (
                <li key={r.id} className="px-5 py-3 text-sm">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="m-0 font-medium">{r.label}</p>
                      <p className="m-0 text-xs break-all text-muted-foreground">{r.value}</p>
                      <p className="m-0 text-xs text-muted-foreground" title={dateTime(r.at)}>
                        {[relative(r.at), r.user].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <Badge status tone={TONE[r.status]}>
                      {r.statusLabel}
                    </Badge>
                  </div>
                  {r.log && (
                    <Disclosure title="Registro" className="mt-1 -ml-2">
                      <CodeBlock variant="terminal" wrap label={`Registro: ${r.label}`}>
                        {r.log}
                      </CodeBlock>
                    </Disclosure>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact illustration="history" title="Nenhuma alteração feita pelo console" />
          )}
        </Card>
      </div>
      {editing === 'host' && <HostModal hostname={vps.hostname} {...edit} />}
      {editing === 'dns' && <DnsModal dns={vps.dns} max={agent.maxDns} {...edit} />}
    </div>
  );
}

function HostModal({ hostname, run, pending, errors, onClose }: EditProps & { hostname: string | null }) {
  const [value, setValue] = useState(hostname ?? '');
  return (
    <FormModal
      open
      onClose={onClose}
      title="Alterar o nome do host"
      confirmLabel="Aplicar"
      loading={pending}
      disabled={!value.trim()}
      onConfirm={() =>
        void run('POST', 'vps/hostname', { body: { hostname: value.trim() } }).then((ok) => ok && onClose())
      }
    >
      <Field
        label="Nome do host"
        required
        error={errors.hostname}
        hint="Nome simples (srv01) ou completo (srv01.suaempresa.com.br). Letras minúsculas, números, hífens e pontos."
      >
        <TextInput value={value} onChange={(event) => setValue(event.target.value)} />
      </Field>
      <Banner>
        Vale na hora e continua após reiniciar. Não muda o endereço dos apps nem o DNS público do domínio.
      </Banner>
    </FormModal>
  );
}

function DnsModal({ dns, max, run, pending, errors, onClose }: EditProps & { dns: string[]; max: number }) {
  const [servers, setServers] = useState(dns.length ? dns : ['']);
  const submit = async () => {
    // Sem as linhas vazias, a posição do erro que volta é a da linha na tela.
    const filled = servers.map((s) => s.trim()).filter(Boolean);
    setServers(filled);
    if (await run('POST', 'vps/dns', { body: { servers: filled } })) onClose();
  };
  return (
    <FormModal
      open
      onClose={onClose}
      title="Alterar os servidores DNS"
      confirmLabel="Aplicar"
      loading={pending}
      disabled={!servers.some((s) => s.trim())}
      onConfirm={() => void submit()}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">Preencher com:</span>
        {PRESETS.map((p) => (
          <Button key={p.label} size="sm" variant="outline" onClick={() => setServers(p.servers)}>
            {p.label}
          </Button>
        ))}
      </div>
      {servers.map((server, index) => (
        <Field
          key={index}
          label={index === 0 ? 'Servidor principal' : `Servidor ${index + 1}`}
          required={index === 0}
          error={errors[`servers.${index}`]}
          labelExtra={
            servers.length > 1 && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remover o servidor ${index + 1}`}
                onClick={() => setServers((all) => all.filter((_, i) => i !== index))}
              >
                Remover
              </Button>
            )
          }
        >
          <TextInput
            placeholder="1.1.1.1 ou 2606:4700:4700::1111"
            value={server}
            onChange={(event) =>
              setServers((all) => all.map((s, i) => (i === index ? event.target.value : s)))
            }
          />
        </Field>
      ))}
      {errors.servers && (
        <p role="alert" className="m-0 text-sm text-destructive">
          {errors.servers}
        </p>
      )}
      {servers.length < max && (
        <div>
          <Button size="sm" variant="ghost" onClick={() => setServers((all) => [...all, ''])}>
            Adicionar servidor
          </Button>
        </div>
      )}
      <Banner>
        Se os novos não responderem, voltam os anteriores. Os serviços dos apps passam a usar o novo DNS
        quando forem reiniciados por completo, como na troca de versão.
      </Banner>
    </FormModal>
  );
}
