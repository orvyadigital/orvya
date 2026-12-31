# Contatos

Cadastro das pessoas e empresas do escritório e tudo o que se faz com elas. O código fica em `backend/app/Modules/Contacts` e `frontend/apps/web/src/modules/contacts`.

## Quando aparece

A Visão geral, a coluna **Última interação**, a ordenação, o filtro **Sem interação** e o campo Contato das atividades só aparecem quando a API manda `features.contactOverview` (`useContactOverview.ts`). Uma API anterior não grava nem lê esses dados, e a tela fica como era.

## Lista

- **Prévia** (botão que surge depois do nome, com o mouse na linha, ou botão direito): abre uma gaveta com as ações rápidas e o que está em aberto, sem sair da lista (`ContactPreview.tsx`).
- **Última interação**: a data mais recente entre WhatsApp, e-mail e anotação de atendimento, conforme o que a pessoa pode ver (`ContactTimeline::interactions`). Quem nunca falou com o escritório fica no fim, nas duas ordens.
- **Sem interação**: há 30, 90 ou 180 dias, ou nunca. Quem nunca interagiu entra em todos.
- `sort` aceita `name`, `createdAt` e `lastInteractionAt`, com `:asc` ou `:desc`; a resposta traz `sorts` com o que a API sabe ordenar.
- **Exportar** baixa a planilha com os filtros da tela.

## Ficha

Três colunas, em todas as abas (`ContactDetailPage.tsx`):

- **Esquerda** (`ContactSidebar.tsx`): o cartão do contato, com o menu **Ações**, os meios de contato, as etiquetas e as ações rápidas (inclusive **Etiquetar**), e o **Sobre este contato**, com o essencial do cadastro (some na aba Cadastro, que já mostra tudo).
- **Meio**: as abas. A Visão geral traz o resumo do Orvya IA e a linha do tempo.
- **Direita** (`ContactOpenItems.tsx`): o que está em aberto (conversa do WhatsApp, atividades, processos, atendimentos, cobranças e assinaturas), em cartões recolhíveis com o **Adicionar**. A coluna começa escondida; o botão no fim das abas a mostra e esconde.

O navegador lembra os cartões recolhidos e a coluna escondida (`lib/storedFlag.ts`). A disposição segue a largura da página, não a da tela: em página estreita, a coluna da direita vai para baixo da esquerda e, no celular, tudo fica numa coluna só. Nas abas com tabela, isso acontece abaixo de 1600 px.

## Linha do tempo

A linha do tempo (`GET /contacts/{id}/timeline`) junta conversas do WhatsApp (uma entrada por dia), mensagens enviadas, anotações de atendimento, atividades concluídas, documentos, cobranças e pagamentos, assinaturas e comentários. Aceita `types`, `q`, `cursor` e `limit`. Cada item segue a visibilidade do módulo dele: quem não vê o financeiro não vê cobranças, e `types` na resposta diz o que a pessoa pode filtrar. Atividade em aberto não entra na linha: aparece ao lado, como o que falta fazer.

## Contato na atividade

`Activity.contactId` liga a tarefa ou o evento direto ao contato, sem processo nem atendimento. O filtro `contactId` de `/activities` devolve as ligadas a ele, aos atendimentos dele e aos processos em que é cliente. Na mescla, a atividade segue o contato que fica; contato com atividade não é apagado de vez pela lixeira.

## Ligações com o WhatsApp

Veja [WhatsApp na Caixa de entrada](whatsapp.md#de-outras-telas-para-a-conversa).
