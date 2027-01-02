# Calendário

Tela de atividades do escritório (`/app/calendar`), em `frontend/apps/web/src/modules/calendar`. A organização e os
atalhos seguem o modelo do Notion Calendar desde 31/12/2026.

- **Visualizações:** lista, dia, semana, mês e de 2 a 9 dias (`?view=days&days=3`).
- **Painel lateral** (`CalendarSidePanel`): mês com o período aberto em destaque, tipos de atividade, feriados e pessoas.
  Grava nos mesmos filtros do "Filtrar" (`?filters=`). Aparece a partir de 1280 px; abaixo disso, o período da barra abre
  o mês.
- **Calendário de conteúdo** (`CalendarContentList`, `?content=<atividade>`): o botão ao lado do "Ocultar painel" troca o
  painel pelos cartões das atividades do mês e a grade pela atividade escolhida (`ActivityPage` com `inline`, a mesma da
  janela). Abre sem nenhuma escolhida, com a saudação e o dia no lugar do conteúdo
  (`DayGreeting`). Vale em qualquer largura; a barra fica abaixo do título, só com ícones e sem as
  visualizações, e o botão passa a ser "Calendário de lista", que abre a Lista no mesmo período.
- **No Início** (`WorkspacePage`): o bloco mostra só as atividades de hoje e as atrasadas, sem filtros
  nem botão de adicionar; para isso há o calendário e o "Adicionar" do cabeçalho. Antes da lista vem a abertura
  (`DayOpening`): a saudação, a ilustração do dia e "Ver atividades de hoje", uma vez por dia em cada aba (`useDayOpening`).
  Sem nada em aberto, um aviso (`HomeState`) com a cena do momento (`HomeScenes`): dia livre, tudo concluído, lista ou
  lixeira vazia.
- **Exibição** (`calendarPrefs`): fins de semana, feriados, número da semana e altura das horas, lembrados no navegador.
  Com o fim de semana oculto, a barra avisa quantas atividades ficaram nele.
- **Altura:** no Dia, na Semana e nos períodos de dias, a grade vai até o fim da janela, sem a página rolar
  (`data-fill-page`, no `AppShell`); as horas e o painel lateral rolam por dentro, sem mostrar a barra.
- **Na grade:** arrastar num espaço vazio cria um evento com início e fim; arrastar a atividade reagenda; puxar a borda de
  baixo muda a duração (menos nas séries e no que termina em outro dia); o botão direito abre as ações. Prazo e audiência
  pedem confirmação ao reagendar; a ocorrência de uma série abre o formulário já com a data nova, para escolher se ela vale
  também para as próximas. Toda mudança pode ser desfeita pelo aviso ou com Ctrl+Z, enquanto a atividade não for alterada de
  novo. "Duplicar" abre o formulário com os dados da original, menos a recorrência e os anexos.
- **Seletor de data** (`MiniCalendar`, `DateTimeCalendar` e `PeriodCalendar`, em `packages/ui`): campos no alto, mês com o
  nome à esquerda e linhas de opção embaixo; a data e a hora de início ficam na mesma linha. No evento, o término acompanha o
  início, com a mesma duração, e a hora dele só muda no formulário; "Incluir hora" e "Vários dias" gravam por
  `PUT /activities/{id}?scope=this`; só a tarefa tem "Apagar data". Com horário, nada é gravado antes do "Aplicar". Na
  grade, o evento de vários dias aparece no primeiro dia; no aplicativo, em cada dia que ocupa.
- **Lixeira:** "Mais ações" do cabeçalho leva às atividades excluídas nos últimos 30 dias (`/app/trash?type=ACTIVITY`). Quem
  exclui pela janela também pode voltar atrás pelo "Desfazer" do aviso.
- **Dia e fuso:** com horário, a atividade fica no dia do fuso da pessoa; sem horário, na data gravada. O servidor filtra pelo
  dia de Brasília, então em outro fuso a consulta pede um dia a mais de cada lado e a tela tira o que sobra.
- **Esmaecidos:** só evento e audiência que já terminaram. Tarefa e prazo vencidos continuam em destaque.
- **Atalhos** (`CalendarShortcuts`; a lista abre com `?`): `D`, `S`, `M`, `L` e `2` a `9` para a visualização; `T`, `J`,
  `K`, setas e `.` para navegar; `C` cria um evento; `P`, `F`, `+` e `-` mudam a exibição. Não valem em campos nem com
  modal, menu ou painel aberto.

A duração e o desfazer usam `PUT /activities/{id}?scope=this` com `If-Match`; o reagendamento usa
`PATCH /activities/{id}/quick`. Os feriados vêm de `GET /holidays`.
