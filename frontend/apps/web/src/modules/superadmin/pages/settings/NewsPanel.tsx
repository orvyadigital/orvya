import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Banner,
  Field,
  FormModal,
  Select,
  Switch,
  CalendarInput,
  TextInput,
  Textarea,
  useToast,
} from '@orvya/ui';
import {
  NOTICE_DEFAULTS,
  type BlogArticle,
  type BlogArticleDetail,
  type PlatformNotice,
} from '@orvya/shared';
import { NewsCard } from '@/layouts/NewsCards';
import { api, errorMessage } from '@/lib/api';
import { NoticeRecords, useNoticeForm, type NoticeKind } from './noticeRecords';

const NEWS: NoticeKind = {
  name: 'novidade',
  plural: 'novidades',
  article: 'a',
  queryKey: ['sa', 'notices', 'cards'],
  placement: 'CARD',
};
const NEWS_DEFAULTS = {
  ...NOTICE_DEFAULTS,
  placement: 'CARD',
  icon: 'rocket-launch',
  buttonText: 'Ler mais',
} as const;

/**
 * Novidades: cards no fim do menu do app, junto do card do teste grátis, no desenho dos cards de novidades do Chatwoot:
 * título, texto, imagem, "Ler mais" e "Dispensar". Um artigo do blog do site preenche tudo de uma vez. Ficam na tabela
 * dos avisos (`placement` CARD), com o mesmo "Dispensar" por usuário.
 */
export function NewsPanel() {
  return (
    <NoticeRecords
      kind={NEWS}
      intro="Cards no fim do menu do app, junto do card do teste grátis. Aparecem até 3, as mais novas primeiro."
      caption="Novidades do menu do app"
      main={{
        key: 'title',
        header: 'Novidade',
        render: (item) => (
          <span className="block max-w-lg whitespace-normal break-words">
            <span className="font-medium">{item.title}</span>
            {item.text && <span className="block text-sm text-muted-foreground">{item.text}</span>}
          </span>
        ),
      }}
      summary={(item) => item.title}
      form={(notice, onClose) => <NewsForm notice={notice} onClose={onClose} />}
    />
  );
}

function NewsForm({ notice, onClose }: { notice?: PlatformNotice; onClose: () => void }) {
  const toast = useToast();
  const { value, set, expires, setExpires, errors, setErrors, saving, submit } = useNoticeForm(
    NEWS,
    notice,
    () => ({
      ...NEWS_DEFAULTS,
      hasButton: true,
      expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    }),
    onClose,
  );
  const [article, setArticle] = useState('');
  const blog = useQuery({
    queryKey: ['sa', 'notices', 'blog'],
    queryFn: ({ signal }) => api.get<BlogArticle[]>('/superadmin/notices/blog', undefined, { signal }),
    staleTime: 5 * 60_000,
  });
  // O artigo escolhido preenche o card: título, resumo, a imagem da página e o "Ler mais" com o endereço do artigo.
  const pick = useMutation({
    mutationFn: (item: BlogArticle) =>
      api.get<BlogArticleDetail>('/superadmin/notices/blog/article', { url: item.url }),
    onSuccess: (detail, item) => {
      set({
        title: item.title || detail.title,
        text: item.excerpt || detail.excerpt,
        imageUrl: detail.imageUrl,
        hasButton: true,
        buttonText: value.buttonText || 'Ler mais',
        buttonUrl: detail.url,
      });
      setErrors({});
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const preview: PlatformNotice = { ...value, id: 'preview', createdAt: '', updatedAt: '' };
  return (
    <FormModal
      open
      onClose={onClose}
      title={notice ? 'Editar novidade' : 'Adicionar novidade'}
      confirmLabel="Salvar novidade"
      loading={saving}
      onConfirm={submit}
      size="wide"
    >
      <Field
        label="Artigo do blog"
        htmlFor="news-article"
        hint="Opcional. Preenche o título, o texto, a imagem e o “Ler mais” com o artigo; dá para ajustar depois."
      >
        <Select
          id="news-article"
          value={article}
          disabled={!blog.data?.length || pick.isPending}
          placeholder={
            blog.isError
              ? 'Não foi possível ler o blog'
              : !blog.data
                ? 'Lendo os artigos do blog…'
                : 'Escolha um artigo'
          }
          onChange={(event) => {
            setArticle(event.target.value);
            const item = blog.data?.find((candidate) => candidate.url === event.target.value);
            if (item) pick.mutate(item);
          }}
          options={(blog.data ?? []).map((item) => ({
            value: item.url,
            label: item.category ? `${item.title} · ${item.category}` : item.title,
          }))}
        />
      </Field>
      {pick.isPending && <Banner tone="info">Lendo o artigo…</Banner>}
      <Field
        label="Título"
        htmlFor="news-title"
        required
        error={errors.title}
        hint="Aparece numa linha; o resto termina em reticências."
      >
        <TextInput
          id="news-title"
          required
          maxLength={120}
          value={value.title}
          onChange={(event) => set({ title: event.target.value })}
        />
      </Field>
      <Field
        label="Texto"
        htmlFor="news-text"
        error={errors.text}
        hint="Opcional. Aparece em até duas linhas."
      >
        <Textarea
          id="news-text"
          rows={2}
          maxLength={300}
          value={value.text}
          onChange={(event) => set({ text: event.target.value })}
        />
      </Field>
      <Field
        label="Imagem"
        htmlFor="news-image"
        error={errors.imageUrl}
        hint="Opcional. Endereço com https://; aparece em 5:2, cortada para caber."
      >
        <TextInput
          id="news-image"
          type="url"
          maxLength={2048}
          placeholder="https://"
          value={value.imageUrl}
          onChange={(event) => set({ imageUrl: event.target.value })}
        />
      </Field>
      <Switch
        label="Mostrar o “Ler mais”"
        checked={value.hasButton}
        onChange={(hasButton) => set({ hasButton })}
      />
      {value.hasButton && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Texto do link" htmlFor="news-button-text" required error={errors.buttonText}>
            <TextInput
              id="news-button-text"
              required
              maxLength={40}
              value={value.buttonText}
              onChange={(event) => set({ buttonText: event.target.value })}
            />
          </Field>
          <Field
            label="Endereço do link"
            htmlFor="news-button-url"
            required
            error={errors.buttonUrl}
            hint="Uma tela do app (/app/…) abre na mesma aba; um site (https://…), em outra."
          >
            <TextInput
              id="news-button-url"
              required
              maxLength={2048}
              placeholder="/app/agenda ou https://"
              value={value.buttonUrl}
              onChange={(event) => set({ buttonUrl: event.target.value })}
            />
          </Field>
        </div>
      )}
      <Field
        label="Prazo"
        htmlFor="news-expiry"
        required
        error={errors.expiresAt}
        hint="No horário deste dispositivo. A novidade some ao vencer."
      >
        <CalendarInput
          id="news-expiry"
          type="datetime-local"
          required
          value={expires}
          invalid={!!errors.expiresAt}
          onChange={setExpires}
        />
      </Field>
      <Switch label="Novidade ativa" checked={value.enabled} onChange={(enabled) => set({ enabled })} />
      <Switch
        label="Mostrar o “Dispensar”"
        checked={value.dismissible}
        onChange={(dismissible) => set({ dismissible })}
      />
      <div className="min-w-0 space-y-2 pt-2">
        <p className="text-sm font-normal">Prévia do card</p>
        <div className="w-[212px] max-w-full rounded-lg bg-sidebar py-1" inert>
          <NewsCard notice={preview} />
        </div>
      </div>
    </FormModal>
  );
}
