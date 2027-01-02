import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Avatar } from '@/components/Avatar';
import { OptionSheet } from '@/components/Select';
import { api } from '@/lib/api';
import { ask, confirm } from '@/lib/dialogs';
import { plural } from '@/lib/format';
import type { RowAction } from '../ActionRow';
import { useAction } from '../useAction';
import { membersQuery, seatError, transferReport, type OfficeMember, type TransferResult } from './members';

/** Reativar e reenviar um convite cancelado ocupam uma vaga, e podem ser recusados por falta dela. */
const takingSeat = <T,>(request: Promise<T>) =>
  request.catch((error: unknown) => {
    throw seatError(error);
  });

/**
 * O que dá para fazer com um usuário, conforme a situação dele, com as perguntas e os textos do web. `onRemoved` roda
 * depois da exclusão. As ações da própria pessoa ficam só em "Editar": o acesso dela quem encerra é outro administrador.
 * `sheet` vai no fim da tela.
 */
export function useMemberActions() {
  const { busy, run } = useAction();
  const { data: people = [] } = useQuery(membersQuery);
  /** Quem será desativado assim que a pessoa escolher, na folha, quem recebe as atividades dele. */
  const [leaving, setLeaving] = useState<OfficeMember | null>(null);
  const [choosing, setChoosing] = useState(false);

  const resend = (member: OfficeMember) =>
    run(
      { loading: 'Reenviando convite…', done: 'Convite reenviado.' },
      () => takingSeat(api.post(`/office/members/${member.id}/resend-invite`)),
      ['office'],
    );

  const reactivate = (member: OfficeMember) =>
    run(
      { loading: 'Reativando acesso…', done: 'Acesso reativado.' },
      () => takingSeat(api.patch(`/office/members/${member.id}`, { status: 'ACTIVE' })),
      ['office', 'lookups'],
    );

  /** Com `to`, as atividades em aberto passam a essa pessoa. */
  const leave = (member: OfficeMember, to?: OfficeMember) =>
    run(
      {
        loading: 'Desativando acesso…',
        done: 'Acesso desativado. As sessões do usuário foram encerradas.',
        detail: (result: TransferResult) => to && transferReport(result, member.name, to.name),
      },
      () =>
        api.patch<TransferResult>(`/office/members/${member.id}`, {
          status: 'INACTIVE',
          ...(to && { transferTo: to.userId }),
        }),
      to ? ['office', 'lookups', 'activities'] : ['office', 'lookups'],
    );

  const deactivate = async (member: OfficeMember) => {
    const title = 'Desativar usuário';
    const message = `${member.name} perderá o acesso ao escritório imediatamente e suas sessões serão encerradas. Os registros dele serão mantidos.`;
    const open = member.openActivities ?? 0;
    if (!open) {
      if (await confirm({ title, message, confirmLabel: 'Desativar', destructive: true }))
        await leave(member);
      return;
    }
    const answer = await ask({
      title,
      message: `${message}\n\n${plural(open, 'atividade em aberto depende', 'atividades em aberto dependem')} de ${member.name}. Sem passar a outra pessoa, nada muda de responsável. Quem for escolhido entra nas equipes que ficariam sem ninguém ativo.`,
      answers: [
        { value: 'pass', label: 'Passar e desativar' },
        { value: 'keep', label: 'Desativar sem passar', destructive: true },
      ],
    });
    if (answer === 'keep') await leave(member);
    if (answer === 'pass') {
      setLeaving(member);
      setChoosing(true);
    }
  };

  /** No servidor, cancelar o convite é desativar quem ainda não aceitou. */
  const cancelInvite = async (member: OfficeMember) => {
    const confirmed = await confirm({
      title: 'Cancelar convite',
      message: `O convite enviado para ${member.email} deixará de valer. Para liberar o acesso depois, reenvie o convite.`,
      confirmLabel: 'Cancelar convite',
      cancelLabel: 'Voltar',
      destructive: true,
    });
    if (!confirmed) return false;
    return run(
      { loading: 'Cancelando convite…', done: 'Convite cancelado.' },
      () => api.patch(`/office/members/${member.id}`, { status: 'INACTIVE' }),
      ['office', 'lookups'],
    );
  };

  const remove = async (member: OfficeMember) => {
    const confirmed = await confirm({
      title: 'Excluir usuário do escritório',
      message: `Excluir o vínculo de ${member.name} agora? O acesso será encerrado imediatamente. Os registros serão mantidos e as responsabilidades serão transferidas para um administrador. O acesso a outros escritórios será preservado.`,
      confirmLabel: 'Excluir usuário',
      destructive: true,
    });
    if (!confirmed) return false;
    return run(
      { loading: 'Excluindo usuário…', done: 'Usuário excluído do escritório.' },
      () => api.del(`/office/members/${member.id}`),
      ['office', 'lookups', 'activities', 'matters'],
    );
  };

  const actionsOf = (member: OfficeMember, onRemoved?: () => void): RowAction[] => {
    const invited = member.status === 'INVITED';
    const actions: (RowAction | false)[] = [
      (invited || member.inviteCancelled) && {
        label: 'Reenviar convite',
        short: 'Reenviar',
        icon: 'paper-plane',
        onPress: () => void resend(member),
      },
      member.status === 'INACTIVE' &&
        !member.inviteCancelled && {
          label: 'Reativar',
          icon: 'user-check',
          onPress: () => void reactivate(member),
        },
      invited &&
        !member.isMe && {
          label: 'Cancelar convite',
          short: 'Cancelar',
          icon: 'user-slash',
          danger: true,
          onPress: () => void cancelInvite(member),
        },
      member.status === 'ACTIVE' &&
        !member.isMe && {
          label: 'Desativar',
          icon: 'user-slash',
          danger: true,
          onPress: () => void deactivate(member),
        },
      !member.isMe && {
        label: 'Excluir usuário',
        icon: 'trash-alt',
        danger: true,
        menuOnly: true,
        onPress: () => void remove(member).then((removed) => removed && onRemoved?.()),
      },
    ];
    return actions.filter((action) => action !== false);
  };

  const sheet = (
    <OptionSheet
      open={choosing}
      onClose={() => setChoosing(false)}
      title="Quem recebe as atividades?"
      value={null}
      options={people
        .filter((person) => person.status === 'ACTIVE' && person.id !== leaving?.id)
        .map((person) => ({
          value: person.id,
          label: person.isMe ? `${person.name} (você)` : person.name,
          leading: <Avatar name={person.name} me={person.isMe} size={32} />,
        }))}
      onSelect={(id) => {
        const to = people.find((person) => person.id === id);
        if (leaving && to) void leave(leaving, to);
      }}
    />
  );

  return { busy, actionsOf, sheet };
}
