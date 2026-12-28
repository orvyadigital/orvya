import { Avatar, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import type { Conversation } from './api';
import { contactInitials } from './format';

/** Fundo claro e letra escura da mesma cor, como no WhatsApp: cada conversa fica sempre com a sua. */
const COLORS = [
  'bg-blue-100 text-blue-700',
  'bg-green-100 text-green-700',
  'bg-amber-100 text-amber-700',
  'bg-red-100 text-red-700',
  'bg-slate-200 text-slate-700',
];
const colorOf = (id: string) =>
  COLORS[[...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0) % COLORS.length];

/** Cabeçalho, áudio, lista e o painel do contato: as proporções do WhatsApp Web, mais compactas. */
const SIZE = {
  header: { box: 'size-9', text: 'text-[13px]', icon: 'size-4.5!' },
  audio: { box: 'size-[55px]', text: 'text-lg', icon: 'size-7!' },
  list: { box: 'size-10', text: 'text-sm', icon: 'size-5!' },
  profile: { box: 'size-20', text: 'text-2xl', icon: 'size-9!' },
};

export type AvatarOf = Pick<Conversation, 'id' | 'contact' | 'profileName'>;

/** Quem está do outro lado: as iniciais do nome ou, só com o telefone, o ícone de pessoa. O nome vem sempre ao lado. */
export function ContactAvatar({
  conversation: c,
  size = 'header',
}: {
  conversation: AvatarOf;
  size?: keyof typeof SIZE;
}) {
  const { box, text, icon } = SIZE[size];
  return (
    <Avatar
      decorative
      className={box}
      icon={contactInitials(c.contact?.name ?? c.profileName) ?? <Icon name="user" className={icon} />}
      fallbackClassName={cn(colorOf(c.id), text)}
    />
  );
}
