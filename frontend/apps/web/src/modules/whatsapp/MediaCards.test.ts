import { expect, it } from 'vitest';
import { fileKind, photoBox } from './MediaCards';

it('a foto deitada ocupa a largura toda; a em pé fica estreita e para em 338 px', () => {
  expect(photoBox(1600, 800)).toEqual({ width: 330, height: 165 });
  expect(photoBox(900, 1600)).toEqual({ width: 240, height: 338 });
  expect(photoBox(2000, 200)).toEqual({ width: 330, height: 83 });
  expect(photoBox(0, 0)).toEqual({ width: 330, height: 186 });
});

it('tipo do arquivo pela extensão', () => {
  expect(fileKind('Contrato final.pdf')).toBe('PDF');
  expect(fileKind('sem extensão')).toBeUndefined();
});
