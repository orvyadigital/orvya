'use client';

/*
 * AI Elements › Message (registry.ai-sdk.dev/message.json), no desenho do Orvya. A resposta em Markdown é a do
 * Streamdown com três cuidados do app: links só para a web, e-mail e páginas do app (as do app pelo roteador), imagens
 * nunca baixadas (um endereço numa resposta levaria dados para fora) e os textos dos controles em português.
 */
import { memo, type ComponentProps, type HTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Streamdown, defaultRehypePlugins, type ExtraProps, type StreamdownTranslations } from 'streamdown';
import { Button } from '@orvya/ui/shadcn/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@orvya/ui/shadcn/tooltip';
import { cn } from '@orvya/ui/lib/utils';
import type { UIMessageRole } from './types';

export type MessageProps = HTMLAttributes<HTMLDivElement> & {
  from: UIMessageRole;
};

export const Message = ({ className, from, ...props }: MessageProps) => (
  <div
    className={cn(
      'group flex w-full max-w-[95%] flex-col gap-2',
      from === 'user' ? 'is-user ml-auto justify-end' : 'is-assistant',
      className,
    )}
    {...props}
  />
);

export type MessageContentProps = HTMLAttributes<HTMLDivElement>;

export const MessageContent = ({ className, ...props }: MessageContentProps) => (
  <div
    className={cn(
      'flex w-fit max-w-full min-w-0 flex-col gap-2 overflow-hidden text-sm',
      'group-[.is-user]:ml-auto group-[.is-user]:rounded-control-md group-[.is-user]:bg-secondary group-[.is-user]:px-4 group-[.is-user]:py-3 group-[.is-user]:text-foreground',
      'group-[.is-assistant]:text-foreground',
      className,
    )}
    {...props}
  />
);

export type MessageActionsProps = ComponentProps<'div'>;

export const MessageActions = ({ className, ...props }: MessageActionsProps) => (
  <div className={cn('flex items-center gap-1', className)} {...props} />
);

export type MessageActionProps = ComponentProps<typeof Button> & {
  tooltip?: string;
  label?: string;
};

export const MessageAction = ({
  tooltip,
  children,
  label,
  variant = 'ghost',
  size = 'icon-sm',
  ...props
}: MessageActionProps) => {
  const button = (
    <Button size={size} type="button" variant={variant} {...props}>
      {children}
      <span className="sr-only">{label || tooltip}</span>
    </Button>
  );

  if (tooltip) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
          <TooltipContent>
            <p className="m-0">{tooltip}</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return button;
};

/** Textos dos controles do Streamdown (copiar e baixar tabelas e blocos de código, tela cheia). */
const RESPONSE_TRANSLATIONS: Partial<StreamdownTranslations> = {
  close: 'Fechar',
  copied: 'Copiado',
  copyCode: 'Copiar código',
  copyLink: 'Copiar link',
  copyTable: 'Copiar tabela',
  copyTableAsCsv: 'Copiar como CSV',
  copyTableAsMarkdown: 'Copiar como Markdown',
  copyTableAsTsv: 'Copiar como TSV',
  downloadDiagram: 'Baixar diagrama',
  downloadDiagramAsMmd: 'Baixar como MMD',
  downloadDiagramAsPng: 'Baixar como PNG',
  downloadDiagramAsSvg: 'Baixar como SVG',
  downloadFile: 'Baixar arquivo',
  downloadImage: 'Baixar imagem',
  downloadTable: 'Baixar tabela',
  downloadTableAsCsv: 'Baixar como CSV',
  downloadTableAsMarkdown: 'Baixar como Markdown',
  errorMermaid: 'Não foi possível desenhar o diagrama.',
  exitFullscreen: 'Sair da tela cheia',
  externalLinkWarning: 'O link abre um site fora do Orvya.',
  imageNotAvailable: 'Imagem indisponível',
  mermaidAriaLabel: 'Diagrama',
  mermaidFormatMmd: 'MMD',
  mermaidFormatPng: 'PNG',
  mermaidFormatSvg: 'SVG',
  openExternalLink: 'Abrir link externo?',
  openLink: 'Abrir link',
  resetView: 'Restaurar a visualização',
  tableFormatCsv: 'CSV',
  tableFormatMarkdown: 'Markdown',
  tableFormatTsv: 'TSV',
  viewFullscreen: 'Tela cheia',
  zoomIn: 'Aproximar',
  zoomOut: 'Afastar',
};

/**
 * Destinos aceitos nos links das respostas — os mesmos do Markdown das minutas (modules/captain/chat/markdown.tsx):
 * web, e-mail e páginas do app (/app/...). Qualquer outro (javascript:, data:, caminhos do servidor) vira texto.
 */
export function responseHref(href: string | undefined): string | null {
  const value = href?.trim() ?? '';
  if (/^https?:\/\/\S+$/i.test(value) || /^mailto:\S+$/i.test(value)) return value;
  if (/^\/app(?:\/\S*)?$/.test(value)) return value;
  // Atividade ou lançamento citado pelo Orvya IA: abre por cima da página atual, como as menções (`mentionHref`).
  if (/^\?(?:activity|entry)=[\w-]+$/.test(value)) return value;
  return null;
}

const LINK_CLASS = 'font-medium text-primary-text underline underline-offset-2 [overflow-wrap:anywhere]';

/** Link de uma resposta para um destino já conferido (responseHref): os do app pelo roteador, os de fora em nova aba. */
export function AnswerLink({
  to,
  className,
  children,
}: {
  to: string;
  className: string;
  children: ReactNode;
}) {
  if (to.startsWith('/app') || to.startsWith('?'))
    return (
      <Link to={to} className={className}>
        {children}
      </Link>
    );
  return (
    <a href={to} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

function ResponseLink({ href, children }: ComponentProps<'a'> & ExtraProps) {
  const target = responseHref(href);
  if (!target) return <span>{children}</span>;
  return (
    <AnswerLink to={target} className={LINK_CLASS}>
      {children}
    </AnswerLink>
  );
}

/** Imagem nunca é baixada: fica o texto alternativo, quando há. */
function ResponseImage({ alt }: ComponentProps<'img'> & ExtraProps) {
  return alt ? <span className="text-muted-foreground">[{alt}]</span> : null;
}

const RESPONSE_COMPONENTS = { a: ResponseLink, img: ResponseImage };

/**
 * Plugins do HTML das respostas: os do Streamdown menos o harden (10/12/2026). Sem `defaultOrigin`, ele barrava os links
 * de atividade (`?activity=ID`) e escrevia "[blocked]" ao lado do nome; quem filtra os destinos é o ResponseLink
 * (responseHref), e as imagens nunca são baixadas (ResponseImage). O sanitize continua.
 */
export const RESPONSE_REHYPE = Object.entries(defaultRehypePlugins)
  .filter(([name]) => name !== 'harden')
  .map(([, plugin]) => plugin);

export type MessageResponseProps = Omit<ComponentProps<typeof Streamdown>, 'components' | 'translations'>;

export const MessageResponse = memo(
  ({ className, ...props }: MessageResponseProps) => (
    <Streamdown
      className={cn('size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0', className)}
      components={RESPONSE_COMPONENTS}
      translations={RESPONSE_TRANSLATIONS}
      linkSafety={{ enabled: false }}
      lineNumbers={false}
      rehypePlugins={RESPONSE_REHYPE}
      {...props}
    />
  ),
  // O texto e o cursor de digitação: o resto não muda entre as atualizações da resposta.
  (prevProps, nextProps) =>
    prevProps.children === nextProps.children &&
    prevProps.isAnimating === nextProps.isAnimating &&
    prevProps.className === nextProps.className &&
    prevProps.mode === nextProps.mode,
);

MessageResponse.displayName = 'MessageResponse';
