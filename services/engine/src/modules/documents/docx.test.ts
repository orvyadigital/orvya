import { describe, expect, it } from 'vitest';
import { Document, Header, Packer, Paragraph, TextRun } from 'docx';
import PizZip from 'pizzip';
import { passiveDocx, fillDocx, inspectDocx, DocxReadError, DocxVariablesError } from './docx';
import { replaceBody } from './piece';

const template = () => Packer.toBuffer(new Document({ sections: [{ headers: { default: new Header({ children: [new Paragraph('${Nome_escritório}')] }) }, children: [new Paragraph({ children: [new TextRun({ text: '${Nome_', bold: true }), new TextRun('pessoa} / ${Valor_acordado}')] })] }] }));
describe('gerador DOCX importado da origem', () => {
  it('reconhece variáveis divididas pelo Word e preserva cabeçalho e formatação', async () => {
    const bytes = await template();
    const result = inspectDocx(bytes);
    expect(result.variables).toEqual(expect.arrayContaining(['Nome_pessoa', 'Nome_escritório', 'Valor_acordado']));
    expect(result.custom).toEqual(['Valor_acordado']);
    const generated = new PizZip(await fillDocx(bytes, new Map([['Nome_pessoa', 'Maria & João'], ['Nome_escritório', 'Escritório'], ['Valor_acordado', 'R$ 120,00']]), async () => null));
    const body = generated.file('word/document.xml')!.asText();
    expect(body).toContain('Maria &amp; João');
    expect(body).toContain('R$ 120,00');
    expect(body).toContain('<w:b');
    expect(body).not.toContain('${');
    expect(generated.file('word/header1.xml')!.asText()).toContain('Escritório');
  });
  it('recusa arquivos inválidos, laços e relacionamentos externos ativos', async () => {
    expect(() => inspectDocx(Buffer.from('não é Word'))).toThrow(DocxReadError);
    const loop = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('${#pessoas}${Nome_pessoa}${/pessoas}')] }] }));
    expect(() => inspectDocx(loop)).toThrow(DocxVariablesError);
    const zip = new PizZip(await template());
    const path = 'word/_rels/document.xml.rels';
    zip.file(path, zip.file(path)!.asText().replace('</Relationships>', '<Relationship Id="bad" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" TargetMode="External" Target="https://example.com/image"/></Relationships>'));
    expect(() => inspectDocx(zip.generate({ type: 'nodebuffer' }))).toThrow(DocxReadError);
  });
  it('não lê propriedades herdadas e mantém campos vazios em branco', async () => {
    const bytes = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('${constructor} ${Nome_pessoa}')] }] }));
    const result = new PizZip(await fillDocx(bytes, new Map(), async () => null)).file('word/document.xml')!.asText();
    expect(result).not.toContain('function');
    expect(result).not.toContain('undefined');
    expect(result).not.toContain('${');
  });
  it('caractere de controle no cadastro não impede o documento, e a quebra colada vira quebra de linha', async () => {
    const filled = await fillDocx(await template(), new Map([['Nome_pessoa', 'Linha 1\vLinha\u0002 2 😀\uFFFF']]), async () => null);
    const body = new PizZip(filled).file('word/document.xml')!.asText();
    expect(body).toMatch(/Linha 1<.*<w:br\/>.*Linha 2 😀/s);
    expect(body).not.toMatch(/[\v\u0002\uFFFF]/);
    expect(() => passiveDocx(filled)).not.toThrow();
  });
  it('a peça no timbrado leva a seção atual, e não a antiga de uma mudança ainda não aceita', () => {
    const section = (change: string) => `<w:sectPr w:rsidR="1"><w:pgMar w:top="1418"/>${change}</w:sectPr>`;
    const page = (body: string) => `<w:document><w:body>${body}</w:body></w:document>`;
    const old = '<w:sectPrChange w:id="1" w:author="Ana"><w:sectPr w:rsidR="0"><w:pgMar w:top="720"/></w:sectPr></w:sectPrChange>';
    for (const change of ['', old, '<w:sectPrChange w:id="1" w:author="Ana"/>'])
      expect(replaceBody(page(`<w:p><w:pPr>${section(old)}</w:pPr></w:p><w:p/>${section(change)}`), '<w:p>Peça</w:p>')).toBe(page(`<w:p>Peça</w:p>${section('')}`));
  });
  describe('só pacote Word passivo chega ao conversor', () => {
    const blank = () => Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Contrato')] }] }));
    const edit = async (change: (zip: PizZip) => void) => {
      const zip = new PizZip(await blank());
      change(zip);
      return zip.generate({ type: 'nodebuffer' });
    };
    const types = (zip: PizZip, part: string) => zip.file('[Content_Types].xml', zip.file('[Content_Types].xml')!.asText().replace('</Types>', `${part}</Types>`));
    const rels = 'word/_rels/document.xml.rels';
    const relation = (zip: PizZip, target: string) => zip.file(rels, zip.file(rels)!.asText().replace('</Relationships>', `<Relationship Id="rX" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="${target}"/></Relationships>`));
    const includeField = '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:instrText>INCLUDETEXT "file:///proc/self/environ"</w:instrText></w:r></w:p></w:hdr>';

    it('aceita o pacote gerado normalmente e o devolve como veio', async () => {
      const bytes = await blank();
      expect(passiveDocx(bytes)).toBe(bytes);
    });
    it('recusa pacote sem [Content_Types].xml', async () => {
      const bytes = await edit((zip) => { zip.remove('[Content_Types].xml'); });
      expect(() => passiveDocx(bytes)).toThrow(DocxReadError);
    });
    it('recusa quando o documento principal não é WordprocessingML', async () => {
      const bytes = await edit((zip) => {
        zip.file('[Content_Types].xml', zip.file('[Content_Types].xml')!.asText().replace('wordprocessingml.document.main+xml', 'spreadsheetml.sheet.main+xml'));
      });
      expect(() => passiveDocx(bytes)).toThrow(DocxReadError);
    });
    it.each(['mimetype', 'content.xml', 'META-INF/manifest.xml'])('recusa ODF disfarçado com %s', async (part) => {
      const bytes = await edit((zip) => { zip.file(part, 'application/vnd.oasis.opendocument.text'); });
      expect(() => passiveDocx(bytes)).toThrow(DocxReadError);
    });
    it('analisa a parte alcançada por relação mesmo fora do [Content_Types].xml', async () => {
      const bytes = await edit((zip) => { zip.file('word/oculto.dat', includeField); relation(zip, 'oculto.dat'); });
      expect(() => passiveDocx(bytes)).toThrow(DocxReadError);
      const utf16 = await edit((zip) => { zip.file('word/oculto.dat', Buffer.from(`\uFEFF${includeField}`, 'utf16le')); relation(zip, 'oculto.dat'); });
      expect(() => passiveDocx(utf16)).toThrow(DocxReadError);
    });
    it('não recusa desenho VML antigo nem imagem alcançados por relação', async () => {
      const bytes = await edit((zip) => {
        types(zip, '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>');
        zip.file('word/desenho.vml', '<xml><v:shape><br></v:shape>');
        relation(zip, 'desenho.vml');
        zip.file('word/media/imagem.png', Buffer.from('89504e470d0a1a0a', 'hex'));
      });
      expect(() => passiveDocx(bytes)).not.toThrow();
    });

    it('o documento longo passa; o que tem conteúdo demais é recusado e diz o que fazer', async () => {
      const body = (content: string) => edit((zip) => { const path = 'word/document.xml'; zip.file(path, zip.file(path)!.asText().replace('<w:body>', `<w:body>${content}`)); });
      const long = await body('<w:p w:rsidR="00A1B2C3"><w:pPr><w:spacing w:line="360" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="24"/></w:rPr><w:t>Cláusula do contrato</w:t></w:r></w:p>'.repeat(5000));
      expect(passiveDocx(long)).toBe(long);
      const many = '<w:p/>'.repeat(500_001);
      const refused = [
        await body(many),
        await body(`<w:p><w:r><w:t>${'a'.repeat(25 * 1024 * 1024)}</w:t></w:r></w:p>`),
        // Fora do [Content_Types].xml, a parte grande demais também não passa sem análise.
        await edit((zip) => { zip.file('word/oculto.dat', includeField.replace('<w:p>', `${many}<w:p>`)); relation(zip, 'oculto.dat'); }),
      ];
      for (const bytes of refused) expect(() => passiveDocx(bytes)).toThrow(/Divida o documento em arquivos menores/);
    }, 30_000);

    const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    const external = (type: string, target: string) => `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relationships}/${type}" Target="${target}" TargetMode="External"/></Relationships>`;
    const footerRels = 'word/_rels/footer1.xml.rels';

    it.each(['mailto:contato@escritorio.adv.br', 'MAILTO:contato@escritorio.adv.br?subject=Contato', 'tel:+554133330000', 'https://escritorio.adv.br'])('aceita no rodapé o link %s', async (target) => {
      const bytes = await edit((zip) => { zip.file(footerRels, external('hyperlink', target)); });
      expect(() => inspectDocx(bytes)).not.toThrow();
      expect(passiveDocx(bytes)).toBe(bytes);
    });
    it.each([
      ['hyperlink', 'file:///C:/Contratos/modelo.docx', /link .*: file:\/\/\/C:\/Contratos\/modelo\.docx\. Tire/],
      ['hyperlink', 'javascript:alert(1)', /link/],
      ['image', 'https://example.com/logo.png', /imagem/],
      ['mailMergeSource', 'file:///C:/Modelos/clientes.csv', /mala direta/],
      ['attachedTemplate', 'file:///C:/Modelos/Timbrado.dotx', /ligado a outro arquivo/],
      ['oleObject', 'file:///C:/Modelos/planilha.xlsx', /objeto/],
    ])('recusa no rodapé a relação %s para %s e diz o que tirar', async (type, target, reason) => {
      const bytes = await edit((zip) => { zip.file(footerRels, external(type, target)); });
      expect(() => inspectDocx(bytes)).toThrow(DocxReadError);
      expect(() => inspectDocx(bytes)).toThrow(reason);
    });
    it('descarta a ligação com o modelo .dotx de que o arquivo nasceu', async () => {
      const bytes = await edit((zip) => {
        zip.file('word/settings.xml', `<?xml version="1.0" encoding="UTF-8"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${relationships}"><w:attachedTemplate r:id="rId1"/><w:defaultTabStop w:val="708"/></w:settings>`);
        zip.file('word/_rels/settings.xml.rels', external('attachedTemplate', 'file:///C:\\Modelos\\Timbrado.dotx'));
      });
      expect(() => inspectDocx(bytes)).not.toThrow();
      for (const output of [await fillDocx(bytes, new Map(), async () => null), passiveDocx(bytes)]) {
        const zip = new PizZip(output);
        expect(zip.file('word/_rels/settings.xml.rels')!.asText()).not.toContain('attachedTemplate');
        expect(zip.file('word/settings.xml')!.asText()).not.toContain('attachedTemplate');
        expect(zip.file('word/settings.xml')!.asText()).toContain('defaultTabStop');
        expect(() => passiveDocx(output)).not.toThrow();
      }
    });
    it('no campo de link, as palavras do endereço não contam; nos demais, o campo que lê outro arquivo é recusado', async () => {
      const header = (content: string) => edit((zip) => { zip.file('word/header9.xml', `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p>${content}</w:p></w:hdr>`); });
      const field = (instruction: string) => header(`<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>${instruction}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`);
      const link = ' HYPERLINK "https://escritorio.adv.br/link/import" ';
      const accepted = await field(link);
      expect(() => passiveDocx(accepted)).not.toThrow();
      const refused = [
        await field(' INCLUDETEXT "C:/Modelos/clausula.docx" '),
        await field(' QUOTE LINK '),
        await header(`<w:r><w:instrText>${link}</w:instrText></w:r>`),
      ];
      for (const bytes of refused) expect(() => passiveDocx(bytes)).toThrow(/campo do Word/);
    });
  });
});
