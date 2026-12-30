import { createContext, use } from 'react';

/**
 * Como os campos de dentro aparecem: cada um num bloco com o rótulo em cima, como em todo formulário; em linhas de um cartão,
 * com o rótulo ao lado (`row`); ou sem rótulo à vista, dividindo a linha com outro (`bare`). Ver `FieldCard`.
 */
type FieldLook = 'block' | 'row' | 'bare';

export const FieldLookContext = createContext<FieldLook>('block');
export const useFieldLook = () => use(FieldLookContext);
