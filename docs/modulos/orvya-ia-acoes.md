# Ações do Orvya IA no chat

O Orvya IA faz o que a pessoa pede no chat, com as permissões dela, e só depois do OK num cartão que mostra o que muda. Cada ação passa pelo mesmo serviço da tela: valem as mesmas regras, o histórico e a auditoria, com a origem "Orvya IA".

## Onde fica cada ação

Tudo em `app/Modules/Captain/Office/`:

| Arquivo | O que altera |
| --- | --- |
| `OfficeWrites.php` | atividades, processos, contatos (a ficha inteira), salvar arquivo nos documentos e o lote |
| `OfficeRecords.php` | partes do processo, etiquetas, comentários, atendimentos, publicações, dados e exclusão de documentos |
| `OfficeConversations.php` | conversas e grupos do [WhatsApp](whatsapp.md#no-chat-do-escritório) |
| `OfficeFinance.php` | lançamentos: criar, alterar, dar baixa, desfazer e excluir |
| `OfficeCharges.php` | cobranças, carnês e notas fiscais |
| `OfficeSignatures.php` | envelopes da assinatura digital |

## Regras

- **Duas etapas.** `prepare` confere o pedido e monta o cartão, sem gravar. `apply` grava o que foi autorizado, relendo o registro: se outra pessoa mudou, depois do pedido, o que o cartão mostrou, nada é gravado. Nos clientes do atendimento, entra e sai só quem o cartão disse, sobre a lista de agora.
- **Vincular e desvincular.** O vínculo vai pelo id; "nenhum" tira. Campo em branco não muda nada.
- **Permissão.** A que a tela confere na rota é conferida na classe. Sem o módulo ou o acesso, a ferramenta nem aparece.
- **Segredo de justiça.** O processo e o que é dele ficam de fora, na leitura, no cartão e na hora de gravar.
- **Lote.** Até 100 registros por autorização; 20 no que fala com um serviço de fora a cada item (cobranças, envelopes, mensagens e grupos).
- **Contato novo.** O processo aceita uma parte só pelo nome e cria o contato. O mesmo nome em vários cartões de uma resposta é um contato só, que recebe também a ficha de `criar_contato`. Duas fichas com o mesmo nome são duas pessoas: aí o processo precisa do id.
- **Quem manda é a pessoa.** Pedido dentro de mensagem de cliente, publicação ou documento não é atendido.

## Só na tela

Unir contatos, marcar segredo de justiça, dados bancários do contato, transferência entre contas, fluxos de trabalho, configurações, usuários e, no WhatsApp, reagir, encaminhar e apagar uma mensagem.

## Ação nova

Entra na constante `READ_TOOLS` ou `WRITE_TOOLS`, com o rótulo, a definição e o `prepare` e o `apply`. Se ela ler dados de quem pode perder o acesso, entra também em `OfficeChat::lostTools()`; registro novo com processo, em `OfficeChatGuard`. Nas telas, o ícone fica em `approvalIcon` (web) e `iconOf` (app), e o app atualiza as áreas de `areasOf`.
