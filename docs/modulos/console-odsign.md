# Console dos dois apps (Orvya e ODSign)

O Super Admin administra o Orvya e o ODSign, que rodam no mesmo servidor. O ODSign não tem mais painel próprio (31/12/2026): os
endereços antigos e os links dos avisos e e-mails dele abrem a página correspondente daqui. A lista suspensa no topo do menu escolhe a visão, e ela vem
do endereço:

| Visão | Endereço | O que tem |
|---|---|---|
| **Dashboard** | `/superadmin` | O que os dois compartilham: o Início, com o servidor, contas, cobranças, integrações e atividades dos dois, Servidor, CLI e Equipe |
| **Orvya** | `/superadmin/orvya` | Só o do Orvya |
| **ODSign** | `/superadmin/odsign` | Só o do ODSign |

Orvya e ODSign têm o mesmo menu: os mesmos nomes, ícones, grupos e ordem (Início, Contas e usuários, Aquisição, Planos, Cobranças,
Integrações, Atividades, Sistema, Configurações). Só o Orvya tem Orvya IA e Repositório. `superAdminNav.test.ts` recusa o destino que
existir nos dois com nome, ícone, grupo ou ordem diferente. Os grupos só dão a ordem e aparecem ao lado do nome na busca: o menu lateral
mostra os destinos em sequência, sem título, e cada página do submenu tem o próprio ícone.

## Início do Dashboard

É a página inicial de quem cuida da Operação; os demais começam no Início do Orvya. Mostra, para os dois apps juntos:

- o uso da máquina ao vivo (processador, memória, disco e tráfego);
- **Precisa de atenção:** servidor no limite, serviço parado, backup atrasado, tarefas e mensagens com falha, integração com erro, troca
  de versão que falhou e os avisos de segurança do servidor ainda não lidos, com o botão que corrige quando há um;
- os últimos erros.

Os serviços e as versões ficam no Sistema de cada app, e os dados da máquina, em Servidor.

Receita, contas, testes acabando e cobranças vencidas **não** entram: são de cada app e ficam no Início dele. As regras estão em
`general/health.ts`. Um app sem resposta vira um item da lista, e o outro continua na tela. Vale também para quem para de
responder com a página aberta: o que já se sabia dele fica, da última leitura, junto desse item.

## Ligar

1. No servidor do ODSign: `docker compose exec app php artisan console:chave`.
2. No Super Admin, em ODSign, cole o código e o segredo. A chave só é guardada, cifrada, se o ODSign a reconhecer. O endereço é o de
   `ODSIGN_APP_URL`.
3. Cada pessoa entra uma vez com a própria conta da equipe do ODSign. O painel guarda só o e-mail e o momento da entrada, nunca a senha.
4. No `.env` do ODSign, `CONSOLE_URL` com o endereço deste painel (`https://<app>/superadmin`): é para onde vão os links dele.

Nasce desligado. Quem não entrou vê o pedido da conta, e ninguém herda a entrada de outra pessoa. Trocar ou desligar a chave fica em
Dashboard › Integrações; desligar a própria conta, em Meu perfil. **Ligar antes de publicar a versão do ODSign sem o Superadmin:** sem o
console no ar, não há por onde administrá-lo.

## Como funciona

O navegador só fala com o Orvya. `OdsignConsole` assina a chamada e o ODSign roda a própria rota de administração: regras, validação
e registro continuam lá (contrato em `integracoes/console.md`, nos documentos do ODSign). Nada do ODSign é copiado para o banco daqui.

Quando o ODSign não confirma uma mudança (sem resposta ou com erro dele), ela pode ter acontecido: a tela diz para conferir antes de
repetir e relê a página, e nada é repetido sozinho. A recusa que não aponta um campo também relê a página: uma parte pode ter sido feita
(um lote, uma cobrança que o cartão não aceitou). Cobrança no cartão vai uma por vez, de quem for; sem confirmação, outra só passa depois
de 5 minutos.

| Onde | O quê |
|---|---|
| `backend/app/Modules/OdsignConsole` | chave, entrada, assinatura, áreas e repasse (`/superadmin/odsign/...`) |
| `layouts/superAdminNav.tsx` | os três menus; em `children`, as páginas de cada submenu: aba nova numa página entra ali também |
| `modules/superadmin/general` | as páginas de Dashboard |
| `modules/superadmin/blocks` | as peças que os dois apps usam iguais: atenção, serviços, erros, tarefas com falha, versões, Início e Sistema |
| `modules/superadmin/pages` | as páginas do Orvya |
| `modules/superadmin/odsign` | as do ODSign; `client.tsx` lê, age e pede "Confirme que é você"; `paths.ts` traduz os links que ele manda |
| `modules/superadmin/odsign/Notices.tsx` | o sino: os avisos da equipe do ODSign, que incluem os de segurança do servidor |

Página nova que existe nos dois apps: a mesma peça em `blocks`, o mesmo nome e o mesmo lugar no menu.

## Quem vê o quê

O acesso soma os dois lados: a área e a escrita deste painel, e os módulos da pessoa no ODSign. A área de cada parte está em
`OdsignConsoleController::AREAS`, que decide, e em `ODSIGN_AREA` (`packages/shared/src/permissions.ts`), que monta o menu: **mudam juntas**.
O que não está em `AREAS` não passa. Suporte só consulta. Cada mudança fica nas Atividades dos dois: aqui, quem e em quê; lá, o detalhe.

Atalho de uma página a outra confere antes o destino: `useSaPerms().canOpen(endereço)` vê a área dele e `useOds().has(módulo)`, a área e o
módulo. Sem acesso, o atalho some ou fica só o nome.

O acesso para atendimento é de quem tem a área Clientes, também do suporte, no menu da conta e da pessoa. Abre o app do ODSign em outra
aba, como a pessoa e só para consulta; ao encerrar, a aba volta para este painel.

## Abre fora do console

O painel do Atende e a janela da Meta que conecta o WhatsApp abrem em outra aba, e a prévia do cadastro, no site do ODSign. Senha,
celular e verificação em duas etapas da conta do ODSign mudam no app dele.

## Mudou a administração do ODSign?

A rota nova já responde por aqui se o começo do caminho estiver em `AREAS`; falta a tela. Integração nova aparece sozinha na lista, com um
formulário genérico.

## Aparência: preset shadcn `a3ALJEIq` e barra lateral `sidebar-08`

Desde 31/12/2026 o console admin usa o preset do estilo Rhea, letra Inter. O app dos escritórios usa o mesmo desenho desde 01/01/2027, com as
cores dele ([abaixo](#o-mesmo-desenho-no-app-dos-escritórios)). O
menu segue o bloco `sidebar-08`: direto no fundo cinza, com o conteúdo num painel arredondado, submenus que abrem e fecham, recolhido aos
ícones pelo botão do topo ou Ctrl+B (num campo de texto, o atalho é dele) e, abaixo de 768 px, numa gaveta. O portal do cliente, as telas
públicas e as de acesso não mudam: os componentes de `packages/ui` são os mesmos para todos, e o preset fica preso ao `data-shell` do
`<html>`, que só o app e o console têm.

| Onde | O quê |
|---|---|
| `styles/rhea.css` e `styles/shell.css` | o desenho: raios, medidas, letra, sombras, cada componente e a barra lateral; sem cores, sob `data-shell` |
| `styles/superadmin-rhea.css` e `styles/superadmin.css` | as cores do console, sob `data-shell="superadmin"` |
| `styles/app-rhea.css` | as cores do app, sob `data-shell="app"`: só liga os papéis do desenho aos tokens de `packages/tokens` |
| `layouts/ShellFrame.tsx` | as peças comuns: o menu, o seletor do topo, a conta e a trilha (só no console) |
| `layouts/SuperAdminShell.tsx` | o menu, a trilha do topo e a busca do console |
| `layouts/AppShell.tsx`, `MainNavigation.tsx`, `ShellSidebar.tsx` e `AccountMenu.tsx` | o menu e o cabeçalho do app |

Mudança de medida, raio ou sombra vai em `rhea.css` e vale para os dois; cor vai no arquivo de cada um.

As cores são as da paleta que o dono mandou em 01/01/2027 (antes, o verde e os cinzas neutros do preset), nas variáveis `--console-*` do
`superadmin-rhea.css`: `#1A1A1A` no texto, nos botões e nos links; `#646462` no texto secundário; `#EFF0EB` no fundo do menu, nos campos e
nas abas; `#E9EAE6` nas linhas; `#F8F8F7` na linha sob o mouse; `#F7D669` e `#FEECAF` na atenção e nos destaques; e `#FFCCB2` no excluir e
nos erros. O verde e o vermelho de situação continuam os do app, e a CLI tem o desenho próprio dela.

Os ícones são os do pacote que o dono mandou em 01/01/2027, em `layouts/superAdminIcons.ts`, e chegam às telas pelo
`IconSetProvider` do `SuperAdminShell`. O que o pacote não tem, como a casa do Início, vem do Material preenchido, na mesma grade de 16. Para
trocar um ícone, mudar o mapa em `packages/ui/scripts/console-icons.mjs` e gerar de novo; o arquivo gerado não se edita à mão. WhatsApp,
ODSign e Orvya IA seguem com o símbolo da marca. Os avisos que aparecem no canto da tela e a confirmação ficam fora do shell e, no console,
usam os ícones do catálogo.

### O mesmo desenho no app dos escritórios

Pedido do dono em 01/01/2027: layout, componentes, botões e ícones do console no app, mantendo a paleta do app. As `--console-*` não entram
nele.

- **Menu**: os itens fixados (também as partes das Configurações e as seções delas, pelo alfinete da lista), o "Mais" e a conta no pé, numa linha com o avatar e o nome, com
  o tema, o perfil, a troca de escritório ou a ida ao Portal do Cliente e o "Sair". Fixo a partir de 768 px, recolhido aos ícones pelo
  botão do topo ou Ctrl+B, e numa gaveta abaixo disso.
- **Menus secundários** (Configurações, Orvya IA e as caixas da Caixa de entrada): os mesmos itens do menu principal, pela
  classe `sidebar-nav-item` (`app-rhea.css`), e o título dos grupos pela `sidebar-nav-label`.
- **Cabeçalho**: o botão do menu, a pesquisa, o Orvya IA ao lado dela e, à direita, o "Adicionar", o Monitor de buscas e as notificações. Sem a
  trilha do console, por pedido do dono (01/01/2027).
- **Ícones**: `layouts/appIcons.ts`, gerado junto com os do console. São regulares, de contorno (02/01/2027, pedido do dono), menos os do pacote que já
  parecem assim, como as setas, a lupa e a bandeja da Caixa de entrada: `OUTLINED` e `DRAWN`, no roteiro que os gera. Quem o aplica é o
  `components/ShellIcons.tsx`, por fora do roteador, para valer também nos avisos e nas confirmações. O chat do WhatsApp mantém os dele.
  O "+" do app é mais grosso que o do console (`DRAWN`, no roteiro que gera os ícones), também no WhatsApp.
- **Contadores** (`app-rhea.css`): selo de 16 px logo depois do nome no menu principal; nos menus secundários, só o número em cinza, à direita.
- **Formulários**: um campo por linha só nos cartões de configuração (`SettingsSection`, com `data-fields="rows"`); os cadastros seguem em
  grade.

Não rodar os comandos do shadcn (`init`, `apply`, `add`) no repositório: eles reescrevem os componentes de `packages/ui`, que o app inteiro
usa. Para trocar de preset, gerar os componentes num projeto vazio e passar os valores para `superadmin-rhea.css`. O logotipo fica no
preto da paleta.
