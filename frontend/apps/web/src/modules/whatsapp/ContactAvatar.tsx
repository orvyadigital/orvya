import { Avatar, Icon } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import type { Conversation } from './api';
import { contactInitials } from './format';
import { faceClass } from './tones';
import { useMedia, useSeen } from './useMedia';

/** Uma letra só, com metade do tamanho do avatar. */
const SIZE = {
  /** Nas caixas. */
  mini: { box: 'size-4', text: 'text-[10px]', icon: 'size-2.5!' },
  /** Nas listas, de conversas ou de pessoas, e ao lado do balão. */
  small: { box: 'size-6', text: 'text-sm', icon: 'size-3.5!' },
  header: { box: 'size-8', text: 'text-base', icon: 'size-4.5!' },
  card: { box: 'size-12', text: 'text-xl', icon: 'size-6!' },
  /** No cabeçalho da ficha do contato. */
  hero: { box: 'size-18', text: 'text-[28px]', icon: 'size-8!' },
  audio: { box: 'size-[55px]', text: 'text-2xl', icon: 'size-7!' },
  profile: { box: 'size-20', text: 'text-4xl', icon: 'size-9!' },
};
type Size = keyof typeof SIZE;
const letterOf = (name: string | null | undefined) => [...(contactInitials(name ?? null) ?? '')][0];

export type AvatarOf = Pick<Conversation, 'id' | 'contact' | 'profileName' | 'isGroup' | 'photoAt'>;

interface Props {
  conversation: AvatarOf;
  size?: Size;
}

/**
 * Quem está do outro lado: a foto do perfil, que só os números por QR Code trazem, a primeira letra do nome ou, só com o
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
      icon={c.isGroup ? person : (letterOf(c.contact?.name ?? c.profileName) ?? person)}
      fallbackClassName={cn(faceClass(c.id), text)}
    />
  );
}

/** Pessoa do escritório ou de um cartão de contato: a letra e a cor dela. Sem nome, o ícone de quem enviou, em cinza. */
export function NameAvatar({
  name,
  icon = 'user',
  size = 'small',
}: {
  name?: string | null;
  icon?: IconName;
  size?: Size;
}) {
  const { box, text, icon: drawing } = SIZE[size];
  return (
    <Avatar
      decorative
      className={box}
      icon={letterOf(name) ?? <Icon name={icon} className={drawing} />}
      fallbackClassName={cn(faceClass(name), text)}
    />
  );
}
