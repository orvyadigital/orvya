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
| Só responde: quem nunca escreveu para o número não recebe nada do Orvya | `SendService::windowEndsAt`, `ConversationsService::start` |
| Sem modelos, sem disparo e sem resposta automática da IA | `ConnectionService::update`, `InboundService` |
| Uma mensagem por vez no número, com "digitando" proporcional ao texto e intervalo variado | `QrSender` |
| Por hora e em 24 horas: 30 e 150 na primeira semana; 60 e 300 na segunda; 120 e 800 depois | `SendGuard::STAGES` |
| Conversas paradas há mais de 30 dias retomadas por dia: 3, 6 e 15, nas mesmas faixas | `SendGuard` |
| 15 mensagens seguidas sem resposta em uma hora | `SendGuard` |
| Mesmo texto, de 80 caracteres ou mais, em 5 conversas na última hora | `SendGuard` |
| Nenhum envio é repetido sozinho: sem resposta, fica `UNCONFIRMED` | `QrSender` |
| Foto de perfil: uma por minuto, até 200 por dia, com pausa de 12 horas se o WhatsApp reclamar | `QrHistory::photo` |
| Pareamento: até 6 tentativas por hora no escritório | `QrConnection::start` |

O WhatsApp não publica limites para aparelho conectado: os números são do Orvya, escolhidos com folga.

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
- **Arquivos:** os dos últimos 14 dias são baixados sozinhos; os anteriores, quando alguém clica em **Baixar** (`media.onDemand`).
- **Nomes:** os da agenda do celular, relidos de madrugada. Quem nunca conversou com o escritório não vira registro.
- **Fotos de perfil:** em `photoKey`, renovadas a cada 15 dias.
- **Grupos:** desligados por padrão. Ligados depois, trazem só as mensagens novas.
- **Bloquear:** vale só no Orvya, que para de avisar e de enviar. O bloqueio de verdade é no celular.

## Cuidados do escritório

- Preferir um número secundário e já usado, nunca um chip novo.
- Não conectar conta com selo de verificação azul: há relatos de restrição na leitura do código.
- Não usar o mesmo número em outro programa não oficial.
- Abrir o WhatsApp no celular pelo menos uma vez por semana. Com 14 dias sem uso, o WhatsApp desconecta os aparelhos.
