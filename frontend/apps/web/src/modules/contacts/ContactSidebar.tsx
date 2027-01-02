import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Badge,
  Button,
  CopyButton,
  Dropdown,
  Icon,
  PageTitle,
  RowMenu,
  type IconName,
  type MenuItem,
} from '@orvya/ui';
import type { QuickAddContext } from '@/app/quickAdd';
import { usePerms } from '@/lib/auth';
import { date, relative } from '@/lib/format';
import { NameAvatar } from '@/modules/whatsapp/ContactAvatar';
import { useWhatsAppSend } from '@/modules/whatsapp/useWhatsAppSend';
import { TagPicker } from '../tags/TagPicker';
import { addressLabel, docLabel, phoneLabel, type Contact } from './types';

/**
 * Cabeçalho da ficha, no método da Intercom (02/01/2027, pedido do dono): avatar grande, nome, selo e o essencial numa linha; à
 * direita, mais ações, o que se cria a partir do contato e a conversa.
 */
export function ContactHero({
  contact: c,
  context,
  add,
  onDelete,
}: {
  contact: Contact;
  context: QuickAddContext & { contactId: string };
  /** O que se cria a partir da ficha. */
  add: MenuItem[];
  onDelete: () => void;
}) {
  const navigate = useNavigate();
  const perms = usePerms();
  const whatsapp = useWhatsAppSend();
  const person = c.kind === 'PERSON';
  const about = (person ? [c.profession, c.company] : [c.contactPerson, c.contactRole])
    .filter(Boolean)
    .join(' · ');
  const address = c.addresses[0];
  const facts: [IconName, string][] = [
    [person ? 'briefcase' : 'user', about],
    ['map-marker-alt', address ? [address.city, address.state].filter(Boolean).join(', ') : ''],
    ['clock', c.lastInteractionAt ? `Última interação ${relative(c.lastInteractionAt)}` : ''],
  ];
  const canAdd = !perms.readOnly && add.some((item) => item.label && !item.hidden);
  const canTalk = !perms.readOnly && whatsapp.available;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-4">
      <NameAvatar name={person ? c.name : null} icon="building" size="hero" />
      <div className="min-w-0 flex-1 basis-60">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <PageTitle className="m-0 min-w-0 text-xl leading-7 font-semibold [overflow-wrap:anywhere]">
            {c.name}
          </PageTitle>
          <Badge tone={c.isClient ? 'info' : 'neutral'}>{c.isClient ? 'Cliente' : 'Contato'}</Badge>
        </div>
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 empty:hidden">
          {facts
            .filter(([, text]) => text)
            .map(([icon, text]) => (
              <span key={icon} className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                <Icon name={icon} className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 truncate">{text}</span>
              </span>
            ))}
        </div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <RowMenu
          label="Mais ações do contato"
          items={[
            {
              label: 'Editar contato',
              icon: <Icon name="edit" />,
              onClick: () => navigate(`/app/contacts/${c.id}/edit`),
              hidden: !c.canEdit,
            },
            {
              label: 'Ver cadastro completo',
              icon: <Icon name="id-card" />,
              onClick: () => navigate(`/app/contacts/${c.id}/data`),
            },
            {
              label: 'Ver histórico',
              icon: <Icon name="history" />,
              onClick: () => navigate(`/app/contacts/${c.id}/history`),
            },
            { separator: true, hidden: !c.canDelete },
            {
              label: 'Excluir contato',
              icon: <Icon name="trash-alt" />,
              danger: true,
              onClick: onDelete,
              hidden: !c.canDelete,
            },
          ]}
        />
        {canAdd && (
          <Dropdown
            align="end"
            trigger={(p) => (
              <Button
                size="sm"
                variant={canTalk ? 'filter' : 'default'}
                iconRight={<Icon name="angle-down" />}
                {...p}
              >
                Adicionar
              </Button>
            )}
            items={add}
          />
        )}
        {canTalk && (
          <Button
            size="sm"
            disabled={whatsapp.pending}
            onClick={() =>
              whatsapp.send({
                title: 'Abrir conversa',
                contactId: context.contactId,
                contactName: context.contactLabel,
              })
            }
          >
            Nova conversa
          </Button>
        )}
      </div>
      {whatsapp.dialog}
    </div>
  );
}

const card = 'min-w-0 rounded-lg border border-border bg-card p-3 text-card-foreground';

/** Um dado do contato: ícone, nome e valor, com o copiar nos meios de contato. */
function Fact({
  icon,
  label,
  copy,
  children,
}: {
  icon: IconName;
  label: string;
  /** Texto copiado pelo botão ao lado do valor. */
  copy?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-7 min-w-0 items-center gap-2 text-sm">
      <dt className="flex w-26 shrink-0 items-center gap-2 self-start pt-1 text-muted-foreground">
        <Icon name={icon} className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0 truncate">{label}</span>
      </dt>
      <dd className="m-0 flex min-w-0 flex-1 items-center gap-1">
        <span className={copy ? 'min-w-0 flex-1 truncate' : 'min-w-0 [overflow-wrap:anywhere]'}>
          {children}
        </span>
        {copy && (
          <CopyButton
            iconOnly
            size="icon-xs"
            variant="ghost"
            text={copy}
            label={`Copiar ${label.toLowerCase()}`}
          />
        )}
      </dd>
    </div>
  );
}

/** Coluna "Detalhes" da ficha: o essencial do cadastro e as etiquetas, em cartões. O resto fica no Cadastro. */
export function ContactDetails({ contact: c }: { contact: Contact }) {
  const doc = docLabel(c.documents);
  const cpf = !!c.documents?.cpf || (c.kind === 'PERSON' && !c.documents?.cnpj);
  const link = 'text-sm font-medium text-primary-text no-underline hover:underline';
  return (
    <section aria-labelledby="contact-details" className="flex min-w-0 flex-col gap-3">
      <h2 id="contact-details" className="m-0 text-lg leading-8 font-semibold">
        Detalhes
      </h2>
      <div className={card}>
        <dl className="m-0 flex flex-col">
          {c.emails.map(({ address }, i) => (
            <Fact key={`e${i}`} icon="envelope" label="Email" copy={address}>
              <a href={`mailto:${address}`} title={address}>
                {address}
              </a>
            </Fact>
          ))}
          {c.phones.map((phone, i) => (
            <Fact key={`p${i}`} icon="phone" label="Telefone" copy={phone.number}>
              <span title={phoneLabel(phone)}>{phone.number}</span>
            </Fact>
          ))}
          <Fact icon="id-card" label={cpf ? 'CPF' : 'CNPJ'}>
            {doc || '—'}
          </Fact>
          {c.nickname && (
            <Fact icon="user" label={c.kind === 'PERSON' ? 'Apelido' : 'Fantasia'}>
              {c.nickname}
            </Fact>
          )}
          {c.birthDate && (
            <Fact icon="calendar" label="Nascimento">
              {date(c.birthDate)}
            </Fact>
          )}
          <Fact icon="map-marker-alt" label="Endereço">
            {c.addresses.length ? addressLabel(c.addresses[0]) : '—'}
          </Fact>
          {c.origin && (
            <Fact icon="globe" label="Origem">
              {c.origin}
            </Fact>
          )}
          <Fact icon="calendar-alt" label="Criado em">
            {date(c.createdAt)}
            {c.createdByName ? ` por ${c.createdByName}` : ''}
          </Fact>
        </dl>
        <div className="mt-2 flex items-center justify-between gap-2">
          <Link to={`/app/contacts/${c.id}/data`} className={link}>
            Ver cadastro completo
          </Link>
          {c.canEdit && (
            <Link to={`/app/contacts/${c.id}/edit`} className={link}>
              Editar
            </Link>
          )}
        </div>
      </div>
      <section aria-labelledby="contact-tags" className={card}>
        <div className="flex min-h-7 items-center justify-between gap-2">
          <h3 id="contact-tags" className="m-0 text-sm font-medium">
            Etiquetas
          </h3>
          <TagPicker part="button" entity="CONTACT" id={c.id} tags={c.tags} />
        </div>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 empty:hidden">
          <TagPicker part="chips" entity="CONTACT" id={c.id} tags={c.tags} />
        </div>
      </section>
    </section>
  );
}
