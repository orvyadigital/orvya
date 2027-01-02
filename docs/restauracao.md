# Backup e restauração

## O que é copiado

`scripts/backup/orvya-backup.sh` roda uma vez por dia no servidor, pelo systemd, e guarda a cópia só no S3, cifrada com KMS. Nada fica no servidor: o conjunto é montado na memória (`/dev/shm`) e sai de lá ao terminar. Um segundo timer procura no S3, a cada 6 horas, a última cópia conferida e falha quando ela passa de 26 horas.

Como fica na memória, o conjunto só começa a ser montado quando há nela espaço livre para o banco e os arquivos do MinIO, sem compressão, mais 1 GB. Com menos, a cópia falha, e a publicação, que depende dela, também não segue: aumente a memória do servidor antes de os dados chegarem a esse tamanho.

A falha de qualquer um dos dois é avisada no endereço de `ORVYA_OFFSITE_ALERT_URL`. O painel do Super Admin também mostra "Backup atrasado" quando a última cópia conferida passa das 26 horas, com ou sem esse endereço.

Cada conjunto é um `php-<data>.tar`, com um `.sha256` ao lado depois de conferido, e traz:

| Arquivo | Conteúdo |
| --- | --- |
| `database.dump` | Banco completo (`pg_dump`, formato custom) |
| `roles.sql` | Papéis do banco |
| `production.env` | O `.env` da instalação, com as chaves |
| `compose.production.yml` | O arquivo do Compose daquela data |
| `minio.tar.gz` | Arquivos do volume do MinIO |
| `database-control.tar.gz` | Configuração de seleção do banco |
| `SHA256SUMS`, `manifest.json` | Hashes, commit do código, versão do PostgreSQL e tamanhos |

**O conjunto tem segredos e dados privados: abra só como root e apague a cópia local ao terminar.**

Ficam de fora:

- o Redis: trabalhos ainda na fila se perdem, e as rotinas periódicas recomeçam na próxima ocorrência;
- os números de WhatsApp conectados por [QR Code](modulos/whatsapp-qr.md): depois da volta, cada um precisa ler o código de novo;
- o modelo do `embeddings`, baixado de novo, e a área de trabalho do `onlyoffice`;
- os arquivos de um bucket externo, quando o armazenamento não é o MinIO do Compose. Nesse caso, a proteção é a do próprio bucket.

## Cópias avulsas

`scripts/backup/orvya-copia.sh` usa a mesma conexão e vai direto do comando para o S3, sem arquivo no disco. Serve para o banco (`banco`), as imagens da versão no ar (`versao`) e qualquer arquivo ou pasta antes de uma mudança (`enviar <nome> <caminho>`). Cada cópia é baixada de volta e lida; só então ganha ao lado um `.sha256`. **Sem o `.sha256`, a cópia não vale.** `listar [pasta]` mostra o que há em `banco/`, `versoes/` e `arquivos/`, e `conferir <chave>` repete a conferência. Nenhum dos roteiros apaga ou sobrescreve no S3.

## Instalar o backup

O destino e a chave KMS ficam em `/etc/orvya-backup/offsite.env`; os nomes das variáveis estão no começo de `scripts/backup/orvya-backup.sh`. Com o arquivo pronto, rode `sudo scripts/backup/install.sh`, que avisa se faltar o endereço do aviso de falha. Rode-o de novo, depois da publicação, quando a versão mudar `scripts/backup/` ou `infra/systemd/`. Os scripts contam com o projeto do Compose chamado `orvya` (`COMPOSE_PROJECT_NAME=orvya` no `.env`).

Para ver se o aviso chega: `sudo systemctl start orvya-php-backup-alert@teste.service`.

Para fazer uma cópia na hora: `sudo systemctl start orvya-php-backup.service`. O serviço só termina bem depois de baixar a cópia de volta e conferir o hash.

## Restaurar

Os comandos rodam como root. Num ensaio, siga antes a seção seguinte.

1. **Baixe e confira o conjunto**, numa pasta que só o root leia:

   ```bash
   umask 077; mkdir /dev/shm/restauracao && cd /dev/shm/restauracao   # memória, não disco
   aws s3 cp s3://<bucket>/<prefixo>/php-<data>.tar . && tar -xf php-<data>.tar
   sha256sum -c SHA256SUMS && cat manifest.json
   ```

2. **Prepare o código**: clone o repositório no commit de `manifest.json` (`gitCommit`) e copie o `production.env` para o `.env` da pasta. Não gere outro: sem a `ENCRYPTION_KEY` original, as credenciais cifradas no banco não abrem.

3. **Suba só o banco** e espere ficar saudável. Num volume vazio, a primeira subida já cria os papéis com as senhas do `.env`:

   ```bash
   # antes, traga as imagens da versão (publicacao.md, Voltar à versão anterior) ou monte-as com scripts/montar.sh
   docker compose up -d --no-build --wait postgres
   docker compose exec -T postgres psql -U orvya -d postgres < /dev/shm/restauracao/roles.sql   # "already exists" é esperado
   docker compose exec -T postgres pg_restore -U orvya -d orvya --clean --if-exists --exit-on-error < /dev/shm/restauracao/database.dump
   ```

   O `roles.sql` vem antes porque a instalação pode ter papéis além dos três do projeto; sem eles, o `pg_restore` para no meio. Uma cópia avulsa (`banco/orvya-banco-<data>.dump`) entra no mesmo `pg_restore`, com o `roles.sql` do conjunto diário.

4. **Restaure os volumes**:

   ```bash
   docker compose up --no-start minio app
   for v in miniodata:minio database-control:database-control; do
     docker run --rm --user 0 --entrypoint tar -v "orvya_${v%%:*}:/data" -v /dev/shm/restauracao:/backup:ro \
       "$(docker compose images -q postgres)" -xzf "/backup/${v#*:}.tar.gz" -C /data
   done
   ```

5. **Suba o resto** com `docker compose up -d`. O `setup` reaplica as migrations que faltarem e o RLS.

6. **Confira** como em [publicação](publicacao.md#conferir-depois) e abra um documento antigo, que prova a volta dos arquivos. Depois, apague a pasta da restauração.

## Ensaiar sem risco

Último ensaio, em 27/12/2026: as imagens da 3.1.1 e o conjunto diário vieram do S3 para uma rede sem saída, em 98 s. As 191 tabelas voltaram, com o mesmo volume de linhas da produção, e a aplicação abriu. Ficou de fora o armazenamento de arquivos, que é externo.

Um ensaio com os dados de verdade pode mandar e-mail, cobrar e consultar tribunais. Em outra máquina, sem acesso à internet:

- troque no `.env` o `APP_URL` e deixe em branco as chaves de integração;
- suba sem a fila e sem o agendador: `docker compose up -d --scale horizon=0 --scale scheduler=0`;
- nunca deixe duas instalações com os mesmos dados funcionando ao mesmo tempo;
- ao terminar, apague os volumes e a cópia.
