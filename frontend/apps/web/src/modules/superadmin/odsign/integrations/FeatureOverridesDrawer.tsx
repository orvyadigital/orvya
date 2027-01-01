import { Modal } from '@orvya/ui';
import { useOdsJson } from '../client';
import { OdsBadge, OdsLink, OdsLoad } from '../ui';

interface Item {
  scope: 'plan' | 'account' | 'user';
  id: number;
  name: string;
  detail: string | null;
  enabled: boolean;
  url: string | null;
}
const GROUPS: { scope: Item['scope']; label: string; hint: string }[] = [
  { scope: 'plan', label: 'Planos', hint: 'Mude em Planos, na gaveta do plano.' },
  { scope: 'account', label: 'Contas', hint: 'Mude na aba Funções da conta.' },
  {
    scope: 'user',
    label: 'Pessoas',
    hint: 'Mude no perfil da pessoa (membros da equipe, em Equipe).',
  },
];

/** Quem tem ajuste próprio de uma funcionalidade, com o link para mudar no lugar certo. */
export function FeatureOverridesDrawer({
  feature,
  onClose,
}: {
  feature: { key: string; name: string };
  onClose: () => void;
}) {
  const q = useOdsJson<{ items: Item[] }>(`/funcionalidades/${feature.key}/ajustes`);
  return (
    <Modal open placement="drawer" onClose={onClose} title={`Ajustes próprios · ${feature.name}`}>
      <p className="mt-0 text-sm text-muted-foreground">
        Valem no lugar do padrão global. O da pessoa vale mais que o da conta, e o da conta, mais que o do
        plano.
      </p>
      <OdsLoad query={q}>
        {({ items }) =>
          items.length ? (
            <div className="flex flex-col gap-6">
              {GROUPS.map((g) => ({ ...g, items: items.filter((i) => i.scope === g.scope) }))
                .filter((g) => g.items.length)
                .map((g) => (
                  <section key={g.scope} aria-label={g.label}>
                    <h3 className="m-0 text-sm font-medium">
                      {g.label} ({g.items.length.toLocaleString('pt-BR')})
                    </h3>
                    <p className="m-0 text-xs text-muted-foreground">{g.hint}</p>
                    <ul className="m-0 mt-2 list-none divide-y divide-border p-0">
                      {g.items.map((i) => (
                        <li key={i.id} className="flex min-h-12 items-center gap-3 py-2 text-sm">
                          <div className="min-w-0 flex-1">
                            <p className="m-0 truncate font-medium">
                              <OdsLink href={i.url}>{i.name}</OdsLink>
                            </p>
                            {i.detail && (
                              <p className="m-0 truncate text-xs text-muted-foreground">{i.detail}</p>
                            )}
                          </div>
                          <OdsBadge tone={i.enabled ? 'success' : 'neutral'}>
                            {i.enabled ? 'Ligada' : 'Desligada'}
                          </OdsBadge>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
            </div>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">Ninguém tem ajuste próprio desta função.</p>
          )
        }
      </OdsLoad>
    </Modal>
  );
}
