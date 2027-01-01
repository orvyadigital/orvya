# Orvya IA

Identidade visual 2.0 da inteligência artificial do Orvya, de 28/12/2026. Substitui por inteiro a de 27/12/2026, que era o nome
com uma faísca dentro do A. Vale para o aplicativo, o Super Admin, o celular, os e-mails, o site e a central de ajuda. A marca é só
da IA: o logo, o ícone do app, o favicon e as cores do Orvya continuam como estão.

As pranchas do pacote estão em [orvya-ia/](orvya-ia/) e os arquivos da marca em `assets/brand/orvya-ia/`.

## Nome

- **Orvya IA**, masculino: "o Orvya IA responde", "pergunte ao Orvya IA".
- No código, nas rotas, nas tabelas e nos endereços do site e da central, continua `captain`.
- Mantêm a palavra "assistente": as orientações que o escritório cria ("Assistentes", "Novo assistente", "Assistente do
  escritório") e o papel processual.

## Logo

| Forma                        | Largura         | Onde                                                          |
| ---------------------------- | --------------- | ------------------------------------------------------------- |
| Horizontal, símbolo e nome   | a partir de 144 | Alto do chat, menu da tela cheia, tela de acesso, Super Admin |
| Vertical, símbolo sobre nome | a partir de 96  | Espaços altos ou quadrados (ainda sem uso nas telas)          |
| Símbolo                      | a partir de 24  | Conversa nova, respostas, avatar                              |
| Símbolo de traço reforçado   | de 16 a 23      | Ícones, menu, botões, avisos de espera                        |

- O símbolo é uma faísca de quatro pontas feita de quatro arcos. Desde 01/01/2027, a pedido do dono, no app web ela é
  toda preta e, no tema escuro, toda branca; antes, um arco era azul, como nas pranchas.
- Versões no app web: preto (fundo claro) e branco (fundo escuro, azul ou foto). As marcas do Claude e do ChatGPT seguem a
  mesma regra.
- As letras são desenho, não fonte: não recompor o logo com texto. Não esticar, inclinar, trocar as cores, recortar, fechar a
  faísca, nem pôr sombra ou degradê. Veja [os usos incorretos](orvya-ia/05-usos-incorretos.png).

## Cores

| Papel        | Cor       | Token (`frontend/packages/tokens/tokens.json`) | Uso                                         |
| ------------ | --------- | ---------------------------------------------- | ------------------------------------------- |
| Preto        | `#000000` | `ia-mark`                                      | Nome e símbolo do logo                      |
| Tinta        | `#0D1220` | `ia-ink`                                       | Títulos e botões                            |
| Azul         | `#2781F6` | `ia-spark`                                     | Borda e fundo dos botões do Orvya IA        |
| Azul claro   | `#7DB8FF` | `ia-spark-dark`                                | A mesma borda no fundo escuro               |
| Azul de link | `#1763CF` | `ia-link`                                      | Links dentro das respostas                  |

Os demais tons são os cinzas do app e do site.

Os botões que chamam o Orvya IA ("Resumir processo", "Atividade sugerida", "Conversar sobre este processo") são pílulas
compactas, com 31 px de altura: o símbolo de 16 px, o texto, o fundo azul bem claro e a borda em degradê do azul ao preto; no
escuro, do azul claro ao branco. No cabeçalho e na caixa do WhatsApp, só o símbolo, num círculo; o do
cabeçalho usa só cinzas e preto (no escuro, cinzas e branco). O botão fica
dentro do bloco a que se refere, sempre no final, e o resultado aparece no mesmo lugar. No código: `CaptainButton` e a classe `captain-ask`. O enviar do chat segue em Tinta
com o ícone branco.

## Movimento

| Estado      | O que faz                                 | Quando                                        |
| ----------- | ----------------------------------------- | --------------------------------------------- |
| `parado`    | Nada                                      | Sempre que não há nada acontecendo            |
| `ouvindo`   | Os arcos se afastam e voltam              | O ditado está ligado                          |
| `pensando`  | Um cinza passa de arco em arco, em 2 s    | Do envio até a resposta começar               |
| `respondeu` | A faísca acende, fecha e abre, em 0,9 s   | Uma vez, quando a resposta começa             |
| `abertura`  | A faísca se abre e o nome entra, em 1,4 s | Uma vez, na conversa nova e na tela de acesso |

- Só a última mensagem se move. Com "reduzir movimento" ligado no aparelho, tudo fica parado.
- O aviso de espera diz o que está sendo feito ("Lendo as publicações"), e não "Carregando" ou "Processando".

## Tela de conversa

- Rodapé: "O Orvya IA pode errar: confira antes de usar."
- O símbolo da conversa nova tem 40 px, na proporção do título do app, e não os 72 px da prancha.
- As sugestões ficam sempre acima da caixa de texto, e a caixa sempre no pé, a pedido do dono (27/12/2026). A
  [prancha da tela inicial](orvya-ia/10-tela-inicial.png) mostra o contrário.

## Onde está no código

- **Desenhos:** `frontend/packages/ui/src/components/orvyaIaPaths.ts`, a mesma fonte do web e do celular. Os ícones têm cópia do
  traço reforçado: `captain` em `frontend/packages/ui/scripts/icons.mjs` e `assistant` em `mobile/src/components/Icon.tsx`.
- **Web:** `frontend/apps/web/src/modules/captain/OrvyaIA.tsx` e `src/styles/orvya-ia.css`.
- **Celular:** `mobile/src/components/OrvyaIA.tsx`; nos menus do iPhone, `mobile/assets/menus/Assistente.imageset`.
- **Site:** `site/tema-orvya-hs/assets/css/orvya-captain.css` (classe `oia`), o ícone `oi-inteligencia` do tema e
  `site/conteudo/orvya-ia.php`, que troca o nome e os desenhos nas páginas.
- **Central de ajuda:** páginas prontas na hospedagem, fora deste repositório; `site/conteudo/central-ajuda.php` troca o ícone nelas.
