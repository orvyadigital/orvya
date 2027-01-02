<?php

namespace App\Core\Jobs;

use App\Core\Context\Ctx;
use App\Core\Context\RequestCtx;
use App\Core\Database\DatabaseControl;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use Cron\CronExpression;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Redis;
use RuntimeException;
use Throwable;

/**
 * Registro e execução dos jobs. Os módulos registram handlers nos seus ServiceProviders;
 * a API enfileira e o Horizon consome. O estado de cada job (id, progresso, resultado) fica no Redis
 * com a retenção do Orvya original, atendendo `GET /jobs/:id` e a deduplicação por `jobId`.
 */
class JobsService
{
    public const QUEUE = 'orvya';

    /**
     * Fila dos jobs longos (supervisor `long` do Horizon): as rotinas que esperam o engine (até 30 min por chamada) e os
     * processamentos em lote. Na fila principal, quatro deles ocupavam todo o pool e atrasavam e-mails, webhooks e os
     * crons de minuto.
     */
    public const LONG_QUEUE = 'orvya-long';

    /**
     * Opções de registro dos jobs longos. O prazo fica acima da espera de 1.800 s do engine (a falha da chamada é tratada
     * pelo handler, não cortada pelo worker) e abaixo do `timeout` do supervisor `long`.
     */
    public const LONG = ['queue' => self::LONG_QUEUE, 'timeout' => 3400];

    /** Filas consumidas pelo Horizon (pausa da manutenção de banco). */
    public const QUEUES = [self::QUEUE, self::LONG_QUEUE];

    public const CRON_TZ = 'America/Sao_Paulo';

    /** Retenção por idade dos jobs agendados: 1 hora concluídos, 1 dia falhos. */
    public const CRON_RETENTION = ['removeOnComplete' => ['age' => 3600], 'removeOnFail' => ['age' => 86400]];

    private const DEFAULT_OPTS = ['removeOnComplete' => ['age' => 86400], 'removeOnFail' => ['age' => 7 * 86400], 'attempts' => 3, 'backoff' => ['type' => 'exponential', 'delay' => 5000]];

    /** @var array<string, callable> */
    private array $handlers = [];

    /** @var list<array{name: string, pattern: string}> */
    private array $crons = [];

    /** @var array<string, array{queue?: string, timeout?: int}> fila e prazo de cada handler, quando não os padrões */
    private array $defaults = [];

    /**
     * O handler recebe (array $data, JobHandle $job). `$opts` aceita `queue` (uma de QUEUES) e `timeout` (s), que valem em
     * todo enfileiramento do job, inclusive o do cron; as opções passadas a `enqueue` ainda prevalecem.
     *
     * @param  array{queue?: string, timeout?: int}  $opts
     */
    public function register(string $name, callable|array $handler, array $opts = []): void
    {
        $this->handlers[$name] = $handler;
        $opts = array_intersect_key($opts, ['queue' => 1, 'timeout' => 1]);
        if (isset($opts['queue']) && ! in_array($opts['queue'], self::QUEUES, true)) {
            throw new RuntimeException('Fila desconhecida: '.$opts['queue']);
        }
        if ($opts !== []) {
            $this->defaults[$name] = $opts;
        } else {
            unset($this->defaults[$name]);
        }
    }

    /** @param  array{queue?: string, timeout?: int}  $opts */
    public function cron(string $name, string $pattern, callable|array $handler, array $opts = []): void
    {
        $this->register($name, $handler, $opts);
        $this->crons[] = ['name' => $name, 'pattern' => $pattern];
    }

    /** Fila em que o job entra sem opção explícita. */
    public function queueFor(string $name): string
    {
        return $this->defaults[$name]['queue'] ?? self::QUEUE;
    }

    /** @return array<string, mixed> opções de uma ocorrência de cron */
    private function cronOpts(string $name): array
    {
        return ($this->defaults[$name] ?? []) + self::CRON_RETENTION + ['attempts' => 1];
    }

    /** @return list<array{name: string, pattern: string}> */
    public function listCrons(): array
    {
        return $this->crons;
    }

    /** @return list<string> */
    public function handlerNames(): array
    {
        return array_keys($this->handlers);
    }

    /**
     * Enfileira um job. O escritório e o usuário do contexto vão junto em `__tenantId` e `__userId`.
     * Opções: jobId (deduplica), attempts, backoff, delay (ms), removeOnComplete, removeOnFail, timeout (s) e queue
     * (uma de QUEUES; sem ela, a do registro do handler ou a fila principal).
     *
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $opts
     * @return array{id: string, name: string, data: array<string, mixed>}
     */
    public function enqueue(string $name, array $data = [], array $opts = []): array
    {
        $c = Ctx::get();
        $data['__tenantId'] = $data['__tenantId'] ?? $c->tenantId;
        $data['__userId'] = $c->userId;
        $options = array_merge(self::DEFAULT_OPTS, $this->defaults[$name] ?? [], $opts);
        if (isset($options['queue']) && ! in_array($options['queue'], self::QUEUES, true)) {
            throw new RuntimeException('Fila desconhecida: '.$options['queue']);
        }

        return $this->dispatch($name, $data, $options);
    }

    /** Cursor, registro e push na fila Redis (conexão default de config/queue.php) são publicados no mesmo EXEC. */
    private function dispatchOccurrence(string $name, int $due, int $minute): bool
    {
        $client = Redis::connection()->client();
        $key = 'crons:last:'.$name;
        $last = $client->get($key);
        if ($last !== false && (int) $last >= $due) {
            return false;
        }
        if ($last === false) {
            // Uma primeira ocorrência devida também precisa sobreviver à falha antes do push.
            $client->set($key, (string) ($due === $minute ? $due - 1 : $due), ['NX', 'EX' => 400 * 86400]);
        }
        $client->watch($key);
        try {
            if ((int) $client->get($key) >= $due) {
                return false;
            }
            $options = $this->cronOpts($name);
            $this->watchQueue($client, $name, $options);
            $id = (string) $client->incr('jobs:seq');

            return $this->publishWatched($client, function () use ($client, $key, $due, $name, $id, $options) {
                $this->dispatch($name, ['__tenantId' => null, '__userId' => null], $options, $id);
                $client->setex($key, 400 * 86400, (string) $due);
            });
        } finally {
            $client->unwatch();
        }
    }

    /**
     * Despacha os crons devidos, inclusive a ocorrência perdida enquanto o scheduler esteve parado.
     *
     * O `schedule:work` do Laravel só executa o que vence no minuto corrente: uma parada às 23:55 perdia o snapshot
     * diário e uma às 01:00 adiava `financial.recurring` para o dia seguinte. No original, os repeatable jobs do
     * BullMQ executam uma vez a ocorrência vencida durante a parada. Aqui, a cada minuto, a última ocorrência devida
     * de cada cron (no fuso America/Sao_Paulo, inclusive a do minuto corrente) é reivindicada no Redis e enfileirada
     * uma única vez, com mais de um scheduler ou depois de uma parada. Um cron visto pela primeira vez não recupera
     * o passado (evita disparar todos os crons na primeira implantação), só a ocorrência do minuto corrente.
     *
     * @param  list<array{name: string, pattern: string}>|null  $crons
     * @return list<string> crons enfileirados
     */
    public function dispatchDueCrons(?\DateTimeInterface $now = null, ?array $crons = null): array
    {
        try {
            $this->checkDatabase('scheduler');
        } catch (RuntimeException $e) {
            Log::warning('Crons não despachados: '.$e->getMessage());

            return [];
        }
        $now = \DateTimeImmutable::createFromInterface($now ?? new \DateTimeImmutable)->setTimezone(new \DateTimeZone(self::CRON_TZ));
        $minute = $now->setTime((int) $now->format('H'), (int) $now->format('i'));
        $out = [];
        foreach ($crons ?? $this->crons as $cron) {
            if (count(preg_split('/\s+/', trim($cron['pattern'])) ?: []) !== 5) {
                continue; // `*/30 * * * * *` (segundos) segue no agendamento próprio
            }
            try {
                $due = \DateTimeImmutable::createFromMutable((new CronExpression($cron['pattern']))->getPreviousRunDate($minute, 0, true, self::CRON_TZ));
                if ($this->dispatchOccurrence($cron['name'], $due->getTimestamp(), $minute->getTimestamp())) {
                    $out[] = $cron['name'];
                }
            } catch (Throwable $e) {
                // Um cron com problema não impede os demais (mesmo isolamento de antes, um Schedule::call por cron).
                Log::warning("Cron {$cron['name']} não despachado: ".$e->getMessage());
            }
        }

        return $out;
    }

    /** Redis não desfaz os outros comandos do EXEC se o Lua da fila falhar em uma chave de tipo incorreto. */
    private function watchQueue(\Redis $client, string $name, array $options): void
    {
        $queue = 'queues:'.($options['queue'] ?? $this->queueFor($name));
        $keys = ($options['delay'] ?? 0) > 0
            ? [$queue.':delayed' => \Redis::REDIS_ZSET]
            : [$queue => \Redis::REDIS_LIST, $queue.':notify' => \Redis::REDIS_LIST];
        $client->watch(array_keys($keys));
        foreach ($keys as $key => $expected) {
            if (! in_array($client->type($key), [\Redis::REDIS_NOT_FOUND, $expected], true)) {
                throw new RuntimeException('A fila Redis tem uma chave incompatível com o despacho.');
            }
        }
    }

    /** Comandos sobre a mesma conexão Redis; uma disputa no WATCH aborta todo o despacho. */
    private function publishWatched(\Redis $client, callable $publish): bool
    {
        $client->multi();
        try {
            $publish();

            return $client->exec() !== false;
        } finally {
            if ($client->getMode() === \Redis::MULTI) {
                $client->discard();
            }
        }
    }

    /**
     * Registro e push de um job com `jobId` no mesmo EXEC, se o registro ainda não existe. Separados, uma falha entre os dois
     * deixava um registro sem tarefa na fila, e os pedidos seguintes o encontravam e não enfileiravam nada.
     */
    private function publishOnce(string $key, callable $publish): void
    {
        $redis = Redis::connection();
        $redis->watch($key);
        try {
            if (! $redis->exists($key)) {
                // EXEC recusado: outro processo acabou de criar o registro, e a tarefa é a dele.
                $this->publishWatched($redis->client(), $publish);
            }
        } finally {
            $redis->unwatch();
        }
    }

    /** Reprocessa somente se o registro ainda for o de uma falha; nunca herda a sessão do operador. */
    public function retryFailed(string $id): bool
    {
        $client = Redis::connection()->client();
        $client->watch(self::key($id));
        try {
            $job = $this->find($id);
            if (($job['state'] ?? null) !== 'failed') {
                return false;
            }
            // Registro sem fila (falha anterior à fila do handler): vale a do registro do handler.
            $options = array_merge(self::DEFAULT_OPTS, $this->defaults[$job['name']] ?? [], $job['opts'] ?? [], ['jobId' => $id]);
            $this->watchQueue($client, $job['name'], $options);

            return $this->publishWatched($client, fn () => $this->dispatch($job['name'], $job['data'], $options, $id));
        } finally {
            $client->unwatch();
        }
    }

    public function enqueueCron(string $name): void
    {
        $this->checkDatabase($name);
        $this->dispatch($name, ['__tenantId' => null, '__userId' => null], $this->cronOpts($name));
    }

    /**
     * Com `$allocatedId`, quem chama já abriu o MULTI em que o registro e o push entram.
     *
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $options
     * @return array{id: string, name: string, data: array<string, mixed>}
     */
    private function dispatch(string $name, array $data, array $options, ?string $allocatedId = null): array
    {
        try {
            $redis = Redis::connection();
            $once = $allocatedId === null && isset($options['jobId']);
            $id = $allocatedId ?? (string) ($options['jobId'] ?? $redis->incr('jobs:seq'));
            $delay = (int) ($options['delay'] ?? 0);
            $record = json_encode(['id' => $id, 'name' => $name, 'state' => $delay > 0 ? 'delayed' : 'waiting', 'progress' => 0, 'result' => null, 'failedReason' => null, 'tenantId' => $data['__tenantId'], 'userId' => $data['__userId'], 'data' => $data, 'opts' => $this->publicOpts($options), 'createdAt' => (int) (microtime(true) * 1000)], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $job = new HandlerJob($id, $name, $data, $options);
            if ($once || $allocatedId !== null) {
                $job->onConnection('redis'); // mesmo Redis do MULTI, inclusive se a fila padrão mudar
            }
            if ($delay > 0) {
                $job->delay((int) ceil($delay / 1000));
            }
            $publish = static function () use ($redis, $id, $record, $job): void {
                // A retenção começa ao terminar; até lá vale um prazo longo para não deixar chaves órfãs.
                $redis->setex(self::key($id), 14 * 86400, $record);
                dispatch($job);
            };
            if ($once) {
                $this->publishOnce(self::key($id), $publish);
            } else {
                $publish();
            }

            return ['id' => $id, 'name' => $name, 'data' => $data];
        } catch (Throwable $e) {
            Log::warning('Fila indisponível: '.$e->getMessage());
            throw new RuntimeException('Fila temporariamente indisponível', 0, $e);
        }
    }

    /** @param array<string, mixed> $options @return array<string, mixed> */
    private function publicOpts(array $options): array
    {
        // A fila fica no registro: o reprocessamento de falhas devolve o job à mesma fila.
        return array_intersect_key($options, array_flip(['attempts', 'jobId', 'delay', 'queue', 'timeout', 'backoff', 'removeOnComplete', 'removeOnFail']));
    }

    private static function key(string $id): string
    {
        return "jobs:$id";
    }

    /** @return array<string, mixed>|null */
    public function find(string $id): ?array
    {
        try {
            $raw = Redis::connection()->get(self::key($id));
        } catch (Throwable $e) {
            throw new RuntimeException('Fila temporariamente indisponível', 0, $e);
        }

        $record = $raw ? json_decode($raw, true) : null;

        return is_array($record) ? $record : null; // jobs:seq é um contador, não um registro.
    }

    /** @return array{id: string, name: string, state: string, progress: mixed, result: mixed, failedReason: ?string}|null */
    public function status(string $id): ?array
    {
        $job = $this->find($id);

        return $job ? self::publicStatus($job) : null;
    }

    /**
     * Projeta somente o estado público da mesma leitura usada na autorização. O motivo técnico da falha fica no Console Admin:
     * quem pediu a tarefa lê o texto do AppError ou, sem ele, o genérico.
     */
    public static function publicStatus(array $job): array
    {
        $status = array_intersect_key($job, array_flip(['id', 'name', 'state', 'progress', 'result', 'failedReason']));
        if (isset($status['failedReason'])) {
            $status['failedReason'] = $job['publicReason'] ?? Errors::GENERIC_ERROR_MESSAGE;
        }

        return $status;
    }

    /** @return array{failedReason: string, publicReason: ?string} */
    private static function failure(string|Throwable $reason): array
    {
        return [
            'failedReason' => Errors::withoutQueryData(is_string($reason) ? $reason : $reason->getMessage()),
            'publicReason' => $reason instanceof AppError ? $reason->getMessage() : null,
        ];
    }

    public function updateProgress(string $id, mixed $progress): void
    {
        $this->patch($id, ['progress' => $progress]);
    }

    /** @param array<string, mixed> $changes */
    private function patch(string $id, array $changes, ?int $ttl = null): void
    {
        $redis = Redis::connection();
        $raw = $redis->get(self::key($id));
        if (! $raw) {
            return;
        }
        $job = array_merge(json_decode($raw, true), $changes);
        $encoded = json_encode($job, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($ttl !== null) {
            $redis->setex(self::key($id), $ttl, $encoded);
        } else {
            $redis->set(self::key($id), $encoded, 'KEEPTTL');
        }
    }

    /**
     * Executa o handler no contexto do job. Chamado pelo HandlerJob.
     *
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $opts
     */
    public function execute(string $id, string $name, array $data, int $attemptsMade, int $maxAttempts, array $opts): mixed
    {
        $this->checkDatabase($name);
        $handler = $this->handlers[$name] ?? throw new RuntimeException("Handler não registrado: $name");
        $this->patch($id, ['state' => 'active', 'attemptsMade' => $attemptsMade]);
        $ctx = new RequestCtx("job_$id");
        $ctx->tenantId = $data['__tenantId'] ?? null;
        $ctx->userId = $data['__userId'] ?? null;
        try {
            $result = Ctx::run($ctx, fn () => $this->call($handler, $data, new JobHandle($id, $name, $data, $attemptsMade, $maxAttempts)));
        } catch (Throwable $e) {
            if ($attemptsMade + 1 < $maxAttempts) {
                $this->patch($id, ['state' => 'delayed'] + self::failure($e));
            }
            throw $e;
        }
        try {
            // Três tentativas: depois de uma queda, a primeira que encontra o Redis de volta ainda falha, e só então a conexão
            // se refaz. Sem a conclusão gravada, o registro seguraria o jobId.
            retry([200, 0], fn () => $this->markCompleted($id, $result, $opts['removeOnComplete'] ?? null));
        } catch (Throwable $e) {
            // O handler já terminou: se a falha subisse, a fila executaria a tarefa de novo.
            Log::warning('Falha ao registrar a conclusão do job '.$id.': '.$e->getMessage());
        }

        return $result;
    }

    private function markCompleted(string $id, mixed $result, mixed $retention): void
    {
        if ($retention === true) {
            Redis::connection()->del(self::key($id));

            return;
        }
        $this->patch($id, ['state' => 'completed', 'progress' => 100, 'result' => $result, 'failedReason' => null], is_array($retention) ? (int) ($retention['age'] ?? 86400) : 86400);
    }

    /** @param array<string, mixed> $opts */
    public function markFailed(string $id, string|Throwable $reason, array $opts): void
    {
        $retention = $opts['removeOnFail'] ?? null;
        try {
            if ($retention === true) {
                Redis::connection()->del(self::key($id));

                return;
            }
            $this->patch($id, ['state' => 'failed'] + self::failure($reason), is_array($retention) ? (int) ($retention['age'] ?? 604800) : 604800);
        } catch (Throwable $e) {
            Log::warning('Falha ao registrar o job '.$id.': '.$e->getMessage());
        }
    }

    /** Remove o registro de um job (e libera seu jobId). */
    public function forget(string $id): void
    {
        Redis::connection()->del(self::key($id));
    }

    /** Executa um handler diretamente (testes e execução manual pelo Super Admin). @param array<string, mixed> $data */
    public function runNow(string $name, array $data = []): mixed
    {
        $this->checkDatabase($name);
        $handler = $this->handlers[$name] ?? throw new RuntimeException("Job desconhecido: $name");

        return $this->call($handler, $data, new JobHandle('manual', $name, $data, 0, 1));
    }

    /** Durante a troca de banco, as tarefas aguardam a conexão atualizada (o job falha e é tentado de novo). */
    private function checkDatabase(string $name): void
    {
        try {
            $state = DatabaseControl::read();
        } catch (Throwable $e) {
            throw new RuntimeException('O cadastro de bancos está indisponível; a tarefa não pode iniciar.', 0, $e);
        }
        $outdated = (($state['selection']['revision'] ?? null) ?: 'environment') !== DatabaseControl::revision();
        if ($outdated || (! empty($state['operation']['maintenance']) && $name !== 'database.transfer')) {
            throw new RuntimeException('Banco em manutenção; a tarefa aguarda a conexão atualizada.');
        }
    }

    /** @param array<string, mixed> $data */
    private function call(callable|array $handler, array $data, JobHandle $job): mixed
    {
        if (is_array($handler) && is_string($handler[0])) {
            $handler = [app($handler[0]), $handler[1]];
        }

        return $handler($data, $job);
    }

    /**
     * Conta por estado sem guardar os registros: o Console Admin consulta isto a cada abertura, e a fila retém
     * até 14 dias de jobs (com os dados de cada um). Guardar a lista inteira só para contar pesava centenas de MB.
     *
     * @return array{waiting: int, active: int, completed: int, failed: int, delayed: int}
     */
    public function counts(): array
    {
        $states = ['waiting' => 0, 'active' => 0, 'completed' => 0, 'failed' => 0, 'delayed' => 0];
        $this->eachRecord(static function (array $job) use (&$states) {
            if (isset($states[$job['state'] ?? ''])) {
                $states[$job['state']]++;
            }
        });

        return $states;
    }

    /**
     * Registros do estado pedido (sem estado: todos), até `$limit`. Com limite, a leitura para assim que junta o
     * bastante: o reprocessamento de falhas do Super Admin usa só os primeiros 1.000, e a fila retém até 7 dias de
     * falhas, com os dados de cada job.
     *
     * @return list<array<string, mixed>>
     */
    public function records(?string $state = null, ?int $limit = null): array
    {
        $out = [];
        if ($limit !== null && $limit <= 0) {
            return $out;
        }
        $this->eachRecord(static function (array $job) use ($state, $limit, &$out) {
            if ($state === null || ($job['state'] ?? '') === $state) {
                $out[] = $job;
            }

            return $limit === null || count($out) < $limit;
        });

        return $out;
    }

    /**
     * Percorre os registros `jobs:*` em lotes de 500 (SCAN e um MGET por lote), sem guardar os já visitados. O visitante
     * devolve `false` para parar.
     *
     * @param  callable(array<string, mixed>): mixed  $visit
     */
    private function eachRecord(callable $visit): void
    {
        try {
            $client = Redis::connection()->client();
            $base = (string) $client->getOption(\Redis::OPT_PREFIX);
            $cursor = null;
            do {
                $keys = $client->scan($cursor, $base.'jobs:*', 500);
                $batch = [];
                foreach (is_array($keys) ? $keys : [] as $key) {
                    $short = substr($key, strlen($base));
                    if ($short !== 'jobs:seq') {
                        $batch[] = $short;
                    }
                }
                $values = $batch !== [] ? $client->mget($batch) : [];
                foreach (is_array($values) ? $values : [] as $raw) {
                    $job = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
                    if (is_array($job) && $visit($job) === false) {
                        return;
                    }
                }
            } while ($cursor !== 0 && $cursor !== null);
        } catch (Throwable $e) {
            throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Serviço temporariamente indisponível. Tente novamente em instantes.');
        }
    }

    public function pause(): void
    {
        Redis::connection()->set('jobs:paused', '1');
        foreach (self::QUEUES as $queue) {
            Queue::pause('redis', $queue);
        }
    }

    public function resume(): void
    {
        Redis::connection()->del('jobs:paused');
        foreach (self::QUEUES as $queue) {
            Queue::resume('redis', $queue);
        }
    }
}
