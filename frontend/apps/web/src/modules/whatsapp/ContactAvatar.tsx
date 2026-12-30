import { Avatar, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import type { Conversation } from './api';
import { contactInitials } from './format';
import { toneOf } from './tones';
import { useMedia, useSeen } from './useMedia';

/** Fundo claro e letra escura da mesma cor, como no WhatsApp: cada conversa fica sempre com a sua. A ordem é a de tones.ts. */
const COLORS = [
  'bg-blue-100 text-blue-700',
  'bg-green-100 text-green-700',
  'bg-amber-100 text-amber-700',
  'bg-red-100 text-red-700',
  'bg-slate-200 text-slate-700',
];
const colorOf = (id: string) => COLORS[toneOf(id)];

/** Cabeçalho, áudio, lista e o painel do contato: as proporções do WhatsApp Web, mais compactas. */
const SIZE = {
  /** Ao lado do balão, nos grupos. */
  author: { box: 'size-7', text: 'text-[11px]', icon: 'size-4!' },
  header: { box: 'size-9', text: 'text-[13px]', icon: 'size-4.5!' },
  audio: { box: 'size-[55px]', text: 'text-lg', icon: 'size-7!' },
  list: { box: 'size-10', text: 'text-sm', icon: 'size-5!' },
  profile: { box: 'size-20', text: 'text-2xl', icon: 'size-9!' },
};

export type AvatarOf = Pick<Conversation, 'id' | 'contact' | 'profileName' | 'isGroup' | 'photoAt'>;

interface Props {
  conversation: AvatarOf;
  size?: keyof typeof SIZE;
}

/**
 * Quem está do outro lado: a foto do perfil, que só os números por QR Code trazem, as iniciais do nome ou, só com o
 * telefone, o ícone de pessoa. O nome vem sempre ao lado.
 */
export function ContactAvatar(props: Props) {
  return props.conversation.photoAt ? <Photo {...props} /> : <Face {...props} />;
}

function Photo(props: Props) {
  const { id, photoAt } = props.conversation;
  const { ref, seen } = useSeen<HTMLSpanElement>();
  const { url } = useMedia(`/whatsapp/conversations/${id}/photo?v=${encodeURIComponent(photoAt!)}`, seen);
  return (
    <span ref={ref} className="inline-flex shrink-0">
      <Face {...props} src={url ?? undefined} />
    </span>
  );
}

function Face({ conversation: c, size = 'header', src }: Props & { src?: string }) {
  const { box, text, icon } = SIZE[size];
  const person = <Icon name={c.isGroup ? 'users' : 'user'} className={icon} />;
  return (
    <Avatar
      decorative
      src={src}
      className={box}
      icon={c.isGroup ? person : (contactInitials(c.contact?.name ?? c.profileName) ?? person)}
      fallbackClassName={cn(colorOf(c.id), text)}
    />
  );
}
