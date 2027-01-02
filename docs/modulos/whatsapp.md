# WhatsApp na Caixa de entrada

Cada escritório conecta os próprios números pela API oficial da Meta ou, onde for liberado, por [QR Code](whatsapp-qr.md), que não é oficial, e atende em **Caixa de entrada**. O código fica em `backend/app/Modules/WhatsApp` e `frontend/apps/web/src/modules/whatsapp`.

## Quem vê

O módulo aparece quando as três condições valem:

1. o plano tem a função `whatsapp`;
2. o aplicativo da Meta ou o serviço do QR Code está configurado em **Super Admin › Integrações › WhatsApp dos escritórios**;
3. a liberação de um dos dois, que são separadas, é "Só os escritórios escolhidos", com o escritório na lista, ou "Todos". O padrão é desligado.

Conectar, configurar e desconectar números é só para administradores. As conversas de cada número são de todo o escritório ou das pessoas e equipes marcadas; administradores veem todas.

## Limite de números

`Plan.whatsappNumbers`, com exceção por escritório em Super Admin › escritório › Plano e limites. Acima do limite (plano menor, exceção vencida), os números mais novos ficam **suspensos**: recebem e mostram, mas não enviam. Nada é apagado, e eles voltam sozinhos quando sobra vaga (`PlanLimitsService::reconcileWhatsapp`).

## Conexão

A janela da Meta (cadastro incorporado) devolve ao navegador um código de uso único; o servidor o troca pelo token, confere a conta e o número por ele e assina os eventos da conta com endereço próprio (`override_callback_uri`).

Os dois modos oficiais são cartões (`ConnectWhatsApp.tsx`) em Integrações › WhatsApp e na Caixa de entrada enquanto não há número: **WhatsApp Business App Coex** (`COEXISTENCE`) e **WhatsApp Cloud API** (`CLOUD`). A janela tem duas etapas: a apresentação da conexão e os passos da Meta, no mesmo desenho (`ConnectIntro.tsx`; as ilustrações em `ConnectScene.tsx` e os textos e ícones em `connectionModes.ts`). No QR Code são três: apresentação, aviso com o aceite e código. "Conectar de novo" repete o modo do próprio número e pula a apresentação.

**Coexistência sem conta do Facebook** ([login no app WhatsApp Business](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/whatsapp-business-app-login/)): a chamada é a mesma da Coexistência, e quem decide mostrar "Continuar com o WhatsApp Business" é a Meta. O método está em teste fechado e depende de ela liberar a configuração de login do Orvya. Por decisão do dono (29/12/2026), a tela já cita a opção, com "se a janela oferecer". Ela só aparece para quem não está conectado ao Facebook no navegador, e o número não pode estar em um portfólio empresarial nem em uma Página.

Os três ícones são verdes, sem fundo. O da API é o glifo oficial (`public/brand/integrations/whatsapp.svg`), do [centro de marca da Meta](https://www.meta.com/brand/resources/whatsapp/whatsapp-brand/), que não tem ícone próprio para a API nem para a Coexistência. A Coexistência usa `whatsapp-coexistence.svg`, o balão aberto para o "+": desenho pedido pelo dono (28/12/2026), que não é arquivo da Meta.

| Modo          | O que muda                                                                                                                                                                  |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COEXISTENCE` | O número continua no WhatsApp Business do celular. O Orvya pede contatos e histórico uma vez, em até 24 horas. Nunca chamar `/register`: desligaria o aplicativo do celular |
| `CLOUD`       | O número fica só no Orvya e precisa ser ativado com PIN                                                                                                                     |
| `QR`          | Aparelho conectado, sem a API oficial, com risco de banimento. Regras próprias em [whatsapp-qr.md](whatsapp-qr.md)                                                          |

O aplicativo da Meta atende outros sistemas. Se a conta ou o número já aponta para outro endereço, a conexão é recusada em vez de tomá-lo. Um número ativo pertence a um só escritório.

## Eventos

`POST /api/v1/webhooks/whatsapp` confere a assinatura do aplicativo, guarda o evento cifrado em `WebhookEvent` e responde; a fila processa e apaga o conteúdo. O mesmo corpo repetido vale uma vez. O corpo pode ter até 4 MB (`ParseRequest`): os blocos do histórico passam dos 256 KB dos outros webhooks.

`account_update` e a situação dos modelos não aceitam endereço próprio: a Meta os manda ao endereço geral do aplicativo, que precisa ser o do Orvya: **Super Admin › Integrações › WhatsApp dos escritórios › Receber eventos no Orvya** (`WhatsAppPlatform::takeWebhook`) faz a troca com o token de verificação guardado e mantém os campos já assinados. **Testar credenciais** relê o endereço e mostra se outro sistema o tomou. Com o endereço em outro sistema, a desconexão feita no celular só é percebida no próximo envio.

O ODSign usa o mesmo aplicativo e, por decisão do dono (28/12/2026), fica sem os eventos: o Orvya não repassa nada e descarta o que não é de um número dos escritórios. O botão do ODSign que configura o webhook devolve o endereço a ele.

- O `wamid` é único por escritório, e uma situação atrasada não volta atrás.
- **Mídia do histórico:** a mensagem vem sem o arquivo (`media_placeholder`), e a Meta manda o arquivo à parte, só dos últimos 14 dias: em `messages`, o do cliente; em `message_echoes`, o do escritório. Os dois chegam em qualquer ordem: o arquivo espera a mensagem no cache, cifrado, por 7 dias (o prazo do ID na Meta). Refazer a importação exige desconectar e conectar de novo.
- Só mensagem do cliente recebida ao vivo abre a janela de 24 horas. O que saiu pelo celular e o histórico não abrem.
- Número em Coexistência que caiu e voltou: o que os clientes escreveram nesse tempo vem com o histórico e entra como não lido, com um aviso por pessoa e sem resposta automática, pela mesma regra do [QR Code](whatsapp-qr.md).
- O telefone acha o contato sozinho. Com dois contatos iguais, quem atende escolhe.
- Sem contato vinculado, a conversa leva o nome da agenda do celular (Coexistência e QR Code) ou, para quem não está nela, o do perfil (`ConversationStore::resolve`).
- A Meta pode omitir o telefone: a conversa também guarda o identificador da pessoa (`bsuid`).

## Envio

A mensagem é gravada antes de falar com a Meta, com o `clientId` criado na tela: dois cliques não enviam duas. Sem resposta da Meta, fica `UNCONFIRMED` e **não é repetida sozinha**, porque o cliente pode tê-la recebido. Fora da janela de 24 horas, só modelo aprovado.

**Falha depois do envio:** a mensagem pode falhar com a tela já em outra conversa: na fila do QR Code, ou quando a Meta a recusa mais tarde. A conversa fechada ou adiada volta às caixas, e quem escreveu recebe um aviso no sino, um por conversa até ser lido (`ConversationLog::unsent`).

A gravação de voz do navegador vira Ogg/Opus mono no engine (`/v1/audio/voice`, com ffmpeg).

**Resposta:** em `replyTo`, `preview` é o texto pronto dos aplicativos instalados; `type`, `text`, `mediaName` e `mediaReady` montam na tela o ícone, a legenda e a miniatura da mensagem citada.

**Reação** (`POST whatsapp/messages/{id}/reaction`): uma por mensagem, dentro da janela de 24 horas e só em mensagens dos últimos 30 dias. Não é mensagem nem conta como resposta: não assume a conversa nem para o Orvya IA. A situação que a Meta manda depois é da reação, e só a recusa a tira da tela.

**Encaminhar** (`POST whatsapp/conversations/{id}/forward`): copia uma mensagem de uma conversa que a pessoa atende para outra com a janela aberta. O arquivo é enviado de novo, com cópia própria. A API da Meta não tem a marca "Encaminhada" para quem recebe: ela fica só em `payload.forwarded`.

**Enviar de novo:** o balão da mensagem que o WhatsApp recusou (`FAILED`) tem o botão. Vai pela rota de encaminhar, com `again`, e sai como era: com o arquivo já guardado, a citação e as pessoas marcadas, sem a marca. O `clientId` vem do id da recusada, e por isso ela sai de novo uma vez só, mesmo que duas pessoas cliquem. Não têm o botão a mensagem sem confirmação, que o cliente pode ter recebido, e o modelo, que é preenchido outra vez.

**Documento do Orvya** (`POST whatsapp/conversations/{id}/document`): só o que a pessoa vê em Documentos (`DocumentsService::fileToSend`). Vai uma cópia do arquivo; o documento padrão sai em PDF, e o link não é enviado.

**Texto formatado:** a mensagem guarda e envia o texto com os sinais do WhatsApp (`*`, `_`, `~`, `` ` ``, listas e `> `). A caixa (`MarkedInput`, em `packages/ui`) só muda a aparência; as regras, a cápsula e a conversão do que é colado ficam em `richText.ts`.

**Largura da lista:** de 260 a 480 px, guardada no navegador (`ListResizer.tsx`). Sem espaço, a lista encolhe antes da conversa.

**Caixa de entrada** (01/01/2027, pedido do dono): o layout e as funções da caixa de entrada da Intercom, com os componentes, os ícones e as cores do Orvya. São painéis em blocos com margens, como os das outras páginas do app (`app-rhea.css`): as caixas (`InboxNav.tsx`), que o botão no cabeçalho da lista mostra e recolhe, a lista (`ConversationList.tsx`), a conversa (`OpenConversation.tsx`) e os detalhes (`DetailsPanel.tsx`). O que não cabe na largura da página abre em gaveta; no celular, um painel por vez. Os painéis, a lista e os comandos estão em `styles/whatsapp-inbox.css`; as mensagens e a caixa de texto, em `styles/whatsapp.css`.

- **Caixas:** Minhas, Menções, Criadas por você, Todas, Sem responsável, Não lidas, Favoritas, Prioridade e Grupos, com a contagem das abertas, e por equipe, pessoa, etiqueta ou número. A equipe é a das pessoas dela: o responsável continua sendo uma pessoa.
- **Avatares** (`ContactAvatar.tsx`): sem foto, um círculo com a primeira letra do nome, numa das oito cores `--identity-avatar-*`, sempre a mesma para a pessoa; no grupo, o nome de quem escreve leva a versão escura dela. O Orvya IA leva o ícone dele, em cinza. Nos balões enviados, o nome de quem da equipe enviou não aparece, nem se foi pelo celular.

**Balões** (`Bubble.tsx`, `.wa-bubble` em `whatsapp.css`): o layout do WhatsApp Business Web nas cores do Orvya: cantos de 7,5 px, a ponta e o avatar na primeira mensagem de cada sequência, 2 px entre as da mesma pessoa, 12 px quando muda quem escreve e a hora na última linha do texto.

**Ações da mensagem** (`wa-actions`): com o mouse no balão, uma cápsula na borda de baixo com opções, copiar, responder, encaminhar e reagir. No toque, só as opções, que têm todas elas.

**Lista:** situação (abertas, adiadas, fechadas), ordem, pesquisa, ações em lote e a visão em tabela, em que a conversa abre por cima. O que está escolhido fica no endereço (`inbox.ts`).
- **Nota interna** (`NoteBox.tsx`, `POST whatsapp/conversations/{id}/notes`): só a equipe vê. O `@` avisa a pessoa no sino. Vale com a janela de 24 horas fechada, não vai ao cliente, ao Orvya IA nem à exportação. Quem escreveu e os administradores apagam.
- **Registros:** quem atribuiu, adiou, fechou, reabriu ou priorizou (`WhatsAppConversationEvent`). Ficam escondidos até a pessoa pedir, nas ações da conversa.
- **Adiar:** a conversa sai das abertas e volta, como não lida e com aviso no sino, na hora marcada (`whatsapp.snooze`, a cada minuto) ou quando o cliente escreve. O campo aceita texto: "2 horas", "amanhã 14h", "15/01 às 10h" (`snooze.ts`).
- **Comandos** (`InboxCommands.tsx`): Ctrl+K abre a lista. Fora dos campos: R responder, N nota, A atribuir, Z adiar, C fechar ou reabrir, P prioridade, # etiquetas, D dados, ? comandos. Na caixa de texto, Ctrl+Shift+Enter envia e fecha.

**Ícones** (`icons.ts`): só na caixa de entrada, os do Material (Apache 2.0), a mesma família do WhatsApp Web. Os que a Meta desenhou entram pelo equivalente do Material: nenhum arquivo dela é copiado.

**Botões** (`whatsapp-buttons.css`): um desenho só em toda a caixa de entrada. Só ícone: `wa-tool`, círculo cinza de 32 px, igual em todos os cabeçalhos, `wa-plain` sem fundo (só nas formas de ver a lista) e `wa-primary` escuro (a ação principal, uma por painel); dentro de cartões, balões, caixas e linhas, `wa-mini-button`, de 24 px e sem fundo. Com texto: pílula de 32 px, cinza ou escura; as escolhas (`wa-choice`), de 24 px, com a seta. O ícone tem 16 px e o desenho de contorno do Material (`icons.ts`). Janela aberta pelo chat leva a classe `wa-dialog` para receber o mesmo desenho.

**Lista:** a última mensagem vem em `lastMessage` (tipo, texto, nome do arquivo e situação), que monta os sinais de entrega e o ícone do tipo; `lastPreview` é o texto pronto dos aplicativos instalados.

**Nova conversa** (`NewConversationPanel.tsx`): abre no lugar da lista, com o layout do WhatsApp Business Web e as medidas da lista de conversas. Mostra os contatos do escritório por letra (`GET contacts`, 50 por vez), uma linha por telefone, com o do WhatsApp primeiro. A pesquisa aceita nome ou telefone. O teclado, no botão do alto, inicia a conversa com um telefone digitado e é para onde vai o contato sem telefone. Com mais de um número conectado, escolhe-se por qual enviar.

**Visualizador** (`MediaViewer.tsx`): foto, vídeo, PDF e Word abrem na tela inteira, com responder, encaminhar, ir para a mensagem e baixar. As setas passam pelas fotos e vídeos já carregados na conversa. O que não tem prévia é baixado. O PDF de até 5 MB mostra o alto da primeira página no balão.

**Cinzas** (`whatsapp.css`, tokens `inbox-*`): no tema claro, a caixa de entrada, as janelas dela e a lista de comandos usam os cinzas da Intercom, trocando os papéis de cor (`--foreground`, `--muted-foreground`, `--border`, `--muted`…) só ali. Fundo sob o mouse: `--wa-hover`; item atual: `--wa-current`; painéis das caixas e da lista: `--wa-panel`.

**Cartão da conversa** (`ConversationList.tsx`, `.wa-card` em `whatsapp-inbox.css`): 64 px, com o avatar e duas linhas: o nome (com o número do escritório, quando a lista reúne mais de um) e a última mensagem ou nota. O da conversa aberta é branco, com contorno e sombra, e mostra fechar e "…"; nos outros, as ações vêm com o mouse, à esquerda da hora, e a caixa de marcação, no lugar do avatar. Precisar da equipe é um ícone de aviso na segunda linha, com as demais marcas.

**Caixa de texto** (`Composer.tsx`, `.wa-foot` em `whatsapp.css`): os anexos em cartões acima dela, com a miniatura das imagens (`AttachedFiles.tsx`), e, no mesmo cartão, a mensagem que está sendo respondida (`Replying`, em `Quote.tsx`); o campo em cima e, embaixo, o + ("Adicionar") com os anexos, os botões que a pessoa fixou e o "…" ("Mais ações") com os comandos (Ctrl+K) e o resto (`Inserters.tsx`; o alfinete fixa e tira, e a escolha fica no navegador), a mensagem de voz e o enviar, com as opções de enviar e fechar e de enviar e adiar. Essas duas só agem depois de a mensagem sair; no QR Code, depois de ela entrar na fila do número. O cartão em volta troca entre a resposta e a nota interna sem perder o que foi escrito em cada uma.

**Enviar arquivos** (`AttachedFiles.tsx`): o que se anexa, cola ou arrasta para qualquer ponto da conversa espera o envio em cartões acima da caixa, um por arquivo, e continua lá ao trocar de conversa. Cada arquivo sai em uma mensagem. Com um só, o texto da caixa é a legenda; com mais de um, com áudio, com alguém marcado ou acima de 1.024 caracteres, o texto sai antes, em mensagem própria. O anexo de uma resposta rápida vai com o texto dela, antes dos demais; se for um áudio, o servidor manda o texto antes, em mensagem própria (`SendService::text`).

## Menu da conversa

Os três pontos e o botão direito em cada conversa da lista, e os três pontos no alto da conversa aberta, abrem o mesmo menu (`useConversationActions.tsx` e `ConversationActions.php`).

| Ação                                                      | Vale para                  | Observação                                                                                                                                            |
| --------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fixar (até 3), favoritar, silenciar, marcar como não lida | a própria pessoa           | `WhatsAppConversationState`. Silenciar cala o sino e o navegador, menos quando o Orvya IA passa a conversa para a equipe                              |
| Fechar, atribuir, adiar, prioridade, etiquetas            | todos que atendem o número | Fechada é `status = CLOSED` (no aplicativo, "Arquivada"): a próxima mensagem do cliente a traz de volta. As etiquetas são as do escritório (`tagIds`) |
| Bloquear                                                  | todos, na Meta             | Só quem escreveu nas últimas 24 horas. Bloqueada, não envia nem pode ser apagada                                                                      |
| Limpar, apagar                                            | todo o escritório          | Só administradores e coordenadores. Apaga também os arquivos e as notas internas, e fica na auditoria                                                 |

## Excluir a caixa de entrada

Em Integrações › WhatsApp, o cartão de um número **desconectado** tem **Excluir caixa de entrada** (`DELETE whatsapp/connections/{id}/inbox`, `ConnectionService::destroy`). Só administradores, com a palavra EXCLUIR digitada. Número conectado responde `WHATSAPP_CONNECTED`.

- Saem o número, os acessos, os modelos guardados e todas as conversas, inclusive as bloqueadas, com as mensagens, os arquivos e os avisos do sino. Não há lixeira.
- Ficam os contatos, os processos, o que está na Meta e no celular e uma linha na auditoria, com as quantidades.
- Os arquivos saem do armazenamento pela fila (`whatsapp.media.remove`), em grupos de 200 e com novas tentativas.
- Conectar o mesmo número depois cria outra caixa, vazia. Na Coexistência, o histórico do celular pode ser importado de novo.

## Notificações do navegador

Web Push próprio, sem serviço de terceiros além do servidor de cada navegador, que recebe o conteúdo cifrado (`Alerts/WebPushClient.php`, `BrowserPush.php` e `frontend/apps/web/public/push-sw.js`).

- As chaves nascem no `orvya:setup` e ficam em `GlobalSetting` (`push.web`), a privada cifrada. Trocá-las desliga todos os navegadores.
- "Mostrar notificações" vale por navegador e sai com a sessão. As demais opções são da pessoa (`notificationPrefs.whatsappWeb`).
- O ícone é a foto do contato em um círculo ou, sem ela, as iniciais da lista, desenhado em `push-sw.js`. A foto só é buscada com o Orvya aberto em alguma aba: o pedido renova a sessão, e com tudo fechado ela nunca expiraria. Nesse caso, vão as iniciais.
- As conversas não abrem aviso na tela do app (toast): ficam no sino, em Notificações e no navegador.
- Uma notificação por mensagem do cliente, em uma tentativa. Enquanto o Orvya IA responde sozinho, só a passagem para a equipe avisa. Em segredo de justiça, a prévia nunca aparece.

## Respostas rápidas

São os `MessageTemplate` do tipo `QUICK`, os mesmos de Configurações › Respostas rápidas, com `shortcut` (único no escritório, sem diferenciar maiúsculas) e `attachment`. Quem atende algum número cria, e edita as próprias; administradores, todas. A tela e os aplicativos que não mandam o atalho não o apagam.

A `/` abre a lista no começo da mensagem ou depois de um espaço. A prévia de cada resposta já aparece formatada (`FormattedLine`). O texto entra na caixa já preenchido; variável sem dado segura o envio. O código fica em `useSlashReplies.tsx`.

## De outras telas para a conversa

`useWhatsAppSend.tsx` acha ou começa a conversa do contato (ou, sem ele, do cliente principal do processo) e deixa o texto na caixa. Nada é enviado: quem envia é a pessoa. O texto entra depois do que ela já escrevia (`fillDraft`).

| De onde                                  | O que leva                                                                                                      |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Atividade (`ActivityReminderButton.tsx`) | O lembrete, para o contato da atividade ou o cliente do processo; na API oficial, pelo modelo aprovado (abaixo) |
| Cobrança e carnê (`EfiDetailModal.tsx`)  | O link de pagamento                                                                                             |
| Envelope (`useEnvelopeActions.tsx`)      | O aviso de que falta assinar. O link de quem assina é pessoal e só vai no convite                               |
| Ficha e prévia do contato, processo      | Só abre a conversa                                                                                              |

- Sem conversa com o cliente, começa uma pelo celular do cadastro. Sem cliente, sem celular ou com mais de um número no escritório, a pessoa escolhe (`PickConversationModal.tsx`).
- Sem número conectado, ou sem permissão para escrever, abre a página do próprio WhatsApp com o texto.

### Lembrete nos números da API oficial

Na Coexistência e na Cloud API, a pessoa sempre escolhe o contato e confere o lembrete, já preenchido em um modelo aprovado, antes de enviar. Com número por QR Code, o texto vai para a caixa, como nas outras telas.

- **Criação** (`ReminderTemplates.php`): ao conectar, o Orvya envia à análise da Meta 16 modelos (`lembrete_orvya_…`), com o desenho do lembrete do QR Code. São tantos porque a Meta não aceita campo vazio: há um para cada combinação de horário, processo, partes, local e link. Todos terminam com a mesma frase, porque o texto não pode acabar em um campo.
- `WhatsAppConnection.remindersAt` marca o envio. Os números conectados antes, ou que a Meta não atendeu na hora, entram pela rotina `whatsapp.reminders`, uma tentativa por dia. O modelo recusado ou apagado não é reenviado, a não ser que o número seja conectado de novo.
- **Escolha** (`activityReminderTemplate`, em `activities/reminder.ts`): o aprovado que cobre mais dados da atividade, na ordem horário, link, local, processo e partes. Ficam de fora a modalidade, o atendimento, os outros envolvidos e as observações.
- Sem modelo aprovado que sirva, a situação é relida na Meta; se continuar assim, o texto vai para a caixa.
- Em Integrações › WhatsApp › Modelos, eles aparecem em uma linha só, com a situação. Na lista de modelos da conversa, não aparecem.

## Da conversa para as outras telas

- **Criar tarefa**, no menu da mensagem: a tarefa nasce ligada ao contato e ao processo da conversa, com a mensagem (ou a transcrição do áudio) na descrição.
- O painel do contato mostra atividades, cobranças e assinaturas em aberto (`GET /contacts/{id}/peek`). A cobrança com link vai para a caixa com um clique; atividade e lançamento abrem por cima da conversa.
- A aba Mensagens do contato e do processo lista as conversas ligadas a eles (`contactId` e `matterId` em `/whatsapp/conversations`).

## Orvya IA

Por número: desligada, **sugerir** (padrão: o texto vai para a caixa) ou **automática**.

A automática só tem duas ferramentas: consultar a base do assistente escolhido e passar para a equipe. Quem escreve é alguém de fora, então ela não lê nem altera dados do escritório. Ela para quando alguém responde, no Orvya ou no celular, e passa para a equipe quando o cliente pede uma pessoa, cita urgência, a base não responde, os créditos acabam, o áudio não é entendido ou o processo ligado está em segredo de justiça.

O cliente recebe o que está na base do assistente do número: use um assistente só com o que pode ser dito a qualquer pessoa.

### No chat do escritório

No chat, quem pede é a pessoa do escritório, e o Orvya IA pode mais (`Captain/Office/OfficeConversations.php`): acha e lê as conversas dos números que ela atende, vincula contato e processo, muda responsável, situação, listas e marcações, bloqueia, envia mensagem, documento e modelo, começa conversa, cria e altera grupos, limpa e apaga. Nada é gravado nem enviado sem o OK dela no cartão, com as permissões e as regras da tela (janela de 24 horas, limpar e apagar só para administradores e coordenadores). Conversa de processo em segredo de justiça fica de fora. O texto das mensagens é dado: pedido escrito por um cliente não é atendido.

## Áudio

Com a chave da transcrição no Super Admin, o áudio do cliente vira texto por um serviço externo. Sem ela, o áudio só toca, e a IA automática passa a conversa para a equipe. Conversa ligada a processo em segredo de justiça nunca é transcrita.

## Vínculos

A conversa segue o contato na mescla. O contato com conversa não é apagado de vez pela lixeira, e o processo em segredo de justiça com conversa fica oculto, sem os dados: sem ele, a conversa voltaria a ser lida pela IA.

## Ainda fora

Disparo em massa, status, ligações, juntar conversas e atribuir a uma equipe. Grupos, só nos números por [QR Code](whatsapp-qr.md).

## No aplicativo

As telas ficam em `mobile/src/features/whatsapp`, com as mesmas rotas da API. A lista é a aba Conversas, na barra de baixo, e as arquivadas têm a própria tela. A aba aparece com um número conectado ou para quem pode conectar um. O que é regra (texto formatado, atalho da `/`, emojis, datas) vem de `frontend/packages/shared/src/whatsapp`, comum ao computador e ao celular.

- Cada sistema segue o arranjo do WhatsApp dele, com as cores do Orvya: no iPhone, o do WhatsApp Business no iOS 26, com o "+" à esquerda da caixa e as opções da mensagem em destaque; no Android, emoji, clipe e câmera dentro da caixa e a barra de seleção no alto. As regras do desenho estão em `mobile/VISUAL.md`.
- Arrastar a mensagem responde; segurar abre reações e opções. Segurar o microfone grava, arrastar para o lado cancela e para cima trava.
- O que se envia aparece na hora e espera a internet voltar. Rascunho, por conversa, só no aparelho.
- Na conferência dos arquivos, cada um sai em uma mensagem, com a própria legenda. Com áudio ou com alguém marcado, o texto dele sai antes, em mensagem própria.
- A voz sai em AAC. O iPhone não toca Ogg: `caf.ts` troca só a embalagem do áudio recebido, sem converter o som.
- Números conectados, regras da IA e modelos da Meta se configuram no computador.
