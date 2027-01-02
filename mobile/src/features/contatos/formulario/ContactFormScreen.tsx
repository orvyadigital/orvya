import { useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useRef, useState } from 'react';
import { FieldCard } from '@/components/FieldCard';
import { FormScreen, FormSection, useForm } from '@/components/FormScreen';
import { Segmented } from '@/components/Tabs';
import { useToast } from '@/components/Toast';
import { PendingForm } from '@/features/comum/PendingForm';
import { useFormBase } from '@/features/comum/useFormBase';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { confirm } from '@/lib/dialogs';
import { ApiError } from '@/lib/errors';
import { useRefreshAreas } from '@/lib/refresh';
import { contactKey } from '../queries';
import { ReadOnlyForm } from '../ReadOnlyForm';
import type { Contact, ContactListItem } from '../types';
import { useContactActions } from '../useContactActions';
import { AddressFields } from './AddressFields';
import { ChannelFields } from './ChannelFields';
import { useDuplicates } from './Duplicates';
import { CompanyIdentity, FormText, PersonIdentity, type DocumentKind } from './IdentityFields';
import { OptionalSections } from './OptionalSections';
import { checkContact, companyWithCpf, invalidLabels, valuesOf } from './values';

/** "Adicionar contato". `?nome=`, `?telefone=` e `?cliente=1` já vêm preenchidos por quem abriu o formulário. */
export function NewContactScreen() {
  const { nome, telefone, cliente, de } =
    useLocalSearchParams<Partial<Record<'nome' | 'telefone' | 'cliente' | 'de', string>>>();
  const perms = usePerms();
  if (perms.readOnly) return <ReadOnlyForm cards title="Adicionar contato" />;
  return (
    <ContactFormScreen
      initial={{
        name: nome ?? '',
        isClient: cliente === '1',
        phones: telefone ? [{ number: telefone }] : [],
      }}
      fromChat={de === 'conversa'}
    />
  );
}

/**
 * "Editar contato"; `?de=conversa` quando quem abriu foi a conversa do WhatsApp. O envio troca a ficha inteira: o formulário
 * parte do que está gravado agora, não do que ficou na tela.
 */
export function EditContactScreen() {
  const { id, de } = useLocalSearchParams<{ id: string; de?: string }>();
  const perms = usePerms();
  const query = useFormBase<Contact>(`/contacts/${id}`, !perms.readOnly);
  const contact = query.data;
  const title = 'Editar contato';
  if (perms.readOnly) return <ReadOnlyForm cards title={title} />;
  if (!contact) return <PendingForm cards title={title} query={query} />;
  if (!contact.canEdit)
    return (
      <PendingForm
        cards
        title={title}
        query={query}
        denied="Você não tem permissão para editar este contato."
      />
    );
  return <ContactFormScreen initial={contact} saved={contact} fromChat={de === 'conversa'} />;
}

/** Num cadastro novo, ainda não há o que apagar. */
const NOBODY = {
  id: '',
  name: '',
  phones: [],
  emails: [],
  canEdit: false,
  canDelete: false,
} as unknown as ContactListItem;

const KINDS = [
  { value: 'PERSON' as const, label: 'Pessoa física' },
  { value: 'COMPANY' as const, label: 'Pessoa jurídica' },
];

function ContactFormScreen({
  initial,
  saved,
  fromChat,
}: {
  initial: Partial<Contact>;
  saved?: Contact;
  fromChat?: boolean;
}) {
  const toast = useToast();
  const client = useQueryClient();
  const refresh = useRefreshAreas();
  // As linhas repetíveis ganham uma chave ao serem criadas: os valores de abertura são montados uma vez só.
  const [opening] = useState(() => valuesOf(initial));
  const form = useForm(opening);
  const { values, set, errors } = form;
  const person = values.kind === 'PERSON';
  const [document, setDocument] = useState<DocumentKind>(
    opening.documents.cnpj && !opening.documents.cpf ? 'CNPJ' : 'CPF',
  );
  const duplicates = useDuplicates(values, saved?.id);
  const intent = useRef({ payload: '', key: '' });

  const validate = () => {
    const found = checkContact(values, saved).errors;
    // O documento guardado por trás do que está à vista também é conferido: com erro, é ele que aparece.
    if (person && found['documents.cpf']) setDocument('CPF');
    else if (person && found['documents.cnpj']) setDocument('CNPJ');
    return found;
  };

  const done = (message: string) => {
    // Também refaz os campos que procuram contatos, que mostram a ficha nova ou o nome novo.
    void refresh('contacts');
    toast.success(message);
  };

  const create = async (body: unknown) => {
    // O mesmo envio, repetido depois de uma resposta perdida, leva a mesma chave: o servidor devolve o contato já criado.
    const payload = JSON.stringify(body);
    if (intent.current.payload !== payload) intent.current = { payload, key: randomUUID() };
    const contact = await api.post<Contact>('/contacts', body, {
      headers: { 'Idempotency-Key': intent.current.key },
    });
    client.setQueryData<Contact>(contactKey(contact.id), contact);
    done('Contato salvo.');
    // Na nova conversa do WhatsApp, a pessoa volta à lista, onde ele já aparece.
    if (fromChat) return true;
    return () => router.replace(`/contatos/${contact.id}` as Href);
  };

  const update = async (contact: Contact, body: unknown) => {
    const path = `/contacts/${contact.id}`;
    // O servidor só grava sobre a versão que vai no pedido: a da abertura ou a que a pessoa aceitou trocar.
    let version = contact.updatedAt;
    let changed: Partial<Contact>;
    for (;;) {
      try {
        changed = await api.put<Partial<Contact>>(path, body, { headers: { 'If-Match': version } });
        break;
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'VERSION_CONFLICT') throw error;
        // Lida antes da pergunta: o que mudar enquanto ela espera a resposta faz perguntar de novo.
        version = (await api.get<Contact>(path)).updatedAt;
        const sure = await confirm({
          title: 'Este contato foi alterado',
          message:
            'Ele mudou depois que você abriu a edição. Salvar agora troca o que está gravado pelo que está nesta tela.',
          confirmLabel: 'Salvar mesmo assim',
          destructive: true,
        });
        if (!sure) return false;
      }
    }
    // A resposta vem sem as etiquetas e as permissões, que continuam as da ficha.
    client.setQueryData<Contact>(contactKey(contact.id), (current) => current && { ...current, ...changed });
    done('Contato atualizado.');
    return true;
  };

  const { remove } = useContactActions(saved ?? NOBODY);
  /** Apagado, a ficha de trás não existe mais; a conversa do WhatsApp continua, só sem o contato. */
  const erase = async () => {
    if (!(await remove?.())) return false;
    return fromChat || (() => router.dismissTo('/contatos' as Href));
  };

  const send = async () => {
    const { body } = checkContact(values, saved);
    return saved ? update(saved, body) : create(body);
  };

  return (
    <FormScreen
      cards
      danger={saved && remove && { title: 'Excluir contato', onPress: erase }}
      title={saved ? 'Editar contato' : 'Adicionar contato'}
      onSubmit={() => form.submit(validate, send)}
      submitting={form.submitting}
      dirty={form.dirty}
      invalid={invalidLabels(errors, values.kind)}
    >
      <Segmented
        accessibilityLabel="Tipo de pessoa"
        items={KINDS}
        value={values.kind}
        onChange={(kind) => {
          set({ kind });
          setDocument('CPF');
        }}
      />
      <FormSection title="Identificação">
        {person ? (
          <PersonIdentity
            form={form}
            duplicates={duplicates}
            document={document}
            onSwapDocument={setDocument}
          />
        ) : (
          <CompanyIdentity form={form} duplicates={duplicates} withCpf={companyWithCpf(saved)} />
        )}
      </FormSection>
      <FormSection title="Contato">
        {!person && (
          <FieldCard>
            <FormText form={form} name="contactPerson" label="Pessoa de contato" autoCapitalize="words" />
            <FormText form={form} name="contactRole" label="Cargo" />
          </FieldCard>
        )}
        <ChannelFields form={form} duplicates={duplicates} />
      </FormSection>
      <FormSection title="Endereços">
        <AddressFields form={form} />
      </FormSection>
      <OptionalSections form={form} />
    </FormScreen>
  );
}
