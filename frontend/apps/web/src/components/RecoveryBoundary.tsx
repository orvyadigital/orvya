import { Component, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Button, ErrorState } from '@orvya/ui';

type Props = { children: ReactNode; onClose?: () => void; navigation?: string };
type State = { failed: boolean; navigation?: string };

export class RecoveryBoundary extends Component<Props, State> {
  override state: State = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  static getDerivedStateFromProps({ navigation }: Props, state: State) {
    return navigation === state.navigation ? null : { failed: false, navigation };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <ErrorState
        title="Não foi possível abrir esta área."
        description="Recarregue para tentar novamente. Alterações não salvas nesta área podem se perder."
        actions={
          <>
            <Button size="sm" onClick={() => window.location.reload()}>
              Recarregar aplicativo
            </Button>
            {this.props.onClose && (
              <Button size="sm" variant="outline" onClick={this.props.onClose}>
                Fechar
              </Button>
            )}
          </>
        }
      />
    );
  }
}

/** Em volta das páginas de uma área: a falha de uma sai da tela na navegação seguinte, sem remontar a que está aberta. */
export function PageBoundary({ children }: { children: ReactNode }) {
  return <RecoveryBoundary navigation={useLocation().key}>{children}</RecoveryBoundary>;
}
