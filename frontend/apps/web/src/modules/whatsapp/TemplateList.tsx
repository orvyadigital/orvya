import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Icon } from '@orvya/ui';
import { errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useMetaTemplates, type ConversationDetail, type MetaTemplate } from './api';
import { LIST_FOOT, LIST_OPTIONS, LIST_PANEL, optionClass } from './listPanel';
import { NewTemplateModal, TemplateModal } from './TemplateModal';

/** O botão que abre a lista também a fecha: o clique nele não conta como clique fora. */
export const TEMPLATE_TRIGGER = 'data-template-trigger';

/**
 * Modelos aprovados pela Meta numa lista sobre a caixa (ou sobre o aviso das 24 horas), como a das respostas rápidas.
 * Escolher abre a conferência, com os campos e a prévia: o envio é cobrado e não tem volta.
 */
export function TemplateList({
  conversation,
  onClose,
}: {
  conversation: ConversationDetail;
  /** `refocus`: fechou pelo teclado, e o foco volta para onde estava. */
  onClose: (refocus?: boolean) => void;
}) {
  const perms = usePerms();
  const navigate = useNavigate();
  const templates = useMetaTemplates(conversation.connectionId);
  const [active, setActive] = useState(0);
  const [chosen, setChosen] = useState<MetaTemplate | null>(null);
  const [creating, setCreating] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const listId = useId();
  const optionId = (n: number) => `${listId}-o${n}`;
  const admin = perms.can('admin.access') && !perms.readOnly;
  const listing = !chosen && !creating;

  // Os de lembrete têm caminho próprio, que os preenche: "Lembrar pelo WhatsApp", na atividade.
  const options = (templates.data?.items ?? []).filter((t) => t.sendable && !t.reminder);
  const activeIndex = Math.min(active, Math.max(0, options.length - 1));

  useEffect(() => {
    if (!listing) return;
    // Depois que o menu de onde ela foi aberta terminar de devolver o foco.
    const frame = requestAnimationFrame(() => list.current?.focus());
    const outside = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!root.current?.contains(target) && !target.closest(`[${TEMPLATE_TRIGGER}]`)) close.current();
    };
    document.addEventListener('pointerdown', outside);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', outside);
    };
  }, [listing]);

  useEffect(() => {
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex]);

  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
    } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && options.length) {
      e.preventDefault();
      setActive((activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (options.length) setChosen(options[activeIndex]);
    }
  };

  if (chosen)
    return (
      <TemplateModal
        conversation={conversation}
        template={chosen}
        onBack={() => setChosen(null)}
        onSent={() => onClose(true)}
      />
    );
  if (creating)
    return <NewTemplateModal connectionId={conversation.connectionId} onClose={() => setCreating(false)} />;
  return (
    <div ref={root} role="group" aria-label="Enviar modelo" className={`${LIST_PANEL} inset-x-3`}>
      <ul
        ref={list}
        role="listbox"
        aria-label="Modelos"
        tabIndex={0}
        aria-activedescendant={options.length ? optionId(activeIndex) : undefined}
        className={`${LIST_OPTIONS} outline-none`}
        onKeyDown={onKeyDown}
      >
        {options.map((t, n) => (
          <li
            key={t.id}
            id={optionId(n)}
            role="option"
            aria-selected={n === activeIndex}
            className={optionClass(n === activeIndex)}
            // O foco fica na lista: o clique escolhe sem tirá-lo de lá.
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => n !== activeIndex && setActive(n)}
            onClick={() => setChosen(t)}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{t.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{t.body}</span>
            </span>
          </li>
        ))}
        {!options.length && (
          <li role="presentation" className="px-3 py-2 text-xs text-muted-foreground">
            {templates.isLoading
              ? 'Carregando…'
              : templates.isError
                ? errorMessage(templates.error)
                : admin
                  ? 'Nenhum modelo aprovado. Crie um: a análise da Meta pode levar até 24 horas.'
                  : 'Nenhum modelo aprovado. Peça a um administrador para criar um.'}
          </li>
        )}
      </ul>
      {(admin || templates.isError) && (
        <div className={LIST_FOOT}>
          {admin && (
            <Button size="sm" variant="ghost" icon={<Icon name="plus" />} onClick={() => setCreating(true)}>
              Criar modelo
            </Button>
          )}
          {templates.isError ? (
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => void templates.refetch()}>
              Tentar de novo
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => navigate('/app/integrations/whatsapp')}
            >
              Gerenciar
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
