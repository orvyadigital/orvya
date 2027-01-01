import { cn } from '@orvya/ui/lib/utils';
import type { ConnectionMode } from './api';
import { MODE_INTRO } from './connectionModes';

/**
 * Ícones das conexões, todos em verde e sem fundo: o glifo oficial do WhatsApp (centro de marca da Meta) na API e o
 * balão aberto para o "+" na coexistência e para o código no QR Code (desenhos pedidos pelo dono).
 */
export function WhatsAppLogo({ mode, className }: { mode: ConnectionMode; className?: string }) {
  return (
    <img
      src={`/brand/integrations/${MODE_INTRO[mode].logo}.svg`}
      alt=""
      className={cn('size-7 shrink-0', className)}
    />
  );
}
