# Orvya: guia para quem mexe no código

## Regras de trabalho dos agentes de IA (27/12/2026)

Valem para todo agente, subagente e sessão nova, e **acima de qualquer roteiro, documento ou anotação antiga**, inclusive o resto deste arquivo.

1. **Onde trabalhar** (30/12/2026). Toda mudança nasce na VPS de teste (`ssh vps-teste`), em `/opt/orvya` de lá, na branch `main`, e aparece ao vivo em `dev.orvya.net`. Em `/opt/orvya` da produção nada se edita: ela só recebe, com a ordem do dono, o que ele aprovou no teste (**Do teste à produção**, abaixo). Correção direto na produção, só com a ordem expressa dele, e levada ao teste em seguida. Só a produção entra na VPS de teste, nunca o contrário; banco, arquivo de cliente, `.env` e credencial da produção não vão para lá. Não criar worktree nem outra branch, nem abrir sessão ou subagente com worktree próprio. Conferir `git status` antes de começar: mudança que o agente não fez é de outra sessão, então não desfazer, não guardar com `git stash` e não incluir no próprio commit.
2. **Testes.** Só rodar quando o dono pedir expressamente. Terminou sem testar: avisar em uma linha.
3. **GitHub.** Só para sincronizar com a `main` local, nos dois sentidos (fetch, pull, checkout, push e outros comandos comuns do git). O GitHub Actions, com os testes que ele roda, só com o pedido expresso do dono (30/12/2026): sem pedido, não disparar, repetir nem acompanhar execução; se algo só puder ser feito por ele, avisar o dono. Pull request, também só com o pedido expresso dele; abrir um dispara os testes do Actions, e isso se avisa antes. Cada pedido vale para aquela vez, não para as seguintes. Não abrir issue nem release.
4. **Montagem (build).** Neste servidor, pelo roteiro de montagem, nunca pelo GitHub. Uma tarefa pesada por vez. Se faltar memória ou a montagem for bloqueada, parar e avisar, sem procurar outro caminho. Montar não é publicar: o roteiro nunca publica.
5. **Publicação.** Só com a ordem do dono. Antes: enviar ao S3 a cópia do banco e a da versão no ar, conferidas, e confirmar que a versão nova contém tudo o que já está publicado; sem cópia conferida no S3, não publicar. Depois: conferir a versão no ar, a resposta do site, os erros no registro e as conexões externas, e dizer o que não foi conferido e como voltar atrás a partir do S3.
6. **Backups.** Todo backup (banco, versão anterior, arquivos enviados, configurações, registros e qualquer outra cópia de segurança) vai para a conexão S3 que já existe neste servidor e **nunca fica guardado nele**.
   - Enviar direto ao S3, sem gravar no disco. Se for impossível, um arquivo temporário, apagado logo depois, inclusive em caso de erro.
   - Só vale depois de conferido no S3: existe, tem tamanho coerente e pode ser lido (no banco, listar o conteúdo da cópia).
   - Falhou o envio ou a conferência: parar e avisar. Nunca guardar no servidor como alternativa.
   - Só a conexão existente: não criar outra conta, chave ou bucket, nem tornar arquivo público. Nunca mostrar as credenciais nem colocá-las no git.
   - Não apagar nem sobrescrever backup no S3 sem a ordem do dono.

### Como fazer aqui

**Do teste à produção** (o remoto `teste` do git é a pasta da VPS de teste; comandos dados na produção):

```bash
# antes de começar: igualar o teste à produção
git push teste main:refs/remotes/producao/main
ssh vps-teste 'cd /opt/orvya && git merge --ff-only producao/main'   # com commit ainda não publicado lá: git rebase producao/main
# mudar e fazer o commit na VPS de teste; depois, guardar o commit aqui, sem pôr nada no ar
git fetch teste
# com a ordem do dono
git log --oneline main..teste/main      # é só o que ele aprovou?
git merge --ff-only teste/main          # não muda o que está no ar: as imagens só trocam ao publicar
git push origin main                    # depois, montar e publicar, abaixo
```

Há no teste algo que o dono não aprovou: não trazer; levar só até o commit aprovado (`git merge --ff-only <commit>`) ou perguntar. Na VPS de teste, os dados são fictícios, os e-mails ficam em `/__emails/` e a interface e o PHP mudam ao salvar; fila e agendador, com `docker compose restart horizon scheduler`; migration nova, com `docker compose up -d setup`. A configuração própria dela fica fora do git, em `/opt/ambiente/orvya.yml`.

**Montar** (`scripts/montar.sh`; imagens do último commit da `main`, num contêiner com limite de memória e processador):

```bash
scripts/montar.sh 3.3.0             # só confere e diz o que faria
scripts/montar.sh 3.3.0 --montar    # monta; no fim, confere cada imagem e mostra tempo, pico de memória e resposta do site
```

Limites: 3 GB, 2 núcleos, 2,5 GB de folga; interrompe com menos de 1,2 GB livres. Primeira montagem, sem nada reaproveitado (3.2.1, 27/12/2026): 7min35, pico de 2 GB, nunca menos de 6,8 GB livres na máquina e resposta mais lenta do site de 0,28 s.

**Publicar**: Super Admin › Orvya › Sistema › Alterar versão. O agente (`scripts/deploy-agent.sh`) copia o banco e a versão no ar para o S3, usa as imagens montadas (ou monta) e só então troca. Detalhes e volta: [docs/publicacao.md](docs/publicacao.md).

**Backups** (conexão em `/etc/orvya-backup/offsite.env`; o diário roda às 03:15 UTC):

```bash
systemctl start orvya-php-backup.service              # o conjunto diário, agora
scripts/backup/orvya-copia.sh banco                   # só o banco
scripts/backup/orvya-copia.sh versao                  # as imagens da versão no ar
scripts/backup/orvya-copia.sh enviar <nome> <caminho> # arquivo ou pasta, antes de mexer nele
scripts/backup/orvya-copia.sh listar [pasta]          # o que há no S3
scripts/backup/orvya-copia.sh conferir <chave>        # baixa, confere o hash e lê o conteúdo
```

Restaurar: [docs/restauracao.md](docs/restauracao.md), nunca por cima do banco em uso.

### O que este arquivo ainda diz e não vale mais

- **Verificação** (abaixo): "Antes de enviar, rode pelo menos `backend-style`, `frontend-lint` e o `SchemasPrismaTest`" só vale quando o dono pedir testes. Continua valendo escrever o teste junto com a mudança.
- Pull request, citado em **Regras gerais**, só com o pedido expresso do dono.

## O projeto

Sistema para escritórios de advocacia, multiescritório. O [README](README.md) explica como instalar e testar; [docs/arquitetura.md](docs/arquitetura.md), as camadas; [docs/modulos/README.md](docs/modulos/README.md), o que há em cada módulo.

## Onde fica cada coisa

- `backend/`: Laravel 13, PHP 8.4. `app/Core` (contexto, RLS, permissões, filas, e-mail) e `app/Modules` (um por assunto, registrados em `app/Core/Modules.php`).
- `frontend/`: React 19, Vite e TypeScript. `apps/web` (app, portal e Super Admin), `packages/ui`, `packages/shared` (esquemas, datas, cálculos) e `packages/tokens` (cores e medidas).
- `services/`: `engine` (PDF, DOCX, tribunais), `court-browser` e `realtime`.
- `infra/`, `scripts/`, `tests/e2e` (Playwright) e `site/` (tema do WordPress do orvya.net).

## Regras gerais

- Português do Brasil no código que a pessoa vê, nos comentários e nos commits (`fix(financeiro): ...`, `feat(processos): ...`). Na tela, sem "(s)", nome de fornecedor ou código técnico.
- Um assunto por commit, com o teste junto. Não afrouxe teste, regra de estilo ou lista de segurança só para passar.
- O repositório é privado desde 30/12/2026 (antes, público), e a regra continua: nada de segredo, dado real, endereço de servidor ou descrição de falha aberta em código, commit ou pull request. Veja [SECURITY.md](SECURITY.md).
- Não edite o `CHANGELOG.md`: a publicação grava as notas da versão.
- A mesma API atende os apps de iPhone e Android já instalados: acrescente campos e rotas, não remova nem mude o tipo.
- As regras que existem em mais de um lugar mudam juntas: validação e datas (PHP, `packages/shared` e engine), `schema.prisma` (backend e engine), rotas e cabeçalhos do nginx (`default.conf` e `default.hmr.conf`).

## Verificação

`scripts/checks.sh list` mostra as verificações do CI. Com as dependências instaladas:

```bash
bash scripts/checks.sh backend-style           # Pint ("fix backend-style" corrige)
bash scripts/checks.sh backend-static          # PHPStan
bash scripts/checks.sh backend-tests Contacts  # PHPUnit pelo filtro; precisa dos serviços de teste
bash scripts/checks.sh frontend-types          # e frontend-lint, frontend-tests, frontend-build
bash scripts/checks.sh services-tests          # engine, realtime e court-browser
```

O README mostra como rodá-las no contêiner isolado. Antes de enviar, rode pelo menos `backend-style`, `frontend-lint` e o `SchemasPrismaTest`.

## Fatos que evitam erro

- **Escritório:** `Model::query()` passa pelo RLS e filtra pelo escritório do contexto (`Ctx`). `Model::admin()` ignora o RLS: só com `tenantId` explícito ou em tarefa da plataforma. Em job não há `Ctx::member()`.
- **Permissão:** o atributo no método substitui o da classe, e muitas rotas conferem a permissão no serviço.
- **Banco:** migration nova é SQL em `backend/database/sql/migrations/<data_nome>/migration.sql`, só aditiva, porque voltar de versão não a desfaz. Repita a mudança em `backend/database/prisma/schema.prisma` e `services/engine/prisma/schema.prisma` e gere os models com `node scripts/tools/generate-models.mjs`. Tabela com `tenantId` exige política em `backend/database/sql/rls.sql`.
- **Datas:** `dueDate`, `paidAt` da fatura da plataforma e `publishedAt` são data pura à meia-noite UTC e nunca passam por fuso; `startAt` e `endAt` são instantes em UTC. As regras de negócio usam o fuso de São Paulo.
- **Dinheiro:** conta em centavos (`Core/Shared/Money.php`), texto decimal na API e `Decimal(14,2)` no banco. Nunca repita sozinho uma cobrança no cartão.
- **Vínculo novo** com contato, processo ou atendimento entra em cinco lugares: mescla, exclusão, restauração, expurgo e a lista do que segura o contato.
- **Orvya IA:** é o nome na tela; no código, nas rotas e nas tabelas ele se chama `captain`. Endereço de fora só se abre por `DocumentSource::follow`, que confere cada desvio; o chat usa no máximo metade dos processos do PHP (`OfficeChatSlot`).
- **Planos:** o código compara `ESSENCIAL`, `PROFISSIONAL`, `BUSINESS` e `ENTERPRISE`; o nome e o preço que a pessoa vê vêm do catálogo (Super Admin › Planos). Cortesia só muda pelo Super Admin: o escritório que quer outro plano contrata e paga.
- **Cores:** só pelos tokens; o `frontend-lint` recusa cor escrita à mão. Mudou `packages/tokens/tokens.json`? Rode `pnpm --filter @orvya/tokens sync:backend` em `frontend/`: é a cópia que os e-mails usam.
