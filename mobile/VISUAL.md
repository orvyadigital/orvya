# Guia visual do app

As regras que mantêm as telas com a mesma cara. Os valores estão em `src/theme/index.ts`; os componentes, em
`src/components`. Numa tela, use os componentes: nada de cor, tamanho de letra ou medida de ícone solta.

## Fundo e blocos

No iPhone e no iPad, o app inteiro tem a cara dos Ajustes do iOS e fica sempre no claro, mesmo com o aparelho no escuro
(`userInterfaceStyle` em `app.config.ts`). O Android acompanha o tema do aparelho e tem as páginas brancas. A diferença está em
`src/theme/look.ts` e `look.android.ts`.

| Parte                     | iPhone e iPad                           | Android, no claro            | Android, no escuro   |
| ------------------------- | --------------------------------------- | ---------------------------- | -------------------- |
| Fundo de toda tela e menu | `#F2F2F7`, o dos Ajustes                | Branco                       | Preto                |
| Blocos e campos           | Branco puro, sem sombra nem contorno    | Brancos, com uma sombra leve | Um degrau mais claro |
| Listas em blocos          | As linhas juntas num bloco só           | Um bloco por item            | Um bloco por item    |
| Botão dentro de um bloco  | Cinza liso, sem vidro                   | Pílula branca com sombra     | Pílula grafite       |
| Folhas (`Sheet`)          | O fundo dos Ajustes, com campos brancos | Vidro branco                 | Vidro grafite        |

Com o menu aberto, a página atrás dele escurece (`dim`); fixo ao lado da tela, o que separa os dois é uma linha fina.

- A tela em blocos usa `ScrollScreen grouped` ou, com abas e listas dentro, `<Page grouped>` em volta de tudo. As duas também
  pintam a barra do iPhone.
- Bloco é `Block`, `Card` (com título) ou `MenuGroup` (linhas). Não tem contorno: é branco na página em blocos
  e cinza sozinho numa tela sem blocos (no iPhone, toda tela é em blocos), e dentro de outro bloco se inverte. No escuro, cada camada é um degrau mais clara que a de trás.
- Quem sabe a camada são `Page`, `Block` e `Sheet`: `useBackdrop()` dá a cor do que está atrás, para uma barra ou linha se
  confundir com ela, e `useFill()`, a de um campo. Não pinte um fundo com `colors.background` fora do começo de uma tela.
- A lista de conversas do WhatsApp é a exceção: branca também no iPhone, com `<Page white>`, sem blocos. A aba dela leva `white`,
  para o esmaecido atrás da barra ter a mesma cor.
- Financeiro e Cobranças vão direto à lista, sem cartões de valores no alto.
- As listas (`PagedList`, `GroupedList`) montam os blocos sozinhas numa tela em blocos: um só no iPhone, um por item no
  Android. Se o próprio item já é um `Block`, use `blocks`.
- Entre itens, uma linha fina, bem clara e recuada (`colors.border`, e nenhuma outra cor). `Row` e `MenuRow` já têm a delas; em
  outras linhas, `RowLine` ou `Divider`. O último item não tem linha.
- O nome que abre um registro, numa lista, é azul (`RowTitle`). Nas listas de valores ele é preto: ali a cor diz se o dinheiro
  entra ou sai.

## Tema claro e escuro

- No Android, o app acompanha o tema do aparelho; no iPhone e no iPad, fica no claro. Cada cor de `colors` já tem as duas versões, e quem troca é o sistema: num estilo, use a cor
  e pronto.
- Preenchimento e texto são papéis diferentes. O preenchimento é igual nos dois temas, com branco em cima; o texto e o ícone
  clareiam no escuro:

  | Cor      | Preenchimento                                      | Texto e ícone     |
  | -------- | -------------------------------------------------- | ----------------- |
  | Azul     | `primary`                                          | `link`            |
  | Vermelho | `danger`                                           | `alert`           |
  | Verde    | `success`                                          | `done`            |
  | Laranja  | `warning`                                          | `attention`       |
  | Preto    | `strong`, branco no escuro, com `onStrong` em cima | `action` e `text` |

- Fundo suave na cor de uma atividade: `wash(cor)`. Degradê: `gradient(...)`. Sombra: só as do tema.
- Um desenho em SVG não troca sozinho: peça a cor já escolhida a `useShade()`. `Icon` já faz isso.
- Cor que vem dentro de um texto (Word, tribunal) passa por `paintOf`, que a clareia até ser lida.
- Cor nova é um par, `themed(clara, escura)`, em `src/theme/index.ts`. O teste do tema confere o contraste das duas.

## iPhone e iPad

- `useLayout()` diz o arranjo pela largura da janela, e não pelo aparelho: o iPad dividido com outro app pode ser estreito como um
  iPhone. `wide` vale a partir de 700; `docked`, de 1.000.
- O que não encosta nas laterais usa `column`: cabeçalho, abas, listas, blocos e formulários começam e terminam no mesmo lugar.
- Em janela larga, a folha é um cartão no meio da tela, os dados de uma ficha (`Details`) ficam em duas colunas, a semana da Agenda
  mostra os sete dias, e o mês, a lista ao lado do calendário.
- O menu lateral segue a ordem do menu do web. Com `docked`, ele fica fixo ao lado da tela, com todas as abas e o Orvya IA, e a barra de baixo não aparece. A área escolhida nele
  é uma tela principal, sem botão de voltar.
- Texto que fala do aparelho usa `THIS_DEVICE`.

## Android

O mesmo arranjo, as mesmas cores, ícones, pílulas e cantos. O que segue a plataforma:

- **Letra:** a Inter, a fonte do web. É a que mais se parece com a do iPhone, e a do sistema muda de um fabricante para outro.
- **Vidro:** superfície cheia, sem desfoque, com o tom e a sombra da marca.
- **Barra:** o título fica à esquerda, ao lado do botão de voltar. Ela é do app (`ScreenHeader`), com os botões em pílulas.
- **Folhas:** as do app, que também fecham com o voltar do sistema. Com alterações, a pergunta vem antes.
- **Toque:** a onda do Android, no contorno do botão, no lugar do botão que encolhe.
- **Listas suspensas:** as do sistema, saindo do botão, com os ícones e as cores do app.
- **Hora:** o relógio do Android. A data continua no calendário do app.
- **Tablet:** `wide` e `docked` valem como no iPad. O celular fica só em pé.
- Texto que manda a pessoa às configurações do aparelho usa `SETTINGS`.

## Botões e ícones

- Todo botão é `Button`, `IconButton` ou, na barra, `HeaderButton` e `HeaderIcons`.
- Pílula sem cor com ícone e texto **pretos**, ou brancos no escuro. Só a ação principal é azul (`primary`) e só a que destrói é
  vermelha (`danger`), as duas com ícone e texto brancos. `dangerSoft` é a pílula sem cor com texto vermelho, para excluir e
  encerrar.
- `Icon` recebe o papel, e o papel dá o tamanho: `button` (24) no cabeçalho, na barra de abas e nos botões só de ícone;
  `text` (20, o padrão) ao lado de um texto; `small` (16) num metadado e na seta de lista suspensa. O traço de todos tem o
  peso da seta de voltar do iPhone (`iconStroke`). Mudou? Refaça `assets/imagens/voltar.png`, que é a seta da barra.
- **Orvya IA:** o ícone `assistant` e o componente `OrvyaIA` são a marca dele e têm cor própria (`iaInk` e `iaSpark`); não os
  pinte. Os botões do que ele faz usam a variante `brand`. A forma de `OrvyaIA` segue a largura (`horizontal` a partir de 144,
  `vertical` a partir de 96, `simbolo` a partir de 16) e só se move na última resposta e nas esperas. Regras em `docs/identidade-visual/orvya-ia.md`.
- Ícone que não é botão, só informa: `colors.muted`.
- Botão só de ícone: 40; dentro de um bloco ou de uma linha, `small` (32).
- Editar é sempre `edit`, o quadrado com o lápis; selecionar, `check-square`; excluir, `trash-alt`; mais ações, `ellipsis-h`;
  anexar, `paperclip`.
- Botão do alto de uma tela, de uma folha ou do menu fica no vidro do iOS 26 (Liquid Glass). Na barra das telas, quem o desenha é
  o sistema; onde a barra é do app (abas, conversa, visualizador, entrada, menu lateral e ação do título de uma folha), é
  `LiquidGlass`. Antes do iOS 26 e no Android, os dois viram a pílula branca de sempre.
- Sobre uma foto, `LiquidGlass dark`, com o ícone branco. Quando no alto só há a ação principal da tela, `tint` pinta o vidro de
  azul, com `inverse` no botão. Em volta do que se move ou de um menu, `still`: o vidro não reage ao toque.

## Menus

- Lista suspensa é o menu do iPhone, preso ao botão: `menu={{ actions }}` em `Button`, `IconButton`, `HeaderIcons`,
  `MenuRow`, `PickerField` ou, em outra forma, `<Menu>`.
- Numa linha de lista, `<Row menu={…}>` abre o menu ao segurar e já entrega as ações ao VoiceOver.
- Escolha entre poucas opções: `SelectField` nos formulários e `optionsMenu(…)` num botão com `arrow`. Acima de doze, folha
  com pesquisa. Várias escolhas, folha.
- `title` só quando os itens não dizem do que se trata. Ações comuns têm `icon`; num mesmo menu, todas ou nenhuma.
- Pergunta que interrompe não é menu: `confirm`, ou `ask` quando há mais de uma resposta.

## Letra

Sete tamanhos: 34 (`greeting`, a saudação do Orvya IA e o título da lista de conversas), 22 (`title`), 20 (`section`), 17
(`heading`, `input`, `reading`), 15 (`body`, `medium`, `strong`), 13 (`small`, `smallStrong`) e 11 (`tiny`). Três pesos: 400, 500 e 600. Texto de apoio é `body` ou `small` com `tone="muted"`.

## Folhas

- `Sheet` sobe do fim da tela, encostada nas laterais e embaixo, com o fundo das telas; no iPad, é um cartão. Não tem botão de
  fechar no cabeçalho: fecha arrastando ou tocando fora.
- À direita do título só cabe uma ação da própria folha, como "Limpar" ou copiar. No iOS 26, a folha já a põe no vidro.

## Formulário em cartões

Adicionar e editar contato seguem a folha do WhatsApp Business: `FormScreen cards`, com o X e o botão redondo de confirmar no alto,
sem barra embaixo. Os campos ficam em `FieldCard`, uma linha cada, com o rótulo ao lado do valor; quem muda a cara deles é o cartão
(`fieldLook.ts`), e o campo é o mesmo dos outros formulários.

- O que não é campo entra em `CardRow`; o tipo e o valor na mesma linha, em `TypedRow`.
- O que se repete tem o menos vermelho ao lado (`Removable`) e a pílula de adicionar embaixo (`AddCard`): use `Repeatable`.
- Apagar o registro vai em `danger`, num cartão próprio no fim.

## Abas, pesquisa e o que flutua

- Abas de uma tela: `Tabs`, com `fixed` quando ficam presas no alto. Escolha entre duas a quatro visões: `Segmented`.
- Pesquisa: `SearchField` ou `SearchToolbar`, na mesma pílula branca dos botões. Ela rola junto com a lista. Sobre o branco, em que
  a pílula sumiria, ela fica cinza e com a lupa.
- Barra de baixo: Agenda, Contatos, Processos, Publicações e Conversas, nesta ordem. O Orvya IA não é aba.
- **Orvya IA:** `AssistantButton`, o botão flutuante no canto de baixo, acima da barra: emblema, nome em peso 400 e microfone em fundo
  escuro, num vidro transparente (`LiquidGlass clear`; no Android e antes do iOS 26, um branco translúcido). O microfone abre a
  conversa já gravando. O vidro do sistema some se o que está em volta fica transparente: para sair da tela, o botão desliza.
  Assim que a tela rola, sobra o emblema; no começo dela, ele abre de novo. Vem pronto em toda tela da pilha e das abas, menos na
  conversa do WhatsApp, no Orvya IA, na pesquisa e nas folhas. `PagedList`, `GroupedList` e `ScrollScreen` já avisam a rolagem e
  guardam o espaço dele; outra lista usa `useFloatingScroll` e `useFloatingRoom`. `Footer` o levanta, e quem põe outra coisa no
  lugar chama `useFloatingHidden`.
- **Quadro do CRM:** no celular, uma coluna por vez, na largura da tela, com setas semitransparentes do lado em que há mais. A
  partir de 700, colunas lado a lado.
- Um branco só: no iPhone, botões do conteúdo, abas, filtros, pesquisa e barra de abas têm o branco sólido dos blocos, sem o vidro
  do iOS 26, que no aparelho não fica no mesmo tom deles. O vidro fica nos botões do alto, na conversa do WhatsApp e no botão
  flutuante do Orvya IA.
- **Caixa do Orvya IA:** um cartão (`WritingBox shape="brand"`) com o texto na largura toda e, embaixo, "+" à esquerda e microfone
  e enviar à direita, nos dois sistemas. Gravando, o que a pessoa diz aparece no lugar do campo, com as ondas entre descartar, pôr
  na caixa e enviar. A fala vira texto no aparelho (`speech.ts`), e é o texto que vai para o Orvya IA.

## Conversas do WhatsApp

O arranjo é o do WhatsApp Business, o mesmo no iPhone e no Android, e as cores são as do Orvya: azul claro nos balões da equipe,
azul da marca nos selos e nas ações, nada de verde nem de bege. Só o que é do sistema muda de um para o outro: no iPhone, segurar
uma mensagem a põe em destaque com o menu; no Android, começa a seleção, com as opções na barra do alto.

- **Lista:** título grande, pesquisa e pílulas de filtro que rolam juntos, arquivadas numa linha própria, foto de 56, nome em 17,
  prévia em 15 e a hora em cima do selo. O visto e o ícone do tipo ficam dentro do texto da prévia (`StatusSign`, `InlineIcon`):
  a segunda linha começa na margem, embaixo deles. O que ficou por enviar aparece no lugar dela, como "Rascunho". Arrastar para a direita marca como não lida ou fixa; para a esquerda, "Mais" e
  arquivar; até o fim, faz a ação da ponta. A linha segue o dedo e só uma fica aberta (`SwipeRow`): rolar a fecha.
- **Pesquisa:** ao tocar no campo, o título sai, um X redondo aparece ao lado e as conversas procuradas há pouco ficam à mão
  (`RecentSearches`). Elas ficam só na memória: nome de cliente não é gravado no aparelho.
- **Nova conversa** (`NewConversationScreen`): no iPhone, uma folha com o título no centro e o X à direita; ao tocar na pesquisa, ela
  sobe para o lugar do título, e o teclado continua aberto ao rolar. No Android, uma tela inteira com o voltar, o total de contatos
  e a lupa, que abre o campo com a tecla de trocar letras por números. Nos dois: "Novo grupo" e "Novo contato", quatro contatos
  frequentes e os contatos em ordem alfabética, no iPhone com um cartão por letra e as letras na margem (`LetterIndex`). As linhas
  têm altura fixa, para a letra tocada ser alcançada. Tocar num contato já abre a conversa, com o teclado. Um número que não é de
  ninguém ganha a linha "Conversar", e "Mais" leva ao cadastro com ele preenchido.
- **Ícones:** os do WhatsApp são da Meta, e os do app são desenhos próprios no mesmo estilo ou do Material, em `APP_ICONS`. Cheios
  em tocar, pausar, microfone, enviar, encaminhar direto, nas opções do "+", nas ações de arrastar e nas marcas da lista; em
  traço, na câmera da caixa e nos botões das barras.
- **Vistos:** os mesmos desenhos do web (`icons.ts` de lá), em `APP_ICONS`, na lista e nos balões.
- **Datas:** um separador por dia (Hoje, Ontem, o dia da semana, a data curta), e a do que está no alto flutua ao rolar.
- **Topo da conversa:** uma faixa da cor da tela, com a foto e o nome entre os botões. Embaixo do nome, a dica de que ele abre os
  dados, por quatro segundos; depois, só o que muda o atendimento: arquivada, os membros do grupo, o número e o responsável.
- **Balões:** sem contorno, com a ponta só no último de cada sequência e a hora em 13. A foto preenche o balão até a borda, com a hora
  sobre ela; "Encaminhada", a citação e a legenda ficam no balão, em cima e embaixo. O documento é um cartão numa moldura fina,
  com o alto da primeira página, a folha na cor do tipo (`FileBadge`), o nome, as páginas, o tamanho e a extensão. Ao lado dos
  três, um botão redondo encaminha. A mensagem do Orvya IA se reconhece pela marca antes da hora. Num grupo, a foto de quem escreveu fica ao lado do último da sequência, e o nome tem a cor da pessoa (`nameColorOf`).
- **Áudio** (`AudioStrip`): tocar e pausar cheios, na linha das ondas, e a duração embaixo; a foto de quem falou, com o microfone
  na borda, dá lugar à velocidade. O microfone azul diz que falta ouvir, no recebido, ou que a pessoa já ouviu, no enviado.
- **Avisos:** o que muda no grupo ("Ana entrou") fica no meio, num azul bem claro (`Notice`), e não se responde.
- **Caixa:** o "+" solto, o campo em pílula, a câmera e o microfone redondo; com texto, a câmera sai e o microfone vira o enviar
  (`SendButton`). O "+" troca o teclado pelo painel (`AttachPanel`), com quatro opções por linha, e vira o ícone do teclado. Opção
  nova da caixa entra no painel, e não ao lado do campo. A mensagem respondida fica por fora do campo, numa faixa acima dele. Num
  grupo, a "@" abre os membros.
- **Respostas rápidas:** a "/" abre um painel de ponta a ponta em cima da caixa (`ReplyList`), com o atalho em cinza e a primeira
  linha do texto. "Editar" leva à tela delas (`QuickRepliesScreen`), com cada atalho numa etiqueta, e a folha de criar e editar tem
  o X e o confirmar redondos no alto.
- **Dados do contato, do grupo e da mensagem:** as peças são as de `InfoParts`: foto de 120, nome, botões lado a lado
  (`InfoTiles`), cartões (`InfoGroup`) e, no fim, as ações só em texto, com as que não têm volta em vermelho num cartão próprio
  (`CareGroups`). Quando o nome sai de vista, ele vira o título.
- **Enviar arquivos:** a conferência (`SendStage`) sobe e cobre a conversa, com o arquivo grande, a legenda de cada um, as miniaturas e
  o enviar. Cada arquivo sai numa mensagem. No iPhone, o documento aparece inteiro e rola pelas
  páginas (`DocumentView`).
- **Abrir:** a foto cresce do balão e volta para ele. No iPhone, o fundo é o da tela, com o "Responder…", as reações, as
  miniaturas, compartilhar e encaminhar embaixo; um toque esconde tudo e deixa o fundo preto. PDF e documento, no
  visualizador do aparelho.
- **O que flutua** (botões do alto, reações, menu da mensagem, ir ao fim) é de vidro. O topo e a caixa são lisos.
- O fundo desenhado (`Wallpaper`) usa ícones do catálogo do Orvya. Mudou um deles? Rode `node scripts/gerar-fundo-da-conversa.mjs`,
  que também gera o do web.
