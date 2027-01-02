# Chat do Orvya IA

No app, o chat do Orvya IA abre ao lado da página, numa janela flutuante ou em tela cheia (`/app/captain`). É a mesma conversa nas três: `CaptainAssistant.tsx` escolhe a moldura e `chat/CaptainChat.tsx` monta o resto. Desde 02/01/2027, a pedido do dono, o layout segue o do Operador e o do Conhecimento da Intercom, com os componentes, as cores e os ícones do Orvya.

## Tela cheia

Um bloco só, com o menu (240 px, ajustável) e a conversa separados por uma linha.

- **Menu:** a pesquisa filtra as conversas ali mesmo; depois vêm Novo chat, Habilidades, Documentos e, para administradores, Conhecimento e Configurações. "Conversas" abre a lista inteira, por data.
- **Conversa nova:** a saudação, a caixa no meio e, embaixo dela, os cartões de sugestão: primeiro os da página aberta (`assistant/suggestions.ts`), depois os atalhos. Depois da primeira pergunta, a caixa vai para o pé. Ela é sempre a mesma instância: não perde o texto nem o foco.
- **Resposta:** sem balão. A marca só aparece enquanto ele trabalha, no fim da resposta.
- **Documentos da conversa:** o botão do cabeçalho abre a lista à direita.

Nos painéis, o menu fica no botão "Orvya IA" do cabeçalho.

## Resposta longa

Cada resposta do chat vai até 16.000 tokens de saída, com o raciocínio. A que bate no teto fica como interrompida (`STOPPED`), com o aviso em `error` e o rascunho guardado, e não gasta créditos: quem pede para continuar segue dali. As tarefas que precisam do texto inteiro (reescrever, analisar a publicação, resumir o processo, responder no WhatsApp) falham com `CAPTAIN_CUT`, também sem gastar créditos. Só a leitura de um documento da base aproveita a resposta cortada, com as perguntas que chegaram inteiras.

## Mensagem longa

A mensagem vai até 8.000 caracteres. O campo não corta: o texto maior fica inteiro na caixa, com o aviso, e não é enviado. Na web, o de até 30.000 caracteres, que é o que o modelo lê de um arquivo de texto, vira anexo num clique.

## Refazer

Só a última resposta é refeita, e nunca a que já gravou uma alteração. O pedido leva `messageId`, a última mensagem gravada que a tela conhece (a resposta ou, se ela não chegou, a pergunta): se a conversa seguiu em outra aba ou no celular, o servidor recusa e a tela relê a conversa. Os apps já instalados não mandam o campo, e para eles vale a última do servidor. A análise profunda fica guardada com a pergunta e vale também para a resposta refeita.

## Anexos

Até 4 por mensagem e 20 MB juntos: imagem de até 5 MB, PDF de até 10 MB e texto de até 1 MB. A web e o app conferem ao escolher, com as regras de `OfficeChatAttachments`; no app, a foto maior que 1,4 MB vai reduzida.

O envio é multipart: os campos em JSON, em `payload`, e os arquivos em `files` (na base de conhecimento, `file`). O formato antigo, em base64 dentro do JSON, continua aceito por causa dos apps já instalados, mas para em 1,4 MB: o servidor recusa corpo JSON acima de 2 MB.

O arquivo vai ao modelo só com a pergunta dele: nas seguintes, o histórico o cita pelo nome. Do arquivo de texto com mais de 30.000 caracteres vai só o começo, e a resposta avisa. Se a resposta para num cartão de confirmação, a continuação o leva de novo, relido do armazenamento.

## Atividades propostas

O cartão abre o formulário de sempre, preenchido, e só libera o botão quando a resposta termina. Criada a atividade, a proposta guarda o id dela (`PUT captain/chat/messages/{id}/proposals/{position}`): ao reabrir a conversa, na web ou no app, o cartão mostra "Criado", com o link. O app também guarda no aparelho, para o caso de o aviso não chegar ao servidor.

## Documentos

`chat/DocumentsView.tsx` lista os arquivos e as minutas que o Orvya IA criou nas conversas da própria pessoa. A rota é `GET captain/chat/documents` (`q` busca no título; `page`, 30 respostas por página). Excluir a conversa tira os documentos dela da lista; os que foram salvos continuam em Documentos do Orvya.

## Conhecimento

`knowledge/KnowledgeHub.tsx`, só para administradores (`admin.access`). Cada cartão mostra o que já existe de uma fonte e leva a adicionar ou a gerenciar, nas mesmas telas de Configurações › Orvya IA › Assistente do escritório. As contagens são do assistente padrão, que é quem responde nas conversas. Aberto de um painel, passa para a tela cheia.

**Leitura de um documento:** o texto longo vai em partes, e cada uma é cobrada ao terminar. Se a leitura para no meio (créditos, limite de pedidos, queda do servidor), as perguntas da parte lida já entram na base e "Ler de novo" continua dali, sem cobrar de novo; numa releitura, as de antes só saem quando a nova termina. O que não cabe nos 15 minutos de uma volta segue sozinho em outra, até 10 voltas.

A leitura que continua usa o texto já baixado da página, mesmo que ela tenha mudado; a seguinte baixa a página de novo. Cada documento tem uma leitura por vez, e dois pedidos seguidos fazem uma só.

**Prévia** (`knowledge/KnowledgePreview.tsx`): pergunta de teste com a base de agora, por `POST captain/playground`. Não fica nas conversas e gasta créditos como no chat. As ferramentas de fora do Orvya só existem aqui, não no chat, e cada chamada espera a confirmação de quem testa (`POST captain/runs/{id}/resume`).
