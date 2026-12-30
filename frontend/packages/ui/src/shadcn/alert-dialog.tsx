import {
  ModalNavigationProvider,
  useModalNavigation,
  useModalPresentation,
} from '../components/modal-navigation';
import { focusPanelOnOpen } from '../components/overlays';
import * as React from 'react';
import { cn } from 'cn';
import { AlertDialog as AlertDialogPrimitive } from 'radix-ui';

import { Button } from '@orvya/ui/shadcn/button';

function AlertDialog({ ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Root>) {
  const navigation = useModalNavigation(props);
  return (
    <ModalNavigationProvider value={navigation.state}>
      <AlertDialogPrimitive.Root
        data-slot="alert-dialog"
        {...props}
        open={navigation.state.active}
        onOpenChange={navigation.onOpenChange}
      />
    </ModalNavigationProvider>
  );
}

function AlertDialogPortal({ children, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Portal>) {
  const presentation = useModalPresentation();
  if (!presentation.open || !presentation.registered) return null;
  return (
    <AlertDialogPrimitive.Portal forceMount {...props}>
      <div
        data-slot="alert-dialog-portal"
        className="pointer-events-none fixed inset-0 z-50 grid grid-cols-1 grid-rows-1 place-items-center"
      >
        {children}
      </div>
    </AlertDialogPrimitive.Portal>
  );
}

function AlertDialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Overlay>) {
  const presentation = useModalPresentation();
  if (!presentation.active) return null;
  return (
    <AlertDialogPrimitive.Overlay
      data-slot="alert-dialog-overlay"
      className={cn('pointer-events-auto fixed inset-0 z-50 bg-modal-overlay/40', className)}
      {...props}
    />
  );
}

/** Superfície da confirmação (`ConfirmDialog`): raio, título e rodapé iguais aos dos modais, numa largura menor. */
function AlertDialogContent({
  className,
  size = 'default',
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Content> & {
  size?: 'default' | 'sm';
}) {
  const presentation = useModalPresentation();
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        data-slot="alert-dialog-content"
        data-size={size}
        className={cn(
          'group/alert-dialog-content pointer-events-auto relative z-50 grid max-h-[calc(100dvh-2rem)] w-full gap-3 overflow-y-auto overscroll-contain rounded-lg bg-popover p-4 text-popover-foreground ring-1 ring-border dark:ring-ink-neutral/10 outline-none data-[size=default]:max-w-xs data-[size=sm]:max-w-64 data-[size=default]:sm:max-w-sm',
          className,
        )}
        {...props}
        {...presentation.contentProps}
        onOpenAutoFocus={presentation.whenActive(props.onOpenAutoFocus ?? focusPanelOnOpen)}
        style={{ ...props.style, ...presentation.contentProps.style }}
        onFocusCapture={(event) => {
          presentation.contentProps.onFocusCapture(event);
          props.onFocusCapture?.(event);
        }}
        onEscapeKeyDown={presentation.whenActive(props.onEscapeKeyDown)}
      />
    </AlertDialogPortal>
  );
}

function AlertDialogTitle({ className, ...props }: React.ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return (
    <AlertDialogPrimitive.Title
      data-slot="alert-dialog-title"
      className={cn(
        'text-base font-semibold [overflow-wrap:anywhere] sm:group-data-[size=default]/alert-dialog-content:group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2',
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogCancel({
  className,
  variant = 'cancel',
  size = 'sm',
  ...props
}: React.ComponentProps<typeof AlertDialogPrimitive.Cancel> &
  Pick<React.ComponentProps<typeof Button>, 'variant' | 'size'>) {
  return (
    <Button variant={variant} size={size} asChild>
      <AlertDialogPrimitive.Cancel data-slot="alert-dialog-cancel" className={cn(className)} {...props} />
    </Button>
  );
}

export {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
};
