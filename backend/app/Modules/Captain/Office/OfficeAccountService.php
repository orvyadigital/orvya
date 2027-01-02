<?php

namespace App\Modules\Captain\Office;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\FeatureAccess;
use App\Core\Services\MailTemplates;
use App\Core\Services\PersonalOauth;
use App\Models\CaptainAccount;
use App\Models\CaptainUsage;
use App\Models\ChatgptConnection;
use App\Models\User;
use App\Modules\Captain\CaptainSettings;
use App\Modules\Captain\Chatgpt\ChatgptConnections;
use App\Modules\Captain\Chatgpt\ChatgptLlm;
use App\Modules\Captain\Chatgpt\ChatgptPlatform;
use App\Modules\Captain\Claude\ClaudeConnections;
use App\Modules\Captain\Tools\RunService;
use App\Modules\Subscription\TenantLifecycleService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Preferências do Orvya IA no escritório (Configurações › Orvya IA): as funcionalidades ligadas, quem pode usar e o teto
 * mensal de créditos. A credencial é a da plataforma, ou a conta do Claude que o escritório conectou
 * ({@see ClaudeConnections}): com ela, as respostas usam o plano dele e não gastam créditos.
 *
 * Toda ação passa por {@see run()}: confere a disponibilidade, a permissão e o saldo de créditos (os do plano, ou o
 * teto do escritório se for menor), chama o motor na rota pedida ({@see OfficePolicy}) e registra o uso com o custo
 * real e os créditos cobrados. Chave recusada fica registrada em {@see CaptainSettings}, que é onde alguém pode trocá-la.
 */
class OfficeAccountService
{
    /**
     * `research`: a pesquisa em sites oficiais no chat. `triage`: a triagem automática das publicações que chegam
     * ({@see OfficeTriage}), que usa só a franquia do plano. `whatsapp`: as respostas nas conversas do CRM, sugeridas ou
     * automáticas, conforme cada número. `chatgpt`: cada pessoa pode conectar a própria conta ({@see ChatgptConnections}).
     */
    public const FEATURES = ['editor', 'publications', 'matters', 'copilot', 'knowledge', 'research', 'triage', 'whatsapp', 'chatgpt'];

    public const FEATURE_KIND = ['editor' => 'EDITOR', 'publications' => 'PUBLICATIONS', 'matters' => 'MATTERS', 'copilot' => 'COPILOT', 'knowledge' => 'KNOWLEDGE', 'whatsapp' => 'WHATSAPP'];

    public const TZ = 'America/Sao_Paulo';

    private const ADMINS_ONLY = 'Só os administradores do escritório usam o Orvya IA.';

    /** Cobra o custo real, com o mínimo por pergunta. */
    public const CHARGE_QUESTION = 'question';

    /** Cobra o custo real, sem mínimo: as tarefas curtas do Leve que fazem parte de uma pergunta (rota, título). */
    public const CHARGE_EXACT = 'exact';

    /** Não cobra: a continuação de uma resposta depois de "Pode fazer". O custo fica registrado. */
    public const CHARGE_NONE = 'none';

    /** De quem é a credencial que responde: a conta do Claude do escritório, a assinatura ou a chave de API da plataforma. */
    private const BY_OFFICE = 'office';

    private const BY_SUBSCRIPTION = 'subscription';

    private const BY_KEY = 'key';

    /** Motivo gravado no uso de uma resposta que passou do teto de saída. */
    private const CUT = 'A resposta passou do tamanho máximo.';

    public function __construct(
        private OfficePolicy $policy,
        private OfficeLlm $llm,
        private OfficeLlmCli $cli,
        private CaptainSettings $platform,
        private AuditService $audit,
        private TenantLifecycleService $lifecycle,
        private ChatgptConnections $chatgpt,
        private ChatgptLlm $chatgptLlm,
        private ClaudeConnections $claude,
    ) {}

    public function account(): CaptainAccount
    {
        return CaptainAccount::query()->first()
            ?? CaptainAccount::query()->create(['tenantId' => Ctx::tenantId(), 'features' => []]);
    }

    /** A funcionalidade está ligada nas preferências do escritório do contexto? (Sem preferências salvas, todas estão.) */
    public static function featureOn(string $feature): bool
    {
        $a = CaptainAccount::query()->first();

        return $a === null || self::features($a)[$feature];
    }

    /** @return array{editor: bool, publications: bool, matters: bool, copilot: bool, knowledge: bool, research: bool, triage: bool, whatsapp: bool, chatgpt: bool} */
    public static function features(CaptainAccount $a): array
    {
        $f = is_array($a->features) ? $a->features : [];
        $out = [];
        foreach (self::FEATURES as $k) {
            $out[$k] = ($f[$k] ?? true) !== false;
        }

        /** @var array{editor: bool, publications: bool, matters: bool, copilot: bool, knowledge: bool, research: bool, triage: bool, whatsapp: bool, chatgpt: bool} $out */
        return $out;
    }

    public static function monthStart(?string $month = null): Carbon
    {
        return $month !== null
            ? Carbon::createFromFormat('Y-m-d H:i:s', "$month-01 00:00:00", self::TZ)->utc()
            : Carbon::now(self::TZ)->startOfMonth()->utc();
    }

    /** @return Builder<CaptainUsage> */
    private static function monthQuery(string $tenantId, ?string $month)
    {
        $start = self::monthStart($month);
        $end = $start->copy()->setTimezone(self::TZ)->addMonth()->startOfMonth()->utc();

        return CaptainUsage::admin()->where('tenantId', $tenantId)->where('createdAt', '>=', $start)->where('createdAt', '<', $end);
    }

    /** Créditos gastos no mês. */
    public static function monthCredits(string $tenantId, ?string $month = null): float
    {
        return round((float) self::monthQuery($tenantId, $month)->sum('credits'), 3);
    }

    /** Respostas do mês que deram certo, sem as tarefas curtas do Leve (rota e título). */
    public static function monthActions(string $tenantId, ?string $month = null): int
    {
        return self::monthQuery($tenantId, $month)->where('status', 'OK')
            ->where(static fn ($q) => $q->whereNull('route')->orWhere('route', '!=', 'LIGHT'))->count();
    }

    /**
     * Saldo de créditos do mês: os do plano, ou o teto do escritório se for menor. `low` a partir de 20% do total;
     * `blocked` quando zerou.
     *
     * @return array{total: int, used: float, left: float, low: bool, blocked: bool}
     */
    public function balance(string $tenantId, ?CaptainAccount $a = null): array
    {
        $total = $this->policy->forPlan(OfficePolicy::planOf($tenantId))['credits'];
        $limit = ($a ?? $this->account())->monthlyCreditLimit;
        if ($limit !== null) {
            $total = min($total, $limit);
        }
        $used = self::monthCredits($tenantId);
        $left = max(0.0, round($total - $used, 3));

        return ['total' => $total, 'used' => $used, 'left' => $left, 'low' => $left <= $total * OfficePolicy::LOW_CREDITS, 'blocked' => $left <= 0];
    }

    /**
     * O saldo como as telas o mostram: ele não acaba nem bloqueia com a conta do Claude do escritório conectada, ou para
     * quem conectou o próprio ChatGPT (`$personal`).
     *
     * @return array{total: int, used: float, left: float, low: bool, blocked: bool}
     */
    private function credits(CaptainAccount $a, bool $personal = false): array
    {
        $balance = $this->balance($a->tenantId, $a);

        return $personal || ClaudeConnections::connected($a) ? ['low' => false, 'blocked' => false] + $balance : $balance;
    }

    /** As preferências do escritório deixam a pessoa do contexto usar a IA? */
    public static function allowsMember(CaptainAccount $a): bool
    {
        return $a->members === 'ALL' || Ctx::member()->isAdmin;
    }

    private static function blockedMessage(): string
    {
        return 'Os créditos do Orvya IA deste mês acabaram. Eles voltam no dia 1º do próximo mês.';
    }

    /** O que a tela do usuário precisa saber para mostrar os botões do Orvya IA e o saldo. */
    public function status(): array
    {
        $tenantId = Ctx::tenantId();
        if (! $this->policy->availableFor($tenantId)) {
            return ['available' => false];
        }
        $a = $this->account();
        $allowed = self::allowsMember($a);
        $claude = ClaudeConnections::connected($a);
        $ready = $claude || $this->platform->readyFor($tenantId);
        // Com o ChatGPT da pessoa conectado, nem a credencial da plataforma nem o saldo do escritório a param.
        $personal = $this->chatgpt->current() !== null;
        $credits = $this->credits($a, $personal);

        return [
            'available' => true,
            'engine' => $personal ? 'chatgpt' : 'orvya',
            // A conta do Claude do escritório responde: a tela troca a marca do Orvya IA pela do Claude.
            'claude' => $claude && ClaudeConnections::token($a) !== null,
            'chatgptEnabled' => $this->chatgpt->available(),
            'ready' => $ready || $personal,
            'canUse' => $allowed && ! $credits['blocked'],
            // Autorizar o que já foi pedido não cobra de novo: o fim dos créditos não impede.
            'canDecide' => $allowed,
            'features' => self::features($a),
            'credits' => $credits,
            'triagePaused' => $ready && $this->triagePaused($tenantId, $a),
            'reason' => match (true) {
                ! $ready && ! $personal => 'O Orvya IA está indisponível no momento. Tente mais tarde.',
                ! $allowed => self::ADMINS_ONLY,
                $credits['blocked'] => self::blockedMessage(),
                default => null,
            },
        ];
    }

    /** @return array<string, mixed> */
    public function view(): array
    {
        $tenantId = Ctx::tenantId();
        $a = $this->account();
        $plan = $this->policy->forPlan(OfficePolicy::planOf($tenantId));

        return [
            'available' => $this->policy->availableFor($tenantId),
            'ready' => $this->platform->readyFor($tenantId),
            'features' => self::features($a),
            'chatgptAvailable' => app(ChatgptPlatform::class)->enabled(),
            'members' => $a->members,
            'monthlyCreditLimit' => $a->monthlyCreditLimit,
            'triagePaused' => $this->triagePaused($tenantId, $a),
            'usage' => [
                'month' => Carbon::now(self::TZ)->format('Y-m'),
                'actions' => self::monthActions($tenantId),
                'planCredits' => $plan['credits'],
                ...$this->credits($a),
            ],
        ];
    }

    /** @param array<string, mixed> $input */
    public function save(array $input): array
    {
        $a = $this->account();
        $patch = [];
        if (isset($input['features'])) {
            $patch['features'] = [...self::features($a), ...array_intersect_key($input['features'], array_flip(self::FEATURES))];
        }
        if (isset($input['members'])) {
            $patch['members'] = $input['members'];
        }
        if (array_key_exists('monthlyCreditLimit', $input)) {
            $patch['monthlyCreditLimit'] = $input['monthlyCreditLimit'];
        }
        if ($patch !== []) {
            $a->update($patch);
            $this->audit->log(['action' => 'captain.account.update', 'entity' => 'CaptainAccount', 'entityId' => $a->id, 'after' => $patch]);
        }

        return $this->view();
    }

    /**
     * Quantas publicações a triagem automática ainda pode ler neste mês: o que sobra dos créditos do mês, sem parte
     * reservada a quem pergunta, dividido pelo mínimo cobrado por pergunta. O gasto de todo o escritório conta.
     */
    public function triageRoom(CaptainAccount $a): int
    {
        return $this->triageRoomFor($a->tenantId, $a);
    }

    /** O mesmo, para um escritório fora do contexto atual (a varredura das publicações), com ou sem preferências salvas. */
    public function triageRoomFor(string $tenantId, ?CaptainAccount $a = null): int
    {
        // Pela conta do Claude do escritório, a triagem não gasta créditos.
        if ($a !== null && ClaudeConnections::connected($a)) {
            return PHP_INT_MAX;
        }
        $total = $this->policy->forPlan(OfficePolicy::planOf($tenantId))['credits'];
        if ($a?->monthlyCreditLimit !== null) {
            $total = min($total, $a->monthlyCreditLimit);
        }
        $room = $total - self::monthCredits($tenantId);
        $each = max(0.001, $this->policy->credit()['minPerQuestion']);

        return max(0, (int) floor($room / $each));
    }

    /** A triagem automática das publicações está ligada nas preferências do escritório? */
    public static function triageOn(CaptainAccount $a): bool
    {
        $f = self::features($a);

        return $f['publications'] && $f['triage'];
    }

    /** O escritório usa a triagem automática, mas ela parou por falta de créditos até o mês seguinte? */
    private function triagePaused(string $tenantId, CaptainAccount $a): bool
    {
        return self::triageOn($a) && FeatureAccess::enabled('publications', $tenantId) && $this->triageRoom($a) < 1;
    }

    /**
     * Pode usar a funcionalidade agora? Lança o motivo quando não. `$credits = false` deixa passar sem saldo: a
     * continuação depois de "Pode fazer" não cobra de novo. `$system`: o Orvya IA trabalhando sozinho (a triagem
     * automática das publicações ou a resposta automática do WhatsApp), sem pessoa: não confere quem usa. A triagem fica
     * dentro de {@see triageRoom()}; a resposta a um cliente, dentro do saldo do mês, como a de quem pergunta. Quem
     * conectou o próprio ChatGPT, e o escritório que conectou o próprio Claude, não dependem do saldo.
     */
    public function assertCanUse(string $feature, bool $credits = true, bool $system = false): CaptainAccount
    {
        $tenantId = Ctx::tenantId();
        if (! $this->policy->availableFor($tenantId)) {
            throw Errors::rule('CAPTAIN_UNAVAILABLE', 'O Orvya IA não está disponível no plano do escritório.');
        }
        $a = $this->account();
        // O documento da base é lido no job, sem pessoa no contexto; quem o cadastra é sempre administrador.
        $job = $feature === 'knowledge' && Ctx::get()->member === null;
        if (! $system && ! $job && ! self::allowsMember($a)) {
            throw Errors::forbidden(self::ADMINS_ONLY);
        }
        $triage = $system && $feature !== 'whatsapp';
        if (! self::features($a)[$feature] || ($triage && ! self::features($a)['triage'])) {
            throw Errors::rule('CAPTAIN_FEATURE_OFF', 'Esta funcionalidade do Orvya IA está desligada em Configurações › Orvya IA.');
        }
        if ($triage) {
            if ($this->triageRoom($a) < 1) {
                throw Errors::planLimit(self::blockedMessage());
            }

            return $a;
        }
        if ($credits && ! ClaudeConnections::connected($a) && $this->balance($tenantId, $a)['blocked'] && $this->personal($feature, $system) === null) {
            throw Errors::planLimit(self::blockedMessage());
        }

        return $a;
    }

    /**
     * A conta do ChatGPT que responde pela pessoa, se ela conectou uma. O que o Orvya IA faz sozinho e a leitura dos
     * documentos da base são do escritório: nunca saem do plano de alguém.
     */
    private function personal(string $feature, bool $automatic = false): ?ChatgptConnection
    {
        return $automatic || $feature === 'knowledge' ? null : $this->chatgpt->current();
    }

    /**
     * A resposta pelo ChatGPT da pessoa: sem custo para a plataforma e sem créditos, e as falhas são dela, não da Orvya.
     *
     * @param  list<array<string, mixed>>  $messages
     * @param  list<array<string, mixed>>  $tools
     * @return array<string, mixed> como {@see run()}
     */
    private function runPersonal(CaptainAccount $a, ChatgptConnection $c, string $feature, string $task, string $system, array $messages, array $tools, ?callable $execute, ?callable $onEvent, string $route, bool $partial = false): array
    {
        $model = $this->chatgpt->model($c);
        try {
            $r = $this->chatgptLlm->run(fn (?string $failed = null) => $this->chatgpt->accessToken($c, $failed), $model, $system, $messages, $tools, $execute, $onEvent);
        } catch (OfficeLlmException $e) {
            $this->record($a, $feature, $task, $model, $route, $e->usage, error: $e->getMessage());
            if ($e->kind === 'AUTH') {
                PersonalOauth::refused($c);
            }
            throw match ($e->kind) {
                'AUTH' => Errors::rule('CHATGPT_RECONNECT', (string) $e->userMessage),
                'LIMIT' => Errors::rateLimited((string) $e->userMessage),
                default => Errors::upstream($e->userMessage ?? 'O ChatGPT não conseguiu responder agora. Tente de novo.'),
            };
        }
        $cut = ! $partial && ($r['cut'] ?? false) === true;
        $this->record($a, $feature, $task, $model, $route, $r, error: $cut ? self::CUT : null);

        return self::answer($r, $model, $route, 0.0, $partial || $onEvent !== null);
    }

    /**
     * @param  array<string, mixed>  $r  como {@see OfficeLlm::run()}
     * @param  bool  $partial  quem pediu sabe o que fazer com a resposta cortada
     * @return array<string, mixed> como {@see run()}
     */
    private static function answer(array $r, string $model, string $route, float $credits, bool $partial): array
    {
        $cut = ($r['cut'] ?? false) === true;
        if ($cut && ! $partial) {
            throw Errors::rule('CAPTAIN_CUT', 'O Orvya IA não terminou a resposta, que passou do tamanho máximo. Tente de novo ou peça por partes.');
        }
        $result = [
            'text' => $r['text'], 'tools' => $r['tools'], 'model' => $model, 'route' => $route, 'credits' => $credits,
            'stopped' => (bool) ($r['stopped'] ?? false), 'cut' => $cut, 'inputTokens' => (int) $r['inputTokens'], 'outputTokens' => (int) $r['outputTokens'],
        ];
        if (($r['paused'] ?? false) === true) {
            $result += [
                'paused' => true,
                'transcript' => $r['transcript'] ?? [],
                'results' => $r['results'] ?? [],
                'pending' => $r['pending'] ?? [],
            ];
        }

        return $result;
    }

    /**
     * O motor e a credencial do escritório do contexto: a conta do Claude que ele conectou; a assinatura da plataforma,
     * se ele for o escolhido (ou todos os escritórios) em Super Admin › Orvya IA; ou a Messages API com a chave da
     * plataforma. As duas primeiras respondem pelo Claude Code CLI.
     *
     * @return array{0: OfficeLlm, 1: string|null, 2: string} motor, credencial e de quem ela é (`BY_*`)
     */
    private function engine(CaptainAccount $a): array
    {
        if (ClaudeConnections::connected($a)) {
            $token = ClaudeConnections::token($a);
            if ($token === null) {
                // Nada é apagado: com a chave de cifra certa, a conexão volta a valer.
                $this->fail(new OfficeLlmException('AUTH', 'O token do Claude do escritório não pôde ser lido.'), self::BY_OFFICE);
            }

            return [$this->cli, $token, self::BY_OFFICE];
        }
        if ($this->platform->usesSubscription($a->tenantId)) {
            return [$this->cli, $this->platform->subscriptionToken(), self::BY_SUBSCRIPTION];
        }

        return [$this->llm, $this->platform->apiKey(), self::BY_KEY];
    }

    /**
     * O custo de uma chamada para a plataforma: a conta do escritório não custa nada a ela.
     *
     * @param  array<string, mixed>  $usage  os tokens, como em {@see OfficeLlm::run()}
     */
    private function cost(string $by, string $model, array $usage): float
    {
        return $by === self::BY_OFFICE ? 0.0 : $this->policy->cost($model, ...self::tokens($usage));
    }

    /**
     * @param  array<string, mixed>  $usage
     * @return list<int> entrada, saída, cache lido, cache gravado e cache gravado por 1 h
     */
    private static function tokens(array $usage): array
    {
        return array_map(static fn (string $k) => (int) ($usage[$k] ?? 0), ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'cacheWrite1hTokens']);
    }

    /**
     * Executa uma ação do Orvya IA: saldo, chave da plataforma, motor na rota pedida e registro do uso com o custo real e
     * os créditos ({@see CHARGE_QUESTION}, {@see CHARGE_EXACT} ou {@see CHARGE_NONE}).
     *
     * Na rota Forte, uma falha do motor antes de qualquer texto chegar à pessoa passa a resposta para a Reserva (se
     * estiver ligada), que segue da última volta completa, sem repetir as consultas. A tentativa que falhou fica registrada
     * com o custo real, sem cobrar.
     *
     * Com `$onEvent`, a resposta chega em tempo real ({@see OfficeLlm::run()}); interrompida pela pessoa, é cobrada (os
     * tokens foram gastos) e volta com `stopped`. Antes de a pergunta ir de novo ao modelo, pela chave de API ou pela
     * Reserva, ele recebe `retry`: o que a tentativa que falhou pediu e ficou à espera não vale mais.
     *
     * Cortada no tamanho máximo ({@see OfficeLlm::run()}), a resposta não é cobrada: a pessoa ainda vai pedir o resto. Com
     * `$onEvent`, volta com `cut`; sem ele, falha com CAPTAIN_CUT, porque um texto pela metade não serve. `$partial` é de
     * quem aproveita o que chegou inteiro (as perguntas da base): a cortada vale e é cobrada como as outras.
     *
     * Uma ferramenta que altera dados pausa a execução: a resposta volta com `paused` e o que a tela precisa para
     * pedir a confirmação ({@see RunService}). O que foi gasto até ali já foi cobrado.
     *
     * Para quem conectou o próprio ChatGPT, quem responde é ele ({@see runPersonal()}). Pela conta do Claude do escritório,
     * a resposta não custa à plataforma nem gasta créditos, e uma falha dela não passa a resposta para a chave de API.
     *
     * @param  list<array{role: string, content: string|list<array<string, mixed>>}>  $messages
     * @param  list<array{name: string, description: string, schema: array<string, mixed>}>  $tools
     * @return array{text: string, tools: list<string>, model: string, route: string, credits: float, stopped: bool, cut: bool, inputTokens: int, outputTokens: int, paused?: bool, transcript?: list<array<string, mixed>>, results?: list<array<string, mixed>>, pending?: list<array<string, mixed>>}
     */
    public function run(string $feature, string $task, string $system, array $messages, array $tools = [], ?callable $execute = null, int $maxTokens = 4000, ?callable $onEvent = null, string $route = OfficePolicy::STANDARD, string $charge = self::CHARGE_QUESTION, bool $automatic = false, bool $partial = false): array
    {
        $a = $this->assertCanUse($feature, $charge !== self::CHARGE_NONE, $automatic);
        if (($personal = $this->personal($feature, $automatic)) !== null) {
            return $this->runPersonal($a, $personal, $feature, $task, $system, $messages, $tools, $execute, $onEvent, $route, $partial);
        }
        [$llm, $key, $by] = $this->engine($a);
        $key ??= throw Errors::rule('CAPTAIN_NOT_READY', 'O Orvya IA está indisponível no momento. Tente mais tarde.');
        $emitted = false;
        $listener = $onEvent === null ? null : static function (string $type, array $data) use ($onEvent, &$emitted) {
            if ($type === 'text') {
                $emitted = true;
            }

            return $onEvent($type, $data);
        };
        $retry = static function () use ($onEvent): void {
            if ($onEvent !== null) {
                $onEvent('retry', []);
            }
        };
        $target = $this->policy->route($route) ?? $this->policy->route(OfficePolicy::STANDARD);
        try {
            $r = $llm->run($key, $target['model'], $system, $messages, $tools, $execute, $maxTokens, $listener, $target['effort']);
        } catch (OfficeLlmException $e) {
            $this->recordFailure($a, $feature, $task, $target['model'], $route, $e, $by);
            // A assinatura falhou antes de qualquer texto: com a chave de API configurada, a resposta vai por ela.
            $apiKey = $by === self::BY_SUBSCRIPTION && ! $emitted ? $this->platform->apiKey() : null;
            if ($apiKey !== null) {
                Log::warning('Assistente: a assinatura do Claude falhou e a chave de API respondeu', ['mensagem' => $e->getMessage()]);
                $retry();
                try {
                    $r = $this->llm->run($apiKey, $target['model'], $system, $messages, $tools, $execute, $maxTokens, $listener, $target['effort']);
                    $by = self::BY_KEY;
                    $this->subscriptionFailed($e, $key);
                } catch (OfficeLlmException $again) {
                    $this->recordFailure($a, $feature, $task, $target['model'], $route, $again, self::BY_KEY);
                    $this->subscriptionFailed($e, $key, $again->kind !== 'AUTH');
                    $this->fail($again, self::BY_KEY, $apiKey);
                }
            }
        }
        if (! isset($r) && isset($e)) {
            /** @var OfficeLlmException $e */
            $fallback = $route === OfficePolicy::STRONG ? $this->policy->route(OfficePolicy::FALLBACK) : null;
            if ($fallback === null || $emitted || ! in_array($e->kind, ['UPSTREAM', 'LIMIT'], true)) {
                $this->fail($e, $by, $key);
            }
            Log::warning('Assistente: a rota Forte falhou e a Reserva respondeu', ['mensagem' => $e->getMessage()]);
            $route = OfficePolicy::FALLBACK;
            $target = $fallback;
            $retry();
            try {
                $r = $llm->run($key, $target['model'], $system, $e->transcript !== [] ? $e->transcript : $messages, $tools, $execute, $maxTokens, $listener, $target['effort']);
            } catch (OfficeLlmException $again) {
                $this->recordFailure($a, $feature, $task, $target['model'], $route, $again, $by);
                $this->fail($again, $by, $key);
            }
        }
        if (! isset($r)) {
            // Sem resposta e sem erro guardado não acontece: cada falha acima termina em fail().
            throw new \LogicException('Assistente: chamada ao modelo terminou sem resposta.');
        }
        $cut = ! $partial && ($r['cut'] ?? false) === true;
        $cost = $this->cost($by, $target['model'], $r);
        $credits = $cut || $by === self::BY_OFFICE || $charge === self::CHARGE_NONE ? 0.0 : $this->policy->credits($cost, $charge === self::CHARGE_QUESTION);
        $this->record($a, $feature, $task, $target['model'], $route, $r, $cost, $credits, $cut ? self::CUT : null);
        if ($by !== self::BY_OFFICE) {
            $this->platform->clearFailure($by === self::BY_SUBSCRIPTION);
        }

        return self::answer($r, $target['model'], $route, $credits, $partial || $onEvent !== null);
    }

    /**
     * Tarefa curta na rota Leve (a checagem da rota de uma pergunta, o título da conversa): o texto da resposta, ou null
     * se falhar. Faz parte de uma pergunta já liberada, então não confere o saldo; cobra o custo real, sem mínimo.
     */
    public function light(string $task, string $system, string $content, int $maxTokens = 1024): ?string
    {
        try {
            if (($personal = $this->personal('copilot')) !== null) {
                // O modelo é o que a pessoa escolheu: não há rota a decidir.
                return $task === 'rota' ? null : trim($this->runPersonal($this->account(), $personal, 'copilot', $task, $system, [['role' => 'user', 'content' => $content]], [], null, null, OfficePolicy::LIGHT)['text']);
            }
            $a = $this->account();
            [$llm, $key, $by] = $this->engine($a);
            $target = $this->policy->route(OfficePolicy::LIGHT);
            if ($key === null || $target === null) {
                return null;
            }
            try {
                $r = $llm->run($key, $target['model'], $system, [['role' => 'user', 'content' => $content]], [], null, $maxTokens, null, $target['effort']);
            } catch (OfficeLlmException $e) {
                $this->recordFailure($a, 'copilot', $task, $target['model'], OfficePolicy::LIGHT, $e, $by);

                return null;
            }
            $cut = ($r['cut'] ?? false) === true;
            $cost = $this->cost($by, $target['model'], $r);
            $this->record($a, 'copilot', $task, $target['model'], OfficePolicy::LIGHT, $r, $cost, $cut || $by === self::BY_OFFICE ? 0.0 : $this->policy->credits($cost, false), $cut ? self::CUT : null);

            return $cut ? null : trim($r['text']);
        } catch (Throwable $e) {
            report($e);

            return null;
        }
    }

    /**
     * Token da assinatura recusado: fica registrado em Super Admin › Orvya IA › Configurações. `$keyWorks`: a chave de
     * API, se houver, não foi recusada também e responde no lugar da assinatura.
     */
    private function subscriptionFailed(OfficeLlmException $e, #[\SensitiveParameter] ?string $token, bool $keyWorks = true): void
    {
        if ($e->kind === 'AUTH') {
            Log::error('Assistente: a Anthropic recusou o token da assinatura do Claude', ['mensagem' => $e->getMessage()]);
            $this->refused($e, $token, true, $keyWorks && $this->platform->apiKey() !== null);
        }
    }

    /**
     * Sem a chave, o Orvya IA para em todos os escritórios que dependem dela: os Super Admins recebem um e-mail por
     * ocorrência. Com `$reserve`, a chave de API responde no lugar da assinatura e nenhum escritório percebe. `$used` é a
     * credencial recusada: se ela já foi trocada, não há o que avisar.
     */
    private function refused(OfficeLlmException $e, #[\SensitiveParameter] ?string $used, bool $subscription = false, bool $reserve = false): void
    {
        if (! $this->platform->recordFailure($e->getMessage(), $subscription, $used)) {
            return;
        }
        if ($reserve) {
            $this->lifecycle->notifySuperAdmins('ops.alert', 'Orvya IA: token da assinatura recusado — Orvya', 'Orvya IA respondendo pela chave de API',
                '<p>A Anthropic recusou o token da assinatura do Orvya IA. Até a troca, os escritórios da assinatura continuam atendidos pela chave de API, com custo por uso.</p>'
                .'<p>Motivo informado: '.MailTemplates::escapeHtml($e->getMessage()).'</p><p>Troque o token em Super Admin › Orvya IA › Configurações.</p>');

            return;
        }
        $this->lifecycle->notifySuperAdmins('ops.alert', 'Orvya IA parado: '.($subscription ? 'token recusado' : 'chave recusada').' — Orvya', 'Orvya IA indisponível para os escritórios',
            '<p>A Anthropic recusou '.($subscription ? 'o token da assinatura' : 'a chave de API').' do Orvya IA. Até a troca, os escritórios que dependem '.($subscription ? 'dele' : 'dela').' leem que o Orvya IA está indisponível no momento.</p>'
            .'<p>Motivo informado: '.MailTemplates::escapeHtml($e->getMessage()).'</p><p>Confira em Super Admin › Orvya IA › Configurações.</p>');
    }

    /**
     * Falha do motor como erro da API do Orvya, sem nome de fornecedor nem código técnico: o detalhe fica no registro do
     * uso. Chave (ou token da assinatura) recusada fica registrada para a plataforma. A falha da conta do Claude do
     * escritório é dele: a mensagem diz o que fazer com ela.
     */
    private function fail(OfficeLlmException $e, string $by, #[\SensitiveParameter] ?string $used = null): never
    {
        if ($by === self::BY_OFFICE) {
            throw match ($e->kind) {
                'AUTH' => Errors::rule('CLAUDE_RECONNECT', 'O Claude do escritório precisa ser conectado de novo. Um administrador faz isso em Configurações › Integrações › Claude.'),
                'LIMIT' => Errors::rateLimited('O limite de uso do plano do Claude do escritório foi atingido. Tente de novo mais tarde.'),
                default => self::unanswered($e),
            };
        }
        if ($by === self::BY_SUBSCRIPTION && $e->kind === 'AUTH') {
            $this->subscriptionFailed($e, $used);
        } elseif ($e->kind === 'AUTH') {
            Log::error('Assistente: a Anthropic recusou a chave de API da plataforma', ['mensagem' => $e->getMessage()]);
            $this->refused($e, $used);
        }
        throw match ($e->kind) {
            'AUTH' => Errors::upstream('O Orvya IA está indisponível no momento. Tente mais tarde.'),
            'LIMIT' => Errors::rateLimited('O Orvya IA está com pedidos demais agora. Tente de novo em alguns minutos.'),
            default => self::unanswered($e),
        };
    }

    private static function unanswered(OfficeLlmException $e): AppError
    {
        return Errors::upstream($e->kind === 'REQUEST'
            ? 'O Orvya IA não conseguiu atender a este pedido. Se mandou um arquivo, confira se ele abre sem senha e mande só as páginas que interessam. Se continuar assim, fale com o suporte do Orvya.'
            : ($e->userMessage ?? 'O Orvya IA não conseguiu responder agora. Tente de novo.'));
    }

    /**
     * A tentativa que falhou, com o que ela gastou: sai do custo da plataforma, não dos créditos do escritório. A conta do
     * Claude do escritório, recusada, sai: a tela pede para conectar de novo.
     */
    private function recordFailure(CaptainAccount $a, string $feature, string $task, string $model, string $route, OfficeLlmException $e, string $by): void
    {
        $this->record($a, $feature, $task, $model, $route, $e->usage, $this->cost($by, $model, $e->usage), error: $e->getMessage());
        if ($by === self::BY_OFFICE && $e->kind === 'AUTH') {
            $this->claude->refused($a);
        }
    }

    /**
     * O uso de uma chamada; com `$error`, a que falhou.
     *
     * @param  array<string, mixed>  $usage  os tokens, como em {@see OfficeLlm::run()}
     */
    private function record(CaptainAccount $a, string $feature, string $task, string $model, string $route, array $usage, float $cost = 0.0, float $credits = 0.0, ?string $error = null): void
    {
        [$in, $out, $cacheRead, $cacheWrite] = self::tokens($usage);
        CaptainUsage::query()->create([
            // Sem pessoa na triagem automática: o uso fica sem autor.
            'tenantId' => $a->tenantId, 'userId' => Ctx::get()->userId, 'feature' => self::FEATURE_KIND[$feature],
            'task' => mb_substr($task, 0, 60), 'model' => mb_substr($model, 0, 80), 'route' => OfficePolicy::ROUTE_CODE[$route] ?? null,
            'status' => $error === null ? 'OK' : 'FAILED', 'inputTokens' => $in, 'outputTokens' => $out, 'cacheReadTokens' => $cacheRead, 'cacheWriteTokens' => $cacheWrite,
            'costUsd' => number_format($cost, 6, '.', ''), 'credits' => number_format($credits, 3, '.', ''),
            'error' => $error !== null ? mb_substr($error, 0, 500) : null,
        ]);
    }

    /** Uso do mês do escritório: créditos por funcionalidade e por pessoa (com o número de respostas). */
    public function usage(?string $month): array
    {
        $start = self::monthStart($month);
        $end = $start->copy()->setTimezone(self::TZ)->addMonth()->startOfMonth()->utc();
        $base = CaptainUsage::query()->where('createdAt', '>=', $start)->where('createdAt', '<', $end);
        $byFeature = (clone $base)->where('status', 'OK')->selectRaw('feature, sum(credits) as c')->groupBy('feature')->pluck('c', 'feature')->all();
        $rows = (clone $base)->where('status', 'OK')->whereNotNull('userId')
            ->selectRaw('"userId", sum(credits) as c, count(*) filter (where route is null or route <> \'LIGHT\') as n')
            ->groupBy('userId')->orderByDesc('c')->limit(20)->get();
        $names = $rows->isNotEmpty() ? User::admin()->whereIn('id', $rows->pluck('userId')->all())->pluck('name', 'id')->all() : [];
        $failed = (clone $base)->where('status', 'FAILED')->count();

        return [
            'month' => $start->copy()->setTimezone(self::TZ)->format('Y-m'),
            'byFeature' => array_map(static fn ($c) => round((float) $c, 3), $byFeature),
            'byUser' => $rows->map(static fn ($r) => ['userId' => $r->userId, 'name' => $names[$r->userId] ?? 'Usuário', 'credits' => round((float) $r->c, 3), 'actions' => (int) $r->n])->values()->all(),
            'failed' => $failed,
        ];
    }
}
