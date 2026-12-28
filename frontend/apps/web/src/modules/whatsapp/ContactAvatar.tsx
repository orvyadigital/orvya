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

/** As medidas do WhatsApp Web: cabeçalho e áudio, lista e o painel do contato. */
const SIZE = {
  header: { box: 'size-10', text: '', icon: 'size-5!' },
  list: { box: 'size-[49px]', text: 'text-base', icon: 'size-6!' },
  profile: { box: 'size-[120px]', text: 'text-4xl', icon: 'size-14!' },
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
