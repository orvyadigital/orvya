import { Button, Checkbox, Icon, IconButton, Modal, type IconName } from '@orvya/ui';
import {
  dropItem,
  isConfigKey,
  neighbor,
  pinItem,
  placeItem,
  type NavKey,
  type NavLayout,
} from './navLayout';

/** Botão só de ícone das linhas, sem fundo nem borda. */
const RowButton = ({
  label,
  icon,
  disabled,
  onClick,
}: {
  label: string;
  icon: IconName;
  disabled?: boolean;
  onClick: () => void;
}) => (
  <IconButton
    label={label}
    variant="ghost"
    size="icon-sm"
    className="no-fill"
    disabled={disabled}
    onClick={onClick}
  >
    <Icon name={icon} />
  </IconButton>
);

/**
 * "Personalizar menu" (o lápis no fim do menu): tudo o que se faz arrastando e nas opções dos itens, também no toque e no
 * teclado. Cada mudança vale na hora.
 */
export default function NavCustomizeModal({
  nav,
  labels,
  onChange,
  onReset,
  onClose,
}: {
  nav: NavLayout;
  /** Nome dos itens que a pessoa pode ver. */
  labels: Partial<Record<NavKey, string>>;
  onChange: (nav: NavLayout) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const shown = (key: NavKey) => !!labels[key];
  // As partes das Configurações que não estão fixadas não ficam na escolha gravada.
  const settings = (Object.keys(labels) as NavKey[]).filter(
    (key) => isConfigKey(key) && !nav.top.includes(key),
  );
  const rows = (keys: NavKey[], pinned: boolean) => {
    const items = keys.filter(shown);
    if (!items.length) return <p className="m-0 text-sm text-muted-foreground">Nenhum item.</p>;
    return (
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {items.map((key) => {
          const label = labels[key]!;
          const move = (step: -1 | 1, name: string, icon: 'arrow-up' | 'arrow-down') => {
            const other = neighbor(nav, key, step, shown);
            return (
              <RowButton
                label={`${name} ${label}`}
                icon={icon}
                disabled={!other}
                onClick={() => other && onChange(dropItem(nav, key, other))}
              />
            );
          };
          return (
            <li key={key} className="flex min-h-9 min-w-0 items-center gap-2">
              <Checkbox
                className="min-w-0 flex-1"
                label={label}
                checked={pinned}
                onCheckedChange={(checked) =>
                  onChange(checked === true ? pinItem(nav, key) : placeItem(nav, key, 'hidden'))
                }
              />
              {pinned && (
                <>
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
          Marque o que fica fixado no menu. O que não estiver marcado continua em “Mais” ou em Configurações.
          No computador, também dá para arrastar os itens no próprio menu.
        </p>
        <section aria-label="Fixados no menu">
          <h3 className="m-0 mb-1 text-sm text-foreground">Fixados no menu</h3>
          {rows(nav.top, true)}
        </section>
        {nav.hidden.some(shown) && (
          <section aria-label="Só em Mais">
            <h3 className="m-0 mb-1 text-sm text-foreground">Só em “Mais”</h3>
            {rows(nav.hidden, false)}
          </section>
        )}
        {settings.length > 0 && (
          <section aria-label="Só em Configurações">
            <h3 className="m-0 mb-1 text-sm text-foreground">Só em Configurações</h3>
            {rows(settings, false)}
          </section>
        )}
      </div>
    </Modal>
  );
}
