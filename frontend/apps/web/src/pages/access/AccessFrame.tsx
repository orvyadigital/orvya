import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Button, Logo, Spinner } from '@orvya/ui';
import { Check, ChevronRight } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import { siteUrl } from '@/lib/siteLinks';
import { AccessBanner } from './AccessBanner';
import './access.css';

/**
 * Página de acesso no layout do login da RD Station (31/12/2026, pedido do dono), com os componentes, a fonte e as cores
 * do Orvya: faixa branca com a marca no topo; embaixo, o banner à esquerda (`AccessBanner`) e, à direita, sobre o branco, a
 * frase com o botão para a outra tela (`prompt`, com `AccessPrompt`), o cartão branco e a assinatura. Nas telas
 * estreitas fica só a coluna do cartão; a instalação (`xwide`) não tem banner.
 * `brand` diz para onde a marca leva: o login (telas públicas), o app (configuração inicial) ou lugar nenhum; sem ele, o
 * site.
 */
export function AccessPage({
  children,
  prompt,
  size = 'base',
  brand = 'site',
  legal,
}: {
  children: ReactNode;
  /** Frase e botão acima do cartão ("Ainda não tem uma conta?"). */
  prompt?: ReactNode;
  size?: 'base' | 'xwide';
  brand?: AccessBrandTarget;
  /** Termos e Política no rodapé, na tela sem o aviso legal no cartão. */
  legal?: boolean;
}) {
  // Sem a faixa que o app reserva para a barra de rolagem (global.css): o fundo e o topo vão até a borda.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.accessPage = '';
    return () => {
      delete root.dataset.accessPage;
    };
  }, []);
  return (
    <div className="access-page">
      <div className="access-shell">
        <a className="skip-link" href="#conteudo">
          Pular para o conteúdo
        </a>
        <AccessHeader brand={brand} />
        <div className="access-body">
          {size === 'base' && <AccessBanner />}
          <main id="conteudo" tabIndex={-1} className="access-main">
            <div className="access-column" data-size={size}>
              {prompt}
              {children}
              <AccessFooter legal={legal} />
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}

type AccessBrandTarget = 'site' | 'login' | 'app' | 'static';

/** Topo das telas de acesso: a marca à esquerda e, quando houver, uma ação à direita. */
export function AccessHeader({ brand, end }: { brand: AccessBrandTarget; end?: ReactNode }) {
  return (
    <header className="access-header">
      <AccessBrand to={brand} />
      {end && <div className="access-header-end">{end}</div>}
    </header>
  );
}

/** Acima do cartão: a pergunta e, ao lado, o botão claro que leva à outra tela ("Já tem uma conta?" e "Entrar"). */
export function AccessPrompt({
  text,
  to,
  action,
  onClick,
}: {
  text: string;
  to: string;
  action: string;
  onClick?: () => void;
}) {
  return (
    <p className="access-prompt">
      <span>{text}</span>
      <Link className="access-prompt-link" to={to} onClick={onClick}>
        {action}
      </Link>
    </p>
  );
}

/** Marca no topo: leva ao site, ao login, ao app ou não leva a lugar nenhum. */
export function AccessBrand({ to }: { to: AccessBrandTarget }) {
  const logo = <Logo width={112} />;
  if (to === 'static') return <span className="access-brand">{logo}</span>;
  if (to === 'site')
    return (
      <a className="access-brand" href={siteUrl('/')} aria-label="Orvya, ir para o site">
        {logo}
      </a>
    );
  return (
    <Link
      className="access-brand"
      to={to === 'login' ? '/login' : '/app/workspace'}
      aria-label={to === 'login' ? 'Orvya, ir para o login' : 'Orvya, ir para o Início'}
    >
      {logo}
    </Link>
  );
}

/**
 * Abaixo do cartão, a assinatura. Os Termos e a Política já estão no aviso legal do login e do cadastro (`AccessConsent`);
 * `legal` os põe aqui na tela que não tem esse aviso (convite).
 */
export function AccessFooter({ legal }: { legal?: boolean }) {
  return (
    <footer className="access-footer">
      {legal && (
        <nav aria-label="Documentos legais">
          <a href={siteUrl('/termos')} target="_blank" rel="noreferrer">
            Termos de Uso
          </a>
          <a href={siteUrl('/privacidade')} target="_blank" rel="noreferrer">
            Política de Privacidade
          </a>
        </nav>
      )}
      <span>© {new Date().getFullYear()} Orvya Digital Ltda - Todos os direitos reservados.</span>
    </footer>
  );
}

/**
 * Bloco do formulário. `progress` põe o andamento das etapas no topo (cadastro e recuperação da senha): "Etapa 2 de 4"
 * e um traço fino por etapa, lido pelos leitores de tela como "Etapa 2 de 4 (50%)".
 */
export function AccessCard({
  children,
  progress,
  labelledBy,
}: {
  children: ReactNode;
  progress?: { step: number; total: number; label?: string };
  labelledBy?: string;
}) {
  return (
    <section className="access-card" aria-labelledby={labelledBy}>
      {progress && <AccessProgress {...progress} />}
      {children}
    </section>
  );
}

/** Andamento em traços finos, um por etapa: as feitas e a atual em azul, as próximas em cinza. */
function AccessProgress({
  step,
  total,
  label = 'Andamento',
}: {
  step: number;
  total: number;
  label?: string;
}) {
  const current = Math.min(total, Math.max(0, step));
  const percent = Math.round((current / total) * 100);
  return (
    <div
      className="access-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`Etapa ${current} de ${total} (${percent}%)`}
    >
      <span className="access-progress-label" aria-hidden>
        Etapa {current} de {total}
      </span>
      <span className="access-progress-track" aria-hidden>
        {Array.from({ length: total }, (_, index) => (
          <span key={index} data-done={index < current || undefined} />
        ))}
      </span>
    </div>
  );
}

/** Título da etapa (h1) e a frase de apoio logo abaixo. */
export function AccessHeading({
  id,
  title,
  children,
  center,
  large,
}: {
  id?: string;
  title: ReactNode;
  children?: ReactNode;
  center?: boolean;
  /** Título grande, de uma palavra ("Entrar"). */
  large?: boolean;
}) {
  return (
    <header className={cn('flex flex-col gap-2', center && 'items-center text-center')}>
      <h1 id={id} className="access-title" data-large={large || undefined}>
        {title}
      </h1>
      {children && <p className="access-lead">{children}</p>}
    </header>
  );
}

/**
 * "Voltar" em texto à esquerda e a ação principal à direita. O "Voltar" fica num invólucro próprio: um botão `cancel`
 * como filho direto transformaria os vizinhos em ações de texto (regra dos rodapés de modal em global.css).
 */
export function AccessActions({
  onBack,
  backLabel = 'Voltar',
  backDisabled,
  children,
}: {
  onBack?: () => void;
  backLabel?: string;
  backDisabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="access-actions">
      {onBack ? (
        <span className="flex">
          <Button variant="cancel" className="px-0" disabled={backDisabled} onClick={onBack}>
            {backLabel}
          </Button>
        </span>
      ) : (
        <span aria-hidden />
      )}
      {children}
    </div>
  );
}

/** Aviso legal das telas que entram ou criam a conta: os Termos e a Política, em outra aba. */
export function AccessConsent({ action, center }: { action: string; center?: boolean }) {
  return (
    <p className={cn('access-legal', center && 'text-center')}>
      {action}, você aceita os{' '}
      <a href={siteUrl('/termos')} target="_blank" rel="noreferrer">
        Termos de Uso
      </a>{' '}
      e a{' '}
      <a href={siteUrl('/privacidade')} target="_blank" rel="noreferrer">
        Política de Privacidade
      </a>{' '}
      do Orvya.
    </p>
  );
}

/** Separador entre o Google/Apple e o e-mail: uma linha com "ou" no meio. */
export function AccessOr() {
  return <p className="access-or">ou</p>;
}

/** Respostas de um clique: escolher uma já leva à etapa seguinte. */
export function ChoiceList<V extends string>({
  label,
  options,
  value,
  onPick,
  disabled,
}: {
  label: string;
  options: readonly { value: V; label: string }[];
  value?: V | '';
  onPick: (value: V) => void;
  disabled?: boolean;
}) {
  return (
    <ul className="access-choices" aria-label={label}>
      {options.map((option) => (
        <li key={option.value}>
          <button
            type="button"
            className="access-choice"
            aria-pressed={value === option.value}
            disabled={disabled}
            onClick={() => onPick(option.value)}
          >
            <span>{option.label}</span>
            <ChevronRight size="sm" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Sequências como 123456 ou 654321 (ou letras como abcd) deixam a senha fácil de adivinhar. */
function hasSequence(value: string) {
  const chars = [...value.toLowerCase()];
  for (let i = 0; i + 3 < chars.length; i++) {
    const codes = chars.slice(i, i + 4).map((char) => char.codePointAt(0)!);
    const step = codes[1] - codes[0];
    if (Math.abs(step) === 1 && codes.every((code, index) => index === 0 || code - codes[index - 1] === step))
      return true;
  }
  return false;
}

const PASSWORD_TIPS = [
  {
    key: 'case',
    label: 'Maiúsculas e minúsculas',
    met: (v: string) => /\p{Ll}/u.test(v) && /\p{Lu}/u.test(v),
  },
  { key: 'digit', label: 'Números', met: (v: string) => /\d/.test(v) },
  { key: 'symbol', label: 'Símbolos, como !@#$', met: (v: string) => /[^\p{L}\p{N}\s]/u.test(v) },
  { key: 'sequence', label: 'Nada de 123456', met: (v: string) => v.length >= 4 && !hasSequence(v) },
] as const;

/**
 * Dicas de senha forte. A política do Orvya só exige 6 caracteres (dica do campo); os selos ficam verdes conforme a senha
 * ganha força, sem bloquear o envio.
 */
export function PasswordTips({ value }: { value: string }) {
  return (
    <div className="access-tips" aria-live="polite">
      <p>Para deixar a senha mais forte, combine:</p>
      <ul>
        {PASSWORD_TIPS.map((tip) => {
          const met = tip.met(value);
          return (
            <li key={tip.key} data-met={met}>
              <Check size="xs" aria-hidden />
              {tip.label}
              <span className="sr-only">{met ? ' (atendido)' : ' (pendente)'}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Aguarde de página inteira enquanto o pedido roda (envio do cadastro). */
export function ProcessingOverlay({ label }: { label: string }) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);
  return createPortal(
    <div className="access-overlay">
      <div className="access-overlay-box">
        <Spinner label={label} />
      </div>
    </div>,
    document.body,
  );
}

/** Etapas da configuração inicial: concluídas com o visto verde, a atual destacada e as próximas em cinza. */
export function WelcomeSteps({ steps, current }: { steps: readonly string[]; current: number }) {
  return (
    <nav className="welcome-steps" aria-label="Etapas da configuração">
      <ol>
        {steps.map((label, index) => {
          const state = index < current ? 'done' : index === current ? 'current' : 'todo';
          return (
            <li key={label} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
              <span className="welcome-steps-dot" aria-hidden>
                {state === 'done' && <Check />}
              </span>
              <span className="welcome-steps-label">
                {label}
                <span className="sr-only">
                  {state === 'done' ? ', concluída' : state === 'current' ? ', etapa atual' : ''}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
