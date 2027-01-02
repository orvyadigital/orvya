# Integrações: a janela de conexão

Toda integração se conecta na mesma janela, em etapas (01/01/2027, pedido do dono): a apresentação ilustrada, com o que a
conexão faz, para quem é, como se usa e quanto custa, e os passos, com o botão que conecta. Vale em Configurações ›
Integrações, no Início, nos Primeiros passos, em Meu perfil › Agenda e nas telas que pedem a conexão no meio do uso.

- **Cards de Integrações:** sem conexão, o card abre a janela (`useIntegrationConnect.tsx`); conectado ou pedindo atenção, a
  página da integração, com a situação e as opções. O WhatsApp abre sempre a página, em que se escolhe a forma de conectar.
- **Reconectar ou trocar de conta:** começa nos passos, sem a apresentação.

| Integração | O que há nos passos | Código |
| --- | --- | --- |
| Google Drive, OneDrive, Dropbox, Box e ChatGPT | abre a janela do serviço e espera a volta | `connections/usePersonalConnect.tsx` |
| ODSign | o mesmo, com "Criar conta" na janela dele | `odsign/useOdsignConnect.tsx` |
| Claude | abre a janela e, numa terceira etapa, recebe o código | `captain/claude/useClaudeConnect.tsx` |
| Asaas e Efí Bank | a conta financeira, o ambiente e as credenciais | `financial/charge-provider/ChargeConnectModal.tsx` |
| Google Agenda, Apple Calendar e Outlook | copia o link ou abre o calendário | `profile/calendars.tsx` |
| WhatsApp | ver [whatsapp.md](whatsapp.md) | `whatsapp/ConnectWhatsApp.tsx` e `ConnectQrModal.tsx` |

## Código

- `modules/connections/ConnectDialog.tsx`: a janela e as etapas. `Stage.tsx`: título, blocos e contagem. `scenes.tsx`: os
  desenhos. `stageIcons.ts`: os ícones, de contorno. `guides.tsx`: os textos (os das agendas estão em `calendars.tsx`).
- A janela do serviço abre em branco **no próprio clique** do último passo: depois de uma espera, o navegador a bloqueia.
- Asaas e Efí: o servidor testa a credencial antes de gravar, por isso não há um botão só para testar. Multa, juros e desconto
  ficam em Padrões de cobrança, na página. Se o Asaas não aceitar o webhook, a janela mostra os dados para cadastrá-lo à mão.

Integração nova: o texto em `guides.tsx`, o card em `integrations/catalog.tsx` e a abertura em `useIntegrationConnect.tsx`.
