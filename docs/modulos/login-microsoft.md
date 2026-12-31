# Entrar com a Microsoft

Entrar, cadastrar o escritório, aceitar convite e ligar a conta em Meu perfil, com contas de empresa (Microsoft 365) e
pessoais (Outlook, Hotmail). Pede só a identificação: nada de e-mail, agenda ou arquivos. O botão aparece quando o aplicativo
está configurado e ligado. Os apps móveis ainda não têm esse botão.

## Como funciona

- OpenID Connect com PKCE, por página inteira: `/api/v1/auth/microsoft/start` e a volta em `/api/v1/auth/microsoft/callback`
  (`MicrosoftOidcService`, `MicrosoftAuthService`). O que é igual ao Google (cookies cifrados, destino seguro, origem do
  cadastro) está em `ProviderFlow`.
- **Quem é a pessoa:** `User.microsoftSub` guarda o diretório e o identificador dela (`tid.oid`), nunca o e-mail. Numa conta de
  empresa, o administrador escreve no e-mail o que quiser.
- **E-mail confirmado:** o das contas pessoais e o das empresas donas do domínio (declaração `xms_edov`). O cadastro e o
  convite dependem dele; entrar numa conta já ligada e ligar com a senha, não.
- **E-mail já cadastrado:** a conta nunca é ligada sozinha. A pessoa entra com a senha e conecta em Meu perfil › Identificação.
- **Erros:** voltam em `?erroMicrosoft=<código>`; os textos estão em `components/MicrosoftSignIn.tsx`.

## Configurar (Super Admin › Integrações › Login com Microsoft)

No [Microsoft Entra](https://entra.microsoft.com), em Registros de aplicativo:

1. Novo registro, para contas de qualquer diretório organizacional e contas pessoais da Microsoft.
2. Autenticação, plataforma Web: o endereço de volta mostrado no painel do Super Admin.
3. Configuração de token, declarações opcionais do token de ID: `email` e `xms_edov`. Sem a segunda, contas de empresa entram e
   conectam, mas não se cadastram. Se ela não estiver na lista, acrescente em Manifesto, em `optionalClaims.idToken`.
4. Certificados e segredos: um novo segredo do cliente. Copie o **valor**, que só aparece uma vez.
5. No painel, informe o ID do aplicativo (cliente) e o segredo, e use Testar conexão.

O segredo vence em até 24 meses. Vencido, ninguém entra com a Microsoft: crie outro antes e troque no painel. As variáveis
`MICROSOFT_CLIENT_ID` e `MICROSOFT_CLIENT_SECRET` valem mais que o painel. O [OneDrive](onedrive.md) usa o mesmo aplicativo.
