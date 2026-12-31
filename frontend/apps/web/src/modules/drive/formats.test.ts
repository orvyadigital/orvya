import { describe, expect, it } from 'vitest';
import { boxFormat, driveOfUrl, dropboxFormat, formatOf, oneDriveFormat, pickerMimeTypes } from './formats';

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
});

describe('formatos do OneDrive', () => {
  const docx = { name: 'Petição.DOCX', mimeType: 'application/x', size: 1000 };
  const pdf = { name: 'Contrato.pdf', mimeType: 'application/pdf', size: 1000 };
  it('esconde o que a tela não aceita', () => {
    expect(oneDriveFormat(pdf)).toBe('office');
    expect(oneDriveFormat(pdf, '.pdf')).toBe('office');
    expect(oneDriveFormat(pdf, 'image/*')).toBeNull();
    expect(oneDriveFormat({ name: 'foto', mimeType: 'image/png' }, 'image/*')).toBe('office');
    expect(oneDriveFormat(docx, '.p7s')).toBeNull();
  });
  it('converte em PDF quando a tela pede ou não aceita o formato do Office', () => {
    expect(oneDriveFormat(docx, '.pdf,.docx')).toBe('office');
    expect(oneDriveFormat(docx, '.pdf,.docx', true)).toBe('pdf');
    expect(oneDriveFormat(docx, '.pdf')).toBe('pdf');
    expect(oneDriveFormat(pdf, '.pdf', true)).toBe('office');
  });
  it('grande demais para converter, vai como é se a tela aceitar', () => {
    const big = { ...docx, size: 5_000_000 };
    expect(oneDriveFormat(big, '.pdf,.docx', true)).toBe('office');
    expect(oneDriveFormat(big, '.pdf')).toBe('pdf');
  });
});

describe('formatos do Dropbox e do Box', () => {
  const file = (name: string, size = 1000) => ({ name, mimeType: 'application/x', size });
  it('o Dropbox converte textos e apresentações em PDF, e não planilhas', () => {
    expect(dropboxFormat(file('Petição.docx'), '.pdf')).toBe('pdf');
    expect(dropboxFormat(file('Slides.pptx'), '.pdf')).toBe('pdf');
    expect(dropboxFormat(file('Custas.xlsx'), '.pdf')).toBeNull();
    expect(dropboxFormat(file('Custas.xlsx'), '.pdf,.xlsx', true)).toBe('office');
  });
  it('o Box converte também as planilhas, de qualquer tamanho', () => {
    expect(boxFormat(file('Custas.xlsx', 5_000_000), '.pdf')).toBe('pdf');
    expect(boxFormat(file('Petição.docx', 5_000_000), '.pdf,.docx', true)).toBe('pdf');
    expect(boxFormat(file('Petição.docx'), '.pdf,.docx')).toBe('office');
  });
});

it('reconhece de qual serviço é o endereço', () => {
  expect(driveOfUrl('https://docs.google.com/document/d/1')).toBe('google-drive');
  expect(driveOfUrl('https://onedrive.live.com/?id=1')).toBe('onedrive');
  expect(driveOfUrl('https://escritorio-my.sharepoint.com/personal/x')).toBe('onedrive');
  expect(driveOfUrl('https://escritorio.sharepoint.com/sites/x')).toBeNull();
  expect(driveOfUrl('https://www.dropbox.com/home/Clientes?preview=a.pdf')).toBe('dropbox');
  expect(driveOfUrl('https://app.box.com/file/1')).toBe('box');
  expect(driveOfUrl('https://escritorio.app.box.com/folder/1')).toBe('box');
  expect(driveOfUrl('https://outrobox.com/file/1')).toBeNull();
  expect(driveOfUrl('https://drive.google.com.exemplo.com/1')).toBeNull();
  expect(driveOfUrl(null)).toBeNull();
});
