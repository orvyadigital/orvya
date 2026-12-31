import { Input as FileInput } from '@orvya/ui/shadcn/input';
import { useEditorGuard } from '@/lib/useEditorGuard';
import { ErrorCard } from '@/components/ErrorCard';
import type { z } from 'zod';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { RemoteUpdateNotice } from '@/components/RemoteUpdateNotice';
import { SettingsSection } from '@/components/SettingsSection';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Icon,
  Avatar,
  Banner,
  Button,
  Checkbox,
  CopyButton,
  Field,
  Modal,
  Select,
  Skeleton,
  Tabs,
  TextInput,
  masks,
  useConfirm,
  useDraftGuard,
  useToast,
} from '@orvya/ui';
import { Spinner } from '@orvya/ui/shadcn/spinner';
import { cn } from '@orvya/ui/lib/utils';
import { emailPrefEnabled, profileSchema, TIMEZONE_OPTIONS, type ProfileInput } from '@orvya/shared';
import { api, errorMessage, fileErrorMessage } from '@/lib/api';
import { ME_KEY, useMe, useRefreshMe } from '@/lib/auth';
import { myPhotoChanged, useMyPhoto } from '@/lib/myPhoto';
import { applyApiErrors, onInvalid } from '@/lib/forms';
import { AdminLayout } from '@/modules/admin/AdminLayout';
import { useOdsignEnabled } from '@/modules/odsign/api';
import { useWhatsAppEnabled } from '@/modules/whatsapp/api';
import { AppleCalendarIcon, GoogleCalendarIcon, OutlookIcon } from '@/components/CalendarBrandIcons';
import { AccessRow } from './AccessRow';
import { AdMeasurementCard } from './AdMeasurementCard';
import { GoogleLinkRow } from './GoogleLinkCard';
import { AppleLinkRow } from './AppleLinkCard';
import { PasswordModal } from './PasswordModal';
import { PhoneModal } from './PhoneModal';

type TabKey = 'identification' | 'calendar';
const TABS: { key: TabKey; label: string; icon: ReactNode }[] = [
  { key: 'identification', label: 'Identificação', icon: <Icon name="circle-user" /> },
  { key: 'calendar', label: 'Agenda', icon: <Icon name="calendar-alt" /> },
];

/**
 * Suas preferências (doc 01 §3.20), dentro das Configurações (31/12/2026): Meu perfil, com as abas Identificação e Agenda, e
 * Notificações, um item próprio do menu. Cada página é uma coluna de seções, sem cartões.
 */
export default function ProfilePage() {
  const { tab = 'identification' } = useParams();
  const [params] = useSearchParams();
  if (tab === 'notifications')
    return (
      <AdminLayout active="notifications">
        <NotificationsTab />
      </AdminLayout>
    );
  // Os parâmetros seguem junto: o retorno da conexão com o Google ainda chega por /app/profile/security.
  if (!TABS.some((t) => t.key === tab))
    return <Navigate to={{ pathname: '/app/profile/identification', search: params.toString() }} replace />;
  return (
    <AdminLayout active="profile">
      <Tabs<TabKey>
        value={tab as TabKey}
        items={TABS}
        ariaLabel="Seções do perfil"
        renderLink={(item, props, content) => (
          <Link {...props} to={`/app/profile/${item.key}`}>
            {content}
          </Link>
        )}
      />
      <div className="pt-6">{tab === 'calendar' ? <CalendarTab /> : <IdentificationTab />}</div>
    </AdminLayout>
  );
}

/** Salvar e Cancelar de uma seção: só aparecem com alteração por salvar. */
function DraftActions({ children }: { children: ReactNode }) {
  return <div className="mt-4 flex gap-2">{children}</div>;
}

// ---------------- Identificação ----------------
function IdentificationTab() {
  const me = useMe();
  const toast = useToast();
  const confirm = useConfirm();
  const refreshMe = useRefreshMe();
  const [pw, setPw] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const photo = useMyPhoto(me.user.hasPhoto);
  const fileRef = useRef<HTMLInputElement>(null);
  const photoHintId = useId();
  const { register, handleSubmit, reset, setError, formState } = useForm<
    z.input<typeof profileSchema>,
    unknown,
    ProfileInput
  >({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: me.user.name, nickname: me.user.nickname ?? '' },
  });
  const save = useMutation({
    mutationFn: (v: ProfileInput) => api.put('/me/profile', v),
    onMutate: () => toast.loading('Salvando perfil…'),
    onSuccess: (_data, values, id) => {
      profileDraft.commit();
      reset(values);
      toast.success('Perfil atualizado.', { id });
      refreshMe();
    },
    onError: (e, _v, id) => applyApiErrors(e, setError, toast, id),
  });
  const upload = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append('file', f);
      return api.upload('/me/photo', fd);
    },
    onMutate: () => toast.loading('Enviando foto…'),
    onSuccess: (_r, _v, id) => {
      toast.success('Foto atualizada.', { id });
      myPhotoChanged();
      refreshMe();
    },
    onError: (e, _v, id) => toast.error(fileErrorMessage(e), { id }),
  });
  const removePhoto = useMutation({
    mutationFn: () => api.del('/me/photo'),
    onMutate: () => toast.loading('Removendo foto…'),
    onSuccess: (_r, _v, id) => {
      toast.success('Foto removida.', { id });
      refreshMe();
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  const profileDraft = useDraftGuard(formState.isDirty, save.isPending);
  // Só reage a mudança real do perfil: ao abrir, os valores já vieram em `defaultValues` e o reset apagaria o que foi digitado.
  const synced = useRef(`${me.user.name}|${me.user.nickname}`);
  useEffect(() => {
    const current = `${me.user.name}|${me.user.nickname}`;
    if (current === synced.current) return;
    synced.current = current;
    if (!formState.isDirty) reset({ name: me.user.name, nickname: me.user.nickname ?? '' });
  }, [me.user.name, me.user.nickname, reset]);
  const e = formState.errors;
  const photoLabel = me.user.hasPhoto ? 'Alterar foto' : 'Enviar foto';
  const phone = me.user.phone ? masks.phone(me.user.phone) : null;
  const askRemovePhoto = async () => {
    if (
      await confirm({
        title: 'Remover foto',
        message: 'Deseja remover a foto do perfil?',
        confirmLabel: 'Remover',
        danger: true,
      })
    )
      removePhoto.mutate();
  };
  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <SettingsSection id="perfil" title="Perfil" description="Como a equipe vê você no Orvya.">
        <form onSubmit={handleSubmit((v) => save.mutate(v), onInvalid(toast))}>
          <div className="flex flex-col gap-5">
            <div className="flex items-center gap-4">
              {/* O avatar também envia a foto (a câmera aparece no hover): atalho só do mouse, fora do teclado e dos
                  leitores de tela, que usam o botão ao lado. Sem dica, porque o botão ao lado já mostra a mesma ação. */}
              <button
                type="button"
                tabIndex={-1}
                aria-hidden
                aria-busy={upload.isPending || undefined}
                disabled={upload.isPending}
                onClick={() => fileRef.current?.click()}
                className="group/photo relative block size-18 shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-progress"
              >
                <Avatar
                  name={me.user.name}
                  src={photo}
                  decorative
                  tooltip={false}
                  className="size-18"
                  fallbackClassName="text-[26px]"
                />
                <span
                  aria-hidden
                  className={cn(
                    'absolute inset-0 flex items-center justify-center rounded-full bg-black/55 text-white opacity-0 transition-opacity group-hover/photo:opacity-100 group-focus-visible/photo:opacity-100 motion-reduce:transition-none',
                    upload.isPending && 'opacity-100',
                  )}
                >
                  {upload.isPending ? <Spinner className="size-5" /> : <Icon name="camera" size="md" />}
                </span>
              </button>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="min-w-0">
                  <div className="truncate font-medium text-foreground">{me.user.name}</div>
                  <div id={photoHintId} className="text-xs text-muted-foreground">
                    JPG, PNG ou WEBP de até 5 MB.
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-describedby={photoHintId}
                    loading={upload.isPending}
                    onClick={() => fileRef.current?.click()}
                  >
                    {photoLabel}
                  </Button>
                  {me.user.hasPhoto && (
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={removePhoto.isPending}
                      onClick={askRemovePhoto}
                    >
                      Remover
                    </Button>
                  )}
                </div>
              </div>
              <FileInput
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(ev) => {
                  const f = ev.target.files?.[0];
                  if (f && (!f.type.startsWith('image/') || f.size > 5 * 1024 * 1024))
                    toast.error('Escolha uma imagem de até 5 MB.');
                  else if (f) upload.mutate(f);
                  ev.target.value = '';
                }}
              />
            </div>
            <Field label="Nome" required htmlFor="p-name" error={e.name?.message}>
              <TextInput id="p-name" {...register('name')} invalid={!!e.name} />
            </Field>
            <input type="hidden" id="p-nick" {...register('nickname')} />
          </div>
          {formState.isDirty && (
            <DraftActions>
              <Button type="submit" loading={save.isPending}>
                Salvar
              </Button>
              <Button
                disabled={save.isPending}
                variant="cancel"
                onClick={() =>
                  profileDraft.close(() => reset({ name: me.user.name, nickname: me.user.nickname ?? '' }))
                }
              >
                Cancelar
              </Button>
            </DraftActions>
          )}
        </form>
      </SettingsSection>
      <SettingsSection
        id="acesso"
        title="Contato e acesso"
        description="Como falamos com você e como você entra no Orvya."
      >
        {/* Uma linha por dado: ícone, nome e valor à esquerda e a ação à direita, sempre no mesmo lugar. */}
        <ul className="m-0 flex list-none flex-col p-0">
          <AccessRow
            icon="envelope"
            label="E-mail"
            value={me.user.email}
            hint="Para alterar, procure o suporte."
          />
          <AccessRow
            icon="mobile"
            label="Celular"
            value={phone ?? <span className="text-muted-foreground">Não informado</span>}
            action={
              !me.impersonation && (
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={phone ? 'Alterar celular' : 'Informar celular'}
                  onClick={() => setPhoneOpen(true)}
                >
                  {phone ? 'Alterar' : 'Informar'}
                </Button>
              )
            }
          />
          {/* Cadastro só com o Google ou só com a Apple: não há senha atual para informar na troca. */}
          {me.user.hasPassword === false ? (
            <AccessRow
              icon="key"
              label="Senha"
              value={<span className="text-muted-foreground">Não definida</span>}
              hint={`Você entra com ${[me.user.google && 'o Google', me.user.apple && 'a Apple'].filter(Boolean).join(' e ')}. O código para criar a senha vai por e-mail.`}
              action={
                !me.impersonation && (
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/forgot-password" state={{ email: me.user.email }} aria-label="Definir senha">
                      Definir
                    </Link>
                  </Button>
                )
              }
            />
          ) : (
            <AccessRow
              icon="key"
              label="Senha"
              value={<span aria-label="Senha definida">••••••••</span>}
              hint="Ao alterar, as demais sessões são encerradas."
              action={
                <Button variant="outline" size="sm" aria-label="Alterar senha" onClick={() => setPw(true)}>
                  Alterar
                </Button>
              }
            />
          )}
          <GoogleLinkRow />
          <AppleLinkRow />
        </ul>
      </SettingsSection>
      <AdMeasurementCard />
      {/* Fora do formulário do perfil: o envio dos modais (portal) não pode subir até o "Salvar" do perfil. */}
      {pw && <PasswordModal onClose={() => setPw(false)} />}
      {phoneOpen && <PhoneModal onClose={() => setPhoneOpen(false)} />}
    </div>
  );
}

// ---------------- Notificações ----------------
type Prefs = Record<string, any>;
/** Por onde o aviso chega. */
interface Channels {
  alerts: boolean;
  email: boolean;
}
type Group = 'Processos' | 'Agenda e tarefas' | 'Clientes e atendimento' | 'Financeiro' | 'Orvya';
const GROUPS: Group[] = ['Processos', 'Agenda e tarefas', 'Clientes e atendimento', 'Financeiro', 'Orvya'];
interface Pref {
  key: string;
  group: Group;
  label: string;
  hint?: string;
  /** Área de notificações: `always` não se desliga; `null` quando o aviso não chega por ali. */
  alerts: 'always' | 'optional' | null;
  email: boolean;
  /** Resumo diário: a chave que guarda a frequência. */
  frequency?: string;
  read: (p: Prefs) => Channels;
  write: (c: Channels) => Prefs;
  extra?: (p: Prefs, set: (patch: Prefs) => void) => ReactNode;
}
type PrefChannels = Pick<Pref, 'alerts' | 'email' | 'frequency' | 'read' | 'write'>;
const channel = (keys: string[], alerts: 'always' | 'optional' = 'always'): PrefChannels => ({
  alerts,
  email: true,
  read: (p) => {
    const email = keys.every((k) => emailPrefEnabled(p.email, k));
    return { email, alerts: email || alerts === 'always' || !keys.every((k) => p.inApp?.[k] === false) };
  },
  write: (c) => ({
    email: Object.fromEntries(keys.map((k) => [k, c.email])),
    inApp: Object.fromEntries(keys.map((k) => [k, c.alerts])),
  }),
});
const toggle = (key: string): PrefChannels => ({
  alerts: 'optional',
  email: false,
  read: (p) => ({ alerts: p.inApp?.[key] !== false, email: false }),
  write: (c) => ({ inApp: { [key]: c.alerts } }),
});
// E-mails diários da agenda: só por e-mail, com a frequência escolhida (dias úteis por padrão, como no backend).
const DAILY_DEFAULT = 'BUSINESS_DAYS';
const FREQUENCIES = [
  { value: 'EVERY_DAY', label: 'Todos os dias' },
  { value: DAILY_DEFAULT, label: 'Só em dias úteis' },
];
const daily = (key: string): PrefChannels => ({
  alerts: null,
  email: true,
  frequency: key,
  read: (p) => ({ alerts: false, email: (p[key] ?? DAILY_DEFAULT) !== 'NONE' }),
  write: (c) => ({ [key]: c.email ? DAILY_DEFAULT : 'NONE' }),
});
const PREFS: Pref[] = [
  {
    key: 'movements',
    group: 'Processos',
    label: 'Andamentos',
    hint: 'Novos andamentos dos processos monitorados.',
    ...channel(['movements']),
    extra: (p, set) => (
      <div className="mt-3 flex flex-col gap-2">
        <span className="text-sm text-muted-foreground">Além dos meus processos, incluir:</span>
        <Checkbox
          label="Processos que sou envolvido"
          checked={!!p.movementsScope?.involved}
          onCheckedChange={(checked) => set({ movementsScope: { involved: checked === true } })}
        />
        <Checkbox
          label="Todos os processos públicos do escritório"
          checked={!!p.movementsScope?.allPublic}
          onCheckedChange={(checked) => set({ movementsScope: { allPublic: checked === true } })}
        />
      </div>
    ),
  },
  {
    key: 'events',
    group: 'Agenda e tarefas',
    label: 'Eventos da agenda',
    hint: 'Eventos, audiências e prazos dos quais você participa.',
    ...channel(['events', 'hearings', 'deadlines']),
  },
  {
    key: 'publications',
    group: 'Processos',
    label: 'Publicações',
    hint: 'Novas publicações e intimações dos diários.',
    ...channel(['publications'], 'optional'),
  },
  {
    key: 'financial',
    group: 'Financeiro',
    label: 'Financeiro',
    hint: 'Faturas vencidas, honorários de êxito a cobrar quando o processo é encerrado e, nas cobranças, valor alterado no provedor, estorno e contestação.',
    ...toggle('financial'),
  },
  {
    key: 'billPaid',
    group: 'Financeiro',
    label: 'Pagamentos de boletos',
    hint: 'Quando boletos emitidos forem pagos.',
    ...toggle('billPaid'),
  },
  // Vem ligada: só na área de notificações (e no celular), um aviso por evento.
  {
    key: 'clientViewed',
    group: 'Clientes e atendimento',
    label: 'Cliente visualizou',
    hint: 'Boleto ou fatura aberta (só nas contas do Asaas), envelope do ODSign visualizado e documento baixado no Portal do Cliente.',
    ...toggle('clientViewed'),
  },
  // Vem ligada: todos recebem os envelopes do escritório, inclusive os enviados por outra pessoa ou direto no ODSign.
  {
    key: 'odsign',
    group: 'Clientes e atendimento',
    label: 'Assinatura digital (ODSign)',
    hint: 'Envelopes concluídos, recusados, anulados ou expirados, de todo o escritório.',
    ...toggle('odsign'),
  },
  {
    key: 'dailyDigest',
    group: 'Agenda e tarefas',
    label: 'Compromissos do dia (agenda)',
    hint: 'Resumo diário, às 7h, dos compromissos em aberto do dia.',
    ...daily('dailyDigest'),
  },
  {
    key: 'dailyReport',
    group: 'Agenda e tarefas',
    label: 'Relatório do dia (agenda)',
    hint: 'Resumo diário, às 19h, das atividades do dia cumpridas, não cumpridas e pendentes.',
    ...daily('dailyReport'),
  },
  {
    key: 'overdueTasks',
    group: 'Agenda e tarefas',
    label: 'Tarefas atrasadas',
    hint: 'Resumo diário, às 7h, das atividades em aberto que já venceram.',
    ...channel(['overdueTasks']),
  },
  {
    key: 'tasks',
    group: 'Agenda e tarefas',
    label: 'Tarefas delegadas',
    hint: 'Tarefa delegada a você ou à sua equipe, recebida pela fila ou em que você foi envolvido, o lembrete dela e a conclusão da que você criou.',
    ...channel(['tasks']),
  },
  {
    key: 'comments',
    group: 'Processos',
    label: 'Comentários e menções',
    hint: 'Quando alguém mencionar você ou comentar em processo ou atendimento seu ou que você segue.',
    ...channel(['comments'], 'optional'),
  },
  {
    key: 'consultationWaiting',
    group: 'Clientes e atendimento',
    label: 'Atendimento aguardando o cliente',
    hint: 'Atendimento seu sem retorno do cliente depois do prazo do escritório.',
    ...toggle('consultationWaiting'),
  },
  {
    key: 'whatsapp',
    group: 'Clientes e atendimento',
    label: 'Conversas do WhatsApp',
    hint: 'Quando o Orvya IA passar uma conversa para a equipe ou um número do escritório perder a conexão.',
    ...toggle('whatsapp'),
  },
  // Campanhas do Orvya pelo Hostinger Reach: vem ligada; desligar descadastra o contato no Reach na sincronização seguinte.
  {
    key: 'news',
    group: 'Orvya',
    label: 'Novidades e dicas do Orvya',
    hint: 'E-mails ocasionais sobre recursos novos, dicas de uso e conteúdos para escritórios. Dá para sair a qualquer momento pelo link do próprio e-mail.',
    alerts: null,
    email: true,
    read: (p) => ({ alerts: false, email: emailPrefEnabled(p.email, 'news') }),
    write: (c) => ({ email: { news: c.email } }),
  },
];

// O push no celular (`push.<chave>`) é configurado só nos apps de iPhone e Android (22/12/2026). A tela não o mostra nem o
// envia: o backend mescla o que recebe e mantém o que foi escolhido no aparelho.
// As notificações do navegador (`whatsappWeb`) são configuradas na tela das conversas, pelo mesmo motivo.
const withoutPush = ({ push: _push, whatsappWeb: _web, ...rest }: Prefs): Prefs => rest;

const deepMerge = (a: Prefs, b: Prefs): Prefs => {
  const out: Prefs = { ...a };
  for (const [k, v] of Object.entries(b))
    out[k] =
      v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object'
        ? deepMerge(a[k], v)
        : v;
  return out;
};

interface PreferencesDto {
  timezone: string;
  notificationPrefs: Prefs;
  widgetsConfig: Record<string, boolean>;
}

const PREFERENCES_KEY = ['me', 'preferences'];

const usePreferences = () =>
  useQuery({
    queryKey: PREFERENCES_KEY,
    queryFn: ({ signal }) => api.get<PreferencesDto>('/me/preferences', undefined, { signal }),
  });

/** Aviso quando os e-mails do Orvya para o endereço da conta estão voltando (endereço bloqueado por devolução). */
function EmailBounceNotice() {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['me', 'email-status'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<{ blocked: boolean; reason?: string; detail?: string | null; since?: string }>(
        '/me/email-status',
        undefined,
        { signal },
      ),
  });
  const release = useMutation({
    mutationFn: () => api.post('/me/email-status/release'),
    onMutate: () => toast.loading('Liberando o seu e-mail…'),
    onSuccess: (_r, _v, id) => {
      toast.success('Pronto. Os próximos e-mails do Orvya voltam a ser enviados.', { id });
      void qc.invalidateQueries({ queryKey: ['me', 'email-status'] });
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  if (!q.data?.blocked) return null;
  return (
    <Banner tone="danger" title="Os e-mails do Orvya para o seu endereço estão voltando">
      <p className="m-0">
        O servidor do seu e-mail recusou as últimas mensagens
        {q.data.reason === 'SOFT_BOUNCE' ? ' (caixa cheia ou indisponível)' : ''}, e os avisos por e-mail
        foram pausados. Confira o endereço em Meu perfil ou libere o espaço da caixa e tente de novo.
      </p>
      <Button
        className="mt-3"
        size="sm"
        variant="outline"
        loading={release.isPending}
        onClick={() => release.mutate()}
      >
        Já corrigi, voltar a enviar
      </Button>
    </Banner>
  );
}

function NotificationsTab() {
  const toast = useToast();
  const qc = useQueryClient();
  const odsignEnabled = useOdsignEnabled();
  const whatsappEnabled = useWhatsAppEnabled();
  const prefs = PREFS.filter(
    (p) => (p.key !== 'odsign' || odsignEnabled) && (p.key !== 'whatsapp' || whatsappEnabled),
  );
  const q = usePreferences();
  const [draft, setDraft] = useState<Prefs | null>(null);
  useEffect(() => {
    if (q.data && !editor.dirty) {
      editor.hydrate();
      setDraft(q.data.notificationPrefs ?? {});
    }
  }, [q.data]);
  const save = useMutation({
    mutationFn: () =>
      api.put<PreferencesDto>('/me/preferences', { notificationPrefs: withoutPush(draft ?? {}) }),
    onMutate: () => toast.loading('Salvando preferências de notificação…'),
    onSuccess: (d, _v, id) => {
      qc.setQueryData(PREFERENCES_KEY, d);
      qc.invalidateQueries({ queryKey: ME_KEY });
      editor.commit();
      toast.success('Preferências de notificação salvas.', { id });
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  const editor = useEditorGuard(draft, save.isPending, true, q.data?.notificationPrefs);
  if (q.isError) return <ErrorCard error={q.error} onRetry={() => q.refetch()} />;
  if (!draft) return <Skeleton count={6} height={40} />;
  const set = (patch: Prefs) => setDraft((d) => deepMerge(d ?? {}, patch));
  const discard = () =>
    editor.close(() => {
      editor.hydrate();
      setDraft(q.data?.notificationPrefs ?? {});
    });
  return (
    // Uma linha por aviso, agrupados por assunto, e uma coluna por canal (31/12/2026; antes, um cartão por aviso).
    <div className="flex max-w-4xl flex-col gap-4">
      <EmailBounceNotice />
      <RemoteUpdateNotice visible={editor.remoteChanged} onReview={() => void discard()} />
      <NotificationsTable prefs={prefs} draft={draft} set={set} />
      {/* A barra só aparece com alteração por salvar e acompanha a rolagem. */}
      {editor.dirty && (
        <div className="sticky bottom-0 z-10 flex gap-2 border-t border-border bg-background py-3">
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Salvar
          </Button>
          <Button disabled={save.isPending} variant="cancel" onClick={() => void discard()}>
            Cancelar
          </Button>
        </div>
      )}
    </div>
  );
}

const CHANNELS = [
  { key: 'alerts', label: 'Área de notificações' },
  { key: 'email', label: 'E-mail' },
] as const satisfies readonly { key: keyof Channels; label: string }[];

/** Sem a área de notificações não há e-mail; ligar o e-mail liga as duas. */
const switched = (now: Channels, channelKey: keyof Channels, on: boolean): Channels =>
  channelKey === 'alerts' ? { alerts: on, email: on && now.email } : { alerts: on || now.alerts, email: on };

const changeable = (p: Pref, channelKey: keyof Channels) =>
  channelKey === 'email' ? p.email : p.alerts === 'optional';

function NotificationsTable({
  prefs,
  draft,
  set,
}: {
  prefs: Pref[];
  draft: Prefs;
  set: (patch: Prefs) => void;
}) {
  return (
    <table className="w-full border-collapse text-sm">
      <caption className="sr-only">Avisos e por onde cada um chega</caption>
      <thead>
        <tr>
          <th
            scope="col"
            className="sticky top-[calc(var(--shell-header-h)+var(--shell-top-offset))] z-10 border-b border-border bg-background py-3 text-left align-bottom"
          >
            Aviso
          </th>
          {CHANNELS.map((c) => {
            const own = prefs.filter((p) => changeable(p, c.key));
            const on = own.filter((p) => p.read(draft)[c.key]).length;
            return (
              <th
                key={c.key}
                scope="col"
                className="sticky top-[calc(var(--shell-header-h)+var(--shell-top-offset))] z-10 w-24 border-b border-border bg-background px-1 py-3 text-center align-bottom sm:w-32"
              >
                <span className="mb-2 block">{c.label}</span>
                <Checkbox
                  aria-label={`Todos: ${c.label}`}
                  className="justify-center"
                  checked={on === own.length}
                  indeterminate={on > 0 && on < own.length}
                  onCheckedChange={(checked) => {
                    for (const p of own) {
                      const now = p.read(draft);
                      if (now[c.key] !== (checked === true))
                        set(p.write(switched(now, c.key, checked === true)));
                    }
                  }}
                />
              </th>
            );
          })}
        </tr>
      </thead>
      {GROUPS.map((group) => {
        const own = prefs.filter((p) => p.group === group);
        return (
          own.length > 0 && (
            <tbody key={group}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={CHANNELS.length + 1}
                  className="pt-6 pb-1 text-left text-base text-foreground"
                >
                  {group}
                </th>
              </tr>
              {own.map((p) => (
                <NotificationRow key={p.key} pref={p} draft={draft} set={set} />
              ))}
            </tbody>
          )
        );
      })}
    </table>
  );
}

function NotificationRow({ pref: p, draft, set }: { pref: Pref; draft: Prefs; set: (patch: Prefs) => void }) {
  const now = p.read(draft);
  return (
    <tr className="border-b border-border align-top last:border-b-0">
      <td className="py-3 pr-4">
        <div className="font-medium text-foreground">{p.label}</div>
        {p.hint && <p className="m-0 mt-0.5 text-muted-foreground">{p.hint}</p>}
        {p.frequency && now.email && (
          <div className="mt-2 max-w-48">
            <Select
              aria-label={`${p.label}: frequência`}
              value={draft[p.frequency] ?? DAILY_DEFAULT}
              onChange={(e) => set({ [p.frequency!]: e.target.value })}
              options={FREQUENCIES}
            />
          </div>
        )}
        {p.extra?.(draft, set)}
      </td>
      {CHANNELS.map((c) => (
        <td key={c.key} className="px-1 py-3 text-center">
          {(c.key === 'email' ? p.email : p.alerts) ? (
            // O aviso que sempre chega à área de notificações mostra a caixa marcada, sem ação.
            <span title={changeable(p, c.key) ? undefined : 'Sempre ativo'}>
              <Checkbox
                aria-label={`${p.label}: ${c.label}`}
                className="justify-center"
                checked={now[c.key]}
                disabled={!changeable(p, c.key)}
                onCheckedChange={(checked) => set(p.write(switched(now, c.key, checked === true)))}
              />
            </span>
          ) : (
            <span className="text-muted-foreground">
              <span aria-hidden>—</span>
              <span className="sr-only">Não disponível</span>
            </span>
          )}
        </td>
      ))}
    </tr>
  );
}

// ---------------- Agenda ----------------
/** Fuso horário e feed iCal da agenda: no Meu perfil e em Configurações › Integrações. */
export function CalendarTab() {
  const toast = useToast();
  const qc = useQueryClient();
  const prefs = usePreferences();
  const ical = useQuery({
    queryKey: ['me', 'ical'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<{ url: string; webcalUrl: string }>('/me/ical-url', undefined, { signal }),
  });
  const [tz, setTz] = useState('');
  useEffect(() => {
    if (prefs.data && !editor.dirty) {
      editor.hydrate();
      setTz(prefs.data.timezone);
    }
  }, [prefs.data]);
  const saveTz = useMutation({
    mutationFn: () => api.put<PreferencesDto>('/me/preferences', { timezone: tz }),
    onMutate: () => toast.loading('Salvando fuso horário…'),
    onSuccess: (d, _v, id) => {
      qc.setQueryData(PREFERENCES_KEY, d);
      qc.invalidateQueries({ queryKey: ME_KEY });
      editor.commit();
      toast.success('Fuso horário atualizado.', { id });
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  const editor = useEditorGuard(tz, saveTz.isPending, true, prefs.data?.timezone);
  if (prefs.isError) return <ErrorCard error={prefs.error} onRetry={() => prefs.refetch()} />;
  const discard = () =>
    editor.close(() => {
      editor.hydrate();
      setTz(prefs.data?.timezone ?? '');
    });
  const tzOptions =
    TIMEZONE_OPTIONS.some((o) => o.value === tz) || !tz
      ? TIMEZONE_OPTIONS
      : [...TIMEZONE_OPTIONS, { value: tz, label: tz }];
  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <SettingsSection id="fuso" title="Fuso horário" description="Usado nas datas e horas que você vê.">
        <RemoteUpdateNotice visible={editor.remoteChanged} onReview={() => void discard()} />
        {/* O título da seção já nomeia o campo: o rótulo fica só para os leitores de tela. */}
        <div className="max-w-md">
          <Select
            id="tz"
            aria-label="Fuso horário"
            value={tz}
            onChange={(e) => setTz(e.target.value)}
            options={tzOptions}
          />
        </div>
        {editor.dirty && (
          <DraftActions>
            <Button loading={saveTz.isPending} disabled={!tz} onClick={() => saveTz.mutate()}>
              Salvar
            </Button>
            <Button variant="cancel" disabled={saveTz.isPending} onClick={() => void discard()}>
              Cancelar
            </Button>
          </DraftActions>
        )}
      </SettingsSection>
      {/* Uma linha por calendário (31/12/2026; antes, três cartões), com o "Passo a passo", que abre num modal, e a ação. */}
      <SettingsSection
        id="calendarios"
        title="Outros calendários"
        description="Veja a agenda do Orvya no calendário que você já usa."
      >
        <ul className="m-0 mb-5 flex list-none flex-col p-0">
          <CalendarRow
            title="Google Agenda"
            icon={<GoogleCalendarIcon />}
            hint="Somente leitura."
            steps={
              <StepsModalButton
                calendar="Google Agenda"
                icon={<GoogleCalendarIcon />}
                note="O Google atualiza a agenda periodicamente: os compromissos podem levar algumas horas para aparecer."
                steps={[
                  {
                    title: 'Copie o link',
                    text: (
                      <>
                        Na linha do Google Agenda, clique em <strong>Copiar</strong>.
                      </>
                    ),
                  },
                  {
                    title: 'Abra o Google Agenda',
                    text: (
                      <>
                        No computador, acesse <strong>calendar.google.com</strong>.
                      </>
                    ),
                  },
                  {
                    title: 'Adicione pelo URL',
                    text: (
                      <>
                        No menu lateral, ao lado de <strong>Outras agendas</strong>, clique em{' '}
                        <strong>+</strong> e escolha <strong>Do URL</strong>.
                      </>
                    ),
                  },
                  {
                    title: 'Cole e confirme',
                    text: (
                      <>
                        Cole o link e clique em <strong>Adicionar agenda</strong>.
                      </>
                    ),
                  },
                ]}
              />
            }
          >
            {ical.isError ? (
              <ErrorCard error={ical.error} onRetry={() => ical.refetch()} />
            ) : ical.isLoading ? (
              <Skeleton height={40} />
            ) : (
              <div className="stack-sm">
                <div className="flex items-center gap-2 max-md:flex-col max-md:items-stretch [&>:first-child]:flex-1">
                  <TextInput
                    value={ical.data?.url ?? ''}
                    readOnly
                    aria-label="Link do feed iCal"
                    onFocus={(e) => e.target.select()}
                  />
                  <CopyButton
                    variant="default"
                    disabled={!ical.data?.url}
                    text={ical.data?.url}
                    message="Link copiado."
                  />
                </div>
              </div>
            )}
          </CalendarRow>
          <CalendarRow
            title="Apple Calendar"
            icon={<AppleCalendarIcon />}
            hint="No Mac, no iPhone e no iPad."
            steps={
              <StepsModalButton
                calendar="Apple Calendar"
                icon={<AppleCalendarIcon />}
                note="O Calendário atualiza a assinatura periodicamente."
                steps={[
                  {
                    title: 'Abra no Calendário',
                    text: (
                      <>
                        No Mac, no iPhone ou no iPad, clique em <strong>Adicionar ao Apple Calendar</strong>.
                      </>
                    ),
                  },
                  {
                    title: 'Confirme a assinatura',
                    text: (
                      <>
                        O Calendário pergunta se você quer assinar a agenda: clique em{' '}
                        <strong>Assinar</strong>.
                      </>
                    ),
                  },
                  { title: 'Pronto', text: 'A agenda do Orvya passa a aparecer na lista de calendários.' },
                ]}
              />
            }
          >
            <div>
              <Button
                variant="outline"
                disabled={!ical.data}
                onClick={() => (window.location.href = ical.data!.webcalUrl)}
              >
                Adicionar ao Apple Calendar
              </Button>
            </div>
          </CalendarRow>
          <CalendarRow
            title="Outlook"
            icon={<OutlookIcon />}
            hint="No Outlook na web."
            steps={
              <StepsModalButton
                calendar="Outlook"
                icon={<OutlookIcon />}
                note="A Microsoft atualiza a agenda periodicamente: os compromissos podem levar algumas horas para aparecer."
                steps={[
                  {
                    title: 'Abra o Outlook',
                    text: (
                      <>
                        Clique em <strong>Adicionar ao Outlook</strong>: o Outlook na web abre em outra aba,
                        já com o link da sua agenda.
                      </>
                    ),
                  },
                  { title: 'Entre na sua conta', text: 'Se for pedido, entre com a sua conta da Microsoft.' },
                  { title: 'Confirme', text: 'Confirme a inclusão da agenda.' },
                ]}
              />
            }
          >
            <div>
              <Button
                variant="outline"
                disabled={!ical.data}
                onClick={() =>
                  window.open(
                    `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(ical.data!.url)}&name=${encodeURIComponent('Agenda Orvya')}`,
                    '_blank',
                    'noopener',
                  )
                }
              >
                Adicionar ao Outlook
              </Button>
            </div>
          </CalendarRow>
        </ul>
        <Banner tone="gray">Não compartilhe este link: quem o tiver vê seus compromissos.</Banner>
      </SettingsSection>
    </div>
  );
}

/** Um calendário da lista: logo, nome e observação, com o passo a passo à direita e a ação embaixo. */
function CalendarRow({
  title,
  icon,
  hint,
  steps,
  children,
}: {
  title: string;
  icon: ReactNode;
  hint: string;
  steps: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3 border-b border-border py-4 first:pt-0 last:border-b-0 last:pb-0">
      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center [&>svg]:size-6">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground">{title}</div>
            <div className="text-xs text-muted-foreground">{hint}</div>
          </div>
          {steps}
        </div>
        {children}
      </div>
    </li>
  );
}

/**
 * "Passo a passo" de um calendário (12/12/2026): o botão, na linha do título do bloco, abre os passos num modal, numerados
 * em círculos ligados por uma linha, cada um com um título curto e a explicação; o aviso final fica num quadro neutro.
 */
function StepsModalButton({
  calendar,
  icon,
  steps,
  note,
}: {
  calendar: string;
  icon: ReactNode;
  steps: { title: string; text: ReactNode }[];
  note: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="link" size="sm" onClick={() => setOpen(true)}>
        Passo a passo
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="narrow"
        title={
          <span className="flex items-center gap-2 [&>svg]:size-5">
            {icon}
            {calendar}
          </span>
        }
        description={`Como ver a agenda do Orvya no ${calendar}.`}
        footer={<Button onClick={() => setOpen(false)}>Entendi</Button>}
      >
        <div className="flex flex-col gap-5">
          <ol className="m-0 flex list-none flex-col p-0">
            {steps.map((step, index) => (
              <li key={step.title} className="relative flex gap-3 pb-5 last:pb-0">
                {/* Linha que liga um passo ao seguinte, do centro do círculo até o próximo. */}
                {index < steps.length - 1 && (
                  <span
                    aria-hidden
                    className="absolute top-8 bottom-0 left-3.5 w-px -translate-x-1/2 bg-border"
                  />
                )}
                <span
                  aria-hidden
                  className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary tabular-nums"
                >
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="text-sm font-medium text-foreground">
                    <span className="sr-only">Passo {index + 1}: </span>
                    {step.title}
                  </div>
                  <div className="text-sm text-muted-foreground [&_strong]:font-medium [&_strong]:text-foreground">
                    {step.text}
                  </div>
                </div>
              </li>
            ))}
          </ol>
          <Banner tone="gray">{note}</Banner>
        </div>
      </Modal>
    </>
  );
}
