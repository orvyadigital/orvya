# Google Drive

Cada pessoa do escritório conecta a própria conta em Configurações › Integrações › Google Drive, e só ela a usa.

- **Trazer arquivos:** todo campo de anexo (`FileDrop`) e os menus de anexo do WhatsApp e do Orvya IA oferecem "Escolher no
  Google Drive". Documentos do Google saem em Word, Excel ou PowerPoint; em PDF, quando a tela só aceita PDF e nas
  assinaturas digitais.
- **Sem a conta conectada:** nos campos e menus de anexo, a opção não aparece. Nos botões de salvar e na pasta, aparece
  bloqueada, sem cor e com o cadeado, e o clique abre a conexão.
- **Guardar:** documentos e envelopes concluídos têm "Salvar no Google Drive". Vão para a pasta do processo, do atendimento
  ou do contato, nessa ordem; sem pasta, ou sem acesso a ela, para Meu Drive. O de processo restrito ou em segredo de justiça
  só usa a pasta do próprio processo ou atendimento, nunca a do contato.
- **Pasta:** processo, contato e atendimento têm uma (`GoogleDriveFolder`), vinculada e trocada por quem pode editar a ficha.
  É só o vínculo: excluir o cadastro ou desvincular não mexe no Google Drive. Na mescla de contatos, fica a do mantido.

## Como funciona

- Escopos `drive.file` (gravar) e `drive.readonly` (a janela de escolha do Orvya lista as pastas pelo servidor, em `POST /drive/items`). A leitura é permissão restrita: fora do teste, o Google exige verificar o aplicativo. Contas conectadas antes precisam conectar de novo. Drives compartilhados não aparecem como pasta, só pela pesquisa.
- OAuth 2.0 com PKCE por janela (`PersonalOauth`, `usePersonalConnect`), com volta em `/api/v1/drive/callback` e
  `/app/conexao/google-drive`. Tokens cifrados em `GoogleDriveConnection`; acesso retirado vira `RECONNECT_REQUIRED`.
- A janela de escolha é o Google Picker, que recebe um token de curta duração.

## Configurar (Super Admin › Integrações › Google Drive)

No Google Cloud: ativar a Google Drive API e a Google Picker API; criar o cliente OAuth "Aplicativo da Web" com os endereços
mostrados no painel; criar a chave de API restrita ao site e a `https://docs.google.com`; publicar a tela de consentimento
(em teste, a conexão vence em 7 dias). As variáveis `GOOGLE_DRIVE_*` valem mais que o painel.
