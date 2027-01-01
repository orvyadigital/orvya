# Primeiros passos

O que vale a pena deixar pronto ao começar no Orvya (31/12/2026), com a mesma lógica dos primeiros passos do Notion e o desenho do módulo do ODSign: uma página, um cartão no pé do menu lateral e o convite para conectar os serviços no Início.

Ninguém marca nada: cada passo lê a situação de verdade. O que não vale para a pessoa (permissão, plano ou integração desligada na plataforma) não aparece nem conta.

## Onde aparece

- **Página** (`/app/primeiros-passos`): numa coluna de leitura, o bloco "Conecte o Orvya ao que você já usa", com os cartões Documentos na nuvem, Caixa de entrada (o WhatsApp, nas três formas de conectar) e Cobranças (Efí Bank e Asaas), e os grupos "Traga o seu trabalho", "Prepare o escritório" e "Complete a sua conta". O passo feito fica riscado, com a situação "Concluído". No fim, "Continue explorando", só com o que a pessoa tem. Fica sempre no menu do perfil.
- **Cartão do menu lateral**: o andamento e três linhas, com o último passo feito e os próximos. A linha abre direto a etapa. Some no X, e volta por "Mostrar no menu", na página, ou quando tudo está feito. No menu recuado, só o ícone. Enquanto ele tem passos por fazer, os lembretes da OAB e do celular não aparecem no fim do menu, porque são os mesmos passos.
- **Início**: o mesmo bloco das conexões, no topo da coluna principal, enquanto falta algum dos três assuntos (basta uma forma de cada) ou até o X. Cada pessoa vê só os cartões que pode conectar.
- **Entrada do app**: `/app` e o Início abrem na página enquanto nenhum passo foi começado. Vale só para a primeira tela da visita: dentro do app, o Início abre normalmente. Endereço de outra página, ou do Início com consulta, segue como veio.

## Passos

| Grupo | Passo | Feito quando | Quem vê |
| --- | --- | --- | --- |
| Conexões | Google Drive, OneDrive, Dropbox e Box | a pessoa conectou a conta (basta uma) | todos, com o serviço ligado na plataforma |
| Conexões | WhatsApp | há um número ativo | administradores |
| Conexões | Cobranças | há uma conta com cobrança ligada | quem acessa o Financeiro |
| Trabalho | Processo, contato | há um no escritório | todos |
| Trabalho | Atividade | a pessoa criou uma (registro não conta) | todos |
| Trabalho | Publicações | há uma pesquisa ativa | quem acessa Publicações |
| Escritório | Assinatura digital | a conta está conectada | administradores, com o recurso no plano |
| Escritório | Equipe | há outra pessoa ativa ou convidada | administradores |
| Conta | Celular, foto | estão no perfil | todos |

O cartão tem só o essencial: nuvem (uma basta), processo, atividade e celular. Para o app abrir na página contam as nuvens e o grupo Trabalho: os outros podem vir prontos do cadastro ou do convite.

Quem acessa como outra pessoa, o Portal do Cliente e o escritório somente leitura não têm os Primeiros passos.

## Código

- Servidor: `backend/app/Modules/FirstSteps`. `GET /first-steps` traz o cartão e se o app abre na página; `GET /first-steps/page`, os grupos. As listas `CARD`, `PAGE` e `OPENING` ficam em `FirstStepsService`.
- Tela: `frontend/apps/web/src/modules/firstSteps`. Os textos em `steps.ts`, o que cada passo abre em `useOpenStep.ts` e a entrada do app em `AppEntry.tsx`.
- As peças são as do app: `Card` com as linhas de Meu perfil (`AccessRow`) e, nas conexões (`ConnectServices.tsx`), as janelas de conexão de [Integrações](integracoes.md).
- O que a pessoa ocultou fica na conta, em `preferences.widgetsConfig`: `home_pref_first_steps_*` (cartão) e `home_pref_connect_cloud_*` (Início). Não há tabela nova.

Passo novo: a situação em `FirstStepsService::done()` e a chave em `PAGE`; o texto em `steps.ts` e o destino em `useOpenStep.ts`.
