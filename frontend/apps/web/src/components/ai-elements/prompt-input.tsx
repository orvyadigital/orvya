'use client';

/*
 * AI Elements › Prompt Input (registry.ai-sdk.dev/prompt-input.json), no desenho e nas regras do Orvya:
 * - cada anexo guarda o arquivo original (`file`) e segue assim no envio. O registro converte os anexos para data URL
 *   com fetch() de blob:, que a CSP do app (connect-src) bloqueia; aqui quem envia lê o arquivo;
 * - o texto e os anexos ficam sempre no PromptInputProvider; o `filterFiles` dele confere os arquivos antes de entrarem
 *   (tipos, tamanhos e limites de quem usa);
 * - `onSubmit` devolve `false` quando não enviou: a caixa fica como está;
 * - o `onKeyDown` e o `onPaste` de quem usa rodam antes dos da caixa (é por eles que andam as listas de @ e /), e o texto
 *   colado junto com um arquivo (célula de planilha) continua texto;
 * - sem o botão de ditado do registro: o reconhecimento de voz do navegador manda o áudio para servidores de fora.
 */
import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ChangeEventHandler,
  type ClipboardEventHandler,
  type ComponentProps,
  type FormEventHandler,
  type HTMLAttributes,
  type KeyboardEventHandler,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import { nanoid } from 'nanoid';
import { Icon, type IconName } from '@orvya/ui';
import { Button } from '@orvya/ui/shadcn/button';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@orvya/ui/shadcn/hover-card';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@orvya/ui/shadcn/input-group';
import { cn } from '@orvya/ui/lib/utils';
import type { FileUIPart } from './types';

// ============================================================================
// Provider Context & Types
// ============================================================================

/** Anexo na caixa: o FileUIPart do AI SDK, com o id e o arquivo original. */
export type PromptInputFile = FileUIPart & { id: string; file?: File };

/**
 * Confere os arquivos antes de entrarem na caixa e devolve os aceitos (pode trocar o nome ou o tipo). Quem recusa
 * avisa o porquê.
 */
export type PromptInputFileFilter = (incoming: File[], current: PromptInputFile[]) => File[];

export type AttachmentsContext = {
  files: PromptInputFile[];
  add: (files: File[] | FileList) => void;
  remove: (id: string) => void;
  clear: () => void;
  openFileDialog: () => void;
};

export type TextInputContext = {
  value: string;
  setInput: (v: string) => void;
  clear: () => void;
};

export type PromptInputControllerProps = {
  textInput: TextInputContext;
  attachments: AttachmentsContext;
  /** INTERNAL: Allows PromptInput to register the "open" callback of its file input */
  __registerFileInput: (open: () => void) => void;
};

const PromptInputController = createContext<PromptInputControllerProps | null>(null);

export const usePromptInputController = () => {
  const ctx = useContext(PromptInputController);
  if (!ctx) {
    throw new Error('Wrap your component inside <PromptInputProvider> to use usePromptInputController().');
  }
  return ctx;
};

/** A URL do objeto para a miniatura (o jsdom dos testes não tem `URL.createObjectURL`). */
function objectUrl(file: File) {
  return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : '';
}

function revokeUrl(url: string | undefined) {
  if (url?.startsWith('blob:') && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
}

const toAttachment = (file: File): PromptInputFile => ({
  id: nanoid(),
  type: 'file',
  url: objectUrl(file),
  mediaType: file.type,
  filename: file.name,
  file,
});

export type PromptInputProviderProps = PropsWithChildren<{
  initialInput?: string;
  /** Arquivos que já estavam na caixa (rascunho); não passam de novo pela conferência. */
  initialFiles?: File[];
  /** Confere os arquivos antes de entrarem; sem ele, entram todos. */
  filterFiles?: PromptInputFileFilter;
}>;

/** Guarda o texto e os anexos da caixa: todo PromptInput fica dentro de um. */
export function PromptInputProvider({
  initialInput: initialTextInput = '',
  initialFiles,
  filterFiles,
  children,
}: PromptInputProviderProps) {
  // ----- textInput state
  const [textInput, setTextInput] = useState(initialTextInput);
  const clearInput = useCallback(() => setTextInput(''), []);

  // ----- attachments state
  const [attachmentFiles, setAttachmentFiles] = useState<PromptInputFile[]>(() =>
    (initialFiles ?? []).map(toAttachment),
  );
  const openRef = useRef<() => void>(() => {});

  // Keep a ref to attachments for cleanup on unmount (avoids stale closure)
  const attachmentsRef = useRef(attachmentFiles);
  attachmentsRef.current = attachmentFiles;
  const filterRef = useRef(filterFiles);
  filterRef.current = filterFiles;

  const add = useCallback((files: File[] | FileList) => {
    const incoming = Array.from(files);
    if (incoming.length === 0) {
      return;
    }
    // A conferência vê também o que entrou agora há pouco, ainda antes do próximo render.
    const accepted = filterRef.current ? filterRef.current(incoming, attachmentsRef.current) : incoming;
    if (accepted.length === 0) {
      return;
    }
    const next = accepted.map(toAttachment);
    attachmentsRef.current = attachmentsRef.current.concat(next);
    setAttachmentFiles((prev) => prev.concat(next));
  }, []);

  // A referência acompanha cada mudança já na hora: limpar e devolver anexos no mesmo instante (restaurar a caixa) confere
  // a lista certa.
  const remove = useCallback((id: string) => {
    revokeUrl(attachmentsRef.current.find((f) => f.id === id)?.url);
    attachmentsRef.current = attachmentsRef.current.filter((f) => f.id !== id);
    setAttachmentFiles((prev) => prev.filter((f) => f.id !== id));
  }, []);

  const clear = useCallback(() => {
    for (const f of attachmentsRef.current) {
      revokeUrl(f.url);
    }
    attachmentsRef.current = [];
    setAttachmentFiles([]);
  }, []);

  // Cleanup blob URLs on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      for (const f of attachmentsRef.current) {
        revokeUrl(f.url);
      }
    };
  }, []);

  const openFileDialog = useCallback(() => {
    openRef.current();
  }, []);

  const attachments = useMemo<AttachmentsContext>(
    () => ({
      files: attachmentFiles,
      add,
      remove,
      clear,
      openFileDialog,
    }),
    [attachmentFiles, add, remove, clear, openFileDialog],
  );

  const __registerFileInput = useCallback((open: () => void) => {
    openRef.current = open;
  }, []);

  const controller = useMemo<PromptInputControllerProps>(
    () => ({
      textInput: {
        value: textInput,
        setInput: setTextInput,
        clear: clearInput,
      },
      attachments,
      __registerFileInput,
    }),
    [textInput, clearInput, attachments, __registerFileInput],
  );

  return <PromptInputController.Provider value={controller}>{children}</PromptInputController.Provider>;
}

// ============================================================================
// Components
// ============================================================================

/** Tamanho do arquivo (B, KB, MB). */
export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export type PromptInputAttachmentProps = HTMLAttributes<HTMLDivElement> & {
  data: PromptInputFile;
  /** Ícone dos arquivos que não são imagem (o padrão é o clipe). */
  icon?: IconName;
};

export function PromptInputAttachment({ data, icon, ...props }: PromptInputAttachmentProps) {
  const { attachments } = usePromptInputController();
  const filename = data.filename || '';
  const isImage = data.mediaType.startsWith('image/') && !!data.url;
  const attachmentLabel = filename || (isImage ? 'Imagem' : 'Anexo');

  return (
    <HoverCard openDelay={0} closeDelay={0}>
      <HoverCardTrigger asChild>
        <div
          className="group relative flex h-8 cursor-default items-center gap-1.5 rounded-md border border-border px-1.5 text-sm font-medium transition-all select-none hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50"
          {...props}
        >
          <div className="relative size-5 shrink-0">
            {/* Sem mouse (toque), o botão de tirar fica sempre à vista no lugar do ícone. */}
            <div className="absolute inset-0 flex size-5 items-center justify-center overflow-hidden rounded bg-background transition-opacity group-focus-within:opacity-0 group-hover:opacity-0 [@media(hover:none)]:opacity-0">
              {isImage ? (
                <img
                  alt={filename || 'anexo'}
                  className="size-5 object-cover"
                  height={20}
                  src={data.url}
                  width={20}
                />
              ) : (
                <div className="flex size-5 items-center justify-center text-muted-foreground">
                  <Icon name={icon ?? 'paperclip'} className="size-3" />
                </div>
              )}
            </div>
            <Button
              aria-label={`Tirar ${attachmentLabel}`}
              className="absolute inset-0 size-5 cursor-pointer rounded p-0 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 [&_[data-symbol]]:size-2.5!"
              onClick={(e) => {
                e.stopPropagation();
                attachments.remove(data.id);
              }}
              type="button"
              variant="ghost"
            >
              <Icon name="times" />
            </Button>
          </div>

          <span className="max-w-48 flex-1 truncate">{attachmentLabel}</span>
        </div>
      </HoverCardTrigger>
      <HoverCardContent align="start" className="w-auto p-2">
        <div className="w-auto space-y-3">
          {isImage && (
            <div className="flex max-h-96 w-96 items-center justify-center overflow-hidden rounded-md border">
              <img
                alt={filename || 'prévia do anexo'}
                className="max-h-full max-w-full object-contain"
                height={384}
                src={data.url}
                width={448}
              />
            </div>
          )}
          <div className="flex items-center gap-2.5">
            <div className="min-w-0 flex-1 space-y-1 px-0.5">
              <h4 className="m-0 truncate text-sm leading-none font-semibold">{attachmentLabel}</h4>
              {(data.file || data.mediaType) && (
                <p className="m-0 truncate text-xs text-muted-foreground">
                  {[data.file ? fileSize(data.file.size) : null, data.mediaType].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          </div>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

export type PromptInputAttachmentsProps = Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  children: (attachment: PromptInputFile) => ReactNode;
};

export function PromptInputAttachments({ children, className, ...props }: PromptInputAttachmentsProps) {
  const { attachments } = usePromptInputController();

  if (!attachments.files.length) {
    return null;
  }

  return (
    <div className={cn('flex w-full flex-wrap items-center gap-2 p-3', className)} {...props}>
      {attachments.files.map((file) => (
        <Fragment key={file.id}>{children(file)}</Fragment>
      ))}
    </div>
  );
}

export type PromptInputMessage = {
  text: string;
  /** Os anexos com o arquivo original; `url` é um blob: que vale até a caixa limpar os anexos. */
  files: (FileUIPart & { file?: File })[];
};

export type PromptInputProps = Omit<HTMLAttributes<HTMLFormElement>, 'onSubmit'> & {
  /** O que o seletor de arquivos mostra; quem confere é o `filterFiles` do provider. */
  accept?: string;
  multiple?: boolean;
  /** Devolve `false` quando não enviou: o texto e os anexos ficam na caixa. */
  onSubmit: (message: PromptInputMessage) => void | boolean;
};

export const PromptInput = ({
  className,
  accept,
  multiple,
  onSubmit,
  children,
  ...props
}: PromptInputProps) => {
  const { textInput, attachments, __registerFileInput } = usePromptInputController();
  const { files, add, clear } = attachments;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  // Let provider know about our hidden file input so external menus can call openFileDialog()
  useEffect(() => {
    __registerFileInput(() => inputRef.current?.click());
  }, [__registerFileInput]);

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;

    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    const onDrop = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        add(e.dataTransfer.files);
      }
    };
    form.addEventListener('dragover', onDragOver);
    form.addEventListener('drop', onDrop);
    return () => {
      form.removeEventListener('dragover', onDragOver);
      form.removeEventListener('drop', onDrop);
    };
  }, [add]);

  const handleChange: ChangeEventHandler<HTMLInputElement> = (event) => {
    if (event.currentTarget.files) {
      add(event.currentTarget.files);
    }
    // Reset input value to allow selecting files that were previously removed
    event.currentTarget.value = '';
  };

  const handleSubmit: FormEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault();

    let result: ReturnType<PromptInputProps['onSubmit']>;
    try {
      result = onSubmit({ text: textInput.value, files: files.map(({ id: _id, ...item }) => item) });
    } catch {
      // Don't clear on error - user may want to retry
      return;
    }
    if (result === false) return;

    clear();
    textInput.clear();
  };

  return (
    <>
      <input
        accept={accept}
        aria-label="Anexar arquivos"
        className="hidden"
        multiple={multiple}
        onChange={handleChange}
        ref={inputRef}
        title="Anexar arquivos"
        type="file"
      />
      <form className={cn('w-full', className)} onSubmit={handleSubmit} ref={formRef} {...props}>
        <InputGroup className="overflow-hidden">{children}</InputGroup>
      </form>
    </>
  );
};

export const PromptInputBody = ({ children }: { children: ReactNode }) => (
  <div className="contents">{children}</div>
);

/** Arquivos colados que viram anexo. Texto colado junto (célula de planilha, trecho de página) continua texto. */
export function pastedFiles(data: DataTransfer): File[] {
  const files: File[] = Array.from(data.files ?? []);
  if (!files.length && data.items) {
    for (const item of Array.from(data.items)) {
      const file = item.kind === 'file' ? item.getAsFile() : null;
      if (file) files.push(file);
    }
  }
  if (!files.length) return files;
  // O nome do arquivo copiado não conta como texto.
  const text = data.getData('text/plain').trim();
  return text && !files.some((f) => f.name === text) ? [] : files;
}

export type PromptInputTextareaProps = ComponentProps<typeof InputGroupTextarea>;

export const PromptInputTextarea = ({
  onChange,
  onKeyDown,
  onPaste,
  className,
  ...props
}: PromptInputTextareaProps) => {
  const { textInput, attachments } = usePromptInputController();
  const [isComposing, setIsComposing] = useState(false);

  const handleKeyDown: KeyboardEventHandler<HTMLTextAreaElement> = (e) => {
    // Quem usa trata o dele antes (ex.: as setas e o Enter de uma lista aberta); o que ele usou não segue.
    onKeyDown?.(e);
    if (e.defaultPrevented) {
      return;
    }

    if (e.key === 'Enter') {
      if (isComposing || e.nativeEvent.isComposing) {
        return;
      }
      if (e.shiftKey) {
        return;
      }
      e.preventDefault();

      // Check if the submit button is disabled before submitting
      const form = e.currentTarget.form;
      const submitButton = form?.querySelector('button[type="submit"]') as HTMLButtonElement | null;
      if (submitButton?.disabled) {
        return;
      }

      form?.requestSubmit();
    }

    // Remove last attachment when Backspace is pressed and textarea is empty
    if (e.key === 'Backspace' && e.currentTarget.value === '' && attachments.files.length > 0) {
      e.preventDefault();
      const lastAttachment = attachments.files.at(-1);
      if (lastAttachment) {
        attachments.remove(lastAttachment.id);
      }
    }
  };

  const handlePaste: ClipboardEventHandler<HTMLTextAreaElement> = (event) => {
    onPaste?.(event);
    if (event.defaultPrevented) {
      return;
    }

    const files = event.clipboardData ? pastedFiles(event.clipboardData) : [];
    if (files.length === 0) {
      return;
    }

    event.preventDefault();
    attachments.add(files);
  };

  const handleChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    textInput.setInput(e.currentTarget.value);
    onChange?.(e);
  };

  return (
    <InputGroupTextarea
      className={cn('field-sizing-content max-h-48 min-h-16', className)}
      name="message"
      onCompositionEnd={() => setIsComposing(false)}
      onCompositionStart={() => setIsComposing(true)}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      {...props}
      value={textInput.value}
      onChange={handleChange}
    />
  );
};

export type PromptInputHeaderProps = Omit<ComponentProps<typeof InputGroupAddon>, 'align'>;

export const PromptInputHeader = ({ className, ...props }: PromptInputHeaderProps) => (
  <InputGroupAddon align="block-end" className={cn('order-first flex-wrap gap-1', className)} {...props} />
);

export type PromptInputToolsProps = HTMLAttributes<HTMLDivElement>;

export const PromptInputTools = ({ className, ...props }: PromptInputToolsProps) => (
  <div className={cn('flex items-center gap-1', className)} {...props} />
);

export type PromptInputButtonProps = ComponentProps<typeof InputGroupButton>;

export const PromptInputButton = InputGroupButton;

export type PromptInputSubmitProps = ComponentProps<typeof InputGroupButton> & {
  /** Com a resposta a caminho, quem usa passa isto: o botão vira Parar. */
  onStop?: () => void;
};

export const PromptInputSubmit = ({
  variant = 'default',
  size = 'icon-sm',
  onStop,
  children,
  'aria-label': label = 'Enviar',
  ...props
}: PromptInputSubmitProps) => {
  if (onStop) {
    return (
      <InputGroupButton
        size={size}
        variant={variant}
        title="Parar a resposta"
        {...props}
        aria-label="Parar a resposta"
        type="button"
        disabled={false}
        onClick={onStop}
      >
        <Icon name="square" className="size-4 [&_svg]:fill-current" />
      </InputGroupButton>
    );
  }

  return (
    <InputGroupButton aria-label={label} title={label} size={size} type="submit" variant={variant} {...props}>
      {children ?? <Icon name="arrow-up" className="size-4" />}
    </InputGroupButton>
  );
};
