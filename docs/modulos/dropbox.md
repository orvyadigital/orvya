# Dropbox

Cada pessoa do escritório conecta a própria conta em Configurações › Integrações › Dropbox, e só ela a usa. Faz o mesmo que o
[Google Drive](google-drive.md) e o [OneDrive](onedrive.md): trazer arquivos nos campos de anexo, guardar documentos e envelopes
concluídos e vincular uma pasta (`DropboxFolder`) a cada processo, contato e atendimento. O código veio do ODSign (31/12/2026).

## Como funciona

- O que é igual aos outros está nas classes `Cloud*` de `backend/app/Modules/Drive` e em `modules/drive/services.ts`; o próprio, nas
  `Dropbox*`.
- **Permissões:** `account_info.read`, `files.metadata.read`, `files.content.read` e `files.content.write`, que alcançam todos os
  arquivos da pessoa. O Dropbox não tem uma só para os escolhidos. Sem as quatro, a conexão não é aceita.
- **Janela de escolha:** é a do Orvya, pelo servidor (`POST /dropbox/items`). Ficam de fora os documentos do Paper e do Google
  guardados no Dropbox, que não se baixam, e as pastas da equipe do Dropbox Business.
- **PDF:** o Dropbox converte textos e apresentações. Planilhas, não: onde só cabe PDF, elas não aparecem.
- **Guardar:** até 150 MB. O mesmo arquivo, com o mesmo nome, não vira cópia; um diferente ganha um número. Pasta compartilhada só
  para ver não pode ser vinculada.
- **Conexão:** OAuth 2.0 com PKCE por janela, com volta em `/api/v1/dropbox/callback`. Tokens cifrados em `DropboxConnection`. O
  acesso não vence com o tempo. Desconectar ou conectar de novo retira a permissão anterior no Dropbox, só dessa conexão.

## Configurar (Super Admin › Integrações › Dropbox)

No [App Console](https://www.dropbox.com/developers/apps), com uma conta da empresa:

1. **Create app:** Scoped access e **Full Dropbox** (o tipo App folder só vê a própria pasta).
2. **Permissions:** marque as quatro permissões e grave com **Submit**, antes de alguém conectar.
3. **Settings › OAuth 2 › Redirect URIs:** o endereço mostrado no painel.
4. No painel, cole a App key (Client ID) e o App secret (Client Secret), salve e use Testar conexão.
5. **Settings › Apply for production:** o aplicativo novo aceita 50 pessoas. Peça a aprovação antes de chegar lá.

O teste só confere a chave e o segredo: o endereço de retorno e as permissões se provam conectando uma conta. As variáveis
`DROPBOX_CLIENT_ID` e `DROPBOX_CLIENT_SECRET` valem mais que o painel.
