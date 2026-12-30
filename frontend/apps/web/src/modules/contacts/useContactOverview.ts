import { useMe } from '@/lib/auth';

/**
 * Visão geral do contato, última interação e contato nas atividades: só quando a API publicada anuncia que as grava. Uma
 * API anterior não manda a chave, e a tela fica como era.
 */
export const useContactOverview = (): boolean => useMe().features?.contactOverview === true;
