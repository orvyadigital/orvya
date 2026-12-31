import { useState } from 'react';
import { Button, Checkbox, Field, Icon, IconButton, Modal, ModalActions, Select, TextInput } from '@orvya/ui';
import {
  dropItem,
  GROUP_NAME_MAX,
  itemsOf,
  MAX_GROUPS,
  moveGroup,
  neighbor,
  pinItem,
  placeItem,
  placeOf,
  removeGroup,
  updateGroup,
  type NavKey,
  type NavLayout,
  type NavPlace,
} from './navLayout';

/** Nome de um grupo do menu: ao criar e ao renomear. */
export function GroupNameModal({
  title,
  initial = '',
  confirmLabel,
  onSave,
  onClose,
}: {
  title: string;
  initial?: string;
  confirmLabel: string;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const value = name.trim();
  return (
    <Modal
      open
      onClose={onClose}
      size="narrow"
      title={title}
      footer={
        <ModalActions onCancel={onClose} confirmLabel={confirmLabel} form="nav-group" disabled={!value} />
      }
    >
      <form
        id="nav-group"
        onSubmit={(event) => {
          event.preventDefault();
          if (!value) return;
          onSave(value);
          onClose();
        }}
      >
        <Field label="Nome do grupo" required>
          <TextInput
            autoFocus
            value={name}
            maxLength={GROUP_NAME_MAX}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

/**
 * "Personalizar menu" (o lápis no fim do menu): tudo o que se faz arrastando e nas opções dos itens, também no toque e no
 * teclado. Cada mudança vale na hora.
 */
export function NavCustomizeModal({
  nav,
  defaults,
  labels,
  onChange,
  onNewGroup,
  onRename,
  onReset,
  onClose,
}: {
  nav: NavLayout;
  /** O padrão da conta: de onde sai o lugar do item fixado de novo. */
  defaults: NavLayout;
  /** Nome dos itens que a pessoa pode ver. */
  labels: Partial<Record<NavKey, string>>;
  onChange: (nav: NavLayout) => void;
  onNewGroup: () => void;
  onRename: (group: { id: string; name: string }) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const shown = (key: NavKey) => !!labels[key];
  const places = [
    { value: 'top', label: 'Fora de grupos' },
    ...nav.groups.map((group) => ({ value: group.id, label: group.name })),
  ];
  const rows = (place: NavPlace) => {
    const items = itemsOf(nav, place).filter(shown);
    if (!items.length) return <p className="m-0 text-sm text-muted-foreground">Nenhum item.</p>;
    return (
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {items.map((key) => {
          const label = labels[key]!;
          const pinned = place !== 'hidden';
          const move = (step: -1 | 1, name: string, icon: 'arrow-up' | 'arrow-down') => {
            const other = neighbor(nav, key, step, shown);
            return (
              <IconButton
                label={`${name} ${label}`}
                variant="ghost"
                size="icon-sm"
                className="no-fill"
                disabled={!other}
                onClick={() => other && onChange(dropItem(nav, key, other))}
              >
                <Icon name={icon} />
              </IconButton>
            );
          };
          return (
            <li key={key} className="flex min-h-9 min-w-0 items-center gap-2">
              <Checkbox
                className="min-w-0 flex-1"
                label={label}
                checked={pinned}
                onCheckedChange={(checked) =>
                  onChange(checked === true ? pinItem(nav, key, defaults) : placeItem(nav, key, 'hidden'))
                }
              />
              {pinned && (
                <>
                  <div className="w-36 shrink-0">
                    <Select
                      aria-label={`Grupo de ${label}`}
                      value={placeOf(nav, key)}
                      options={places}
                      onChange={(event) => onChange(placeItem(nav, key, event.target.value))}
                    />
                  </div>
                  {move(-1, 'Subir', 'arrow-up')}
                  {move(1, 'Descer', 'arrow-down')}
                </>
              )}
            </li>
          );
        })}
      </ul>
    );
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="medium"
      title="Personalizar menu"
      footer={
        <>
          <Button variant="outline" className="mr-auto" onClick={onReset}>
            Restaurar padrão
          </Button>
          <Button onClick={onClose}>Concluir</Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <p className="m-0 text-sm text-muted-foreground">
          Marque o que fica fixado no menu. O que não estiver marcado continua em “Mais”. No computador,
          também dá para arrastar os itens no próprio menu.
        </p>
        <section aria-label="Fora de grupos">
          <h3 className="m-0 mb-1 text-sm text-foreground">Fora de grupos</h3>
          {rows('top')}
        </section>
        {nav.groups.map((group, index) => {
          const above = nav.groups[index - 1];
          const below = nav.groups[index + 1];
          return (
            <section key={group.id} aria-label={group.name}>
              <div className="mb-1 flex min-w-0 items-center gap-1">
                <h3 className="m-0 min-w-0 flex-1 truncate text-sm text-foreground">{group.name}</h3>
                <IconButton
                  label={`Renomear o grupo ${group.name}`}
                  variant="ghost"
                  size="icon-sm"
                  className="no-fill"
                  onClick={() => onRename(group)}
                >
                  <Icon name="edit" />
                </IconButton>
                <IconButton
                  label={`Subir o grupo ${group.name}`}
                  variant="ghost"
                  size="icon-sm"
                  className="no-fill"
                  disabled={!above}
                  onClick={() => above && onChange(moveGroup(nav, group.id, above.id))}
                >
                  <Icon name="arrow-up" />
                </IconButton>
                <IconButton
                  label={`Descer o grupo ${group.name}`}
                  variant="ghost"
                  size="icon-sm"
                  className="no-fill"
                  disabled={!below}
                  onClick={() => below && onChange(moveGroup(nav, group.id, below.id))}
                >
                  <Icon name="arrow-down" />
                </IconButton>
                <IconButton
                  label={`${group.closed ? 'Expandir' : 'Recolher'} o grupo ${group.name}`}
                  variant="ghost"
                  size="icon-sm"
                  className="no-fill"
                  onClick={() => onChange(updateGroup(nav, group.id, { closed: !group.closed }))}
                >
                  <Icon name={group.closed ? 'angle-right' : 'angle-down'} />
                </IconButton>
                <IconButton
                  label={`Desagrupar ${group.name}`}
                  variant="ghost"
                  size="icon-sm"
                  className="no-fill"
                  onClick={() => onChange(removeGroup(nav, group.id))}
                >
                  <Icon name="times" />
                </IconButton>
              </div>
              {rows(group.id)}
            </section>
          );
        })}
        <Button
          variant="outline"
          className="self-start"
          disabled={nav.groups.length >= MAX_GROUPS}
          onClick={onNewGroup}
        >
          <Icon name="plus" aria-hidden />
          Novo grupo
        </Button>
        {nav.hidden.some(shown) && (
          <section aria-label="Só em Mais">
            <h3 className="m-0 mb-1 text-sm text-foreground">Só em “Mais”</h3>
            {rows('hidden')}
          </section>
        )}
      </div>
    </Modal>
  );
}
