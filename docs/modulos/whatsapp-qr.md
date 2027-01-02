# WhatsApp por QR Code

Terceiro modo de conexão (`mode = QR`), ao lado dos oficiais de [whatsapp.md](whatsapp.md). O número entra como aparelho conectado, igual ao WhatsApp Web, pelo [WAHA](https://waha.devlike.pro) com o motor GOWS, que não usa navegador. O código fica em `backend/app/Modules/WhatsApp/Qr`.

**Não é oficial.** Os Termos do WhatsApp não permitem, e o número pode ser restrito ou banido mesmo com pouco uso. Os freios abaixo reduzem o risco e não o eliminam. A Coexistência continua sendo a recomendação, e a tela diz isso antes do aceite.

## Ligar

1. No `.env`: `WAHA_API_KEY` (`openssl rand -hex 32`) e `waha` em `COMPOSE_PROFILES`.
2. Subir o serviço `waha`. Ele não publica porta: só o PHP fala com ele, e ele entrega os eventos ao nginx pela rede interna.
3. **Super Admin › Integrações › WhatsApp dos escritórios › Conexão por QR Code**: **Testar serviço** e escolher quem pode usar. O padrão é desligado, e a liberação é separada da oficial.

O volume `wahasessions` guarda as chaves dos aparelhos. Perdê-lo obriga a parear todos os números de novo, o que por si aumenta o risco. Quem lê o volume lê as conversas: trate-o como o banco. Ele não entra no backup diário.

A imagem é fixada pelo resumo (`sha256`). O WhatsApp recusa versões antigas (`OUTDATED`), então ela precisa ser atualizada de tempos em tempos: testar com um número secundário antes.

## Pareamento

`POST whatsapp/qr` exige `accepted: true`, guarda quem aceitou e quando (`WhatsAppQrSession` e auditoria) e cria a sessão. A tela consulta `GET whatsapp/qr/{id}` a cada 3 segundos; `POST …/code` troca o QR por um código de oito letras. O número só é conhecido depois da leitura, e aí são conferidos o limite do plano, o uso por outro escritório e a conexão oficial, que tem preferência.

Conta que exige chave de acesso (passkey) não conecta por aqui.

## Freios contra banimento

| Freio | Onde |
| --- | --- |
| Sem modelos, sem disparo e sem resposta automática da IA | `ConnectionService::update`, `InboundService` |
| Uma mensagem por vez no número, com "digitando" proporcional ao texto e intervalo variado | `QrSender` |
| 15 mensagens seguidas sem resposta em uma hora | `SendGuard` |
| Mesmo texto, de 80 caracteres ou mais, em 5 conversas na última hora | `SendGuard` |
| Nenhum envio é repetido sozinho: sem resposta, fica `UNCONFIRMED` | `QrSender` |
| Foto de perfil: uma por minuto, até 200 por dia, com pausa de 12 horas se o WhatsApp reclamar | `QrHistory::photo` |
| Pareamento: até 6 tentativas por hora no escritório | `QrConnection::start` |

O WhatsApp não publica limites para aparelho conectado: os números são do Orvya, escolhidos com folga.

**Escrever primeiro:** desde 29/12/2026, por decisão do dono, o número também inicia conversas (antes, só respondia). Não há modelos, que são da conexão oficial, nem prazo de 24 horas. Ao abrir a conversa, `ConversationsService::qrChat` pergunta ao WhatsApp se o telefone tem conta e qual é o endereço dele, com ou sem o nono dígito. É o uso que mais expõe o número.

**Sem limite de volume:** na mesma data saíram os limites por hora, por dia e de conversas paradas retomadas por dia. Continuam a fila com intervalo, as travas da tabela e a espera quando o próprio WhatsApp restringe o número.

## Restrição e banimento

| Sinal | O que o Orvya faz |
| --- | --- |
| 463: bloqueio para iniciar conversas; 475: cota de conversas novas | Consulta o prazo, avisa os administradores e só deixa responder a quem escreveu nas últimas 24 horas. **Não** reinicia, desconecta nem pareia |
| Banimento, temporário ou não | Para a sessão, sem apagar, mostra o prazo e recusa parear antes dele. Sem prazo informado, 24 horas |
| Conta bloqueada para conferência, versão recusada, recusa sem motivo | Para a sessão e explica o que fazer |
| Aparelho removido no celular | Pede para conectar de novo |
| Queda de rede ou instabilidade do WhatsApp | Nada: o serviço volta sozinho |

A cada 10 minutos, `QrConnection::check` retoma sessão parada, uma vez por conferência, e remove as que não têm dono.

## Eventos e sincronização

`POST /api/v1/webhooks/whatsapp-qr` confere o HMAC SHA-512 com o segredo da própria sessão e usa a mesma fila cifrada dos eventos da Meta.

- **`wamid`:** `<número>:<ID>`, porque o ID se repete quando dois números do escritório estão na mesma conversa.
- **Conversas:** até 6 meses, 1.000 conversas e 300 mensagens em cada uma, em quatro passadas, porque o celular manda o histórico aos poucos.
- **Queda:** quando um número que caiu volta, o que os clientes escreveram nesse tempo vem com o histórico e entra como não lido, com a hora em que foi escrito: a conversa fechada ou adiada volta às caixas, e cada pessoa recebe um aviso só (`InboundService::returning`). Conta apenas o que veio depois da última resposta do escritório, inclusive pelo celular, e até 14 dias atrás. Número desligado pelo próprio escritório volta só com histórico.
- **Arquivos:** os dos últimos 14 dias são baixados sozinhos; os anteriores, quando alguém clica em **Baixar** (`media.onDemand`).
- **Nomes:** os da agenda do celular, relidos de madrugada. Quem nunca conversou com o escritório não vira registro.
- **Fotos de perfil:** em `photoKey`, renovadas a cada 15 dias.
- **Grupos:** desligados por padrão. Ligados depois, trazem só as mensagens novas. Veja abaixo.
- **Bloquear:** vale só no Orvya, que para de avisar e de enviar. O bloqueio de verdade é no celular.

## Grupos

Só neste modo: a conexão oficial não tem grupos. O código fica em `QrGroups` (cópia, avisos e confirmações), `GroupPeople` (nomes e menções) e `GroupsService` (o que se faz no grupo); as rotas, em `GroupsController`.

- **Cópia:** `WhatsAppGroup` guarda descrição, permissões e membros. É lida ao conectar, ao ligar os grupos e de madrugada; os eventos `group.v2.*` a mantêm em dia, e abrir os dados do grupo a confere se passou de 10 minutos. Número conectado antes de 30/12/2026 tem a ligação refeita uma vez para receber esses eventos, sem parear de novo.
- **Nomes:** o do cadastro, o da agenda do celular ou, para quem não está salvo, `~` e o nome do perfil, com o telefone ao lado.
- **Avisos** ("Ana adicionou Bruno"): mensagens do tipo `notice`, que não contam como não lidas nem mudam a prévia. A API só as devolve com `notices=1`, porque os aplicativos antigos não as conhecem.
- **Entregue e lida:** só quando todos receberam ou leram. Cada confirmação fica em `receipts`, e `GET whatsapp/messages/{id}/receipts` diz de quem é.
- **Menções:** o banco guarda `@código`, como o WhatsApp; a API troca pelo nome na leitura e pelo código no envio (`mentions`).
- **Quem pode o quê:** quem cria registros cuida do grupo, dentro do que o WhatsApp deixa o número fazer; tirar o número do grupo pede a permissão de editar registros dos outros.
- **Pedidos para entrar:** só são consultados com a aprovação de novos membros ligada, e a resposta do WhatsApp vale por 3 minutos.
- **Limites do Orvya:** 10 grupos novos e 20 inclusões por hora em cada número, com até 30 pessoas por vez.
- **Criar de novo:** o pedido leva o cabeçalho `Idempotency-Key`, e repeti-lo depois de uma resposta perdida devolve o grupo já criado. Se foi o WhatsApp que não respondeu, não dá para saber se o grupo existe: a mensagem pede para conferir no celular antes de criar outro.

## Cuidados do escritório

- Preferir um número secundário e já usado, nunca um chip novo.
- Não conectar conta com selo de verificação azul: há relatos de restrição na leitura do código.
- Não usar o mesmo número em outro programa não oficial.
- Abrir o WhatsApp no celular pelo menos uma vez por semana. Com 14 dias sem uso, o WhatsApp desconecta os aparelhos.
