# Contatos

Cadastro das pessoas e empresas do escritório e tudo o que se faz com elas. O código fica em `backend/app/Modules/Contacts` e `frontend/apps/web/src/modules/contacts`.

## Quando aparece

A Visão geral, a coluna **Última interação**, a ordenação, o filtro **Sem interação** e o campo Contato das atividades só aparecem quando a API manda `features.contactOverview` (`useContactOverview.ts`). Uma API anterior não grava nem lê esses dados, e a tela fica como era.

## Menu e segmentos

O módulo usa o menu secundário do app (`ContactsLayout.tsx`, sobre `components/SideNav.tsx`), no método da Intercom, em todas as páginas: lista, ficha, cadastro, mesclagem e duplicados.

- **Todos os contatos**, **Pessoas** e **Empresas**, cada grupo com Todas, Clientes e Contatos. As quantidades vêm de `GET /contacts/segments`; o **+** do grupo já abre o cadastro no tipo certo (`/app/contacts/new?kind=COMPANY`).
- **Segmentos salvos**: os filtros, a ordem e as colunas da lista, guardados com um nome pela API de visões (`/saved-views`, módulo `CONTACTS`, em `segments.ts`). Cada pessoa tem os seus; quem administra também pode mostrar um segmento ao escritório todo. A pesquisa e a página não são salvas.
- O segmento aberto fica em `view` no endereço. Com os filtros dele alterados, a lista oferece **Salvar alterações** (a quem o criou) e **Salvar como novo segmento**; renomear e excluir ficam no **⋮** do cabeçalho.
- **No app do celular**, os segmentos são abas da lista. O app diz em `supports` os filtros novos que já aplica (`ViewTabs.tsx`), e a API deixa de fora o segmento com um filtro que ele não conhece, em vez de a aba abrir com contatos a mais. Hoje isso vale para `kind`, nas versões publicadas antes dele.
- **Possíveis duplicados** e **Lixeira** ficam no fim do menu.

## Lista

- **Pesquisa**: a lupa do menu abre o campo no lugar do título; com o menu recolhido, ela vai para o cabeçalho.
- **Filtros** (`FilterPills`): só os aplicados aparecem, cada um na própria pílula; **Adicionar filtro** lista os outros. `kind` separa pessoas (`PERSON`) de empresas (`COMPANY`), também na planilha exportada. A etiqueta que um segmento guarda e já foi excluída aparece como "etiqueta removida", com o **×** para tirá-la.
- **Seleção**: o avatar da linha dá lugar à caixa quando o mouse ou o foco está nela e, com algo selecionado, em todas (`rowAvatar`, em `Table`). No toque, a caixa fica sempre à vista.
- **Prévia** (botão que surge depois do nome, com o mouse na linha, ou botão direito): abre uma gaveta com as ações rápidas e o que está em aberto, sem sair da lista (`ContactPreview.tsx`).
- **Última interação**: a data mais recente entre WhatsApp, e-mail e anotação de atendimento, conforme o que a pessoa pode ver (`ContactTimeline::interactions`). Quem nunca falou com o escritório fica no fim, nas duas ordens.
- **Sem interação**: há 30, 90 ou 180 dias, ou nunca. Quem nunca interagiu entra em todos.
- `sort` aceita `name`, `createdAt` e `lastInteractionAt`, com `:asc` ou `:desc`; a resposta traz `sorts` com o que a API sabe ordenar.
- **Exportar** baixa a planilha com os filtros da tela e todos os telefones, e-mails e endereços. O primeiro de cada um fica nas colunas que a importação reconhece; os outros vão no fim.

## Ficha

No método da Intercom (`ContactDetailPage.tsx`):

- **Cabeçalho** (`ContactHero`, em `ContactSidebar.tsx`): avatar, nome, selo e o essencial; à direita, o **⋮** (editar, cadastro completo, histórico e excluir), o **Adicionar**, com tudo o que se cria a partir do contato, e a **Nova conversa**, quando há WhatsApp conectado.
- **Esquerda** (`ContactDetails`): os detalhes do cadastro e as etiquetas, em cartões.
- **Meio**: um assunto por vez, escolhido no botão (Visão geral, Cadastro, Documentos, Processos…), com a quantidade de cada um na lista. Cada assunto tem o próprio endereço (`/app/contacts/:id/:tab`). A Visão geral traz o resumo do Orvya IA e a linha do tempo.
- **Direita** (`ContactOpenItems.tsx`): o que está em aberto (conversa do WhatsApp, atividades, processos, atendimentos, cobranças e assinaturas), em cartões recolhíveis com o **Adicionar**. A coluna começa escondida; o botão no fim da linha do meio a mostra e esconde.

O navegador lembra os cartões recolhidos e a coluna escondida (`lib/storedFlag.ts`). A disposição segue a largura da página, não a da tela: em página estreita, a coluna da direita vai para baixo da esquerda e, no celular, tudo fica numa coluna só. Nos assuntos com tabela, isso acontece abaixo de 1280 px.

## Linha do tempo

A linha do tempo (`GET /contacts/{id}/timeline`) junta conversas do WhatsApp (uma entrada por dia), mensagens enviadas, anotações de atendimento, atividades concluídas, documentos, cobranças e pagamentos, assinaturas e comentários. Aceita `types`, `q`, `cursor` e `limit`. Cada item segue a visibilidade do módulo dele: quem não vê o financeiro não vê cobranças, e `types` na resposta diz o que a pessoa pode filtrar. Atividade em aberto não entra na linha: aparece ao lado, como o que falta fazer.

## Contato na atividade

`Activity.contactId` liga a tarefa ou o evento direto ao contato, sem processo nem atendimento. O filtro `contactId` de `/activities` devolve as ligadas a ele, aos atendimentos dele e aos processos em que é cliente. Na mescla, a atividade segue o contato que fica; contato com atividade não é apagado de vez pela lixeira.

## Ligações com o WhatsApp

Veja [WhatsApp na Caixa de entrada](whatsapp.md#de-outras-telas-para-a-conversa).
