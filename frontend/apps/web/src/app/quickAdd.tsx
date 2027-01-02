import { usePerms } from '@/lib/auth';
import { useToast } from '@orvya/ui';
import { Modal, Spinner, draftRegistry, useConfirm } from '@orvya/ui';
import { RecoveryBoundary } from '@/components/RecoveryBoundary';
import { AmbientQuickAddCtx, QuickAddCtx as Ctx } from './quickAddContext';
import {
  lazy,
  Suspense,
  useCallback,
  useMemo,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import type { CourtHearingDetection } from '@orvya/shared';
import type { Activity } from '@/modules/activities/api';

/**
 * Registro de "adicionar rápido" (menu + do header, menus + do processo/contato).
 * Cada tipo abre um modal implementado pelo módulo dono; tipos de página navegam.
 */
export type QuickAddKind =
  | 'TASK'
  | 'EVENT'
  | 'DEADLINE'
  | 'HEARING'
  | 'RECORD'
  | 'HONORARY'
  | 'HONORARY_SUCCESS'
  | 'EXPENSE'
  | 'DOCUMENT_FILE'
  | 'DOCUMENT_LINK'
  | 'DOCUMENT_STANDARD'
  | 'MOVEMENT'
  | 'APPEAL'
  | 'INCIDENT'
  | 'CONSULTATION'
  | 'FINANCIAL_IN'
  | 'FINANCIAL_OUT'
  | 'TRANSFER'
  | 'MATTER'
  | 'CASE'
  | 'CONTACT'
  | 'LAWSUIT_SEARCH';

export interface QuickAddContext {
  matterId?: string;
  matterLabel?: string;
  consultationId?: string;
  consultationLabel?: string;
  contactId?: string;
  contactLabel?: string;
  /** Com `editId` (a ocorrência de série arrastada no calendário), a data e a hora novas, por salvar. */
  date?: string;
  time?: string;
  /** Duração do evento ou da audiência nova, marcada na grade do calendário. */
  durationMinutes?: number;
  publicationId?: string;
  /** Observações iniciais da atividade nova (ex.: a publicação de onde ela foi criada), editáveis no formulário. */
  description?: string;
  /**
   * Título inicial da atividade nova (ex.: o prazo proposto pelo Orvya IA), editável no formulário. O formulário já abre
   * com o item da tabela de títulos selecionado: o `titleItemId`, quando vier, ou o título de mesmo nome.
   */
  title?: string;
  titleItemId?: string;
  /**
   * Responsável inicial da atividade nova (ex.: a pessoa ou a equipe proposta pelo Orvya IA), editável no formulário.
   * `name` é o nome da pessoa ou da equipe; `label`, como aparece fora do formulário ("Equipe Trabalhista").
   */
  responsible?: { id: string; name?: string; label: string; kind: 'USER' | 'TEAM' };
  movementId?: string;
  /** Fase do CRM em que a atividade nova nasce; sem ela, a padrão das atividades em aberto. */
  stageId?: string;
  /** Valores detectados no tribunal, sempre revisados no formulário antes de salvar. */
  hearingSuggestion?: CourtHearingDetection & { excerpt?: string | null };
  /** "Duplicar": a atividade nova começa com o dia inteiro, o local, o aviso, as pessoas, a prioridade e a lista desta. */
  copyOf?: Activity;
  /** Registro existente para edição (id), quando aplicável. */
  editId?: string;
  onSaved?: (result: unknown) => void;
}

export interface QuickAddProps {
  kind: QuickAddKind;
  context: QuickAddContext;
  onClose: () => void;
}

type ModalComp = LazyExoticComponent<ComponentType<QuickAddProps>>;
const activity = lazy(() => import('../modules/activities/ActivityFormModal'));
const activityRecord = lazy(() => import('../modules/activities/ActivityRecordModal'));
const billing = lazy(() => import('../modules/billing/BillingFormModal'));
const documents = lazy(() => import('../modules/documents/DocumentFormModal'));
const financial = lazy(() => import('../modules/financial/EntryFormModal'));
const matterSub = lazy(() => import('../modules/matters/MatterSubFormModal'));
const consultation = lazy(() => import('../modules/consultations/ConsultationFormModal'));

const MODALS: Partial<Record<QuickAddKind, ModalComp>> = {
  TASK: activity,
  EVENT: activity,
  DEADLINE: activity,
  HEARING: activity,
  RECORD: activityRecord,
  HONORARY: billing,
  HONORARY_SUCCESS: billing,
  EXPENSE: billing,
  DOCUMENT_FILE: documents,
  DOCUMENT_LINK: documents,
  DOCUMENT_STANDARD: documents,
  FINANCIAL_IN: financial,
  FINANCIAL_OUT: financial,
  TRANSFER: financial,
  MOVEMENT: matterSub,
  APPEAL: matterSub,
  INCIDENT: matterSub,
  CONSULTATION: consultation,
};

const PAGES: Partial<Record<QuickAddKind, (c: QuickAddContext) => string>> = {
  MATTER: (c) =>
    `/app/matters/new?type=LAWSUIT${c.contactId ? `&clientId=${c.contactId}` : ''}${c.consultationId ? `&fromConsultation=${c.consultationId}` : ''}`,
  CASE: (c) =>
    `/app/matters/new?type=CASE${c.contactId ? `&clientId=${c.contactId}` : ''}${c.consultationId ? `&fromConsultation=${c.consultationId}` : ''}`,
  CONTACT: () => '/app/contacts/new',
  LAWSUIT_SEARCH: () => '/app/lawsuit-search/new',
};

export function QuickAddProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<{
    kind: QuickAddKind;
    context: QuickAddContext;
    sessionId: number;
  } | null>(null);
  const sequence = useRef(0);
  const perms = usePerms();
  const toast = useToast();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const [ambient, setAmbient] = useState<QuickAddContext | null>(null);
  const ambientValue = useMemo(() => ({ context: ambient, publish: setAmbient }), [ambient]);
  const openRef = useRef(false);
  openRef.current = !!current;
  useEffect(
    () => draftRegistry.setBusyNotice(() => toast.info('Aguarde o salvamento em andamento terminar.')),
    [toast],
  );
  const open = useCallback(
    async (kind: QuickAddKind, context: QuickAddContext = {}) => {
      if (perms.readOnly) {
        toast.info('O escritório está em modo somente leitura.');
        return;
      }
      if (
        ['TASK', 'EVENT', 'DEADLINE', 'HEARING'].includes(kind) &&
        !perms.canCreateActivity(kind as 'TASK' | 'EVENT' | 'DEADLINE' | 'HEARING')
      )
        return;
      if (
        ['HONORARY', 'HONORARY_SUCCESS', 'EXPENSE'].includes(kind) &&
        (!perms.can('honoraries.access') || !perms.feature('billing'))
      )
        return;
      if (['FINANCIAL_IN', 'FINANCIAL_OUT', 'TRANSFER'].includes(kind) && !perms.can('financial.access'))
        return;
      const page = PAGES[kind];
      if (page) {
        navigate(page(context));
        return;
      }
      // O formulário rápido abre sobre a página, que mantém seu rascunho; só substituir outro formulário aberto descarta algo.
      if (openRef.current && !(await draftRegistry.requestExit(confirm))) return;
      setCurrent({ kind, context, sessionId: ++sequence.current });
    },
    [navigate, confirm, perms, toast],
  );
  const Comp = current ? MODALS[current.kind] : null;
  // Só fecha o formulário desta abertura: o aviso atrasado de um anterior não derruba o que está na tela.
  const close = () => setCurrent((active) => (active?.sessionId === current?.sessionId ? null : active));
  return (
    <Ctx.Provider value={open}>
      <AmbientQuickAddCtx.Provider value={ambientValue}>{children}</AmbientQuickAddCtx.Provider>
      {current && Comp && (
        <RecoveryBoundary key={current.sessionId} onClose={close}>
          <Suspense
            fallback={
              <Modal open onClose={close} title="Abrindo formulário">
                <Spinner label="Carregando formulário" />
              </Modal>
            }
          >
            <Comp kind={current.kind} context={current.context} onClose={close} />
          </Suspense>
        </RecoveryBoundary>
      )}
    </Ctx.Provider>
  );
}

export const useQuickAdd = () => useContext(Ctx);
