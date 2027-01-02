import type { Mention } from './mentions';
import { stageContents, type StageItem } from './useStage';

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
