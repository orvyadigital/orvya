import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banner,
  Checkbox,
  Field,
  FormStack,
  Modal,
  ModalActions,
  MultiAutocomplete,
  RadioGroup,
  Select,
  TextInput,
  useToast,
  type AcOption,
} from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useMembers, useTeams } from '@/lib/lookups';
import { ASSISTANTS_KEY, knowledgeApi } from '@/modules/captain/knowledge/api';
import { isImporting, keys, type AiMode, type Connection } from './api';
import { fold } from './format';
import { useIaName } from '@/modules/captain/brand';

/** Quem atende o número e o papel do Orvya IA nele. Abre sozinho logo depois de conectar. */
export function ConnectionModal({
  connection: c,
  fresh,
  onClose,
}: {
  connection: Connection;
  fresh: boolean;
  onClose: () => void;
}) {
  const ia = useIaName();
  const qc = useQueryClient();
  const toast = useToast();
  const perms = usePerms();
  const { members, name: memberName, isSuccess: membersReady } = useMembers();
  const { teams, isSuccess: teamsReady } = useTeams();
  const assistants = useQuery({
    queryKey: ASSISTANTS_KEY,
    queryFn: ({ signal }) => knowledgeApi.assistants(signal),
    enabled: perms.can('admin.access'),
    retry: false,
  });
  const [name, setName] = useState(c.name);
  const [accessMode, setAccessMode] = useState(c.accessMode);
  const [users, setUsers] = useState<AcOption[]>(() => c.userIds.map((id) => ({ id, label: '…' })));
  const [groups, setGroups] = useState<AcOption[]>(() => c.teamIds.map((id) => ({ id, label: '…' })));
  const [aiMode, setAiMode] = useState<AiMode>(c.aiMode);
  const qr = c.mode === 'QR';
  const [chatGroups, setChatGroups] = useState(c.groupsEnabled ?? false);
  const [assistant, setAssistant] = useState(c.aiAssistantId ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Os nomes chegam depois dos ids.
  useEffect(() => {
    if (membersReady) setUsers((list) => list.map((u) => ({ ...u, label: memberName(u.id) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membersReady]);
  useEffect(() => {
    if (teamsReady)
      setGroups((list) =>
        list.map((g) => ({ ...g, label: teams.find((t) => t.id === g.id)?.name ?? 'Equipe' })),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamsReady]);

  const find = (options: AcOption[]) => async (q: string) =>
    options.filter((o) => fold(o.label).includes(fold(q)));
  const save = useMutation({
    mutationFn: () =>
      api.patch<Connection>(`/whatsapp/connections/${c.id}`, {
        name: name.trim(),
        accessMode,
        userIds: accessMode === 'SELECTED' ? users.map((u) => u.id) : [],
        teamIds: accessMode === 'SELECTED' ? groups.map((g) => g.id) : [],
        aiMode,
        aiAssistantId: assistant || null,
        ...(qr ? { groupsEnabled: chatGroups } : {}),
      }),
    onSuccess: () => {
      for (const queryKey of [keys.connections, keys.summary, keys.lists])
        void qc.invalidateQueries({ queryKey });
      toast.success('Configurações salvas.');
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) setErrors(e.fieldErrors);
      toast.error(errorMessage(e));
    },
  });
  const submit = () => {
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Obrigatório';
    if (aiMode === 'AUTO' && !assistant) next.aiAssistantId = 'Escolha o assistente';
    setErrors(next);
    if (!Object.keys(next).length) save.mutate();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={fresh ? 'WhatsApp conectado' : c.name}
      description={
        fresh
          ? `Falta só dizer quem atende este número e como o ${ia} ajuda. Dá para mudar depois.`
          : undefined
      }
      footer={
        <ModalActions
          onCancel={onClose}
          cancelLabel={fresh ? 'Agora não' : undefined}
          cancelDisabled={save.isPending}
          confirmLabel="Salvar"
          loading={save.isPending}
          onConfirm={submit}
        />
      }
    >
      <FormStack>
        {fresh && isImporting(c) && (
          <Banner tone="progress" title="Importando as conversas do celular">
            Pode levar algumas horas. Mantenha o {qr ? 'WhatsApp' : 'WhatsApp Business'} aberto no celular por
            alguns minutos.
          </Banner>
        )}
        <Field label="Nome no Orvya" required htmlFor="wc-name" error={errors.name}>
          <TextInput
            id="wc-name"
            value={name}
            maxLength={60}
            invalid={!!errors.name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Quem atende" error={errors.userIds}>
          <RadioGroup<'ALL' | 'SELECTED'>
            vertical
            value={accessMode}
            onChange={setAccessMode}
            options={[
              { value: 'ALL', label: 'Todo o escritório' },
              { value: 'SELECTED', label: 'Só as pessoas e equipes escolhidas' },
            ]}
          />
        </Field>
        {accessMode === 'SELECTED' && (
          <>
            <Field label="Pessoas">
              <MultiAutocomplete
                aria-label="Pessoas que atendem"
                values={users}
                onChange={setUsers}
                load={find(
                  members
                    .filter((m) => m.status === 'ACTIVE')
                    .map((m) => ({ id: m.userId, label: m.name, sublabel: m.email })),
                )}
                placeholder="Digite para procurar"
              />
            </Field>
            {(teams.length > 0 || groups.length > 0) && (
              <Field label="Equipes">
                <MultiAutocomplete
                  aria-label="Equipes que atendem"
                  values={groups}
                  onChange={setGroups}
                  load={find(teams.map((t) => ({ id: t.id, label: t.name })))}
                  placeholder="Digite para procurar"
                />
              </Field>
            )}
            <p className="m-0 text-sm text-muted-foreground">
              Administradores sempre veem as conversas de todos os números.
            </p>
          </>
        )}
        <Field label={`${ia} neste número`}>
          <RadioGroup<AiMode>
            variant="cards"
            value={aiMode}
            onChange={setAiMode}
            options={[
              { value: 'OFF', label: 'Desligado', description: 'Só a equipe escreve.' },
              {
                value: 'SUGGEST',
                label: 'Sugerir',
                description: 'Escreve um rascunho quando a pessoa pede. Quem envia é ela.',
              },
              // Por QR Code, resposta automática leva a banimento.
              ...(qr
                ? []
                : [
                    {
                      value: 'AUTO' as const,
                      label: 'Responder sozinho',
                      description:
                        'Responde com a base de conhecimento e passa para a equipe quando não souber ou o cliente pedir.',
                    },
                  ]),
            ]}
          />
        </Field>
        {qr && (
          <Checkbox
            checked={chatGroups}
            onCheckedChange={(v) => setChatGroups(v === true)}
            label="Mostrar os grupos do WhatsApp a quem atende este número"
          />
        )}
        {aiMode !== 'OFF' && (
          <Field
            label="Assistente"
            required={aiMode === 'AUTO'}
            htmlFor="wc-assistant"
            error={errors.aiAssistantId}
          >
            <Select
              id="wc-assistant"
              value={assistant}
              invalid={!!errors.aiAssistantId}
              placeholder={aiMode === 'AUTO' ? 'Escolha' : 'Nenhum: só o texto da conversa'}
              onChange={(e) => setAssistant(e.target.value)}
              options={(assistants.data?.items ?? [])
                .filter((a) => a.enabled || a.id === assistant)
                .map((a) => ({ value: a.id, label: a.name }))}
            />
          </Field>
        )}
        {aiMode === 'AUTO' && (
          <Banner tone="warning" title="O cliente recebe o que está na base deste assistente">
            Use um assistente só com o que pode ser dito a qualquer pessoa: endereço, horário, documentos e
            serviços. Ele não vê processos nem dados de clientes. Cada resposta usa créditos do {ia}.
          </Banner>
        )}
      </FormStack>
    </Modal>
  );
}
