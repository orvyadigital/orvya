# Notificações

Avisos no sino, por e-mail e no celular. O código fica em `backend/app/Modules/Alerts` e `frontend/apps/web/src/modules/alerts`; a página completa, em `/app/alerts`.

## Painel do sino

Gaveta de 478 px à direita, com as abas Não lidas, Todas e Lixeira. O filtro "Tipo" é a categoria do aviso. "Selecionar tudo" vale para a aba e o tipo inteiros, também o que ainda não carregou: a ação vai com `scope`, até o aviso mais novo que a pessoa via, para não alcançar o que chegou depois. A escolha um a um vai com `items`, na versão vista (`createdAt`).

## Andamentos

Cada processo tem um aviso só, que guarda todos os andamentos já avisados, e cada audiência reconhecida tem o dela. O andamento novo devolve o aviso do processo às não lidas, e o título conta só os que a pessoa ainda não leu. Essa conta fica gravada no próprio título (`MovementNotifications::title` e `announced`), de onde o push também a lê.

O número no ícone do iPhone soma os escritórios da pessoa. Ele vai em cada push e, com o aplicativo aberto, vem de `GET /alerts/counts`: `unread`, do escritório aberto, mais `otherOffices`.

No celular, a notificação do andamento diz só de que processo ele é: o teor ficaria na tela bloqueada. Ao iPhone, o texto vai pronto do servidor (`PushService::payload`); no Android, o aplicativo o monta com `GET /alerts/{id}`, que traz o vínculo como a lista.

## Lixeira

`Alert.trashedAt` é a data em que a pessoa excluiu o aviso; vazio, o aviso está fora da lixeira. Nada é apagado do banco.

- Excluir também marca como lido. Por isso, contadores, push e o número do ODSign no menu, que olham só `readAt`, não contam a lixeira.
- `GET /alerts` só devolve a lixeira com `trashed=true`; `read-all` e `unread-all` não a alcançam. No aplicativo, a lixeira é uma das opções do filtro de leitura; as versões instaladas antes dela seguem sem ver os excluídos.
- Restaurar devolve o aviso à lista já lido. Marcar como não lido também o tira da lixeira.
- Um andamento novo no mesmo grupo de avisos do processo tira o grupo da lixeira.
