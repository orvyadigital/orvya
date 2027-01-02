# Publicação

A produção usa as imagens compiladas, com `COMPOSE_FILE=docker-compose.yml:docker-compose.production.yml` no `.env`. As demais variáveis estão no [README](../README.md#outro-servidor). As imagens são montadas do último commit da `main` da pasta da instalação; mudança sem commit não entra.

## Trocar de versão

1. Traga para a pasta da instalação só o que foi aprovado na VPS de teste, com avanço direto (`git merge --ff-only teste/main`; [CLAUDE.md](../CLAUDE.md), Do teste à produção).
2. Anote a versão e o commit que estão no ar (`GET /api/v1/version`): a volta à mão precisa dos dois. A volta de versão não desfaz migrations.
3. Confira e monte as imagens com antecedência: `scripts/montar.sh <versão>` só confere, e `scripts/montar.sh <versão> --montar` monta, com limite de memória e de processador. Sem isso, o agente monta na hora da troca, pelo mesmo roteiro. A imagem que não mudou é reaproveitada da versão no ar; a do `court-browser`, a do `engine`, a do `backend` e a do `reviewer`, só por 30 dias: depois disso são refeitas, para trazer o Chromium, o LibreOffice e o leitor de PDF atuais.
4. Em Super Admin › Orvya › Sistema, use **Alterar versão**: informe o número (MAIOR.MENOR.CORREÇÃO, maior que o atual) e as notas.

O painel grava o pedido, e o agente do servidor (`scripts/deploy-agent.sh`) faz a troca:

1. confere que o commit novo contém o que está no ar;
2. envia ao S3 o conjunto diário do banco e as imagens da versão no ar, e confere as duas cópias ([backup e restauração](restauracao.md)); sem elas, para aqui;
3. usa as imagens já montadas ou as monta;
4. grava `APP_VERSION` e `GIT_SHA` no `.env` e para a fila e o agendador;
5. recria os contêineres; o `setup` aplica migrations e RLS;
6. espera `/api/v1/readyz` responder;
7. registra as notas no `CHANGELOG.md` e apaga do servidor as imagens da versão anterior, que ficam só no S3.

Se falhar antes da etapa 4, nada muda no ar. Depois dela, o agente volta sozinho às imagens da versão anterior. Nos dois casos, marca o pedido como falho. O log aparece no painel.

Se o próprio agente for encerrado no meio (limite de uma hora, falta de memória, máquina reiniciada), o systemd o chama de novo, e ele fecha o pedido: desfaz a troca que não terminou ou conclui a que já estava no ar. Se ele não voltar, o painel dá a troca por falha depois de 90 minutos sem notícia, e corrige a situação se ele voltar depois e a concluir. Para não esperar, `sudo systemctl start orvya-deploy.service` fecha o pedido; o próximo também o fecha, antes de começar.

O agente é instalado uma vez, na pasta da instalação, com `sudo scripts/install-host-agents.sh`. O mesmo comando instala o agente que troca o nome do host e o DNS por Super Admin › Geral › Servidor. Rode-o de novo, depois da publicação, quando a versão mudar o instalador, um dos agentes (`scripts/deploy-agent.sh`, `scripts/host-agent.sh`) ou as pastas deles: as de situação são só do root, e o painel só escreve na de pedidos.

## Conferir depois

- `GET /api/v1/version` mostra a versão e o commit; `GET /api/v1/readyz`, o banco, o Redis e os arquivos.
- `docker compose ps`: todos os serviços de pé e saudáveis, e o `setup` concluído.
- O registro de erros dos contêineres (`docker compose logs --since 15m`) e as conexões externas (Super Admin › Integrações).
- As filas em Super Admin › Orvya › Sistema: nenhuma falha nova em **Tarefas com falha**.
- Login, um processo, a agenda e a abertura de um documento.

## Voltar à versão anterior

As imagens da versão anterior ficam no S3, em `versoes/`. Para voltar à mão, como root, na pasta da instalação:

```bash
scripts/backup/orvya-copia.sh listar versoes      # escolha orvya-versao-<versão anterior>-….tar.zst
set -a; . /etc/orvya-backup/offsite.env; set +a
aws s3 cp "${ORVYA_OFFSITE_TARGET%/}/versoes/<arquivo>" - | zstd -dc | docker load
docker compose stop horizon scheduler
sed -i -e 's/^APP_VERSION=.*/APP_VERSION=<versão anterior>/' -e 's/^GIT_SHA=.*/GIT_SHA=<commit anterior>/' .env
docker compose up -d --no-build --remove-orphans
```

O `GIT_SHA` não muda o que roda: é o commit que `/api/v1/version` e o Super Admin mostram.

**Com a [interface em HMR](#interface-em-hmr), a interface não volta junto**, nem aqui nem na volta automática do agente: ela vem da pasta `frontend/`, que continua na versão nova. Antes do `up`, tire `docker-compose.production-hmr.yml` do `COMPOSE_FILE`; a interface passa a ser a compilada da versão anterior.

A volta troca só o código, nunca o banco. Por isso toda migration precisa ser aditiva e funcionar com a versão anterior.

## Interface em HMR

`docker-compose.production-hmr.yml` serve a interface da produção direto da pasta `frontend/`, pelo Vite: cada arquivo salvo chega na hora a quem está com o app aberto, sem build nem testes. Um erro de sintaxe salvo ali tira a interface do ar. Para voltar à interface compilada, tire o arquivo do `COMPOSE_FILE` e rode `docker compose up -d --remove-orphans`.
