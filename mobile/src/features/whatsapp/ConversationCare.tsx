import { router, type Href } from 'expo-router';
import { useState } from 'react';
import type { MenuAction } from '@/components/Menu';
import { MenuRow, SwitchRow } from '@/components/Row';
import { LookupSheet, OptionSheet } from '@/components/Select';
import { Banner } from '@/components/States';
import { suggest } from '@/features/comum/lookups';
import { usePerms } from '@/lib/auth';
import { useConversationPeople, useUpdateConversation, useWhatsAppSummary } from './api';
import { ActionRow, InfoGroup, Note } from './InfoParts';
import type { Conversation, ConversationDetail } from './types';
import type { ConversationCare } from './useConversationActions';

/*
 * O que "Dados do contato" e "Dados do grupo" têm em comum: notificações, responsável, listas, processo e o que se faz com a
 * conversa.
 */

/** Só para a própria pessoa. */
export const MuteRow = ({
  conversation: { muted },
  last,
  onPress,
}: {
  conversation: Conversation;
  last?: boolean;
  onPress: () => void;
}) => (
  <MenuRow
    icon={muted ? 'bell-slash' : 'bell'}
    label="Notificações"
    value={muted ? 'Silenciadas' : 'Ativadas'}
    last={last}
    onPress={onPress}
  />
);

/** Quem atende, as listas e, onde ele responde sozinho, o Orvya IA. */
export function AssignRows({
  conversation,
  onLists,
}: {
  conversation: ConversationDetail;
  /** Abre as listas da conversa. */
  onLists: MenuAction;
}) {
  const { id, assignedTo, lists, secrecy, status, aiState, connectionId, isGroup } = conversation;
  const perms = usePerms();
  const summary = useWhatsAppSummary();
  const update = useUpdateConversation(id);
  const people = useConversationPeople(id, true);
  const [assigning, setAssigning] = useState(false);
  const canEdit = !perms.readOnly && perms.can('records.create');
  const aiMode = summary.data?.connections.find((one) => one.id === connectionId)?.aiMode;
  const answers = aiMode === 'AUTO' && !secrecy && !isGroup && status === 'OPEN';
  const options = people.data ?? (assignedTo ? [assignedTo] : []);
  return (
    <>
      <MenuRow
        icon="user-check"
        label="Responsável"
        value={assignedTo?.name ?? 'Ninguém'}
        disabled={!canEdit || update.isPending}
        onPress={() => setAssigning(true)}
      />
      <MenuRow
        icon="tag"
        label="Listas"
        value={lists.map(({ name }) => name).join(', ') || 'Nenhuma'}
        disabled={onLists.hidden}
        last={!answers}
        onPress={onLists.onPress}
      />
      {answers && (
        <SwitchRow
          icon="assistant"
          label="Orvya IA responde esta conversa"
          value={aiState !== 'HUMAN'}
          disabled={!canEdit || update.isPending}
          last
          onChange={(ai) => update.mutate({ ai })}
        />
      )}
      <OptionSheet
        open={assigning}
        onClose={() => setAssigning(false)}
        title="Responsável"
        options={options.map((one) => ({ value: one.id, label: one.name }))}
        value={assignedTo?.id ?? null}
        clearLabel="Sem responsável"
        onSelect={(assignedToId) => update.mutate({ assignedToId })}
      />
    </>
  );
}

/** O processo de que a conversa trata. */
export function MatterGroup({ conversation: { id, matter, secrecy } }: { conversation: ConversationDetail }) {
  const perms = usePerms();
  const update = useUpdateConversation(id);
  const [linking, setLinking] = useState(false);
  // Processo em segredo de justiça que a pessoa não vê: só quem o acompanha troca o vínculo.
  const canEdit = !perms.readOnly && perms.can('records.create') && !(secrecy && matter && !matter.id);
  return (
    <>
      <InfoGroup title="Processo da conversa">
        {matter?.id ? (
          <MenuRow
            icon="gavel"
            label={matter.title}
            last={!canEdit}
            onPress={() => router.push(`/processos/${matter.id}` as Href)}
          />
        ) : (
          <Note>{matter?.title ?? 'Nenhum processo vinculado.'}</Note>
        )}
        {canEdit && (
          <MenuRow
            icon={matter ? 'exchange' : 'link'}
            label={matter ? 'Trocar processo' : 'Vincular processo'}
            last={!matter}
            onPress={() => setLinking(true)}
          />
        )}
        {canEdit && matter && (
          <MenuRow
            icon="times"
            label="Desvincular processo"
            hideArrow
            last
            disabled={update.isPending}
            onPress={() => update.mutate({ matterId: null })}
          />
        )}
      </InfoGroup>
      {secrecy && (
        <Banner tone="info">Segredo de justiça: o Orvya IA e a transcrição ficam desligados aqui.</Banner>
      )}
      <LookupSheet
        open={linking}
        onClose={() => setLinking(false)}
        title="Vincular processo"
        selectedIds={matter?.id ? [matter.id] : []}
        onSelect={(one) => update.mutate({ matterId: one.id })}
        {...suggest('matter')}
      />
    </>
  );
}

/** Um cartão com as ações da conversa, só em texto, terminando em "Limpar conversa", e outro com as que não têm volta. */
export function CareGroups({
  conversation: { name },
  care,
  extra,
}: {
  conversation: Conversation;
  care: ConversationCare;
  /** Sair do grupo. */
  extra?: { label: string; onPress: () => void };
}) {
  const rows = [care.favorite, care.pin, care.read, care.archive, care.clear] as MenuAction[];
  const danger: MenuAction[] = [
    ...(extra ? [extra] : []),
    { ...care.block, label: `${care.block.label} ${name}` },
    care.erase,
  ];
  return [rows, danger].map((actions, group) => {
    const visible = actions.filter(({ hidden }) => !hidden);
    return (
      visible.length > 0 && (
        <InfoGroup key={group}>
          {visible.map(({ label, destructive, onPress }, index) => (
            <ActionRow
              key={label}
              label={label}
              danger={destructive || group === 1}
              last={index === visible.length - 1}
              onPress={onPress}
            />
          ))}
        </InfoGroup>
      )
    );
  });
}
