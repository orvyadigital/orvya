import { View } from 'react-native';
import { SkeletonCards } from '@/components/Loading';
import { Banner, EmptyState } from '@/components/States';
import { relative } from '@/lib/format';
import { space } from '@/theme';
import type { ChargeMirror } from './types';

export const Waiting = () => (
  <View style={{ padding: space.lg }}>
    <SkeletonCards />
  </View>
);

export const RestrictedCharges = () => (
  <EmptyState
    illustration="lock"
    title="Acesso restrito"
    description="Você não tem permissão para acessar as cobranças. Solicite ao administrador do escritório."
  />
);

/** Cobranças que podem não ser as de agora: o serviço de cobrança não respondeu, ou ainda estão chegando. */
export function MirrorNotice({ mirror }: { mirror?: ChargeMirror | null }) {
  if (mirror?.problem === 'BUSY')
    return (
      <Banner title="Sincronização em andamento">
        A lista pode estar incompleta e se atualiza sozinha quando terminar.
      </Banner>
    );
  if (mirror?.problem !== 'UNAVAILABLE') return null;
  return (
    <Banner tone="warning" title="Lista sem as últimas mudanças">
      {[
        'Não foi possível consultar o serviço de cobrança agora.',
        mirror.syncedAt && `Mostrando o que foi sincronizado ${relative(mirror.syncedAt)}.`,
        'Puxe para tentar de novo.',
      ]
        .filter(Boolean)
        .join(' ')}
    </Banner>
  );
}

/** A ativação de uma conta é feita no computador; aqui só se explica. */
export const NoChargeAccount = () => (
  <EmptyState
    illustration="charges"
    title="Nenhuma conta emite cobranças"
    description="O administrador do escritório pode ativar as cobranças pelo computador."
  />
);
