# Contatos

Cadastro das pessoas e empresas do escritório e tudo o que se faz com elas. O código fica em `backend/app/Modules/Contacts` e `frontend/apps/web/src/modules/contacts`.

## Quando aparece

A Visão geral, a coluna **Última interação**, a ordenação, o filtro **Sem interação** e o campo Contato das atividades só aparecem quando a API manda `features.contactOverview` (`useContactOverview.ts`). Uma API anterior não grava nem lê esses dados, e a tela fica como era.

## Lista

- **Prévia** (olho na linha ou botão direito): abre uma gaveta com as ações rápidas e o que está em aberto, sem sair da lista (`ContactPreview.tsx`).
- **Última interação**: a data mais recente entre WhatsApp, e-mail e anotação de atendimento, conforme o que a pessoa pode ver (`ContactTimeline::interactions`). Quem nunca falou com o escritório fica no fim, nas duas ordens.
- **Sem interação**: há 30, 90 ou 180 dias, ou nunca. Quem nunca interagiu entra em todos.
- `sort` aceita `name`, `createdAt` e `lastInteractionAt`, com `:asc` ou `:desc`; a resposta traz `sorts` com o que a API sabe ordenar.
- **Exportar** baixa a planilha com os filtros da tela.

## Visão geral da ficha

Ações rápidas, linha do tempo e, ao lado, o que está em aberto: atividades, cobranças, assinaturas, processos e a conversa do WhatsApp.

A linha do tempo (`GET /contacts/{id}/timeline`) junta conversas do WhatsApp (uma entrada por dia), mensagens enviadas, anotações de atendimento, atividades concluídas, documentos, cobranças e pagamentos, assinaturas e comentários. Aceita `types`, `q`, `cursor` e `limit`. Cada item segue a visibilidade do módulo dele: quem não vê o financeiro não vê cobranças, e `types` na resposta diz o que a pessoa pode filtrar. Atividade em aberto não entra na linha: aparece ao lado, como o que falta fazer.

## Contato na atividade

`Activity.contactId` liga a tarefa ou o evento direto ao contato, sem processo nem atendimento. O filtro `contactId` de `/activities` devolve as ligadas a ele, aos atendimentos dele e aos processos em que é cliente. Na mescla, a atividade segue o contato que fica; contato com atividade não é apagado de vez pela lixeira.

## Ligações com o WhatsApp

Veja [WhatsApp no CRM](whatsapp.md#de-outras-telas-para-a-conversa).
