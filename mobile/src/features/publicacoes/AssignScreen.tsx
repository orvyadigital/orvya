import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { Button } from '@/components/Button';
import { FormScreen, FormSection, useForm } from '@/components/FormScreen';
import { SelectField } from '@/components/Select';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { RecordField } from '@/features/comum/fields';
import { PendingForm } from '@/features/comum/PendingForm';
import { api } from '@/lib/api';
import { useMe, usePerms } from '@/lib/auth';
import { errorMessage, isNotFound } from '@/lib/errors';
import { isCivilDate, plural } from '@/lib/format';
import { refreshAreas } from '@/lib/refresh';
import { ClosedForm, PublicationsFormGate } from './access';
import { ActivityDraftCard } from './ActivityDraftCard';
import {
  assignBody,
  assignedMessage,
  checkAssign,
  draftPath,
  draftsFrom,
  newDraft,
  reassignedNote,
  recalculated,
  withDraftErrors,
  type ActivityDraft,
  type AssignValues,
} from './assign';
import { PublicationExcerpt } from './PublicationExcerpt';
import { useAnalysis, usePublication, useSuggestions } from './queries';
import { isTaken, publicationError } from './rules';
import type { Publication, PublicationDetail, PublicationSuggestion } from './types';
import { settle } from './useTreatment';

const TITLE = 'Criar atividades e concluir';
/** Limite do servidor por envio. */
const MOST_ACTIVITIES = 20;

type Params = { id: string; origem?: string; titulo?: string; data?: string };

/**
 * Do texto para a agenda: o processo e as atividades sugeridas, para conferir. Salvar cria as marcadas, liga a publicação
 * ao processo e a conclui.
 */
export function AssignScreen() {
  const { origem } = useLocalSearchParams<Params>();
  const title = origem === 'lista' ? 'Atividade sugerida' : TITLE;
  return (
    <PublicationsFormGate title={title}>
      <Loader title={title} />
    </PublicationsFormGate>
  );
}

interface Opening {
  publication: PublicationDetail;
  /** Sugestões do Orvya IA, antes das que o servidor leu no texto. */
  assistant: PublicationSuggestion[];
  rules: PublicationSuggestion[];
  /** A leitura do texto falhou. */
  failure: unknown;
}

function Loader({ title }: { title: string }) {
  const { id, origem, titulo, data } = useLocalSearchParams<Params>();
  const perms = usePerms();
  const publication = usePublication(id);
  const rules = useSuggestions(id, !perms.readOnly);
  const analysis = useAnalysis(id, origem === 'assistente');
  // O formulário abre uma vez: o que se atualizar depois não muda o que a pessoa está conferindo.
  const [opening, setOpening] = useState<Opening | null>(null);
  const p = publication.data;
  if (opening) return <AssignForm title={title} {...opening} />;
  if (perms.readOnly)
    return (
      <PendingForm
        title={title}
        query={publication}
        denied="O escritório está em modo somente leitura. No momento, só é possível consultar."
      />
    );
  // Antes de abrir, a situação e o processo de agora: a cópia que a lista guardou pode ser de antes de um colega vincular ou
  // tratar a publicação.
  if (!p || publication.isPlaceholderData || publication.isFetching || isNotFound(publication.error))
    return <PendingForm title={title} query={publication} />;
  if (p.status !== 'RECEIVED')
    return (
      <ClosedForm
        form={title}
        illustration="publications"
        title={
          p.status === 'ASSIGNED' ? 'Esta publicação já foi concluída' : 'Esta publicação foi dispensada'
        }
        description="Só as publicações recebidas podem gerar atividades por aqui."
      />
    );
  // As sugestões guardadas podem ser de antes de a publicação ganhar o processo: espera a resposta.
  if (rules.isFetching || analysis.isLoading) return <PendingForm title={title} query={publication} />;
  setOpening({
    publication: p,
    assistant:
      origem === 'lista' && titulo && data && isCivilDate(data)
        ? [{ type: 'DEADLINE', title: titulo, dueDate: data, reason: 'Sugerida pelo Orvya IA.' }]
        : (analysis.data?.result.suggestions ?? []),
    rules: rules.data ?? [],
    failure: rules.error,
  });
  return null;
}

/** Nome de cada erro no aviso do topo: das atividades, o título ou a posição da que precisa de correção. */
function labelOf(path: string, activities: ActivityDraft[]): string {
  if (path === 'matter') return 'Processo';
  if (path === 'workflowId') return 'Modelo de atividades';
  const index = activities.findIndex(({ key }) => path.startsWith(draftPath(key, '')));
  return index < 0 ? 'Atividades' : activities[index].title.trim() || `Atividade ${index + 1}`;
}

function AssignForm({ title, publication: p, assistant, rules, failure }: Opening & { title: string }) {
  const me = useMe();
  const perms = usePerms();
  const client = useQueryClient();
  const toast = useToast();
  const own = p.matter ?? p.matterSuggestion;
  const draftsOf = (found: PublicationSuggestion[]) =>
    draftsFrom(assistant, found, me.user.id, perms.canCreateActivity);
  /** As sugestões como foram postas na tela e o processo para o qual as datas foram contadas. */
  const [counted, setCounted] = useState(() => ({ matterId: own?.id ?? null, drafts: draftsOf(rules) }));
  const form = useForm<AssignValues>({ matter: own, activities: counted.drafts, workflowId: null });
  const [added, setAdded] = useState(0);
  const { values, errors } = form;
  const { activities } = values;

  // O prazo depende do juízo, da classe e da comarca: escolhido outro processo, as datas são contadas de novo para ele.
  const target = values.matter?.id ?? counted.matterId;
  const other = target === (own?.id ?? null) ? null : target;
  const suggestions = useSuggestions(p.id, !!other, other);
  const outdated = target !== counted.matterId;
  const recalculating = outdated && suggestions.isFetching;
  const reading = other ? suggestions : { data: rules, error: failure };
  const problem = recalculating ? null : reading.error;
  if (outdated && !recalculating && reading.data) {
    const drafts = draftsOf(reading.data);
    form.set({ activities: recalculated(activities, counted.drafts, drafts) });
    // As que este processo não tem continuam conhecidas: outro pode tê-las de novo.
    const gone = counted.drafts.filter((draft) => !drafts.some(({ key }) => key === draft.key));
    setCounted({ matterId: target, drafts: [...drafts, ...gone] });
  }

  /** Troca as linhas e tira só os erros da que mudou. */
  const change = (next: ActivityDraft[], key: string) => {
    const others = Object.entries(errors).filter(([path]) => !path.startsWith(draftPath(key, '')));
    form.set({ activities: next });
    form.setErrors(Object.fromEntries(others));
  };

  const add = () => {
    const key = `nova-${added}`;
    setAdded(added + 1);
    const type = perms.canCreateActivity('DEADLINE') ? 'DEADLINE' : 'TASK';
    change([...activities, newDraft(key, me.user.id, type)], key);
  };

  const save = async () => {
    try {
      const { createdActivities = [], reassignedActivities, ...updated } = await api.post<
        Publication & { createdActivities?: unknown[]; reassignedActivities?: number }
      >(`/publications/${p.id}/assign`, assignBody(values));
      settle(client, p.id, updated);
      toast.success(assignedMessage(createdActivities.length), {
        description: reassignedNote(reassignedActivities),
      });
      void refreshAreas(client, 'publications', 'activities');
    } catch (error) {
      if (!isTaken(error)) throw withDraftErrors(error, activities);
      // Outra pessoa concluiu antes: não há mais o que salvar, e a folha se fecha.
      toast.error(publicationError(error));
      void refreshAreas(client, 'publications');
    }
  };

  return (
    <FormScreen
      title={title}
      submitLabel="Salvar e concluir"
      dirty={form.dirty}
      submitting={form.submitting}
      // Com as datas do processo anterior, salvar gravaria um prazo que não é deste.
      disabled={recalculating}
      invalid={[...new Set(Object.keys(errors).map((path) => labelOf(path, activities)))]}
      onSubmit={() => form.submit(() => checkAssign(values), save)}
    >
      <PublicationExcerpt publication={p} />
      <RecordField
        type="matter"
        label="Processo"
        required
        placeholder="Encontre pelo título ou número"
        value={values.matter}
        onChange={(matter) => form.set({ matter })}
        error={errors.matter}
      />
      <FormSection title="Atividades sugeridas">
        {!!problem && (
          <Banner
            tone="danger"
            title={
              outdated && counted.drafts.length
                ? 'Não foi possível recalcular: as datas abaixo são do processo anterior'
                : 'A análise falhou; revise as atividades manualmente'
            }
            action={
              outdated ? { label: 'Tentar novamente', onPress: () => void suggestions.refetch() } : undefined
            }
          >
            {errorMessage(problem)}
          </Banner>
        )}
        {recalculating && (
          <Text tone="muted" accessibilityLiveRegion="polite">
            Recalculando as datas para o processo escolhido…
          </Text>
        )}
        {!problem && !recalculating && !activities.length && (
          <Text tone="muted">Nenhum prazo ou audiência encontrado no texto.</Text>
        )}
        {activities.map((draft, index) => (
          <ActivityDraftCard
            key={draft.key}
            draft={draft}
            position={index + 1}
            errorOf={(field) => errors[draftPath(draft.key, field)]}
            onChange={(patch) =>
              change(
                activities.map((other) => (other.key === draft.key ? { ...other, ...patch } : other)),
                draft.key,
              )
            }
            onRemove={() =>
              change(
                activities.filter((other) => other.key !== draft.key),
                draft.key,
              )
            }
          />
        ))}
        {!!errors.activities && <Text tone="danger">{errors.activities}</Text>}
        {activities.length < MOST_ACTIVITIES && (
          <Button
            title="Adicionar atividade"
            icon="plus"
            variant="neutral"
            onPress={add}
            style={styles.add}
          />
        )}
      </FormSection>
      {perms.feature('workflows') && (
        <WorkflowField
          value={values.workflowId}
          error={errors.workflowId}
          onChange={(workflowId) => form.set({ workflowId })}
        />
      )}
    </FormScreen>
  );
}

/** Conjunto de atividades que o escritório já deixou pronto. Sem nenhum cadastrado, o campo não aparece. */
function WorkflowField({
  value,
  error,
  onChange,
}: {
  value: string | null;
  error?: string;
  onChange: (id: string | null) => void;
}) {
  const workflows = useQuery({
    queryKey: ['office', 'workflows'],
    queryFn: ({ signal }) =>
      api.get<{ id: string; title: string; stepCount: number }[]>('/workflows', undefined, { signal }),
    staleTime: 300_000,
  });
  if (workflows.error)
    return (
      <Banner tone="warning" action={{ label: 'Tentar novamente', onPress: () => void workflows.refetch() }}>
        Não foi possível carregar os modelos de atividades.
      </Banner>
    );
  if (!workflows.data?.length) return null;
  return (
    <SelectField
      label="Aplicar modelo de atividades"
      value={value}
      onChange={onChange}
      clearLabel="Nenhum"
      hint="As datas partem da primeira atividade (ou da publicação)."
      error={error}
      options={workflows.data.map(({ id, title, stepCount }) => ({
        value: id,
        label: `${title} (${plural(stepCount, 'atividade', 'atividades')})`,
      }))}
    />
  );
}

const styles = StyleSheet.create({
  add: { alignSelf: 'flex-start' },
});
