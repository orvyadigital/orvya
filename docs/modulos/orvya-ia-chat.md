# Chat do Orvya IA

No app, o chat do Orvya IA abre ao lado da página, numa janela flutuante ou em tela cheia (`/app/captain`). É a mesma conversa nas três: `CaptainAssistant.tsx` escolhe a moldura e `chat/CaptainChat.tsx` monta o resto. Desde 02/01/2027, a pedido do dono, o layout segue o do Operador e o do Conhecimento da Intercom, com os componentes, as cores e os ícones do Orvya.

## Tela cheia

Um bloco só, com o menu (240 px, ajustável) e a conversa separados por uma linha.

- **Menu:** a pesquisa filtra as conversas ali mesmo; depois vêm Novo chat, Habilidades, Documentos e, para administradores, Conhecimento e Configurações. "Conversas" abre a lista inteira, por data.
- **Conversa nova:** a saudação, a caixa no meio e, embaixo dela, os cartões de sugestão: primeiro os da página aberta (`assistant/suggestions.ts`), depois os atalhos. Depois da primeira pergunta, a caixa vai para o pé. Ela é sempre a mesma instância: não perde o texto nem o foco.
- **Resposta:** sem balão. A marca só aparece enquanto ele trabalha, no fim da resposta.
- **Documentos da conversa:** o botão do cabeçalho abre a lista à direita.

Nos painéis, o menu fica no botão "Orvya IA" do cabeçalho.

## Documentos

`chat/DocumentsView.tsx` lista os arquivos e as minutas que o Orvya IA criou nas conversas da própria pessoa. A rota é `GET captain/chat/documents` (`q` busca no título; `page`, 30 respostas por página). Excluir a conversa tira os documentos dela da lista; os que foram salvos continuam em Documentos do Orvya.

## Conhecimento

`knowledge/KnowledgeHub.tsx`, só para administradores (`admin.access`). Cada cartão mostra o que já existe de uma fonte e leva a adicionar ou a gerenciar, nas mesmas telas de Configurações › Orvya IA › Assistente do escritório. As contagens são do assistente padrão, que é quem responde nas conversas. Aberto de um painel, passa para a tela cheia.

**Prévia** (`knowledge/KnowledgePreview.tsx`): pergunta de teste com a base de agora, por `POST captain/playground`. Não fica nas conversas e gasta créditos como no chat. As ferramentas de fora do Orvya só existem aqui, não no chat, e cada chamada espera a confirmação de quem testa (`POST captain/runs/{id}/resume`).
