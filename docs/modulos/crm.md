# Kanban

É o nome na tela desde 31/12/2026; no código, nos endereços e nas tabelas ele se chama `crm`.

Quadros das atividades do escritório, uma coluna por status. O código fica em `backend/app/Modules/Crm` e `frontend/apps/web/src/modules/crm`; as telas, em `/app/crm`. As conversas do WhatsApp (`/app/crm/conversas`) têm item próprio no menu, a **Caixa de entrada**, e são de [outro módulo](whatsapp.md).

## Páginas

No menu, **Kanban** abre `/app/crm`, o quadro com todos os tipos, que o filtro "Tipo" separa. **Tarefas**, **Audiências**, **Prazos** e **Eventos** ficam no "Mais" e podem ser fixadas: são o mesmo quadro (`CrmPage`) preso a um tipo, com `types` fixo no pedido: só aparece, conta e se adiciona aquele tipo. Endereços, ordem e textos ficam em `pages.ts`. Os status são os mesmos em todos.

O quadro vai até o fim da janela, sem a página rolar (`data-fill-page`, no `AppShell`). As colunas rolam para os lados pelas setas de cada lado do quadro, a meia altura (`BoardArrows`): cada uma traz inteira para a tela a coluna que vem daquele lado, com o nome e o total dela na dica. São só o ícone, meio transparente, que fica mais nítido conforme o mouse se aproxima; as duas ficam à vista enquanto as colunas não cabem na tela. Dos dois lados, o quadro vai até a borda da página e se apaga em degradê enquanto há mais colunas ali (`data-more-left` e `data-more-right`). O toque, a roda do mouse e o teclado também rolam o quadro. Dentro da coluna, a barra aparece com o ponteiro nela.

## Status e situação

O status do quadro (`ActivityStage`) é do escritório: nome, cor e posição. Cada um pertence a uma situação da atividade (`Activity.status`: a concluir, concluída ou cancelada), e é ela que continua mandando na agenda, nos avisos, nos relatórios e nos aplicativos instalados.

- O quadro nasce no primeiro acesso com A concluir, Em andamento, Aguardando, Concluída e Cancelada.
- Cada situação tem um status padrão. Ele pode mudar de nome, cor e lugar, mas não pode ser excluído.
- A situação só se escolhe ao criar o status. O escritório pode ter até 20.
- Administradores e coordenadores criam, editam, ordenam e excluem. Ao excluir, as atividades passam para o padrão da mesma situação.

## Como a atividade entra no quadro

Nada é copiado: o quadro lê as próprias atividades, com a visibilidade das listas. `Activity.stageId` só vale quando é de um status da mesma situação da atividade; vazio ou de outra situação, vale o padrão. Assim, toda atividade criada (formulário, workflow, recorrência, publicação, Orvya IA ou aplicativo) já aparece, e a concluída que é reaberta volta ao status em que estava. Os registros do processo não entram.

A atividade pode ter contato próprio (`contactId`), sem processo nem atendimento: o nome aparece no cartão ([Contatos](contatos.md)).

A regra está em dois lugares, que mudam juntos: `StagesService::of` (uma atividade) e `BoardService::inStage` (a consulta da coluna).

## Mover

Entre status da mesma situação, só o status muda, e o Histórico registra. Para outra situação, a atividade é concluída, cancelada ou reaberta por `ActivitiesService::setStatus`, com as permissões e os avisos de sempre; a tela abre antes os diálogos de resultado e de motivo.

## Rotas

| Rota | O que faz |
| --- | --- |
| `GET crm/board` | Colunas com a primeira página e o total de cada uma |
| `GET crm/stages/{id}/activities` | Próxima página de uma coluna |
| `GET crm/stages` | Status do escritório, na ordem do quadro |
| `POST crm/stages`, `PUT` e `DELETE crm/stages/{id}` | Cadastro dos status |
| `PATCH crm/stages/reorder` | Ordem das colunas |
| `POST crm/activities/{id}/move` | Leva a atividade a outro status |

O quadro e a coluna aceitam `types`, `people`, `roles`, `q`, `priority`, `due` (`TODAY`, `OVERDUE` ou `UPCOMING`), `sort` e `limit`.

## No aplicativo

`mobile/src/features/quadro`, em `/quadro`: as mesmas colunas, lado a lado, com pesquisa e filtros. Não há arrastar entre colunas: segurar o cartão mostra "Mover para…". O status também muda na tela da atividade.
