# Orvya IA

Identidade visual da inteligência artificial do Orvya, aplicada em 27/12/2026 no lugar do nome "Assistente" e do degradê azul.
Vale para o aplicativo, o Super Admin, o celular, os e-mails, o site e a central de ajuda. A marca é só da IA: o logo, o ícone
do app, o favicon e as cores do Orvya continuam como estão.

As pranchas do pacote estão em [orvya-ia/](orvya-ia/) e os arquivos da marca em `assets/brand/orvya-ia/`.

## Nome

- **Orvya IA**, masculino: "o Orvya IA responde", "pergunte ao Orvya IA".
- No código, nas rotas, nas tabelas e nos endereços do site e da central, continua `captain`.
- Mantêm a palavra "assistente": as orientações que o escritório cria ("Assistentes", "Novo assistente", "Assistente do
  escritório") e o papel processual.

## Logo

| Forma                    | Largura         | Onde                                                      |
| ------------------------ | --------------- | --------------------------------------------------------- |
| Horizontal, "Orvya IA"   | a partir de 96  | Tela inicial, alto do chat, tela de acesso                |
| Sigla, "IA"              | de 32 a 95      | Espaços médios                                            |
| Letra, "A" com a faísca  | de 16 a 31      | Ícones, menu, respostas, avatar                           |

- Versões: cor (fundo claro), negativo (fundo escuro), branco (fundo azul ou foto) e tinta (uma cor só).
- As letras são desenho, não fonte: não recompor o logo com texto. Não esticar, inclinar, trocar as cores, recortar, nem pôr
  sombra ou degradê. Veja [os usos incorretos](orvya-ia/05-usos-incorretos.png).

## Cores

| Papel        | Cor       | Token (`frontend/packages/tokens/tokens.json`) | Uso                                                |
| ------------ | --------- | ---------------------------------------------- | -------------------------------------------------- |
| Tinta        | `#0D1220` | `ia-ink`                                       | Letras do logo, títulos e botões do Orvya IA       |
| Azul         | `#2781F6` | `ia-spark`                                     | A faísca e áreas grandes; nunca em texto pequeno   |
| Azul claro   | `#7DB8FF` | `ia-spark-dark`                                | A faísca no fundo escuro                           |
| Azul de link | `#1763CF` | `ia-link`                                      | Links dentro das respostas                         |

Os demais tons são os cinzas do app e do site. Os botões do Orvya IA são em Tinta com o texto branco.

## Movimento

| Estado      | Quando                                         |
| ----------- | ---------------------------------------------- |
| `parado`    | Sempre que não há nada acontecendo             |
| `ouvindo`   | O ditado está ligado                           |
| `pensando`  | A resposta está sendo preparada                |
| `respondeu` | Uma vez, quando a resposta termina             |
| `abertura`  | Uma vez, no logo horizontal da tela inicial    |

- Só a última mensagem se move. Com "reduzir movimento" ligado no aparelho, tudo fica parado.
- O aviso de espera diz o que está sendo feito ("Lendo as publicações"), e não "Carregando" ou "Processando".

## Tela de conversa

- Rodapé: "O Orvya IA pode errar: confira antes de usar."
- As sugestões ficam sempre acima da caixa de texto, e a caixa sempre no pé, a pedido do dono (27/12/2026). É a única diferença
  em relação à [prancha da tela inicial](orvya-ia/10-tela-inicial.png).

## Onde está no código

- **Desenhos:** `frontend/packages/ui/src/components/orvyaIaPaths.ts`, a mesma fonte do web e do celular.
- **Web:** `frontend/apps/web/src/modules/captain/OrvyaIA.tsx` e `src/styles/orvya-ia.css`.
- **Celular:** `mobile/src/components/OrvyaIA.tsx`.
- **Site:** `site/tema-orvya-hs/assets/css/orvya-captain.css` (classe `oia`), o ícone `oi-inteligencia` do tema e
  `site/conteudo/orvya-ia.php`, que troca o nome e os desenhos nas páginas.
- **Central de ajuda:** páginas prontas na hospedagem, fora deste repositório.
