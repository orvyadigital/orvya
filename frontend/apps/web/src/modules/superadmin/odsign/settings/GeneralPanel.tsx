import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banner, Button, Card, Field, Switch, TextInput, useDraftGuard, useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { odsData, openTab, useOds, useOdsAction, useOdsPage } from '../client';
import { CopyValue } from '../integrations/CopyValue';
import { useOdsDraft } from '../integrations/useOdsDraft';
import { odsPath, type OdsSettingsTab } from '../paths';
import { OdsLoad, SaveBar } from '../ui';
import { LogoUpload, NO_IMAGE_CHANGE, type ImageChange } from './LogoUpload';

interface Values {
  app_name: string;
  mail_from_address: string | null;
  mail_from_name: string | null;
  mail_contact_url: string | null;
  mail_support_url: string | null;
  mail_report_url: string | null;
  signup_enabled: boolean;
  signup_terms_url: string | null;
  signup_privacy_url: string | null;
  short_links: boolean;
  free_links: boolean;
}
interface Settings extends Values {
  logo_url: string | null;
  favicon_url: string | null;
}
interface Props {
  settings: Settings;
  signup: { url: string; default_plan: string | null; issues: string[] };
  /** Sem o domínio curto no ar, não há o que ligar. */
  shortDomain: string | null;
  freeLinks: { limit: number; issues: string[] };
}
const IMAGES = ['logo', 'favicon'] as const;
type ImageKey = (typeof IMAGES)[number];
const NO_IMAGES: Record<ImageKey, ImageChange> = { logo: NO_IMAGE_CHANGE, favicon: NO_IMAGE_CHANGE };

type TextKey = { [K in keyof Values]: Values[K] extends boolean ? never : K }[keyof Values];

/** As três abas que o ODSign grava juntas. */
export const GENERAL_TABS = ['signup', 'communication', 'app'] as const;
type GeneralTab = (typeof GENERAL_TABS)[number];
/** A aba de cada campo, para a recusa de um deles abrir a dele. */
const TAB_OF: Record<string, GeneralTab> = {
  signup_terms_url: 'signup',
  signup_privacy_url: 'signup',
  mail_from_address: 'communication',
  mail_from_name: 'communication',
  mail_contact_url: 'communication',
  mail_support_url: 'communication',
  mail_report_url: 'communication',
  app_name: 'app',
  logo: 'app',
  favicon: 'app',
};

interface TabProps {
  tab: OdsSettingsTab;
  onTab: (tab: OdsSettingsTab) => void;
}

/**
 * Cadastro, Comunicação e Aplicativo. É um formulário só, porque o ODSign grava tudo junto e apaga o campo que falta no
 * pedido: o rascunho de uma aba continua ao passar para outra.
 */
export function GeneralPanel(props: TabProps) {
  const q = useOdsPage<Props>('/configuracoes/gerais');
  return <OdsLoad query={q}>{(p) => <GeneralForm {...p} {...props} refetch={() => q.refetch()} />}</OdsLoad>;
}

function GeneralForm({
  tab,
  onTab,
  settings,
  signup,
  shortDomain,
  freeLinks,
  refetch,
}: Props & TabProps & { refetch: () => Promise<unknown> }) {
  const { canWrite, has } = useOds();
  const { run, pending, errors, clearError } = useOdsAction();
  const { logo_url, favicon_url, ...saved } = settings;
  const current: Record<ImageKey, string | null> = { logo: logo_url, favicon: favicon_url };
  const { values: v, dirty: changed, set, reset } = useOdsDraft<Values>(saved);
  const [images, setImages] = useState(NO_IMAGES);
  const dirty = changed || IMAGES.some((key) => images[key].file || images[key].remove);
  useDraftGuard(dirty, pending);
  useEffect(() => {
    const tabs = Object.keys(errors).flatMap((key) => TAB_OF[key] ?? []);
    if (tabs.length && !tabs.some((t) => t === tab)) onTab(tabs[0]);
    // Só quando chega uma recusa: depois dela, a pessoa troca de aba à vontade.
  }, [errors]); // eslint-disable-line react-hooks/exhaustive-deps

  const setImage = (key: ImageKey) => (value: ImageChange) => {
    clearError(key);
    setImages((all) => ({ ...all, [key]: value }));
  };
  const discard = () => {
    reset();
    setImages(NO_IMAGES);
  };
  const save = async () => {
    // Todos os campos vão sempre: o que falta no pedido, o ODSign apaga.
    const body: Record<string, string | boolean | null> = Object.fromEntries(
      Object.entries(v).map(([key, value]) => [key, value === '' ? null : value]),
    );
    for (const key of IMAGES) body[`remove_${key}`] = images[key].remove;
    const files = IMAGES.flatMap((key) => {
      const { file } = images[key];
      return file ? [[key, file] as const] : [];
    });
    let payload: Record<string, unknown> | FormData = body;
    if (files.length) {
      payload = new FormData();
      for (const [key, value] of Object.entries(body))
        if (value !== null) payload.append(key, typeof value === 'boolean' ? (value ? '1' : '0') : value);
      for (const [key, file] of files) payload.append(key, file);
    }
    if (!(await run('POST', '/sistema/configuracoes', payload))) return;
    await refetch();
    discard();
  };

  const text = (
    key: TextKey,
    label: string,
    options: { hint?: string; placeholder?: string; type?: string; required?: boolean } = {},
  ) => (
    <Field label={label} required={options.required} hint={options.hint} error={errors[key]}>
      <TextInput
        type={options.type ?? 'text'}
        placeholder={options.placeholder}
        disabled={!canWrite}
        value={v[key] ?? ''}
        onChange={(event) => {
          clearError(key);
          set({ [key]: event.target.value });
        }}
      />
    </Field>
  );
  const image = (key: ImageKey, label: string, name: string, hint: string, favicon = false) => (
    <Field label={label} htmlFor={`ods-${key}`} hint={hint} error={errors[key]}>
      <LogoUpload
        id={`ods-${key}`}
        label={name}
        current={current[key]}
        value={images[key]}
        onChange={setImage(key)}
        disabled={!canWrite}
        favicon={favicon}
      />
    </Field>
  );
  const toggle = (key: 'signup_enabled' | 'short_links' | 'free_links', label: string, hint: string) => (
    <div className="flex flex-col gap-1">
      <Switch
        checked={v[key]}
        disabled={!canWrite}
        onChange={(value) => set({ [key]: value })}
        label={label}
      />
      <p className="m-0 text-sm text-muted-foreground">{hint}</p>
    </div>
  );
  // A de "desligado" não entra: o interruptor já mostra.
  const signupIssues = signup.issues.filter((x) => !x.startsWith('O cadastro público está desligado'));

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (canWrite && dirty && !pending) void save();
      }}
    >
      <div hidden={tab !== 'signup'} className="flex flex-col gap-5">
        <Card title="Cadastro público" action={canWrite && <PreviewButton />}>
          <div className="flex flex-col gap-5">
            {toggle(
              'signup_enabled',
              'Cadastro público aberto',
              'Página Experimente grátis. A conta só é criada com o e-mail confirmado.',
            )}
            {v.signup_enabled && signupIssues.length > 0 && (
              <Issues title="Ainda não disponível" items={signupIssues} />
            )}
            <CopyValue
              label="Endereço do cadastro"
              value={signup.url}
              extra={
                <a href={signup.url} target="_blank" rel="noopener noreferrer">
                  Abrir
                </a>
              }
            />
            <p className="m-0 text-sm">
              <span className="text-muted-foreground">Plano das novas contas:</span>{' '}
              <span className="font-medium">{signup.default_plan ?? 'nenhum plano gratuito disponível'}</span>
              .{' '}
              {has('plans') ? (
                <Link to={odsPath.plans()}>Mudar em Planos</Link>
              ) : (
                'Ele é escolhido em Planos.'
              )}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {text('signup_terms_url', 'Link dos Termos de Uso', {
                type: 'url',
                placeholder: 'Endereço completo da página',
              })}
              {text('signup_privacy_url', 'Link da Política de Privacidade', {
                type: 'url',
                placeholder: 'Endereço completo da página',
              })}
            </div>
          </div>
        </Card>
      </div>
      <div hidden={tab !== 'communication'} className="flex flex-col gap-5">
        <Card title="E-mails">
          <div className="flex flex-col gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              {text('mail_from_address', 'E-mail remetente', {
                type: 'email',
                hint: 'Endereço usado nos convites, lembretes e avisos.',
              })}
              {text('mail_from_name', 'Nome remetente')}
            </div>
            <fieldset className="m-0 flex flex-col gap-4 border-0 border-t border-solid border-border p-0 pt-5">
              <legend className="float-left m-0 w-full p-0 text-sm font-medium">Links do rodapé</legend>
              <p className="m-0 text-sm text-muted-foreground">
                Endereço completo de uma página ou um e-mail; os vazios não aparecem. Termos de Uso e
                Privacidade vêm do Cadastro público.
              </p>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {text('mail_contact_url', 'Fale conosco', { placeholder: 'Endereço da página ou e-mail' })}
                {text('mail_support_url', 'Suporte', { placeholder: 'Endereço da página ou e-mail' })}
                {text('mail_report_url', 'Denunciar e-mail', {
                  placeholder: 'Endereço da página ou e-mail',
                  hint: 'Para quem recebeu um e-mail que não reconhece.',
                })}
              </div>
            </fieldset>
          </div>
        </Card>
      </div>
      <div hidden={tab !== 'app'} className="flex flex-col gap-5">
        <Card title="Aplicativo">
          <div className="flex flex-col gap-5">
            {text('app_name', 'Nome do sistema', {
              required: true,
              hint: 'Aparece no menu, nos e-mails e na aba do navegador.',
            })}
            <div className="grid gap-5 sm:grid-cols-2">
              {image(
                'logo',
                'Logotipo',
                'Logotipo do app',
                'PNG ou SVG, até 1 MB. Menu, login, assinatura, e-mails (só PNG) e comprovante.',
              )}
              {image(
                'favicon',
                'Favicon',
                'Favicon do app',
                'PNG, SVG ou ICO, até 1 MB, quadrado (512×512). Sem ele, usa o padrão.',
                true,
              )}
            </div>
          </div>
        </Card>
        {shortDomain && (
          <Card title="Links curtos">
            <div className="flex flex-col gap-5">
              {toggle(
                'short_links',
                `Links do app pelo ${shortDomain}`,
                'Convites, lembretes, Copiar link, indicação e parceiros. Desligado, os links que já saíram continuam abrindo.',
              )}
              {toggle(
                'free_links',
                'Links grátis no site',
                `Quem visita o site cria até ${freeLinks.limit} links sem conta. O site leva uns 5 minutos para mostrar a mudança.`,
              )}
              {v.free_links && freeLinks.issues.length > 0 && (
                <Issues title="Ainda não aparece no site" items={freeLinks.issues} />
              )}
            </div>
          </Card>
        )}
      </div>

      {canWrite && <SaveBar dirty={dirty} loading={pending} onSave={() => void save()} onReset={discard} />}
      {/* Sem ele, Enter num campo não envia: o Salvar visível fica fora do envio. */}
      <button type="submit" hidden />
    </form>
  );
}

/** As telas do cadastro com dados de exemplo; o endereço vale por pouco tempo e só para quem pediu. */
function PreviewButton() {
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const open = async () => {
    setPending(true);
    try {
      openTab((await api.post<{ url: string }>(odsData('/configuracoes/cadastro/previa'))).url);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPending(false);
    }
  };
  return (
    <Button size="sm" variant="outline" loading={pending} onClick={() => void open()}>
      Ver as telas do cadastro
    </Button>
  );
}

const Issues = ({ title, items }: { title: string; items: string[] }) => (
  <Banner tone="warning" title={title}>
    <ul className="m-0 flex flex-col gap-0.5 pl-4">
      {items.map((x) => (
        <li key={x}>{x}</li>
      ))}
    </ul>
  </Banner>
);
