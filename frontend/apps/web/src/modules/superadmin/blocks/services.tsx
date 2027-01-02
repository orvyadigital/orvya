import { Link } from 'react-router-dom';
import { Card, StatusDot, type StatusTone } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { useSaPerms } from '../ui';

/** Os serviços que os dois apps têm, com o mesmo nome e na mesma ordem. */
export const SERVICES = {
  api: 'Aplicativo',
  database: 'Banco de dados',
  cache: 'Cache',
  queue: 'Filas',
  scheduler: 'Agendador',
  storage: 'Armazenamento',
  mail: 'E-mail',
  documents: 'Documentos',
} as const;
export type ServiceKey = keyof typeof SERVICES;

export interface Service {
  key: ServiceKey;
  tone: Extract<StatusTone, 'success' | 'warning' | 'danger' | 'off'>;
  detail: string;
  to?: string | null;
}

export const SERVICE_STATE: Record<Service['tone'], string> = {
  success: 'Funcionando',
  warning: 'Atenção',
  danger: 'Com falha',
  off: 'Desligado',
};

const ServiceState = ({ tone }: { tone: Service['tone'] }) => (
  <span
    className={cn(
      'inline-flex items-center gap-2 text-sm',
      tone === 'danger' && 'text-destructive',
      tone === 'off' && 'text-muted-foreground',
    )}
  >
    <StatusDot tone={tone} />
    {SERVICE_STATE[tone]}
  </span>
);

/** Serviços de um app: o nome, o que se sabe dele e a situação. */
export function ServicesCard({ services }: { services: Service[] }) {
  const { canOpen } = useSaPerms();
  return (
    <Card title="Serviços" flush>
      <ul className="m-0 list-none divide-y divide-border p-0">
        {services.map((service) => {
          const body = (
            <>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{SERVICES[service.key]}</span>
                <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {service.detail}
                </span>
              </span>
              <ServiceState tone={service.tone} />
            </>
          );
          const row = 'flex min-h-12 items-center gap-3 px-5 py-2.5 text-foreground no-underline';
          return (
            <li key={service.key}>
              {service.to && canOpen(service.to) ? (
                <Link to={service.to} className={`${row} hover:bg-muted/50`}>
                  {body}
                </Link>
              ) : (
                <div className={row}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
