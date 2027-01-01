import { Badge, Banner, Button, Card, CopyButton } from '@orvya/ui';
import type { ConfirmDetails } from '../../blocks/confirm';
import { Load } from '../../blocks/Load';
import { useOdsAsk } from '../shared/actions';
import { useSystemAccess } from '../system/access';
import { useOdsSystem } from '../system/data';

/** O console continua falando com o ODSign durante a manutenção: é por aqui que ela também se desliga. */
const ON: ConfirmDetails = {
  title: 'Ativar o modo manutenção?',
  body: [
    'Todo o ODSign passa a mostrar a página de manutenção até você desativar: telas, links de assinatura e API. As filas e as tarefas agendadas esperam, e os avisos dos provedores (pagamento, WhatsApp e SMS) são enviados de novo por eles depois.',
    'Este painel continua funcionando, e é por ele que você desativa. Para entrar no app durante a manutenção, use o link que aparece aqui.',
  ],
  confirm: 'Ativar a manutenção',
  danger: true,
};
const OFF: ConfirmDetails = {
  title: 'Desativar o modo manutenção?',
  body: ['O ODSign volta a abrir para todos na hora, e as filas retomam o que esperava.'],
  confirm: 'Desativar a manutenção',
};

/** Modo manutenção do ODSign: liga, desliga e dá o link de quem precisa entrar enquanto isso. */
export function MaintenancePanel() {
  const q = useOdsSystem();
  const { canAct } = useSystemAccess();
  const { askRun, pending } = useOdsAsk();
  return (
    <Load query={q}>
      {({ system: { details, maintenanceUrl } }) => {
        const on = details.maintenance;
        return (
          <Card
            title="Modo manutenção"
            meta={
              <Badge status tone={on ? 'warning' : 'neutral'}>
                {on ? 'Ligado' : 'Desligado'}
              </Badge>
            }
            action={
              canAct && (
                <Button
                  size="sm"
                  variant={on ? 'default' : 'outline'}
                  loading={pending}
                  onClick={() =>
                    void askRun(on ? OFF : ON, 'POST', `/sistema/acao/maintenance-${on ? 'off' : 'on'}`)
                  }
                >
                  {on ? 'Desativar' : 'Ativar'}
                </Button>
              )
            }
          >
            {on && canAct && maintenanceUrl ? (
              <Banner
                tone="warning"
                title="Para entrar no app durante a manutenção"
                action={
                  <CopyButton
                    size="sm"
                    text={maintenanceUrl}
                    label="Copiar o link de acesso"
                    message="Link copiado."
                  />
                }
              >
                Abra o link no aparelho que precisa entrar. Ele vale até a manutenção terminar.
              </Banner>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">
                {on
                  ? 'Clientes e quem está assinando veem a página de manutenção.'
                  : 'Ligado, todos veem a página de manutenção no lugar do app, dos links de assinatura e da API.'}
              </p>
            )}
          </Card>
        );
      }}
    </Load>
  );
}
