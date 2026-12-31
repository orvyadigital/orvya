# OneDrive

Cada pessoa do escritório conecta a própria conta da Microsoft, pessoal ou de empresa, em Configurações › Integrações ›
OneDrive, e só ela a usa. Faz o mesmo que o [Google Drive](google-drive.md): trazer arquivos nos campos de anexo, guardar
documentos e envelopes concluídos e vincular uma pasta (`OneDriveFolder`) a cada processo, contato e atendimento. Os dois podem
estar ligados ao mesmo tempo.

## Como funciona

- O que é igual ao Google Drive está nas classes `Cloud*` de `backend/app/Modules/Drive` e em `modules/drive/services.ts`; o
  próprio da Microsoft, nas `OneDrive*`.
- **Permissão:** `Files.ReadWrite`, que alcança os arquivos da própria pessoa. A Microsoft não tem uma só para os escolhidos,
  e as que terminam em `.All` exigem o administrador nas empresas: não acrescente nenhuma.
- **Janela de escolha:** é do Orvya (`OneDrivePicker.tsx`), porque a da Microsoft exige permissões `.All`. Lista pelo servidor
  (`POST /onedrive/items`), sem levar o token ao navegador. Ficam de fora os atalhos para arquivos de outras pessoas e o
  SharePoint.
- **PDF:** a Microsoft converte arquivos do Office de até 2 MB. Acima disso, se a tela só aceita PDF, a janela mostra o arquivo
  desativado e o motivo.
- **Conexão:** OAuth 2.0 com PKCE por janela, com volta em `/api/v1/onedrive/callback`. Tokens cifrados em `OneDriveConnection`.
  Conta de empresa que exige autorização do administrador volta com `aprovacao`; conta sem OneDrive, com `sem-arquivos`.
- **Desconectar** apaga os tokens. A Microsoft não deixa o aplicativo retirar o próprio acesso: a pessoa faz isso em
  `account.live.com/consent/Manage` ou em `myapps.microsoft.com`.

## Configurar (Super Admin › Integrações › OneDrive)

O aplicativo no Microsoft Entra é o mesmo do [login](login-microsoft.md), com as mesmas credenciais (`OneDrivePlatform` só
guarda o interruptor). Nele, em [Microsoft Entra](https://entra.microsoft.com) › Registros de aplicativo:

1. Autenticação, plataforma Web: acrescente o endereço de retorno mostrado no painel do OneDrive.
2. Permissões de API: as delegadas do Microsoft Graph `openid`, `email`, `profile`, `offline_access` e `Files.ReadWrite`.
3. No painel do OneDrive, use Testar conexão e ligue.

Quem só entra com a Microsoft continua vendo apenas a identificação: a permissão dos arquivos é pedida ao conectar o OneDrive.
Um segredo vencido ou removido derruba os dois. Sem a verificação de editor da Microsoft, empresas exigem a autorização do
administrador.
