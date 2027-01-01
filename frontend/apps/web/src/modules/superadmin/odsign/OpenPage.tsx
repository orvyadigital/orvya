import { useEffect } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { useToast } from '@orvya/ui';
import { fromOdsign, odsPath } from './paths';

const NOTICES: Record<string, string> = {
  'acesso-encerrado': 'O acesso de atendimento terminou. Você está de volta ao console.',
};

/**
 * Entrada dos links do ODSign (avisos, e-mails e endereços antigos do Superadmin de lá): `para` é o caminho no ODSign, e a
 * página daqui abre no lugar. Sem página correspondente, abre o Painel do ODSign.
 */
export default function OpenPage() {
  const [params] = useSearchParams();
  const toast = useToast();
  const notice = NOTICES[params.get('aviso') ?? ''];
  useEffect(() => {
    if (notice) toast.info(notice, { id: 'odsign-abrir' });
  }, [notice, toast]);
  return <Navigate to={fromOdsign(params.get('para')) ?? odsPath.home()} replace />;
}
