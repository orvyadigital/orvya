# ChatGPT

Cada pessoa do escritório conecta a própria assinatura do ChatGPT em Configurações › Integrações › ChatGPT. Para ela, quem
responde passa a ser o ChatGPT, com o nome e o símbolo dele no lugar dos do Orvya IA.

- **Usa o plano da pessoa:** chat, resumos, textos e respostas sugeridas do WhatsApp. Não gasta créditos do escritório, e um
  erro ou limite dela não passa a resposta para o Orvya IA.
- **Continua com o Orvya IA:** o que roda sozinho (triagem das publicações, resposta automática do WhatsApp), a leitura da base
  de conhecimento e a pesquisa em sites oficiais.
- **O escritório decide:** o interruptor "ChatGPT de cada pessoa", em Configurações › Orvya IA. Quem pode usar a IA é quem pode
  conectar.
- **Histórico:** cada resposta mostra a marca de quem a escreveu, pelo modelo gravado (`ChatgptLlm::engineOf`).
- **Apps móveis:** as respostas vêm do ChatGPT, mas as telas ainda mostram o nome Orvya IA.

## Como funciona

- "Entrar com o ChatGPT": OAuth 2.0 com PKCE por janela (`PersonalOauth`, `usePersonalConnect`), com volta em
  `/api/v1/chatgpt/callback` e `/app/conexao/chatgpt`. Tokens cifrados em `ChatgptConnection`; o de renovação é trocado a cada
  uso, uma renovação por vez. Acesso retirado vira `RECONNECT_REQUIRED`, e o Orvya IA volta a responder.
- `ChatgptLlm` fala com a Responses API com o contrato do `OfficeLlm`. As conversas ficam nos blocos da Messages API: uma
  confirmação pendente pode terminar no outro motor.
- `GET /captain/status` traz `engine` (`orvya` ou `chatgpt`); na tela, `modules/captain/brand.tsx` escolhe nome e marca.

## Configurar (Super Admin › Integrações › ChatGPT)

A OpenAI só libera o uso do plano da pessoa em serviço hospedado para aplicativos que ela aprovou, e o logo do ChatGPT também
depende de autorização dela. Informe o Client ID do aplicativo aprovado e cadastre lá o endereço de volta mostrado no painel. O aplicativo é público
(PKCE): não há segredo. A variável `CHATGPT_CLIENT_ID` vale mais que o painel.
