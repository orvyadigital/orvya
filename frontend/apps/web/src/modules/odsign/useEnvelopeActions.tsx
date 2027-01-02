import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Icon, useConfirm, useToast, type IconName, type MenuItem } from '@orvya/ui';
import { ApiError, api, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useWhatsAppSend } from '@/modules/whatsapp/useWhatsAppSend';
import type { RecordBulkAction } from '@/components/BulkTable';
import { viewApiFile } from '@/components/document-viewer';
import { openExternal, whatsAppLink } from '@/modules/charges/efi/api';
import {
  downloadEnvelopeFile,
  envelopePath,
  ODSIGN_KEY,
  unanswered,
  unconfirmedVoid,
  type EnvelopeDetail,
  type EnvelopeItem,
} from './api';
import { BulkLinkModal, BulkVoidModal, type BulkLinkValue, type BulkPrompt } from './BulkDialogs';
import { signs } from './labels';
import { inProgress, LinkModal, voidable, VoidModal } from './parts';
import { useDrives } from '../drive/DriveProvider';

let promptSeq = 0;
/** Abre o modal da ação em lote e espera a resposta (`null` quando a pessoa cancela). */
const ask = <V,>(set: (prompt: BulkPrompt<V> | null) => void, count: number) =>
  new Promise<V | null>((resolve) =>
    set({
      id: ++promptSeq,
      count,
      finish: (value) => {
        set(null);
        resolve(value);
      },
    }),
  );
const needsPrompt = () => Promise.reject(new Error('Ação em lote sem os dados pedidos no modal.'));

/** Fora dos excluídos: só nele valem enviar, anular, vincular e as demais ações que mudam o envelope. */
const active = (e: EnvelopeItem) => !e.deletedAt;

/**
 * Envelopes com um envio ou reenvio em andamento nesta aba: da linha, da prévia, dos detalhes, em lote ou pelo botão
 * direito, o mesmo não sai duas vezes. Entre abas e pessoas, quem recusa o segundo é o servidor, com o mesmo aviso.
 */
const sending = new Set<string>();
const exclusive = async <T,>(e: EnvelopeItem, task: () => Promise<T>) => {
  if (sending.has(e.id))
    throw new ApiError(
      409,
      'ODSIGN_ENVELOPE_BUSY',
      'Este envelope já está sendo enviado. Aguarde alguns segundos e confira a situação dele.',
    );
  sending.add(e.id);
  try {
    return await task();
  } finally {
    sending.delete(e.id);
  }
};

/** Sem a resposta do Orvya ou do ODSign, o convite pode ter saído: nada é repetido sozinho, e a pessoa confere antes. */
const uncertain = (error: unknown) =>
  unanswered(error) || (error instanceof ApiError && error.code === 'ODSIGN_UNAVAILABLE');
const unconfirmed = (what: string) =>
  new ApiError(
    0,
    'UNCONFIRMED',
    `Não foi possível confirmar ${what}. O convite pode ter saído: confira o histórico do envelope antes de repetir.`,
  );

/** O envelope conferido agora no ODSign; sem resposta, `undefined`: a cópia do Orvya pode estar atrasada. */
const reread = (id: string) =>
  api.get<EnvelopeDetail>(`/odsign/envelopes/${id}`).then(
    (e) => (e.stale ? undefined : e),
    () => undefined,
  );

/** Envia o rascunho. Sem resposta, o envelope é relido: fora do rascunho, o envio deu certo. */
const sendDraft = (e: EnvelopeItem) =>
  exclusive(e, async () => {
    try {
      return await api.post<EnvelopeDetail>(`/odsign/envelopes/${e.id}/send`);
    } catch (error) {
      if (!uncertain(error)) throw error;
      const now = await reread(e.id);
      if (now && now.status !== 'created') return now;
      throw unconfirmed('o envio');
    }
  });

const resendInvite = (e: EnvelopeItem) =>
  exclusive(e, async () => {
    try {
      return await api.post<EnvelopeDetail>(`/odsign/envelopes/${e.id}/resend`);
    } catch (error) {
      if (!uncertain(error)) throw error;
      throw unconfirmed('o reenvio');
    }
  });

/**
 * Confirmação da exclusão conforme a situação: o que sai do Orvya e o que continua na conta ODSign, que não exclui
 * envelopes pela integração.
 */
function deleteCopy(e: EnvelopeItem): { title: string; message: string; warning: string } {
  const message = `“${e.subject}” sai da lista, do contato e do processo vinculados e vai para os Excluídos, de onde pode voltar.`;
  if (e.status === 'created') {
    return {
      title: 'Excluir o rascunho?',
      message,
      warning: 'Na conta ODSign, o rascunho continua em Rascunhos.',
    };
  }
  if (e.status === 'completed') {
    const kept = e.signedDocumentId ? ', e o documento já guardado nos documentos do Orvya continua lá' : '';
    return {
      title: 'Excluir o envelope concluído?',
      message,
      warning: `Na conta ODSign, o envelope e o documento assinado continuam guardados${kept}.`,
    };
  }
  return {
    title: 'Excluir o envelope?',
    message,
    warning: 'Na conta ODSign, o envelope continua como está.',
  };
}

export interface PrimaryAction {
  /** A mesma ação no menu Mais ações, que não a repete quando o botão aparece ao lado (lista e detalhes). */
  key: 'restore' | 'send' | 'resend' | 'download' | 'copy';
  label: string;
  icon: IconName;
  run: () => void;
}

/** Ação da prévia: `label` é o nome acessível, com a ação inteira; `text`, o que cabe embaixo do botão. */
export interface QuickEnvelopeAction {
  label: string;
  text: string;
  icon: IconName;
  run: () => void;
}

/**
 * Ações de um envelope na lista, nos detalhes e na aba Assinaturas do contato: botão principal conforme a situação
 * (Enviar no rascunho, Reenviar em curso, Baixar concluído, Copiar nos demais, Restaurar nos excluídos) e o menu Mais
 * ações. Tudo funciona pelo Orvya: nem todos que usam a integração entram no app do ODSign, então nada aqui abre o
 * envelope lá (assinar, corrigir e editar rascunho ficam com quem tem a conta ODSign).
 *
 * Excluir segue o Eliminar do app do ODSign: rascunho, concluído, recusado, anulado e expirado saem direto; em curso ou a
 * corrigir, "Anular e excluir" anula antes, com o motivo. A exclusão é só no Orvya (a API do ODSign não exclui): o
 * envelope vai para os Excluídos, de onde volta pelo Desfazer do aviso ou por Restaurar.
 */
export function useEnvelopeActions({
  connected,
  onChanged,
  onDeleted,
}: {
  connected: boolean;
  onChanged?: (e: EnvelopeDetail) => void;
  onDeleted?: () => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const perms = usePerms();
  const whatsapp = useWhatsAppSend();
  const drives = useDrives();
  const [voiding, setVoiding] = useState<EnvelopeItem | null>(null);
  // Fica com o último modo ao fechar, para o título do modal não trocar durante a animação de saída.
  const [voidAndDelete, setVoidAndDelete] = useState(false);
  const [linking, setLinking] = useState<EnvelopeDetail | null>(null);
  const [bulkVoid, setBulkVoid] = useState<BulkPrompt<string> | null>(null);
  const [bulkLink, setBulkLink] = useState<BulkPrompt<BulkLinkValue> | null>(null);
  const writable = connected && !perms.readOnly;
  /** Fora de curso, a exclusão é só no Orvya (sem a conta conectada); em curso, ela anula antes no ODSign. */
  const canDelete = (e: EnvelopeItem) => active(e) && !perms.readOnly && (connected || !voidable(e.status));

  const refresh = (data?: EnvelopeDetail) => {
    qc.invalidateQueries({ queryKey: ODSIGN_KEY });
    if (data) onChanged?.(data);
  };

  const openVoid = (e: EnvelopeItem, remove: boolean) => {
    setVoidAndDelete(remove);
    setVoiding(e);
  };

  const deleted = () => {
    qc.invalidateQueries({ queryKey: ODSIGN_KEY });
    onDeleted?.();
  };

  const openHistory = (e: EnvelopeItem) => navigate(`${envelopePath(e.id)}?aba=historico`);
  /** No resultado incerto, o aviso leva à trilha do envelope, que mostra se o convite saiu. */
  const historyAction = (e: EnvelopeItem, error: unknown) =>
    error instanceof ApiError && error.code === 'UNCONFIRMED'
      ? { label: 'Ver histórico', onClick: () => openHistory(e) }
      : undefined;

  const resend = async (e: EnvelopeItem) => {
    // Clique repetido: o aviso do primeiro já está na tela.
    if (sending.has(e.id)) return;
    const id = toast.loading('Reenviando o convite…');
    try {
      const data = await resendInvite(e);
      toast.success(data.notice ?? 'Envelope reenviado aos destinatários.', {
        id,
        description: 'Quem está na vez recebe o convite de novo; o link anterior continua valendo.',
      });
      refresh(data);
    } catch (error) {
      toast.error(errorMessage(error), { id, action: historyAction(e, error) });
      refresh();
    }
  };

  /**
   * Só avisa: o link de quem assina é pessoal e vai no convite, que o Reenviar manda de novo. Vai para quem falta
   * assinar, que nem sempre é o contato do envelope; com mais de uma pessoa na vez, quem lembra escolhe.
   */
  const remind = async (item: EnvelopeItem) => {
    const text = `Olá! O documento “${item.subject}” aguarda a sua assinatura. O convite com o link já foi enviado. Se não encontrar, avise aqui que enviamos de novo.`;
    // Sem número conectado, a conversa é escolhida no próprio WhatsApp.
    if (!whatsapp.available) return openExternal(whatsAppLink(null, text));
    try {
      const e =
        'recipients' in item
          ? (item as EnvelopeDetail)
          : await api.get<EnvelopeDetail>(`/odsign/envelopes/${item.id}`);
      if (!inProgress(e.status)) {
        toast.info('O envelope não aguarda mais assinatura.');
        return refresh(e);
      }
      const pending = e.recipients.filter((r) => r.current && signs(r.type));
      const only = pending.length === 1 ? pending[0] : undefined;
      const names = new Intl.ListFormat('pt-BR').format(pending.map((r) => r.name));
      whatsapp.send({
        title: 'Lembrar da assinatura',
        subject: 'O lembrete',
        text,
        contactId: only?.contact?.id,
        contactName: only?.contact?.name ?? only?.name,
        note: names && `${only ? 'Falta' : 'Faltam'} assinar: ${names}. Escolha a conversa.`,
      });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const copy = (e: EnvelopeItem) => navigate(`/app/odsign/new?copiar=${encodeURIComponent(e.id)}`);

  const send = async (e: EnvelopeItem) => {
    if (sending.has(e.id)) return;
    const id = toast.loading('Enviando para assinatura…');
    try {
      const data = await sendDraft(e);
      toast.success('Envelope enviado para assinatura.', { id });
      refresh(data);
    } catch (error) {
      // O rascunho não é editado pelo Orvya: para corrigir, a cópia abre o Configurar envelope com os mesmos dados. Só
      // com o rascunho confirmado agora: a cópia do que já saiu mandaria o documento duas vezes.
      const refused = error instanceof ApiError && error.status === 422;
      const now = refused ? await reread(e.id) : undefined;
      const fixable = now?.status === 'created';
      toast.error(errorMessage(error), {
        id,
        description: fixable
          ? 'Para corrigir o rascunho, copie o envelope, ajuste o que faltar e envie de novo.'
          : undefined,
        action:
          fixable && !perms.readOnly
            ? { label: 'Copiar', onClick: () => copy(e) }
            : historyAction(e, error),
      });
      refresh(now);
    }
  };

  /** Abre o arquivo do envelope no visualizador do app; o download fica lá dentro (botão Baixar). */
  const view = (e: EnvelopeItem, kind: 'signed' | 'original' | 'certificate' = 'signed') =>
    viewApiFile(`/odsign/envelopes/${e.id}/documents/${kind}`, {
      name: `${e.subject.replace(/\.pdf$/i, '')}${kind === 'signed' ? '' : kind === 'original' ? ' (original)' : ' (relatório)'}.pdf`,
    });

  const openLink = async (e: EnvelopeItem) => {
    if ((e as Partial<EnvelopeDetail>).actions) return setLinking(e as EnvelopeDetail);
    try {
      setLinking(await api.get<EnvelopeDetail>(`/odsign/envelopes/${e.id}`));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const restore = async (e: EnvelopeItem) => {
    const id = toast.loading('Restaurando o envelope…');
    try {
      const data = await api.post<EnvelopeDetail>(`/odsign/envelopes/${e.id}/restore`);
      toast.success('Envelope restaurado.', { id });
      refresh(data);
    } catch (error) {
      toast.error(errorMessage(error), { id });
    }
  };

  /** Em curso, abre "Anular e excluir" (com o motivo); nas demais situações, confirma e exclui, com Desfazer no aviso. */
  const remove = async (e: EnvelopeItem) => {
    if (voidable(e.status)) return openVoid(e, true);
    if (!(await confirm({ ...deleteCopy(e), confirmLabel: 'Excluir', danger: true }))) return;
    const id = toast.loading('Excluindo o envelope…');
    try {
      await api.del(`/odsign/envelopes/${e.id}`);
      toast.success('Envelope excluído do Orvya.', {
        id,
        description: 'Para vê-lo de novo, filtre pela situação Excluídos.',
        action: { label: 'Desfazer', onClick: () => void restore(e) },
      });
      deleted();
    } catch (error) {
      toast.error(errorMessage(error), { id });
    }
  };

  const primary = (e: EnvelopeItem): PrimaryAction | null => {
    if (!active(e))
      return perms.readOnly
        ? null
        : { key: 'restore', label: 'Restaurar', icon: 'undo-alt', run: () => void restore(e) };
    if (e.status === 'created')
      return writable ? { key: 'send', label: 'Enviar', icon: 'paper-plane', run: () => void send(e) } : null;
    if (inProgress(e.status))
      return writable
        ? { key: 'resend', label: 'Reenviar', icon: 'repeat', run: () => void resend(e) }
        : null;
    if (e.status === 'completed')
      return connected ? { key: 'download', label: 'Visualizar', icon: 'eye', run: () => view(e) } : null;
    return perms.readOnly ? null : { key: 'copy', label: 'Copiar', icon: 'copy', run: () => copy(e) };
  };

  /** Fila da prévia: a ação principal da situação e o que mais se faz com o envelope; o resto fica no menu da linha. */
  const quick = (e: EnvelopeItem): QuickEnvelopeAction[] => {
    const main = primary(e);
    const editable = active(e) && !perms.readOnly;
    return [
      ...(main ? [{ label: main.label, text: main.label, icon: main.icon, run: main.run }] : []),
      ...(editable && inProgress(e.status)
        ? [
            {
              label: 'Lembrar pelo WhatsApp',
              text: 'WhatsApp',
              icon: 'whatsapp' as const,
              run: () => void remind(e),
            },
          ]
        : []),
      ...(editable && main?.key !== 'copy'
        ? [{ label: 'Copiar', text: 'Copiar', icon: 'copy' as const, run: () => copy(e) }]
        : []),
      ...(editable
        ? [
            {
              label: 'Vincular contato ou processo',
              text: 'Vincular',
              icon: 'link' as const,
              run: () => void openLink(e),
            },
          ]
        : []),
      {
        label: 'Histórico',
        text: 'Histórico',
        icon: 'history',
        run: () => openHistory(e),
      },
    ];
  };

  /**
   * Menu Mais ações. `details`: já nos detalhes (sem Abrir detalhes). `withPrimary`: o botão principal aparece ao lado,
   * então o menu não repete a mesma ação (na aba Assinaturas do contato, só há o menu, com todas).
   */
  const menu = (e: EnvelopeItem, opts: { details?: boolean; withPrimary?: boolean } = {}): MenuItem[] => {
    const shown = opts.withPrimary ? primary(e)?.key : undefined;
    const details: MenuItem = {
      label: 'Abrir detalhes',
      icon: <Icon name="external-link" />,
      onClick: () => navigate(envelopePath(e.id)),
      hidden: opts.details,
    };
    const downloadItem: MenuItem = {
      label: 'Visualizar documento',
      icon: <Icon name="eye" />,
      onClick: () => view(e),
      hidden: !connected || e.status !== 'completed' || shown === 'download',
    };
    const driveItems: MenuItem[] = drives.map(({ service: { name, Icon: DriveIcon }, locked, save }) => ({
      label: `Salvar no ${name}`,
      icon: <DriveIcon />,
      locked,
      onClick: () => void save({ envelopeId: e.id, kind: 'signed' }),
      hidden: !connected || e.status !== 'completed',
    }));
    const history: MenuItem = {
      label: 'Histórico',
      icon: <Icon name="history" />,
      onClick: () => openHistory(e),
    };
    // Nos excluídos, como no envelope eliminado do app do ODSign: restaurar, mais os downloads e o histórico.
    if (!active(e))
      return [
        details,
        {
          label: 'Restaurar',
          icon: <Icon name="undo-alt" />,
          onClick: () => void restore(e),
          hidden: perms.readOnly || shown === 'restore',
        },
        downloadItem,
        ...driveItems,
        history,
      ];
    const canVoid = writable && voidable(e.status);
    return [
      details,
      {
        label: 'Enviar',
        icon: <Icon name="paper-plane" />,
        onClick: () => void send(e),
        hidden: !writable || e.status !== 'created' || shown === 'send',
      },
      {
        label: 'Reenviar',
        icon: <Icon name="repeat" />,
        onClick: () => void resend(e),
        hidden: !writable || !inProgress(e.status) || shown === 'resend',
      },
      {
        label: 'Lembrar pelo WhatsApp',
        icon: <Icon name="whatsapp" />,
        onClick: () => void remind(e),
        hidden: perms.readOnly || !inProgress(e.status),
      },
      downloadItem,
      ...driveItems,
      {
        label: 'Copiar',
        icon: <Icon name="copy" />,
        onClick: () => copy(e),
        hidden: perms.readOnly || shown === 'copy',
      },
      {
        label: 'Vincular contato ou processo',
        icon: <Icon name="link" />,
        onClick: () => void openLink(e),
        hidden: perms.readOnly,
      },
      history,
      { separator: true, hidden: !canVoid && !canDelete(e) },
      {
        label: 'Anular',
        icon: <Icon name="ban" />,
        danger: true,
        onClick: () => openVoid(e, false),
        hidden: !canVoid,
      },
      {
        label: voidable(e.status) ? 'Anular e excluir' : 'Excluir',
        icon: <Icon name="trash-alt" />,
        danger: true,
        onClick: () => void remove(e),
        hidden: !canDelete(e),
      },
    ];
  };

  /**
   * Ações em lote das listas de envelopes: as mesmas do menu de cada linha, com as mesmas condições (o envelope que não
   * se aplica fica selecionado e é ignorado). Enviar e reenviar perguntam antes, porque o convite sai na hora. Anular e
   * vincular pedem o motivo ou o vínculo uma vez, para todos. Excluir em lote, como no app do ODSign, deixa de fora os
   * envelopes em curso: anule antes.
   */
  const bulk: RecordBulkAction<EnvelopeItem>[] = [
    {
      label: 'Enviar rascunhos',
      one: 'Enviar rascunho',
      when: (e) => writable && active(e) && e.status === 'created',
      run: sendDraft,
      confirmation: 'O convite sai na hora para quem está na vez de assinar.',
    },
    {
      label: 'Reenviar convites',
      when: (e) => writable && active(e) && inProgress(e.status),
      run: resendInvite,
      confirmation: 'Quem está na vez de assinar recebe o convite de novo, na hora.',
    },
    {
      label: 'Baixar documentos assinados',
      when: (e) => connected && e.status === 'completed',
      concurrency: 1,
      run: (e) => downloadEnvelopeFile(e.id, 'signed'),
    },
    {
      label: 'Vincular contato ou processo',
      when: (e) => !perms.readOnly && active(e),
      run: needsPrompt,
      prepare: async (rows) => {
        const links = await ask(setBulkLink, rows.length);
        return links ? (e) => api.patch(`/odsign/envelopes/${e.id}`, links) : null;
      },
    },
    {
      label: 'Anular envelopes',
      one: 'Anular envelope',
      danger: true,
      confirmInPrepare: true,
      when: (e) => writable && active(e) && voidable(e.status),
      run: needsPrompt,
      prepare: async (rows) => {
        const reason = await ask(setBulkVoid, rows.length);
        return reason
          ? (e) => api.post(`/odsign/envelopes/${e.id}/void`, { reason }).catch(unconfirmedVoid)
          : null;
      },
    },
    {
      label: 'Excluir envelopes',
      one: 'Excluir envelope',
      danger: true,
      when: (e) => canDelete(e) && !voidable(e.status),
      run: (e) => api.del(`/odsign/envelopes/${e.id}`),
      confirmation:
        'Os envelopes vão para os Excluídos, de onde podem voltar; na conta ODSign, continuam como estão. Os em curso ficam de fora: anule antes.',
    },
    {
      label: 'Restaurar envelopes',
      when: (e) => !perms.readOnly && !active(e),
      run: (e) => api.post(`/odsign/envelopes/${e.id}/restore`),
    },
  ];

  const dialogs: ReactNode = (
    <>
      <VoidModal
        envelope={voiding}
        remove={voidAndDelete}
        onClose={() => setVoiding(null)}
        onVoided={refresh}
        onDeleted={deleted}
      />
      <LinkModal envelope={linking} onClose={() => setLinking(null)} onSaved={refresh} />
      <BulkVoidModal prompt={bulkVoid} />
      <BulkLinkModal prompt={bulkLink} />
      {whatsapp.dialog}
    </>
  );

  return { primary, quick, view, menu, bulk, dialogs, remove, canDelete };
}
