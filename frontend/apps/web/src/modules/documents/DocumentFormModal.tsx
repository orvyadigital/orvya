import type React from 'react';
import { FormErrorSummary, ModalActions } from '@orvya/ui';
import { useEditorGuard } from '@/lib/useEditorGuard';
import GeneratedDocumentForm from './GeneratedDocumentForm';
import { ErrorCard } from '@/components/ErrorCard';
import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Icon,
  Button,
  Field,
  FileDrop,
  LOCKED_LOOK,
  Modal,
  RichTextEditor,
  Spinner,
  Textarea,
  TextInput,
  useConfirm,
  useToast,
  type AcOption,
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import {
  DOCUMENT_DESCRIPTION_MAX,
  documentFileFieldsSchema,
  documentLinkSchema,
  documentUpdateSchema,
  UPLOAD_LIMITS,
  UPLOAD_MAX_FILE_BYTES,
} from '@orvya/shared';
import type { QuickAddProps } from '@/app/quickAdd';
import { api, ApiError } from '@/lib/api';
import { useMembers } from '@/lib/lookups';
import { LinkFields, linkIds, linkOption, useContextLinks } from '../billing/shared';
import { changedFields, useFormErrors } from '@/lib/forms';
import { useDrives, type Drive } from '../drive/DriveProvider';
import type { DocumentItem } from './types';

const TITLES = {
  DOCUMENT_FILE: ['Adicionar documento', 'Editar documento'],
  DOCUMENT_LINK: ['Adicionar link', 'Editar link'],
  DOCUMENT_STANDARD: ['Adicionar documento padrão', 'Editar documento padrão'],
} as const;

/** Documento: arquivo (upload múltiplo), link ou documento padrão, que nasce em Gerar documento (doc 01 §3.15). */
export default function DocumentFormModal(props: QuickAddProps) {
  if (props.kind === 'DOCUMENT_STANDARD' && !props.context.editId)
    return <GeneratedDocumentForm {...props} />;
  return <DocumentEditor {...props} />;
}
function DocumentEditor({ kind: rawKind, context, onClose }: QuickAddProps) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const editId = context.editId;
  const defaults = useContextLinks(context);
  const { members } = useMembers();
  const [kind, setKind] = useState(rawKind as keyof typeof TITLES);
  const [link, setLink] = useState<AcOption | null>(defaults.link);
  const [client, setClient] = useState<AcOption | null>(defaults.client);
  const [responsible, setResponsible] = useState<AcOption | null>(defaults.responsible);
  const [files, setFiles] = useState<File[]>([]);
  const [description, setDescription] = useState('');
  const [url, setUrl] = useState('');
  const drives = useDrives();
  const linkFrom = async (drive: Drive) => {
    const item = await drive.choose({ title: 'Escolha o arquivo' });
    if (!item) return;
    clear('url');
    setUrl(item.url);
    setDescription((current) => current || item.name.slice(0, DOCUMENT_DESCRIPTION_MAX));
  };
  // Conteúdo do documento padrão; nulo até o documento aberto preencher o formulário.
  const [html, setHtml] = useState<string | null>(null);
  // O documento como estava quando preencheu o formulário: a edição manda só o que difere dele.
  const opened = useRef<Partial<DocumentItem>>({});
  const { errors, setErrors, validate, apiError, clear } = useFormErrors();

  const existing = useQuery({
    queryKey: ['documents', 'edit', editId],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<DocumentItem>(`/documents/${editId}`, undefined, { signal }),
    enabled: !!editId,
  });

  const fill = (d: DocumentItem) => {
    editor.hydrate();
    opened.current = d;
    setKind(
      d.kind === 'FILE' || (d.kind === 'STANDARD' && d.fileName)
        ? 'DOCUMENT_FILE'
        : d.kind === 'LINK'
          ? 'DOCUMENT_LINK'
          : 'DOCUMENT_STANDARD',
    );
    setDescription(d.description);
    setUrl(d.url ?? '');
    setLink(linkOption(d));
    setClient(d.contact ? { id: d.contact.id, label: d.contact.name } : null);
    const m = members.find((x) => x.userId === d.responsibleId);
    setResponsible({ id: d.responsibleId, label: m?.name ?? '' });
    if (d.kind === 'STANDARD' && !d.fileName) setHtml(d.contentHtml ?? '');
  };
  useEffect(() => {
    if (existing.data && !editor.dirty) fill(existing.data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data]);

  // Aviso único das operações do modal: o "processando" só abre depois da validação local.
  const toastId = useId();
  const saving = (message: string) => toast.loading(message, { id: toastId });
  const links = () => ({
    ...linkIds(link),
    contactId: client?.id ?? null,
    responsibleId: responsible?.id ?? null,
  });
  /** As telas que mostram o documento passam a mostrar o que acabou de ser gravado. */
  const refresh = (res: unknown) => {
    qc.invalidateQueries({ queryKey: ['documents'] });
    qc.invalidateQueries({ queryKey: ['matters'] });
    qc.invalidateQueries({ queryKey: ['contacts'] });
    qc.invalidateQueries({ queryKey: ['consultations'] });
    context.onSaved?.(res);
  };
  const done = (msg: string, res: unknown) => {
    toast.success(msg, { id: toastId });
    refresh(res);
  };
  const saveFile = useMutation({
    mutationFn: async () => {
      if (editId) {
        const body = validate(documentUpdateSchema, { description, ...links() });
        if (!body) return null;
        saving('Salvando documento…');
        if (files[0]) {
          const data = new FormData();
          data.append('file', files[0]);
          for (const [key, value] of Object.entries(changedFields(body, opened.current)))
            if (value !== undefined) data.append(key, value == null ? '' : String(value));
          return api.upload<DocumentItem>(`/documents/${editId}/file`, data);
        }
        return api.put<DocumentItem>(`/documents/${editId}`, changedFields(body, opened.current));
      }
      const body = validate(documentFileFieldsSchema, { description, ...links() });
      if (!files.length) setErrors((e) => ({ ...e, files: 'Selecione ao menos um arquivo' }));
      if (!body || !files.length) {
        if (body) toast.error('Revise os campos indicados');
        return null;
      }
      saving(files.length > 1 ? `Enviando ${files.length} documentos…` : 'Enviando documento…');
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f));
      fd.append('description', body.description);
      for (const k of ['matterId', 'consultationId', 'contactId', 'responsibleId'] as const)
        if (body[k]) fd.append(k, body[k] as string);
      return api.upload<DocumentItem[]>('/documents', fd);
    },
    onSuccess: (res) => {
      if (!res) return;
      done(
        editId
          ? 'O documento foi alterado.'
          : Array.isArray(res) && res.length > 1
            ? `${res.length} documentos foram adicionados.`
            : 'O documento foi adicionado.',
        res,
      );
      editor.commit();
      onClose();
    },
    onError: (e) => apiError(e, toastId),
  });

  const saveLink = useMutation({
    mutationFn: async () => {
      const raw = { url, description, ...links() };
      if (editId) {
        const body = validate(documentUpdateSchema, raw);
        if (!body) return null;
        saving('Salvando link…');
        return api.put<DocumentItem>(`/documents/${editId}`, changedFields(body, opened.current));
      }
      const body = validate(documentLinkSchema, raw);
      if (!body) return null;
      saving('Salvando link…');
      return api.post<DocumentItem>('/documents/link', body);
    },
    onSuccess: (res) => {
      if (!res) return;
      done(editId ? 'O link foi alterado.' : 'O link foi adicionado.', res);
      editor.commit();
      onClose();
    },
    onError: (e) => apiError(e, toastId),
  });

  /** Salva o documento padrão aberto; `false` quando a validação local recusa. */
  const persistStandard = async (message: string) => {
    const body = validate(documentUpdateSchema, { description, contentHtml: html, ...links() });
    if (!body) return false;
    saving(message);
    const changes = changedFields(body, opened.current);
    // O texto leva a versão aberta: se alguém o salvou depois, a gravação é recusada em vez de passar por cima.
    const text = 'contentHtml' in changes;
    const { version } = opened.current;
    const saved = await api.put<DocumentItem>(
      `/documents/${editId}`,
      changes,
      text && version ? { 'If-Match': version } : undefined,
    );
    // A próxima gravação (baixar de novo, por exemplo) parte do que ficou salvo agora. Não da resposta: o que outra
    // pessoa mudou voltaria como alteração daqui. Dela só vem a versão do texto, e só quando o texto é o daqui.
    opened.current = {
      ...opened.current,
      ...changes,
      ...(text && { version: saved.version }),
    } as Partial<DocumentItem>;
    return true;
  };
  const standardError = async (e: unknown) => {
    apiError(e, toastId);
    if (!(e instanceof ApiError) || e.code !== 'VERSION_CONFLICT') return;
    const reload = await confirm({
      title: 'Documento alterado por outra pessoa',
      message:
        'Alguém salvou este documento enquanto você editava. Carregar a versão atual descarta o que você digitou aqui.',
      confirmLabel: 'Carregar a versão atual',
      cancelLabel: 'Continuar editando',
    });
    const fresh = reload ? (await existing.refetch()).data : undefined;
    if (fresh) fill(fresh);
  };

  const saveStandard = useMutation({
    mutationFn: () => persistStandard('Salvando documento…'),
    onSuccess: (saved) => {
      if (!saved) return;
      done('O documento foi alterado.', { id: editId });
      editor.commit();
      onClose();
    },
    onError: standardError,
  });
  const download = useMutation({
    mutationFn: async (format: 'pdf' | 'docx') => {
      if (!(await persistStandard(`Salvando documento e gerando ${format.toUpperCase()}…`))) return;
      // Já está gravado, mesmo que o arquivo falhe: fechar não pergunta mais por estas alterações.
      editor.commit();
      refresh({ id: editId });
      await api.download(
        `/documents/${editId}/export`,
        { format },
        `${description || 'documento'}.${format}`,
      );
      return true;
    },
    onSuccess: (downloaded) => {
      if (downloaded) toast.success('Documento salvo e download iniciado.', { id: toastId });
    },
    onError: standardError,
  });

  const editor = useEditorGuard(
    { kind, link, client, responsible, files, description, url, html },
    saveFile.isPending || saveLink.isPending || saveStandard.isPending || download.isPending,
  );
  const requestClose = () => editor.close(onClose);

  const title = TITLES[kind]?.[editId ? 1 : 0] ?? 'Documento';
  const descField = (
    <Field
      label="Descrição"
      required
      error={errors.description}
      htmlFor="doc-desc"
      counter={{ value: description.length, max: DOCUMENT_DESCRIPTION_MAX }}
    >
      <Textarea
        id="doc-desc"
        rows={3}
        maxLength={DOCUMENT_DESCRIPTION_MAX}
        value={description}
        onChange={(e) => (clear('description'), setDescription(e.target.value))}
        placeholder="Ex.: Contrato de honorários assinado"
        invalid={!!errors.description}
      />
    </Field>
  );
  const linkFields = (
    <div className="grid-2">
      <LinkFields
        clientLabel="Pessoa"
        clientRequired={false}
        link={link}
        onLink={setLink}
        client={client}
        onClient={(v) => (clear('contactId'), setClient(v))}
        responsible={responsible}
        onResponsible={setResponsible}
        errors={errors}
      />
    </div>
  );

  let body: React.JSX.Element;
  let footer: React.JSX.Element;
  if (editId && existing.isError)
    return (
      <Modal open onClose={requestClose} title="Editar documento">
        <FormErrorSummary errors={errors} />
        <ErrorCard error={existing.error} onRetry={() => existing.refetch()} />
      </Modal>
    );
  if (editId && (existing.isLoading || (kind === 'DOCUMENT_STANDARD' && html === null))) {
    body = <Spinner />;
    footer = (
      <Button variant="cancel" onClick={requestClose}>
        Cancelar
      </Button>
    );
  } else if (kind === 'DOCUMENT_FILE') {
    body = (
      <div className="stack-sm">
        {!editId ? (
          <Field label="Arquivos" required error={errors.files}>
            <FileDrop
              files={files}
              onChange={(f) => (clear('files'), setFiles(f))}
              {...UPLOAD_LIMITS}
              label="Arraste os arquivos aqui ou clique para selecionar"
            />
          </Field>
        ) : (
          <Field label="Substituir arquivo">
            <p className="row [overflow-wrap:anywhere]" style={{ margin: 0 }}>
              <Icon name="file-alt" size="sm" /> {existing.data?.fileName}
            </p>
            <FileDrop
              files={files}
              multiple={false}
              maxSize={UPLOAD_MAX_FILE_BYTES}
              onChange={setFiles}
              label="Arraste o novo arquivo aqui ou clique para substituir"
            />
          </Field>
        )}
        {descField}
        {linkFields}
      </div>
    );
    footer = (
      <ModalActions
        onCancel={requestClose}
        confirmLabel="Salvar"
        onConfirm={() => saveFile.mutate()}
        loading={saveFile.isPending}
      />
    );
  } else if (kind === 'DOCUMENT_LINK') {
    body = (
      <div className="stack-sm">
        <Field label="Link" required error={errors.url} htmlFor="doc-url">
          <TextInput
            id="doc-url"
            value={url}
            onChange={(e) => (clear('url'), setUrl(e.target.value))}
            placeholder="https://"
            invalid={!!errors.url}
          />
          {drives.length > 0 && (
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {drives.map((drive) => (
                <Button
                  key={drive.service.key}
                  variant="link"
                  size="sm"
                  className={cn('h-auto px-0', drive.locked && LOCKED_LOOK)}
                  onClick={() => void linkFrom(drive)}
                >
                  <drive.service.Icon />
                  {drive.service.name}
                  {drive.locked && <Icon name="lock" size="xs" aria-label="Bloqueado" />}
                </Button>
              ))}
            </div>
          )}
        </Field>
        {descField}
        {linkFields}
      </div>
    );
    footer = (
      <ModalActions
        onCancel={requestClose}
        confirmLabel="Salvar"
        onConfirm={() => saveLink.mutate()}
        loading={saveLink.isPending}
      />
    );
  } else {
    body = (
      <div className="stack-sm">
        <Field label="Título" required error={errors.description} htmlFor="doc-title2">
          <TextInput
            id="doc-title2"
            maxLength={DOCUMENT_DESCRIPTION_MAX}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            invalid={!!errors.description}
          />
        </Field>
        <RichTextEditor value={html ?? ''} onChange={setHtml} ariaLabel="Conteúdo do documento" />
        {linkFields}
      </div>
    );
    // Baixar também salva: enquanto uma gravação roda, os demais botões esperam.
    const persisting = saveStandard.isPending || download.isPending;
    footer = (
      <>
        <Button
          variant="outline"
          disabled={persisting}
          onClick={() => download.mutate('pdf')}
          loading={download.isPending && download.variables === 'pdf'}
        >
          Baixar PDF
        </Button>
        <Button
          variant="outline"
          disabled={persisting}
          onClick={() => download.mutate('docx')}
          loading={download.isPending && download.variables === 'docx'}
        >
          Baixar DOCX
        </Button>
        <Button variant="cancel" onClick={requestClose}>
          Cancelar
        </Button>
        <Button
          variant="default"
          disabled={persisting}
          onClick={() => saveStandard.mutate()}
          loading={saveStandard.isPending}
        >
          Salvar
        </Button>
      </>
    );
  }

  return (
    <Modal
      open
      onClose={requestClose}
      title={title}
      size={kind === 'DOCUMENT_STANDARD' && html !== null ? 'xwide' : 'wide'}
      accent="var(--primary)"
      footer={footer}
    >
      <FormErrorSummary errors={errors} />
      {body}
    </Modal>
  );
}
