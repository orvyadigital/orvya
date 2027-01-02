import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FormScreen, FormSection, useForm } from '@/components/FormScreen';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api, ApiError } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { confirm } from '@/lib/dialogs';
import { useRefreshAreas } from '@/lib/refresh';
import { patchMatter } from '../queries';
import type { MatterDetail, MatterType } from '../types';
import { checkEdit, partyErrors, valuesOf, withFormFields, type MatterEditGroup } from './matterForm';
import { AccessFields, invalidFields, NotesFields, ProcessFields, ValuesFields } from './MatterFields';
import type { PartyDraft } from './parties';
import { PartiesField } from './PartiesField';
import { PendingForm } from '@/features/comum/PendingForm';
import { useFormBase } from '@/features/comum/useFormBase';

const GROUPS: Record<MatterEditGroup, { title: string; fields: string[] }> = {
  process: {
    title: 'Dados processuais',
    fields: [
      'type',
      'cnjNumber',
      'instance',
      'distributedAt',
      'court',
      'courtDivision',
      'actionType',
      'tribunalUrl',
    ],
  },
  parties: { title: 'Partes e envolvidos', fields: ['parties'] },
  access: { title: 'Responsável e acesso', fields: ['responsible', 'visibility', 'team'] },
  values: { title: 'Valores cadastrais', fields: ['claimValue', 'convictionValue'] },
  notes: { title: 'Assunto e observações', fields: ['subject', 'notes'] },
};

const SUBMIT = 'Salvar alterações';

const titleOf = (group: MatterEditGroup, type?: MatterType) =>
  group === 'notes' && type === 'CASE' ? 'Descrição e observações' : GROUPS[group].title;

/** Edição de um grupo de campos do processo (`?grupo=process|parties|access|values|notes`). */
export function EditMatterScreen() {
  const { id, grupo } = useLocalSearchParams<{ id: string; grupo?: string }>();
  const group = grupo && grupo in GROUPS ? (grupo as MatterEditGroup) : 'process';
  const perms = usePerms();
  const query = useFormBase<MatterDetail>(`/matters/${id}`);
  const matter = query.data;
  const title = `Editar ${titleOf(group, matter?.type).toLowerCase()}`;
  if (!matter || query.isRefetching || query.isError)
    return <PendingForm title={title} submitLabel={SUBMIT} query={query} />;
  if (perms.readOnly || !matter.permissions.canEdit)
    return (
      <PendingForm
        title={title}
        submitLabel={SUBMIT}
        query={query}
        denied="Você não tem permissão para editar este processo."
      />
    );
  return (
    <EditMatterForm
      // Recarregado depois de um conflito, o formulário recomeça com os dados da versão nova.
      key={matter.version}
      matter={matter}
      group={group}
      title={title}
      onReload={() => void query.refetch()}
    />
  );
}

function EditMatterForm({
  matter,
  group,
  title,
  onReload,
}: {
  matter: MatterDetail;
  group: MatterEditGroup;
  title: string;
  onReload: () => void;
}) {
  const toast = useToast();
  const client = useQueryClient();
  const refresh = useRefreshAreas();
  const form = useForm(valuesOf(matter));
  const { values, errors, set, setErrors } = form;
  const [tried, setTried] = useState(false);
  const check = () => checkEdit(matter, values, group);

  const changeParties = (parties: PartyDraft[]) => {
    set({ parties });
    if (tried) setErrors((current) => ({ ...current, ...partyErrors({ ...values, parties }) }));
  };

  const changeType = async (type: MatterType) => {
    if (type === 'CASE' && matter.type !== 'CASE') {
      const accepted = await confirm({
        title: 'Alterar para extrajudicial?',
        message:
          'Ao salvar, o número CNJ, o link no tribunal, a distribuição e os valores judiciais serão removidos. As partes, atividades e documentos serão mantidos.',
        confirmLabel: 'Alterar tipo',
      });
      if (!accepted) return;
    }
    set({ type });
  };

  const askReload = async () => {
    const reload = await confirm({
      title: 'Este registro foi alterado por outra pessoa.',
      message: 'Recarregue para editar os dados atuais. O que você preencheu aqui será descartado.',
      confirmLabel: 'Recarregar',
      cancelLabel: 'Continuar aqui',
      destructive: true,
    });
    if (reload) onReload();
  };

  const save = async () => {
    let saved: MatterDetail;
    try {
      saved = await api.put<MatterDetail>(`/matters/${matter.id}`, check().body, {
        headers: { 'If-Match': String(matter.version) },
      });
      patchMatter(client, matter.id, saved);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') {
        void refresh('matters');
        void askReload();
        return false;
      }
      throw withFormFields(error, values.parties);
    }
    void refresh('matters');
    if (saved.canView === false) {
      // Passado a outra pessoa ou restrito, o processo já não abre para quem salvou.
      toast.success('As alterações foram salvas. Você não tem mais acesso a este processo.');
      return () => router.dismissTo('/processos');
    }
    toast.success('As alterações foram salvas.');
  };

  return (
    <FormScreen
      title={title}
      submitLabel={SUBMIT}
      dirty={form.dirty}
      submitting={form.submitting}
      invalid={invalidFields(errors, GROUPS[group].fields)}
      onSubmit={() => {
        setTried(true);
        return form.submit(() => check().errors, save);
      }}
    >
      <Text tone="muted">{matter.title}</Text>
      <FormSection>
        {group === 'process' && (
          <ProcessFields form={form} matter={matter} onChangeType={(type) => void changeType(type)} />
        )}
        {group === 'parties' && (
          <PartiesField parties={values.parties} errors={errors} onChange={changeParties} />
        )}
        {group === 'access' && <AccessFields form={form} />}
        {group === 'values' && <ValuesFields form={form} />}
        {group === 'notes' && <NotesFields form={form} />}
      </FormSection>
    </FormScreen>
  );
}
