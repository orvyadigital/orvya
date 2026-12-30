import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Banner, Button, PageHeader } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { ArrearsArt, BenefitsArt, DebtArt, SavedArt, ToolsArt } from './calcArt';
import CalculationsPage from './CalculationsPage';
import { useRgpsEnabled, useRgpsIntegration } from './rgps/api';

type CalculatorCard = {
  to: string;
  title: string;
  description: string;
  /** Texto do botão. */
  action: string;
  art: ReactNode;
  /** Calculada pela Fábrica: sem a integração ativa, fica indisponível. */
  integration?: boolean;
};

export const CALCULATOR_CARDS: CalculatorCard[] = [
  {
    to: '/app/calculos/novo',
    title: 'Atualização judicial',
    description: 'Corrija débitos com juros, multa e honorários e gere a memória de cálculo.',
    action: 'Novo cálculo',
    art: <DebtArt />,
  },
  {
    to: '/app/calculos/rgps/utilidades',
    title: 'Utilidades',
    description: 'Converta tempo especial, confira a prescrição, use os simuladores e divida PDFs.',
    action: 'Abrir ferramentas',
    art: <ToolsArt />,
  },
  {
    to: '/app/calculos/rgps/beneficios',
    title: 'RGPS Benefícios',
    description: 'Apure o tempo de contribuição do segurado e calcule a renda mensal inicial.',
    action: 'Calcular benefício',
    art: <BenefitsArt />,
    integration: true,
  },
  {
    to: '/app/calculos/rgps/atrasados',
    title: 'RGPS Atrasados',
    description: 'Some as parcelas vencidas com correção e juros e chegue ao valor da causa.',
    action: 'Calcular atrasados',
    art: <ArrearsArt />,
    integration: true,
  },
  {
    to: '/app/calculos/meus',
    title: 'Meus cálculos',
    description: 'Encontre e abra os cálculos que o escritório já salvou.',
    action: 'Ver cálculos',
    art: <SavedArt />,
  },
];

/** Filtros da lista de atualização judicial: com eles na URL, a lista abre direto (endereços guardados). */
const LIST_PARAMS = ['q', 'status', 'matterId', 'contactId'];

/** Botão do card: a pílula branca com a borda cinza, como a das prévias. */
const actionClass = 'rounded-full! border-border! bg-background! hover:bg-secondary!';

/**
 * Página inicial de Cálculos: as calculadoras em cards, no layout dos modelos do HubSpot (30/12/2026, pedido do dono):
 * ilustração, título, descrição e botão. Sem a funcionalidade `rgpsCalculations` liberada, segue a lista de cálculos de
 * atualização.
 */
export default function CalculationsHome() {
  const enabled = useRgpsEnabled();
  const [params] = useSearchParams();
  const integration = useRgpsIntegration(enabled);
  if (!enabled || LIST_PARAMS.some((p) => params.has(p))) return <CalculationsPage />;
  return (
    <div className="min-w-0">
      <PageHeader title="Cálculos" />
      {integration.data && !integration.data.active && (
        <Banner tone="warning" className="mb-5">
          {integration.data.message}
        </Banner>
      )}
      <p className="mt-0 mb-5 text-sm text-foreground">Escolha uma calculadora para começar</p>
      <nav aria-label="Calculadoras">
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-6 p-0">
          {CALCULATOR_CARDS.map((card) => {
            // Benefícios e atrasados são calculados pela Fábrica: sem a integração ativa (o aviso acima), o card não
            // pode parecer clicável para só falhar na tela seguinte. As utilidades rodam no próprio Orvya.
            const unavailable = !!card.integration && !!integration.data && !integration.data.active;
            const id = `calc-${card.to.split('/').pop()}`;
            return (
              <li
                key={card.to}
                className="relative flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground"
              >
                <div className={cn('border-b border-border', unavailable && 'opacity-50')}>{card.art}</div>
                <div className="flex flex-1 flex-col items-start p-5">
                  <div className="flex w-full items-center justify-between gap-3">
                    <h2 id={`${id}-title`} className="m-0 text-lg leading-6 font-semibold text-foreground">
                      {card.title}
                    </h2>
                    {unavailable && <Badge tone="warning">Indisponível</Badge>}
                  </div>
                  <p className="mt-2 mb-5 text-sm leading-6 text-foreground">{card.description}</p>
                  {unavailable ? (
                    <Button variant="outline" size="sm" disabled className={cn(actionClass, 'mt-auto')}>
                      {card.action}
                    </Button>
                  ) : (
                    <Button asChild variant="outline" size="sm" className={cn(actionClass, 'mt-auto')}>
                      {/* A área do link cobre o card inteiro; o nome acessível junta a ação e o título. */}
                      <Link
                        to={card.to}
                        id={`${id}-action`}
                        aria-labelledby={`${id}-action ${id}-title`}
                        className="after:absolute after:inset-0"
                      >
                        {card.action}
                      </Link>
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
