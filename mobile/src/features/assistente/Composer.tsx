import { useIsFocused } from 'expo-router';
import { useEffect, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { SOURCES, type Source } from '@/components/Attachments';
import type { TextInputRef } from '@/components/Field';
import { Icon } from '@/components/Icon';
import type { MenuContent } from '@/components/Menu';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { RoundAction, WritingBox } from '@/components/WritingBox';
import { Waves } from '@/features/whatsapp/VoiceBar';
import { THIS_DEVICE } from '@/lib/device';
import { pickDocuments, pickPhotos, takePhoto, type PickedFile } from '@/lib/files';
import { useHandler } from '@/lib/useHandler';
import { colors, space } from '@/theme';
import { AttachedFiles } from './AttachedFiles';
import { ACCEPT, checkFiles, isPhoto, MAX_FILES, roomFor } from './attachments';
import type { Question } from './conversationState';
import { addMention, canSend, MAX_MENTIONS, problemOf } from './draft';
import { shrinkPhoto } from './readFile';
import { MENTIONS, RecordChip, skillIcon } from './RecordChip';
import { SkillsSheet } from './SkillsSheet';
import { joined, type SpeechProblem } from './speech';
import { TriggerPanel } from './TriggerPanel';
import { DEEP, triggerAt, withoutTrigger } from './triggers';
import type { MentionType, Skill } from './types';
import { useDictation } from './useDictation';

/** Quanto a tela leva para entrar. */
const OPENING = 450;

const PROBLEMS: Record<SpeechProblem, string> = {
  microphone: 'Não foi possível usar o microfone agora. Tente de novo.',
  network: 'Sem conexão para entender a fala. Tente de novo quando a internet voltar.',
  unsupported: `Este ${THIS_DEVICE} não reconhece fala em português. Use o microfone do teclado.`,
  interrupted: 'A gravação foi interrompida. Toque no microfone para continuar.',
};

const PICK = {
  camera: () => takePhoto(),
  photos: () => pickPhotos(),
  files: () => pickDocuments({ accept: ACCEPT }),
};

export interface ComposerProps {
  draft: Question;
  onChange: Dispatch<SetStateAction<Question>>;
  inputRef: RefObject<TextInputRef | null>;
  mentionTypes: MentionType[];
  /** Não dá para perguntar agora. O motivo está no aviso do alto da tela. */
  blocked: boolean;
  offline: boolean;
  /** A conversa ainda não chegou: dá para escrever, e o envio espera. */
  loading: boolean;
  answering: boolean;
  /** Abre já gravando: a pessoa veio do microfone do botão flutuante. */
  dictate?: boolean;
  onSend: (question: Question) => void;
  onStop: () => void;
  /** Abre a escolha de registros, de todos os tipos ou de um só. */
  onCite: (type: MentionType | null) => void;
  /** Habilidade escolhida na folha. */
  onApplySkill: (skill: Skill) => void;
  /** Habilidade escolhida digitando "/": já está na caixa, e falta citar o registro que ela pede. */
  onSkillTyped: (skill: Skill) => void;
}

/**
 * Caixa de mensagem: o texto e, embaixo, o "+", o microfone e o enviar. O "+" reúne os anexos, os registros, as habilidades e a
 * análise profunda, e o que for escolhido aparece como selo. Para quem conhece os atalhos, "@" e "/" abrem a lista logo acima
 * dela. Com o microfone, o que a pessoa diz vai aparecendo na caixa: dali, ela envia, confere antes ou descarta.
 */
export function Composer({
  draft,
  onChange,
  inputRef,
  mentionTypes,
  blocked,
  offline,
  loading,
  answering,
  dictate,
  onSend,
  onStop,
  onCite,
  onApplySkill,
  onSkillTyped,
}: ComposerProps) {
  const toast = useToast();
  const [boxHeight, setBoxHeight] = useState(0);
  const [focused, setFocused] = useState(false);
  const [caret, setCaret] = useState(draft.content.length);
  /** Começo do "@" ou do "/" cuja lista a pessoa fechou. */
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [choosingSkill, setChoosingSkill] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const { content, mentions, skill, deep, files } = draft;
  const full = mentions.length >= MAX_MENTIONS;

  // A caixa esvazia ao enviar, e o cursor guardado ficaria além do fim do texto.
  const position = Math.min(caret, content.length);
  const typed = triggerAt(content, position);
  if (!typed && dismissed !== null) setDismissed(null);
  const allowed = typed?.kind === 'mention' ? !full && mentionTypes.length > 0 : !skill;
  const trigger = focused && typed && allowed && typed.start !== dismissed ? typed : null;

  const change = (patch: Partial<Question>) => onChange((current) => ({ ...current, ...patch }));
  const write = (next: string) => {
    // O iPhone informa o cursor só depois do texto: até lá, vale a conta.
    setCaret(Math.max(0, position + next.length - content.length));
    change({ content: next });
  };

  const attach = async (source: Source) => {
    setAttaching(true);
    try {
      const picked = await PICK[source]();
      const photos = picked.filter(isPhoto).length;
      const ready: PickedFile[] = [];
      for (const file of picked) {
        const left = photos - ready.filter(isPhoto).length;
        ready.push(isPhoto(file) ? await shrinkPhoto(file, roomFor([...files, ...ready], left)) : file);
      }
      const { accepted, error } = checkFiles(files, ready);
      if (error) toast.error(error);
      if (accepted.length) onChange((current) => ({ ...current, files: [...current.files, ...accepted] }));
    } catch {
      toast.error('Não foi possível abrir o arquivo escolhido. Tente de novo.');
    } finally {
      setAttaching(false);
    }
  };

  const allowedToSend = !blocked && !offline && !loading && !attaching && !answering;
  const dictation = useDictation({
    onEnd: ({ text, problem, send }) => {
      // Sem nada dito, segue o próprio rascunho: é por ele que a caixa sabe que pode esvaziar.
      const spoken = text ? { ...draft, content: joined(content, text) } : draft;
      if (text) {
        onChange(spoken);
        setCaret(spoken.content.length);
      }
      if (problem) toast.error(PROBLEMS[problem]);
      else if (send && allowedToSend && canSend(spoken)) onSend(spoken);
      else if (!text) toast.info('Não ouvi nada. Toque no microfone e fale de novo.');
    },
  });
  const { phase } = dictation;
  const dictating = phase !== 'idle';
  const speak = (after?: number) => {
    Keyboard.dismiss();
    // O campo dá lugar ao que está sendo dito, e não avisa que perdeu o foco.
    setFocused(false);
    void dictation.start(after);
  };

  const speakNow = useHandler(() => {
    if (!blocked) speak(OPENING);
  });
  useEffect(() => {
    if (dictate) speakNow();
  }, [dictate, speakNow]);
  // Outra tela por cima da conversa: o microfone não fica aberto atrás dela.
  const onScreen = useIsFocused();
  const putAway = useHandler(() => dictation.finish(false));
  useEffect(() => {
    if (!onScreen) putAway();
  }, [onScreen, putAway]);

  const more: MenuContent = {
    actions: [
      ...SOURCES.map(({ source, ...look }) => ({
        ...look,
        disabled: files.length >= MAX_FILES,
        onPress: () => void attach(source),
      })),
      {
        icon: 'folder',
        label: 'Processo ou cliente',
        hidden: !mentionTypes.length,
        disabled: full,
        onPress: () => onCite(null),
      },
      {
        icon: 'briefcase',
        label: 'Habilidades',
        divided: true,
        onPress: () => {
          Keyboard.dismiss();
          setChoosingSkill(true);
        },
      },
      { icon: 'layer-group', label: DEEP.label, selected: deep, onPress: () => change({ deep: !deep }) },
    ],
  };

  const ready = allowedToSend && canSend(draft);
  const tooLong = problemOf(draft);
  return (
    <View>
      {trigger && (
        <TriggerPanel
          boxHeight={boxHeight}
          trigger={trigger}
          chosen={mentions}
          onMention={(mention) => {
            onChange((current) =>
              addMention({ ...current, content: withoutTrigger(current.content, trigger) }, mention),
            );
            setCaret(trigger.start);
          }}
          onSkill={(chosen) => {
            change({ content: withoutTrigger(content, trigger), skill: chosen });
            setCaret(trigger.start);
            onSkillTyped(chosen);
          }}
          onDeep={() => {
            change({ content: withoutTrigger(content, trigger), deep: true });
            setCaret(trigger.start);
          }}
          onClose={() => setDismissed(trigger.start)}
        />
      )}
      <WritingBox
        shape="brand"
        inputRef={inputRef}
        testID="caixa"
        accessibilityLabel="Mensagem para o Orvya IA"
        placeholder={
          phase === 'asking'
            ? 'Preparando o microfone…'
            : dictating
              ? 'Pode falar…'
              : blocked
                ? 'Indisponível agora'
                : (skill?.placeholder ?? 'Pergunte ao Orvya IA')
        }
        editable={!blocked}
        listening={dictating}
        value={dictating ? joined(content, dictation.text) : content}
        onChangeText={write}
        onSelectionChange={({ nativeEvent: { selection } }) => setCaret(selection.end)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onLayout={({ nativeEvent }) => setBoxHeight(nativeEvent.layout.height)}
        above={
          (files.length > 0 || !!skill || mentions.length > 0) && (
            <>
              <AttachedFiles
                files={files}
                onRemove={(file) => change({ files: files.filter((other) => other !== file) })}
              />
              {(!!skill || mentions.length > 0) && (
                <View style={styles.chips}>
                  {skill && (
                    <RecordChip
                      highlighted
                      icon={skillIcon(skill.id)}
                      label={skill.label}
                      removeLabel={`Tirar a habilidade ${skill.label}`}
                      onRemove={() => change({ skill: null })}
                    />
                  )}
                  {mentions.map((mention) => {
                    const label = mention.label || MENTIONS[mention.type].label;
                    return (
                      <RecordChip
                        key={`${mention.type}:${mention.id}`}
                        icon={MENTIONS[mention.type].icon}
                        label={label}
                        removeLabel={`Tirar ${label}`}
                        onRemove={() => change({ mentions: mentions.filter((other) => other !== mention) })}
                      />
                    );
                  })}
                </View>
              )}
            </>
          )
        }
        start={
          dictating ? (
            <RoundAction label="Descartar a gravação" onPress={dictation.cancel}>
              <Icon name="times" size="text" />
            </RoundAction>
          ) : (
            <RoundAction label="Adicionar à mensagem" menu={more} disabled={blocked} loading={attaching}>
              <Icon name="plus" size="button" />
            </RoundAction>
          )
        }
        middle={
          dictating ? (
            <Waves levels={dictation.levels} />
          ) : (
            deep && (
              <RecordChip
                highlighted
                icon="layer-group"
                label={DEEP.label}
                removeLabel="Desligar a análise profunda"
                onRemove={() => change({ deep: false })}
              />
            )
          )
        }
        end={
          dictating ? (
            <>
              <RoundAction
                label="Pôr na caixa"
                disabled={phase === 'asking'}
                loading={phase === 'ending'}
                onPress={() => dictation.finish(false)}
              >
                <Icon name="check" size="text" />
              </RoundAction>
              <RoundAction
                label="Enviar o que eu disse"
                strong
                disabled={!allowedToSend || phase !== 'listening'}
                onPress={() => dictation.finish(true)}
              >
                <Icon name="arrow-up" size="text" color={colors.onIaInk} />
              </RoundAction>
            </>
          ) : (
            <>
              <RoundAction label="Falar" plain disabled={blocked} onPress={() => speak()}>
                <Icon name="microphone" size="button" />
              </RoundAction>
              {answering ? (
                <RoundAction label="Parar a resposta" strong onPress={onStop}>
                  <View style={styles.stop} />
                </RoundAction>
              ) : (
                <RoundAction
                  label="Enviar"
                  strong
                  disabled={!ready}
                  onPress={() => {
                    // A resposta precisa da tela toda.
                    Keyboard.dismiss();
                    onSend(draft);
                  }}
                >
                  <Icon name="arrow-up" size="text" color={colors.onIaInk} />
                </RoundAction>
              )}
            </>
          )
        }
      />
      {tooLong && (
        <Text
          variant="small"
          tone="danger"
          align="center"
          accessibilityLiveRegion="polite"
          style={styles.note}
        >
          {tooLong}
        </Text>
      )}
      {offline && canSend(draft) && (
        <Text variant="small" tone="muted" align="center" style={styles.note}>
          Sem conexão. Sua mensagem fica aqui até a internet voltar.
        </Text>
      )}
      <SkillsSheet open={choosingSkill} onChoose={onApplySkill} onClose={() => setChoosingSkill(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm - 2,
    paddingHorizontal: space.md,
    paddingTop: space.md,
  },
  stop: { width: 12, height: 12, borderRadius: 2, backgroundColor: colors.onIaInk },
  note: { paddingTop: space.sm },
});
