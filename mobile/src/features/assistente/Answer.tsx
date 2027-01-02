import { Fragment, memo, useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { OrvyaIA } from '@/components/OrvyaIA';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { time } from '@/lib/format';
import { space } from '@/theme';
import { ActivityCard } from './ActivityCard';
import { ApprovalCard } from './ApprovalCard';
import { BatchCard } from './BatchCard';
import { cleanAssistantText } from './cleanText';
import { isLocalMessage } from './conversationState';
import { CopyButton } from './CopyButton';
import { DocumentCard } from './DocumentCard';
import { NO_ANSWER, stoppedText } from './errors';
import { Markdown } from './MarkdownView';
import { settleMarkdown } from './markdown';
import { markdownToText } from './markdownOutput';
import {
  activityOf,
  answerText,
  approvalsOf,
  followUps,
  isActivity,
  isDocument,
  pendingOf,
  toSegments,
  type Activity,
} from './message';
import { messageSources, splitSources } from './sources';
import { SourcesSheet } from './SourcesSheet';
import { RunningStep, SHOW_TIME_FROM, Steps, useSeconds } from './StepList';
import { toSteps } from './steps';
import { SuggestionList } from './SuggestionList';
import type { Decision, Message } from './types';

export interface AnswerProps {
  message: Message;
  chatId: string | null;
  /** Última mensagem da conversa: só ela pode ser refeita e traz sugestões. */
  last: boolean;
  /** Nome da habilidade pedida na pergunta. */
  skill: string | null;
  /** O que ele faz depois de a pessoa responder aos cartões. */
  resuming: string | null;
  /** Sem internet: os cartões esperam ela voltar. */
  offline: boolean;
  /** Responde aos cartões; ausente para quem não pode. */
  onDecide?: (messageId: string, decisions: Decision[]) => void;
  onRegenerate?: () => void;
  /** Envia uma das continuações sugeridas. */
  onAsk?: (question: string) => void;
}

/** Largura do símbolo da marca, à esquerda da resposta: a altura da primeira linha. */
const MARK = 24;

/**
 * Resposta do Orvya IA: o símbolo da marca, as etapas, o texto, as alterações que esperam a pessoa, o que ele propõe criar, os documentos,
 * as fontes, as ações e, na última, as continuações.
 */
export const Answer = memo(function Answer({
  message,
  chatId,
  last,
  skill,
  resuming,
  offline,
  onDecide,
  onRegenerate,
  onAsk,
}: AnswerProps) {
  const live = message.status === 'STREAMING';
  /** O texto acaba no meio de uma frase, e às vezes de um destaque: ainda chega, foi interrompido ou falhou. */
  const partial = message.status !== 'OK';
  const segments = toSegments(message.parts);
  const pending = pendingOf(message);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [wasLive, setWasLive] = useState(live);
  // Terminada a resposta (gravou, pediu outra confirmação ou a decisão não foi aceita), as escolhas recomeçam.
  if (live !== wasLive) {
    setWasLive(live);
    if (!live) setChoices({});
  }
  /** Com mais de uma alteração, as escolhas seguem juntas quando todas tiverem resposta. */
  const choose = (answers: Record<string, boolean>) => {
    const next = { ...choices, ...answers };
    setChoices(next);
    if (pending.every((approval) => approval.callId in next))
      onDecide?.(
        message.id,
        pending.map((approval) => ({ callId: approval.callId, approved: next[approval.callId] })),
      );
  };

  const firstTools = segments[0]?.kind === 'tools' ? 0 : -1;
  const sources = messageSources(message);
  const text = answerText(message);
  const plainAnswer = () => markdownToText(cleanAssistantText(partial ? settleMarkdown(text) : text));
  // Refazer uma resposta que já gravou alguma coisa repetiria a alteração.
  const regenerate = approvalsOf(message).some((approval) => approval.state === 'done')
    ? undefined
    : onRegenerate;
  /** A resposta começou enquanto a pessoa olhava: só a última mensagem se move. */
  const [asked] = useState(live && !segments.length);
  const motion = !last ? 'still' : live && !text ? 'thinking' : asked ? 'answered' : 'still';
  const suggestions =
    last && onAsk && message.status === 'OK' && !pending.length ? followUps(message, sources) : [];

  return (
    <View style={styles.answer}>
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={`Resposta do Orvya IA, ${time(message.createdAt)}`}
      >
        <OrvyaIA width={MARK} motion={motion} />
      </View>
      <View style={styles.column}>
        {!!skill && firstTools < 0 && <Steps steps={[]} skill={skill} live={live} />}
        {segments.map((segment, index) => (
          <Fragment key={index}>
            {segment.kind === 'tools' && (
              <Steps
                steps={toSteps(segment.tools, live)}
                skill={index === firstTools ? skill : null}
                live={live}
              />
            )}
            {segment.kind === 'text' && (
              <Markdown
                text={cleanAssistantText(splitSources(segment.text).text)}
                partial={partial && index === segments.length - 1}
              />
            )}
            {segment.kind === 'approvals' && segment.items.length > 1 && (
              <BatchCard
                items={segment.items}
                saving={live && segment.items.some(({ approval }) => (approval.callId ?? '') in choices)}
                disabled={
                  live ||
                  offline ||
                  segment.items.some(({ approval }) => approval.state === 'requested' && !approval.callId)
                }
                onDecide={onDecide && choose}
              />
            )}
            {segment.kind === 'approvals' &&
              segment.items.length === 1 &&
              segment.items.map(({ name, approval }) => (
                <ApprovalCard
                  key={name}
                  tool={name}
                  approval={approval}
                  choice={choices[approval.callId ?? '']}
                  sending={live}
                  disabled={live || offline || !approval.callId}
                  onChoose={onDecide && ((approved) => choose({ [approval.callId ?? '']: approved }))}
                />
              ))}
          </Fragment>
        ))}
        {live && <Working activity={activityOf(message, resuming)} progress={text.length} />}
        {message.proposals.map((proposal, index) =>
          isDocument(proposal) ? (
            <DocumentCard key={index} document={proposal} createdAt={message.createdAt} chatId={chatId} />
          ) : isActivity(proposal) ? (
            <ActivityCard
              key={index}
              proposal={proposal}
              messageId={message.id}
              position={index}
              live={live || isLocalMessage(message)}
            />
          ) : null,
        )}
        {message.status === 'STOPPED' && (
          <Text variant="small" tone="muted">
            {stoppedText(message.error)}
          </Text>
        )}
        {message.status === 'FAILED' && (
          <Banner
            tone="danger"
            action={last && regenerate ? { label: 'Tentar de novo', onPress: regenerate } : undefined}
          >
            {message.failure ?? NO_ANSWER}
          </Banner>
        )}
        {!live && <SourcesButton sources={sources} />}
        {!live && message.status !== 'FAILED' && (!!text || (last && !!regenerate)) && (
          <View style={styles.actions}>
            {!!text && (
              <>
                <CopyButton label="Copiar resposta" text={plainAnswer} message="Resposta copiada." />
                <IconButton
                  icon="share-alt"
                  label="Compartilhar resposta"
                  variant="plain"
                  small
                  onPress={() => void Share.share({ message: plainAnswer() }).catch(() => undefined)}
                />
              </>
            )}
            {last && regenerate && (
              <IconButton
                icon="sync-alt"
                label="Refazer a resposta"
                variant="plain"
                small
                onPress={regenerate}
              />
            )}
          </View>
        )}
        {suggestions.length > 0 && (
          <SuggestionList labels={suggestions} onChoose={(index) => onAsk?.(suggestions[index])} />
        )}
      </View>
    </View>
  );
});

/** O que ele faz agora, embaixo do que já chegou. */
function Working({ activity, progress }: { activity: Activity; progress: number }) {
  if (activity.kind === 'thinking')
    return (
      <Text variant="reading" tone="muted" accessibilityLiveRegion="polite">
        Lendo o seu pedido
      </Text>
    );
  if (activity.kind === 'working') return <RunningStep key={activity.label} label={activity.label} />;
  // Recomeça a contar a cada trecho que chega: só aparece quando o texto para.
  return activity.kind === 'writing' ? <Stalled key={progress} /> : null;
}

function Stalled() {
  const seconds = useSeconds();
  if (seconds < SHOW_TIME_FROM) return null;
  return <RunningStep label="Trabalhando na resposta" since={SHOW_TIME_FROM} />;
}

function SourcesButton({ sources }: { sources: ReturnType<typeof messageSources> }) {
  const [open, setOpen] = useState(false);
  if (!sources.length) return null;
  return (
    <>
      <Button
        title={`Ver fontes (${sources.length})`}
        size="sm"
        variant="neutral"
        icon="globe"
        accessibilityLabel={`Ver fontes, ${sources.length}`}
        onPress={() => setOpen(true)}
        style={styles.sources}
      />
      <SourcesSheet sources={sources} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  answer: { flexDirection: 'row', gap: space.md },
  column: { flex: 1, gap: space.md },
  sources: { alignSelf: 'flex-start' },
  // Encostados à esquerda pelo desenho, e não pela área de toque.
  actions: { flexDirection: 'row', gap: space.xs, marginLeft: -space.sm + 2 },
});
