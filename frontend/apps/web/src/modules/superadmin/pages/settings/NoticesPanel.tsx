import {
  ColorInput,
  Disclosure,
  Field,
  FormModal,
  Select,
  Switch,
  CalendarInput,
  TextInput,
  Textarea,
} from '@orvya/ui';
import { NOTICE_DEFAULTS, NOTICE_ICONS, type NoticeInput, type PlatformNotice } from '@orvya/shared';
import { NoticeBanner } from '@/components/GlobalNoticeBanner';
import { NoticeRecords, useNoticeForm, type NoticeKind } from './noticeRecords';

const NOTICES: NoticeKind = {
  name: 'aviso',
  plural: 'avisos',
  article: 'o',
  queryKey: ['sa', 'notices'],
};

/** Avisos aos escritórios: banners acima do cabeçalho do aplicativo, com prazo e botão opcional. */
export function NoticesPanel() {
  return (
    <NoticeRecords
      kind={NOTICES}
      intro="Faixas acima do cabeçalho do app, em todos os escritórios."
      caption="Avisos da plataforma"
      main={{
        key: 'text',
        header: 'Aviso',
        render: (item) => (
          <span className="block max-w-lg whitespace-normal break-words font-medium">{item.text}</span>
        ),
      }}
      summary={(item) => item.text}
      form={(notice, onClose) => <NoticeForm notice={notice} onClose={onClose} />}
    />
  );
}

function NoticeForm({ notice, onClose }: { notice?: PlatformNotice; onClose: () => void }) {
  const { value, set, expires, setExpires, errors, saving, submit } = useNoticeForm(
    NOTICES,
    notice,
    () => ({ ...NOTICE_DEFAULTS, expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() }),
    onClose,
  );
  return (
    <FormModal
      open
      onClose={onClose}
      title={notice ? 'Editar aviso' : 'Adicionar aviso'}
      confirmLabel="Salvar aviso"
      loading={saving}
      onConfirm={submit}
      size="wide"
    >
      <Field
        label="Texto do aviso"
        htmlFor="notice-text"
        required
        error={errors.text}
        hint="Até 300 caracteres; prefira uma linha."
      >
        <Textarea
          id="notice-text"
          rows={2}
          maxLength={300}
          value={value.text}
          onChange={(event) => set({ text: event.target.value })}
        />
      </Field>
      <Field label="Aparência">
        <Select
          aria-label="Modelo de aparência"
          value={
            value.textColor === NOTICE_DEFAULTS.textColor &&
            value.backgroundColor === NOTICE_DEFAULTS.backgroundColor
              ? value.icon === 'info-circle'
                ? 'INFO'
                : value.icon === 'bullhorn'
                  ? 'NOTICE'
                  : ''
              : ''
          }
          placeholder="Personalizada"
          onChange={(e) => {
            if (e.target.value)
              set({
                textColor: NOTICE_DEFAULTS.textColor,
                backgroundColor: NOTICE_DEFAULTS.backgroundColor,
                icon: e.target.value === 'INFO' ? 'info-circle' : 'bullhorn',
              });
          }}
          options={[
            { value: 'INFO', label: 'Informação' },
            { value: 'NOTICE', label: 'Comunicado' },
          ]}
        />
      </Field>
      <Disclosure keepMounted title="Cores, ícone e tipografia (opcional)">
        {' '}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tamanho da fonte" htmlFor="notice-font" error={errors.fontSize}>
            <Select
              id="notice-font"
              value={String(value.fontSize)}
              onChange={(event) => set({ fontSize: Number(event.target.value) })}
              options={Array.from({ length: 7 }, (_, i) => ({
                value: String(i + 12),
                label: `${i + 12} px`,
              }))}
            />
          </Field>
          <Field label="Ícone antes do texto" htmlFor="notice-icon" error={errors.icon}>
            <Select
              id="notice-icon"
              value={value.icon ?? ''}
              onChange={(event) => set({ icon: (event.target.value || null) as NoticeInput['icon'] })}
              options={[
                { value: '', label: 'Sem ícone' },
                ...Object.entries(NOTICE_ICONS).map(([icon, label]) => ({ value: icon, label })),
              ]}
            />
          </Field>
          <Field label="Cor do texto" htmlFor="notice-color" error={errors.textColor}>
            <ColorInput
              id="notice-color"
              value={value.textColor}
              onChange={(event) => set({ textColor: event.target.value })}
            />
          </Field>
          <Field label="Cor de fundo" htmlFor="notice-background" error={errors.backgroundColor}>
            <ColorInput
              id="notice-background"
              value={value.backgroundColor}
              onChange={(event) => set({ backgroundColor: event.target.value })}
            />
          </Field>
        </div>
      </Disclosure>
      <Field
        label="Prazo da notificação"
        htmlFor="notice-expiry"
        required
        error={errors.expiresAt}
        hint="No horário deste dispositivo. O aviso some ao vencer."
      >
        <CalendarInput
          id="notice-expiry"
          type="datetime-local"
          required
          value={expires}
          invalid={!!errors.expiresAt}
          onChange={setExpires}
        />
      </Field>
      <Switch label="Aviso ativo" checked={value.enabled} onChange={(enabled) => set({ enabled })} />
      <Switch
        label="Permitir que os usuários fechem o aviso"
        checked={value.dismissible}
        onChange={(dismissible) => set({ dismissible })}
      />
      <p className="text-sm text-muted-foreground">
        O fechamento vale em todos os escritórios e dispositivos; editar o aviso mantém os fechamentos.
      </p>
      <Switch
        label="Adicionar botão"
        checked={value.hasButton}
        onChange={(hasButton) => set({ hasButton })}
      />
      {value.hasButton && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Texto do botão" htmlFor="notice-button-text" required error={errors.buttonText}>
            <TextInput
              id="notice-button-text"
              required
              maxLength={40}
              value={value.buttonText}
              onChange={(event) => set({ buttonText: event.target.value })}
            />
          </Field>
          <Field label="URL do botão" htmlFor="notice-button-url" required error={errors.buttonUrl}>
            <TextInput
              id="notice-button-url"
              type="url"
              required
              maxLength={2048}
              placeholder="https://"
              value={value.buttonUrl}
              onChange={(event) => set({ buttonUrl: event.target.value })}
            />
          </Field>
        </div>
      )}
      <div className="min-w-0 space-y-2 pt-2">
        <p className="text-sm font-normal">Prévia do banner</p>
        <div className="overflow-hidden rounded-md border">
          <NoticeBanner notice={value} preview />
        </div>
      </div>
    </FormModal>
  );
}
