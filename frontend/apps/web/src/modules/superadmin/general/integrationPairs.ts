/** O serviço que os dois apps usam: a chave dele no ODSign, o nome e o que faz nos dois. */
interface Shared {
  odsign: string;
  name: string;
  description: string;
}
const drive = (odsign: string, name: string): Shared => ({
  odsign,
  name,
  description: 'Cada pessoa conecta o seu para trazer e guardar arquivos.',
});
const SHARED: Record<string, Shared> = {
  asaas: { odsign: 'asaas', name: 'Asaas', description: 'Cobrança das assinaturas.' },
  smtp: { odsign: 'mail', name: 'E-mail', description: 'Envio dos e-mails.' },
  storage: { odsign: 's3', name: 'Armazenamento', description: 'Onde ficam os arquivos e os documentos.' },
  google: {
    odsign: 'google',
    name: 'Login com Google',
    description: 'Entrada e cadastro com a conta Google.',
  },
  microsoft: {
    odsign: 'microsoft',
    name: 'Login com Microsoft',
    description: 'Entrada e cadastro com a conta Microsoft.',
  },
  'google-drive': drive('google_drive', 'Google Drive'),
  onedrive: drive('onedrive', 'OneDrive'),
  dropbox: drive('dropbox', 'Dropbox'),
  whatsapp: { odsign: 'whatsapp', name: 'WhatsApp', description: 'Mensagens pela API oficial da Meta.' },
  'ads-conversions': {
    odsign: 'google_ads',
    name: 'Conversões de anúncios',
    description: 'Cadastros e vendas enviados às plataformas de anúncios.',
  },
  github: { odsign: 'github', name: 'GitHub', description: 'Repositório do código.' },
};

interface Named {
  name: string;
  description: string;
}
export interface Pair<A, B> extends Named {
  key: string;
  orvya: A | null;
  odsign: B | null;
}

/** Os serviços dos dois apps, um por linha: primeiro os que ambos usam, depois os só do Orvya e os só do ODSign. */
export function pairIntegrations<A extends Named & { key: string }, B extends Named & { type: string }>(
  orvya: A[],
  odsign: B[],
): Pair<A, B>[] {
  const all = orvya.map((a): Pair<A, B> => {
    const shared = SHARED[a.key];
    const b = odsign.find((item) => item.type === shared?.odsign) ?? null;
    const { name, description } = b ? shared : a;
    return { key: `orvya:${a.key}`, name, description, orvya: a, odsign: b };
  });
  const used = new Set(all.map((p) => p.odsign?.type));
  return [
    ...all.filter((p) => p.odsign),
    ...all.filter((p) => !p.odsign),
    ...odsign
      .filter((b) => !used.has(b.type))
      .map((b) => ({
        key: `odsign:${b.type}`,
        name: b.name,
        description: b.description,
        orvya: null,
        odsign: b,
      })),
  ];
}
