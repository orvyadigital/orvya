import { useState } from 'react';
import {
  Badge,
  Banner,
  Button,
  Disclosure,
  Field,
  FormModal,
  Textarea,
  TextInput,
  type BadgeTone,
} from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { plural, time } from '@/lib/format';
import { odsData, useOdsAction, useOdsJson } from '../client';
import type { GitStatus, SystemData } from './types';

function nextPatch(version: string): string {
  const p = version.split('.').map((n) => parseInt(n, 10) || 0);
  return `${p[0] ?? 1}.${p[1] ?? 0}.${(p[2] ?? 0) + 1}`;
}
const isSynced = (g: GitStatus) =>
  g.repo && !g.error && g.pending === 0 && g.ahead === 0 && g.behind === 0 && !!g.remote;
const commits = (n = 0) => plural(n, 'commit', 'commits');

/** O servidor em relação ao GitHub, na última consulta. */
function remoteState(g: GitStatus): { tone: BadgeTone; text: string } | null {
  if (!g.repo || g.error || !g.fetched) return null;
  if (!g.remote) return { tone: 'neutral', text: 'Ramo fora do GitHub' };
  if (g.behind && g.ahead)
    return { tone: 'warning', text: `Atrás do GitHub (${g.behind}) e à frente (${g.ahead})` };
  if (g.behind) return { tone: 'warning', text: `Atrás do GitHub: ${commits(g.behind)}` };
  if (g.ahead) return { tone: 'neutral', text: `À frente do GitHub: ${commits(g.ahead)}` };
  return { tone: 'success', text: 'Em dia com o GitHub' };
}

function SourceCode({ query: q }: { query: ReturnType<typeof useOdsJson<GitStatus>> }) {
  const g = q.data;
  const remote = g && remoteState(g);
  return (
    <section aria-label="Código-fonte" className="rounded-lg border border-solid border-border p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="m-0 text-sm font-semibold">Código-fonte</h3>
        {g?.branch && <Badge>{g.branch}</Badge>}
        {g?.required && (
          <Badge tone={isSynced(g) ? 'success' : 'warning'}>
            {isSynced(g) ? 'Sincronizado com o GitHub' : 'Commit e push obrigatórios'}
          </Badge>
        )}
        {remote && <Badge tone={remote.tone}>{remote.text}</Badge>}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          loading={q.isFetching}
          onClick={() => void q.refetch()}
        >
          Verificar GitHub
        </Button>
      </div>
      {!g && !q.isError && (
        <p className="mt-2 mb-0 text-muted-foreground">Consultando o repositório e o GitHub…</p>
      )}
      {g && (!g.repo || g.error) && <p className="mt-2 mb-0 text-destructive">{g.error}</p>}
      {g?.repo && (
        <>
          <ul className="mt-2 mb-0 list-none space-y-1 p-0 text-muted-foreground">
            <li>
              Último commit: <span className="font-medium text-foreground">{g.head}</span>
            </li>
            {g.checked_at && <li>GitHub consultado às {time(g.checked_at)}</li>}
            <li>
              <span className={g.pending ? 'text-warning' : undefined}>
                {g.pending
                  ? `${plural(g.pending, 'alteração', 'alterações')} sem commit`
                  : 'Nenhuma alteração sem commit'}
              </span>{' '}
              · {g.remote ? `${commits(g.ahead)} a enviar` : 'o ramo ainda não existe no GitHub'}
              {!!g.behind && (
                <span className="text-warning"> · {commits(g.behind)} do GitHub a integrar</span>
              )}
            </li>
          </ul>
          {!!g.files?.length && (
            <Disclosure title="Ver arquivos pendentes" className="mt-2">
              <ul className="m-0 max-h-32 list-none overflow-y-auto rounded-md bg-muted p-2 font-mono text-xs">
                {g.files.map((file) => (
                  <li key={file}>{file}</li>
                ))}
                {(g.pending ?? 0) > g.files.length && <li>… e mais {(g.pending ?? 0) - g.files.length}</li>}
              </ul>
            </Disclosure>
          )}
          {g.required && !isSynced(g) && (
            <p className="mt-2 mb-0 text-xs text-muted-foreground">
              Faça o commit e o push no servidor e clique em Verificar GitHub. Antes disso a versão não muda.
            </p>
          )}
        </>
      )}
      {q.isError && (
        <Banner tone="danger" className="mt-3">
          {errorMessage(q.error)}
        </Banner>
      )}
    </section>
  );
}

type TextField = 'notes' | 'changes';

/** Troca de versão: a situação do código, a versão nova e os textos, que a IA pode escrever a partir dos commits. */
export function ReleaseModal({ data: d, onClose }: { data: SystemData; onClose: () => void }) {
  const { run, pending, errors, setErrors, clearError } = useOdsAction();
  const git = useOdsJson<GitStatus>('/sistema/git');
  const [form, setForm] = useState({ version: nextPatch(d.details.app_version), notes: '', changes: '' });
  const [writing, setWriting] = useState<Record<TextField, boolean>>({ notes: false, changes: false });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const ready = !!git.data && (!git.data.required || isSynced(git.data));
  const write = async (field: TextField) => {
    setWriting((w) => ({ ...w, [field]: true }));
    clearError(field);
    try {
      const { text } = await api.post<{ text: string }>(odsData('/sistema/versoes/ia'), { field });
      set({ [field]: text });
    } catch (e) {
      const message = (e instanceof ApiError && e.fieldErrors[field]) || errorMessage(e);
      setErrors((current) => ({ ...current, [field]: message }));
    } finally {
      setWriting((w) => ({ ...w, [field]: false }));
    }
  };
  const ai = (field: TextField, name: string) =>
    d.releaseAi && (
      <Button
        size="xs"
        variant="ghost"
        aria-label={`Escrever ${name} com a IA`}
        loading={writing[field]}
        onClick={() => void write(field)}
      >
        Escrever com a IA
      </Button>
    );
  return (
    <FormModal
      open
      onClose={onClose}
      title="Alterar versão do aplicativo"
      confirmLabel="Alterar versão e publicar"
      loading={pending}
      disabled={!ready || writing.notes || writing.changes}
      onConfirm={() => void run('POST', '/sistema/versoes', form).then((ok) => ok && onClose())}
    >
      <Banner tone="warning" title="Publicação automática">
        {d.details.hosting === 'shared'
          ? 'Ao confirmar, o agente da hospedagem instala o que falta e publica, no minuto seguinte, o código que está no servidor.'
          : 'Ao confirmar, os contêineres do ODSign são recriados com a nova versão. O ODSign fica indisponível por alguns instantes.'}{' '}
        Em caso de falha, volta para {d.details.app_version}.
      </Banner>
      <SourceCode query={git} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Versão atual">
          <TextInput value={d.details.app_version} disabled />
        </Field>
        <Field label="Nova versão" required error={errors.version} hint="Formato MAIOR.MENOR.CORREÇÃO">
          <TextInput
            maxLength={20}
            placeholder="1.0.1"
            value={form.version}
            onChange={(e) => set({ version: e.target.value })}
          />
        </Field>
      </div>
      <Field
        label="Notas da revisão"
        required
        error={errors.notes}
        labelExtra={ai('notes', 'as notas da revisão')}
      >
        <Textarea
          rows={4}
          maxLength={5000}
          readOnly={writing.notes}
          placeholder="Resumo da versão: objetivo, impacto para os usuários, observações."
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </Field>
      <Field
        label="Alterações realizadas"
        required
        error={errors.changes}
        hint="Uma alteração por linha. Vai para o histórico de versões."
        labelExtra={ai('changes', 'as alterações realizadas')}
      >
        <Textarea
          rows={6}
          maxLength={10000}
          readOnly={writing.changes}
          placeholder={'Logotipo do sistema por upload (PNG ou SVG)\nCorreção no envio de e-mails'}
          value={form.changes}
          onChange={(e) => set({ changes: e.target.value })}
        />
      </Field>
    </FormModal>
  );
}
