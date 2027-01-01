# Claude do escritório

Cada escritório conecta a própria conta do Claude em Configurações › Integrações › Claude (só administradores). A partir
daí, o Orvya IA do escritório responde pelo plano dessa conta. O nome e a marca na conversa continuam os do Orvya IA.

- **Vale para o escritório inteiro:** chat, tarefas, base de conhecimento, triagem das publicações e respostas do WhatsApp.
  Quem conectou o próprio [ChatGPT](chatgpt.md) continua respondido por ele.
- **Não gasta créditos** nem custa à plataforma, e uma falha ou limite da conta não passa a resposta para a chave de API.
- **Ordem das credenciais** (`OfficeAccountService::engine`): conta do escritório, assinatura da plataforma (Super Admin ›
  Orvya IA) e chave de API.
- **Conta recusada:** o token é apagado, a tela mostra "Reconexão necessária" e a pergunta seguinte volta à credencial da
  plataforma e aos créditos do plano.
- **Token ilegível** (`ENCRYPTION_KEY` trocada): a tela e as perguntas pedem para conectar de novo, mas o token fica guardado e
  volta a valer com a chave certa.

## Como a conexão funciona

1. Depois da apresentação e dos passos, "Continuar no Claude" abre a janela e chama `POST /captain/claude/connection/start`. `ClaudeSetup` roda `claude setup-token`
   num terminal falso (`script`), com HOME temporário e ambiente limpo, e devolve o endereço que o CLI mostra.
2. A pessoa autoriza na página do Claude, que mostra um código (`código#estado`). O Claude não devolve o código sozinho ao
   Orvya: ela o cola na tela.
3. `POST /captain/claude/connection/code` manda o código ao mesmo processo, lê o token da saída, confere-o com uma pergunta
   curta e o grava cifrado em `CaptainAccount.claudeTokenEnc`. A tela só recebe os 4 últimos caracteres.

O processo e a pasta somem ao terminar, ao cancelar ou ao começar outra conexão; sozinho, o processo encerra em 15 minutos.
O início e o código precisam chegar ao mesmo contêiner `app`: com mais de uma réplica, seria preciso fixar a sessão nele.

O token vale um ano. Desconectar o apaga do Orvya; para retirar o acesso na Anthropic, use as configurações da conta do Claude.
O símbolo (`public/brand/integrations/claude.svg`) é o arquivo oficial de `claude.ai/favicon.svg`, sem alteração.
