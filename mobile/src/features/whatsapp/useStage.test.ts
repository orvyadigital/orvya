import { act, renderHook } from '@testing-library/react-native';
import type { PickedDocument } from '@/features/documentos/DocumentPicker';
import { setDraft } from './drafts';
import type { Mention } from './mentions';
import { stageContents, useStage, type StageItem } from './useStage';

jest.mock('@/components/Toast', () => ({ useToast: () => ({ warning: jest.fn(), error: jest.fn() }) }));

const fileItem = (name: string, mime: string): StageItem => {
  const file = { uri: `file:///${name}`, name, mime, size: 1000 };
  return { id: file.uri, name, size: file.size, file };
};
const photo = fileItem('fachada.jpg', 'image/jpeg');

describe('o que sai da conferência', () => {
  const contents = (items: StageItem[], captions: string[], people: Mention[] = []) =>
    stageContents(items, (id) => captions[items.findIndex((item) => item.id === id)] ?? '', people);

  it('cada arquivo leva a própria legenda', () => {
    const plan = fileItem('planta.pdf', 'application/pdf');
    expect(contents([photo, plan], [' A fachada. '])).toEqual([
      { kind: 'file', body: 'A fachada.', file: photo.file },
      { kind: 'file', body: '', file: plan.file },
    ]);
  });

  it('o texto escrito com um áudio vai antes, numa mensagem só dele', () => {
    const hearing = fileItem('audiencia.m4a', 'application/octet-stream');
    expect(contents([photo, hearing], ['A fachada.', 'Segue a audiência.'])).toEqual([
      { kind: 'file', body: 'A fachada.', file: photo.file },
      { kind: 'text', body: 'Segue a audiência.' },
      { kind: 'file', body: '', file: hearing.file },
    ]);
  });

  it('vale também para o áudio guardado nos documentos do Orvya', () => {
    const stored: StageItem = {
      id: 'd1',
      name: 'Audiência',
      size: 1000,
      document: {
        id: 'd1',
        kind: 'FILE',
        description: 'Audiência',
        fileName: null,
        mimeType: 'audio/mpeg',
        sizeBytes: 1000,
      },
    };
    expect(contents([stored], ['Segue a audiência.'])).toEqual([
      { kind: 'text', body: 'Segue a audiência.' },
      { kind: 'document', body: '', documentId: 'd1', name: 'Audiência', size: 1000 },
    ]);
  });

  it('num grupo, o texto que marca alguém também vai antes, com a marca', () => {
    const ana = { id: 'p1', name: 'Ana' };
    expect(contents([photo], ['@Ana, veja a fachada.'], [ana])).toEqual([
      { kind: 'text', body: '@Ana, veja a fachada.', mentions: [ana] },
      { kind: 'file', body: '', file: photo.file },
    ]);
    expect(contents([photo], ['Ana, veja a fachada.'], [ana])).toEqual([
      { kind: 'file', body: 'Ana, veja a fachada.', file: photo.file },
    ]);
  });
});

describe('o texto que estava na caixa', () => {
  const pdf = (id: string): PickedDocument => ({
    id,
    kind: 'FILE',
    description: id,
    fileName: `${id}.pdf`,
    mimeType: 'application/pdf',
    sizeBytes: 1000,
  });
  /** A conferência com dois documentos, depois de escrever na caixa. */
  const choose = async (written: string) => {
    setDraft('w1', written);
    const { result } = await renderHook(() => useStage('w1'));
    await act(async () => result.current.addDocuments([pdf('d1'), pdf('d2')]));
    return result;
  };

  it('passa para o arquivo seguinte quando o primeiro é tirado', async () => {
    const stage = await choose('Seguem os documentos.');
    expect(stage.current.captionOf('d1')).toBe('Seguem os documentos.');
    await act(async () => stage.current.remove('d1'));
    expect(stage.current.captionOf('d2')).toBe('Seguem os documentos.');
    expect(stage.current.bearsText).toBe(true);
  });

  it('não entra por cima da legenda de outro arquivo: continua na caixa', async () => {
    const stage = await choose('Seguem os documentos.');
    await act(async () => stage.current.write('d2', 'O contrato.'));
    await act(async () => stage.current.remove('d1'));
    expect(stage.current.captionOf('d2')).toBe('O contrato.');
    expect(stage.current.bearsText).toBe(false);
  });

  it('não sai duas vezes: o arquivo tirado e escolhido de novo volta sem legenda', async () => {
    const stage = await choose('Seguem os documentos.');
    await act(async () => stage.current.remove('d1'));
    await act(async () => stage.current.addDocuments([pdf('d1')]));
    expect(stage.current.captionOf('d2')).toBe('Seguem os documentos.');
    expect(stage.current.captionOf('d1')).toBe('');
  });

  it('levado à mão para outro arquivo, não fica também na caixa', async () => {
    const stage = await choose('Seguem os documentos.');
    await act(async () => stage.current.write('d2', 'Seguem os documentos.'));
    await act(async () => stage.current.write('d1', ''));
    await act(async () => stage.current.remove('d1'));
    expect(stage.current.captionOf('d2')).toBe('Seguem os documentos.');
    expect(stage.current.bearsText).toBe(true);
  });

  it('reescrito para um arquivo, não passa para outro', async () => {
    const stage = await choose('Seguem os documentos.');
    await act(async () => stage.current.write('d1', 'A planta da casa.'));
    await act(async () => stage.current.remove('d1'));
    expect(stage.current.captionOf('d2')).toBe('');
    expect(stage.current.bearsText).toBe(false);
  });

  it('já a legenda escrita para um arquivo sai com ele', async () => {
    const stage = await choose('');
    await act(async () => stage.current.write('d1', 'O contrato.'));
    await act(async () => stage.current.remove('d1'));
    expect(stage.current.captionOf('d2')).toBe('');
  });
});
