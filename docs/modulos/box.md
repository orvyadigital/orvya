# Box

Cada pessoa do escritório conecta a própria conta em Configurações › Integrações › Box, e só ela a usa. Faz o mesmo que o
[Google Drive](google-drive.md) e o [OneDrive](onedrive.md): trazer arquivos nos campos de anexo, guardar documentos e envelopes
concluídos e vincular uma pasta (`BoxFolder`) a cada processo, contato e atendimento. O código veio do ODSign (31/12/2026).

## Como funciona

- O que é igual aos outros está nas classes `Cloud*` de `backend/app/Modules/Drive` e em `modules/drive/services.ts`; o próprio, nas
  `Box*`.
- **Permissão:** `root_readwrite` (ler e gravar arquivos e pastas), que alcança todos os arquivos da pessoa. O Box não tem uma só
  para os escolhidos. Não acrescente nenhuma de administrar a empresa.
- **Janela de escolha:** é a do Orvya, pelo servidor (`POST /box/items`). Ficam de fora os links da web e o que passa do 10.000º item
  de uma pasta, que a pesquisa encontra.
- **PDF:** o Box converte textos, planilhas e apresentações. A primeira vez pode levar alguns segundos: o Orvya espera cerca de 15 e
  depois pede para tentar de novo.
- **Guardar:** até 50 MB. O mesmo arquivo, com o mesmo nome (pelo SHA-1), não vira cópia; um diferente ganha um número. O Box recusa
  emojis no nome: eles saem. Pasta só para ver não pode ser vinculada.
- **Conexão:** OAuth 2.0 por janela, com volta em `/api/v1/box/callback`. Sem PKCE, que o Box não documenta: a volta é conferida pelo
  `state` e pelo segredo. Tokens cifrados em `BoxConnection`. O de renovação é trocado a cada uso e vence com 60 dias parado.
  Desconectar ou conectar de novo retira a permissão anterior no Box, só dessa conexão.

## Configurar (Super Admin › Integrações › Box)

No [Developer Console](https://app.box.com/developers/console), com uma conta da empresa:

1. Crie um aplicativo do tipo Custom App com **User Authentication (OAuth 2.0)**.
2. **Configuration › Application Scopes:** só **Read and write all files and folders stored in Box**.
3. **Configuration › OAuth 2.0 Redirect URIs:** o endereço mostrado no painel.
4. No painel, cole o Client ID e o Client Secret, salve e use Testar conexão.

O teste só confere o Client ID e o segredo: o endereço de retorno e a permissão se provam conectando uma conta. Uma empresa pode
bloquear aplicativos que o administrador do Box dela não liberou, o que ele faz pelo Client ID. As variáveis `BOX_CLIENT_ID` e
`BOX_CLIENT_SECRET` valem mais que o painel.
