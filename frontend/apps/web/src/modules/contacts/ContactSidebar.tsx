import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Badge,
  Button,
  CircleIconButton,
  CopyButton,
  Dropdown,
  EntityIcon,
  Icon,
  IconSetProvider,
  PageTitle,
  type MenuItem,
} from '@orvya/ui';
import { useIsMobile } from '@orvya/ui/hooks/use-mobile';
import type { QuickAddContext } from '@/app/quickAdd';
import { CollapsibleCard } from '@/components/CollapsibleCard';
import { date, relative } from '@/lib/format';
import { TagPicker } from '../tags/TagPicker';
import { ContactQuickActions } from './ContactQuickActions';
import { CONTACT_KIND_ICONS } from './kindIcons';
import { addressLabel, docLabel, phoneLabel, type Contact } from './types';

/** Meio de contato com o copiar ao lado. */
const Reach = ({ text, copy, children }: { text: string; copy: string; children: ReactNode }) => (
  <div className="flex min-w-0 items-center gap-1 text-sm">
    <span className="min-w-0 truncate">{children}</span>
    <CopyButton iconOnly size="icon-xs" variant="ghost" text={text} label={copy} />
  </div>
);

/** Quem é o contato e o que se faz com ele: voltar, ações, nome, meios de contato e a fila de ações rápidas. */
export function ContactIdentityCard({
  contact: c,
  context,
  add,
  onDelete,
}: {
  contact: Contact;
  context: QuickAddContext & { contactId: string };
  /** O que mais se cria a partir da ficha. */
  add: MenuItem[];
  onDelete: () => void;
}) {
  const navigate = useNavigate();
  const phone = c.phones[0];
  const email = c.emails[0]?.address;
  const job = [c.profession, c.company].filter(Boolean).join(' · ');
  const role = [c.contactPerson, c.contactRole].filter(Boolean).join(' · ');
  const about = c.kind === 'PERSON' ? job : role;
  return (
    <section
      aria-label="Resumo"
      className="min-w-0 rounded-lg border border-border bg-card text-card-foreground"
    >
      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-border py-1.5 pr-2 pl-4">
        <Link
          to="/app/contacts"
          className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground no-underline hover:underline"
        >
          <Icon name="angle-left" size="xs" />
          Contatos
        </Link>
        <Dropdown
          align="end"
          trigger={(p) => (
            <Button
              variant="ghost"
              size="sm"
              iconRight={<Icon name="angle-down" />}
              // Como os botões redondos da ficha: fundo cinza claro no hover e com o menu aberto, sem sublinhar.
              className="rounded-full! hover:bg-secondary! hover:no-underline! aria-expanded:bg-secondary!"
              {...p}
            >
              Ações
            </Button>
          )}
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
      </div>
      <div className="flex min-w-0 flex-col gap-4 p-4">
        <div className="flex min-w-0 items-start gap-3">
          <IconSetProvider value={CONTACT_KIND_ICONS}>
            <EntityIcon className="rounded-full bg-muted text-ink-neutral/75">
              <Icon name={c.kind === 'PERSON' ? 'user' : 'building'} />
            </EntityIcon>
          </IconSetProvider>
          <div className="min-w-0 flex-1">
            {/* Em linha com o nome: num nome de duas linhas, o selo vem depois da última palavra. */}
            <PageTitle className="inline text-lg leading-6">{c.name}</PageTitle>{' '}
            <Badge tone={c.isClient ? 'info' : 'neutral'} className="ml-1 align-text-bottom">
              {c.isClient ? 'Cliente' : 'Contato'}
            </Badge>
            {about && (
              <div className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">{about}</div>
            )}
          </div>
        </div>
        {(email || phone) && (
          <div className="flex min-w-0 flex-col">
            {email && (
              <Reach text={email} copy="Copiar email">
                <a href={`mailto:${email}`} title={email}>
                  {email}
                </a>
              </Reach>
            )}
            {phone && (
              <Reach text={phone.number} copy="Copiar telefone">
                {phoneLabel(phone)}
              </Reach>
            )}
          </div>
        )}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 empty:hidden">
          <TagPicker part="chips" entity="CONTACT" id={c.id} tags={c.tags} />
        </div>
        <ContactQuickActions
          context={context}
          tagPicker={<TagPicker part="button" entity="CONTACT" id={c.id} tags={c.tags} />}
          more={add}
        />
      </div>
    </section>
  );
}

/** O essencial do cadastro, sempre à vista; o resto fica na aba Cadastro. */
export function ContactAboutCard({ contact: c }: { contact: Contact }) {
  const navigate = useNavigate();
  const mobile = useIsMobile();
  const doc = docLabel(c.documents);
  const lines = (values: string[]) => values.map((value, i) => <div key={i}>{value}</div>);
  const phones = c.phones.slice(1).map(phoneLabel);
  const emails = c.emails.slice(1).map((e) => e.address);
  // O documento e o endereço aparecem mesmo vazios (o "—" mostra o que falta); os outros, só com dado.
  const items: [string, ReactNode][] = [
    [c.documents?.cpf || (c.kind === 'PERSON' && !c.documents?.cnpj) ? 'CPF' : 'CNPJ', doc || '—'],
    ['Apelido', c.kind === 'PERSON' ? c.nickname : null],
    ['Nome fantasia', c.kind === 'COMPANY' ? c.nickname : null],
    ['Nascimento', c.birthDate ? date(c.birthDate) : null],
    ['Outros telefones', phones.length ? lines(phones) : null],
    ['Outros emails', emails.length ? lines(emails) : null],
    ['Endereço', c.addresses.length ? addressLabel(c.addresses[0]) : '—'],
    ['Origem', c.origin],
    ['Última interação', c.lastInteractionAt ? relative(c.lastInteractionAt) : null],
    ['Criado em', `${date(c.createdAt)}${c.createdByName ? ` por ${c.createdByName}` : ''}`],
  ];
  return (
    <CollapsibleCard
      title="Sobre este contato"
      storageKey="contact-about"
      defaultOpen={!mobile}
      action={
        c.canEdit && (
          <CircleIconButton
            size="icon-xs"
            label="Editar cadastro"
            onClick={() => navigate(`/app/contacts/${c.id}/edit`)}
          >
            <Icon name="edit" />
          </CircleIconButton>
        )
      }
    >
      <dl className="m-0 flex flex-col gap-3">
        {items
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="m-0 text-sm text-foreground [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
      </dl>
      <Link
        to={`/app/contacts/${c.id}/data`}
        className="mt-3 inline-block text-sm text-primary-text no-underline hover:text-primary-text-hover hover:underline"
      >
        Ver cadastro completo
      </Link>
    </CollapsibleCard>
  );
}
