import { describe, expect, it } from 'vitest';
import { formatOf, isDriveUrl, pickerMimeTypes } from './formats';

const GOOGLE_DOC = 'application/vnd.google-apps.document';
const GOOGLE_SHEET = 'application/vnd.google-apps.spreadsheet';

describe('formatos do Google Drive', () => {
  it('sem restrição, a janela mostra tudo', () => {
    expect(pickerMimeTypes()).toEqual([]);
    expect(pickerMimeTypes('.pdf,.p7s')).toEqual([]);
  });
  it('mostra os documentos do Google que o campo consegue receber', () => {
    expect(pickerMimeTypes('.pdf')).toEqual(expect.arrayContaining(['application/pdf', GOOGLE_DOC]));
    expect(pickerMimeTypes('.xlsx,.csv')).toContain(GOOGLE_SHEET);
    expect(pickerMimeTypes('.xlsx,.csv')).not.toContain(GOOGLE_DOC);
  });
  it('converte em PDF quando a tela pede ou não aceita o formato do Office', () => {
    expect(formatOf(GOOGLE_DOC)).toBe('office');
    expect(formatOf(GOOGLE_DOC, '.pdf,.docx')).toBe('office');
    expect(formatOf(GOOGLE_DOC, '.pdf,.docx', true)).toBe('pdf');
    expect(formatOf(GOOGLE_DOC, '.pdf')).toBe('pdf');
    expect(formatOf('application/pdf', '.pdf')).toBe('office');
  });
  it('reconhece só os endereços do Google', () => {
    expect(isDriveUrl('https://docs.google.com/document/d/1')).toBe(true);
    expect(isDriveUrl('https://drive.google.com.exemplo.com/1')).toBe(false);
    expect(isDriveUrl(null)).toBe(false);
  });
});
