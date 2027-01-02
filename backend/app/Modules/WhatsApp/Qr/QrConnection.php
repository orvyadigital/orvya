<?php

namespace App\Modules\WhatsApp\Qr;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Jobs\JobsService;
use App\Core\Services\AuditService;
use App\Core\Services\RateLimitService;
use App\Core\Support\Crypto;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppQrSession;
use App\Modules\Alerts\AlertsService;
use App\Modules\Tenants\PlanLimitsService;
use App\Modules\WhatsApp\ConnectionService;
use App\Modules\WhatsApp\InboundService;
use App\Modules\WhatsApp\Numbers;
use App\Modules\WhatsApp\WhatsAppAccess;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Número ligado por QR Code, como um aparelho conectado do WhatsApp (docs/modulos/whatsapp-qr.md).
 *
 * A sessão (`WhatsAppQrSession`) nasce antes do número: só depois da leitura do código se sabe qual ele é. O que protege o
 * número aqui é não mexer na ligação à toa: queda de rede se resolve sozinha no serviço, restrição não reconecta, e parear de
 * novo só quando o celular desfez a conexão.
 */
class QrConnection
{
    public const JOB_REMOVE = 'whatsapp.qr.remove';

    public const SESSION_PREFIX = 'orvya-';

    /** Preenche `wabaId`, que a API da Meta exige e este modo não tem. */
    private const NO_ACCOUNT = 'qr';

    private const STATES = ['STARTING', 'SCAN_QR_CODE', 'PASSKEY_REQUIRED', 'PASSKEY_CONFIRMATION_REQUIRED', 'WORKING', 'FAILED', 'STOPPED'];

    /** Pareamento abandonado. */
    private const ABANDONED_MINUTES = 15;

    /** Depois de um banimento, sem prazo informado: parear antes disso piora. */
    private const BAN_HOURS = 24;

    private const UNSTABLE = 'UNSTABLE';

    private const REASONS = [
        'QR_EXPIRED' => 'O código venceu sem ser lido. Gere outro quando estiver com o celular na mão.',
        'LOGGED_OUT' => 'A conexão foi desfeita no celular.',
        'LOCKED' => 'O WhatsApp pediu para conferir a conta. Abra o WhatsApp no celular e siga o que ele pede antes de conectar de novo.',
        'TEMPORARY_BAN' => 'O WhatsApp baniu este número por um tempo. Não tente conectar de novo antes do prazo: cada tentativa pode aumentar o banimento.',
        'BANNED' => 'O WhatsApp baniu este número. Abra o WhatsApp no celular e peça a análise por lá. Conectar de novo não resolve.',
        'OUTDATED' => 'A conexão por QR Code precisa ser atualizada pelo suporte do Orvya. Não tente conectar de novo agora.',
        'REPLACED' => 'Outra sessão tomou o lugar desta. Confira os aparelhos conectados no celular.',
        'REFUSED' => 'O WhatsApp recusou a conexão. Espere algumas horas antes de tentar de novo.',
        'PASSKEY' => 'Esta conta exige chave de acesso (passkey) para conectar aparelhos, e isso só funciona no próprio WhatsApp. Use a conexão oficial da Meta para este número.',
        'OTHER_OFFICE' => 'Este número já está conectado a outro escritório no Orvya.',
        'OFFICIAL' => 'Este número já está no Orvya pela conexão oficial da Meta, que é a mais segura. Continue com ela.',
        'PLAN_LIMIT' => 'O escritório já usa todos os números de WhatsApp do plano.',
    ];

    public function __construct(
        private QrPlatform $platform,
        private WhatsAppAccess $access,
        private PlanLimitsService $limits,
        private JobsService $jobs,
        private AuditService $audit,
        private RateLimitService $rate,
    ) {}

    // ---------------------------------------------------------------- sessão de um número

    public function client(WhatsAppConnection $c): WahaClient
    {
        $s = $c->status === 'ACTIVE' ? WhatsAppQrSession::query()->where('connectionId', $c->id)->first() : null;
        if (! $s) {
            throw Errors::conflict('WHATSAPP_RECONNECT_REQUIRED', 'Este número está desconectado. Um administrador precisa conectá-lo de novo em Configurações › Integrações › WhatsApp.');
        }

        return $this->platform->client($s->name);
    }

    // ---------------------------------------------------------------- pareamento

    /** @param array{accepted: bool, groups?: bool, connectionId?: ?string} $b @return array<string, mixed> */
    public function start(array $b): array
    {
        $tenantId = Ctx::tenantId();
        if (Ctx::get()->impersonatedBy) {
            throw Errors::forbidden('Encerre o acesso como outra pessoa antes de conectar o WhatsApp.');
        }
        if (! $this->platform->releasedFor($tenantId)) {
            throw Errors::rule('WHATSAPP_QR_UNAVAILABLE', 'A conexão por QR Code não está disponível para o seu escritório.');
        }
        $connection = empty($b['connectionId']) ? null
            : (WhatsAppConnection::query()->where('id', $b['connectionId'])->where('mode', 'QR')->first() ?? throw Errors::notFound('Número não encontrado.'));
        if ($connection?->status === 'ACTIVE') {
            throw Errors::conflict('WHATSAPP_CONNECTED', 'Este número já está conectado.');
        }
        if ($connection && in_array($connection->restriction, ['TEMPORARY_BAN', 'BANNED'], true) && SendGuard::restricted($connection)) {
            throw Errors::rule('WHATSAPP_QR_BANNED', 'O WhatsApp baniu este número. Espere até '.$connection->restrictedUntil?->copy()->setTimezone('America/Sao_Paulo')->format('d/m \à\s H:i').' para tentar de novo: insistir antes piora o banimento.');
        }
        if (! $connection || $connection->status === 'DISCONNECTED') {
            $this->assertRoom($tenantId);
        }
        // Parear muitas vezes seguidas é um dos sinais que o WhatsApp usa contra o número.
        $this->rate->hit('whatsapp:qr:start:'.$tenantId, 6, 3600);
        $groups = $b['groups'] ?? $connection?->groupsEnabled ?? false;
        foreach (WhatsAppQrSession::query()->whereNull('connectionId')->get() as $abandoned) {
            $this->discard($abandoned);
        }
        $accepted = ['acceptedById' => Ctx::userId(), 'acceptedAt' => Carbon::now(), 'groupsEnabled' => $groups, 'state' => 'STARTING', 'stateReason' => null, 'stateAt' => Carbon::now()];
        $s = $connection ? WhatsAppQrSession::query()->where('connectionId', $connection->id)->first() : null;
        if ($s) {
            // A mesma sessão: se o celular não a desfez, ela volta sem parear.
            $s->update($accepted);
        } else {
            $s = WhatsAppQrSession::query()->create($accepted + ['tenantId' => $tenantId, 'name' => self::SESSION_PREFIX.Crypto::token(16), 'secretEnc' => Crypto::encrypt(Crypto::token(32))]);
        }
        try {
            $this->platform->client($s->name)->start(QrPlatform::webhookUrl(), Crypto::decrypt($s->secretEnc), $groups);
        } catch (WahaException $e) {
            Log::warning('[WhatsApp] Sessão do QR Code não iniciada: '.$e->getMessage());
            throw Errors::rule('WHATSAPP_QR_FAILED', 'Não foi possível gerar o código agora. Tente de novo em alguns minutos.');
        }
        $this->audit->log(['action' => 'whatsapp.qr.accept', 'entity' => 'WhatsAppQrSession', 'entityId' => $s->id, 'after' => ['connectionId' => $connection?->id, 'groups' => $groups]]);

        return $this->view($s->refresh());
    }

    /** Situação do pareamento, consultada pela tela aberta. @return array<string, mixed> */
    public function poll(string $id): array
    {
        $s = $this->own($id);
        if (! in_array($s->state, ['WORKING', 'FAILED'], true)) {
            try {
                $info = $this->platform->client($s->name)->info();
                if ($info !== null) {
                    $this->status($s, (string) ($info['status'] ?? ''), (array) ($info['me'] ?? []), [], Carbon::now());
                    $s = $this->own($id);
                }
            } catch (WahaException $e) {
                Log::warning('[WhatsApp] Situação do QR Code não lida: '.$e->getMessage());
            }
        }

        return $this->view($s);
    }

    /** Código de oito letras, para conectar sem câmera. @return array{code: string} */
    public function code(string $id, string $phone): array
    {
        $s = $this->own($id);
        $digits = Numbers::fromContact($phone) ?? throw Errors::field('phone', 'Informe o celular com DDD.');
        if ($s->state !== 'SCAN_QR_CODE') {
            throw Errors::rule('WHATSAPP_QR_NOT_READY', 'Espere o QR Code aparecer e peça o código de novo.');
        }
        $this->rate->hit('whatsapp:qr:code:'.Ctx::tenantId(), 4, 3600);
        try {
            $code = (string) preg_replace('/[^A-Z0-9]/', '', strtoupper($this->platform->client($s->name)->requestCode($digits)));
        } catch (WahaException $e) {
            Log::warning('[WhatsApp] Código de conexão não gerado: '.$e->getMessage());
            throw Errors::field('phone', $e->overLimit ? 'O WhatsApp recusou por excesso de tentativas. Use o QR Code ou espere algumas horas.' : 'O WhatsApp não gerou o código para este número. Confira o número ou use o QR Code.');
        }
        if ($code === '') {
            throw Errors::field('phone', 'O WhatsApp não gerou o código. Use o QR Code.');
        }

        return ['code' => $code];
    }

    public function cancel(string $id): void
    {
        $s = $this->own($id);
        if ($s->state === 'WORKING') {
            return;
        }
        if ($s->connectionId === null) {
            $this->discard($s);

            return;
        }
        try {
            $this->platform->client($s->name)->stop();
        } catch (WahaException $e) {
            Log::warning('[WhatsApp] Pareamento não interrompido: '.$e->getMessage());
        }
    }

    private function own(string $id): WhatsAppQrSession
    {
        return WhatsAppQrSession::query()->where('id', $id)->first() ?? throw Errors::notFound('A conexão expirou. Comece de novo.');
    }

    /** @return array<string, mixed> */
    private function view(WhatsAppQrSession $s): array
    {
        $qr = null;
        if ($s->state === 'SCAN_QR_CODE') {
            try {
                $qr = $this->platform->client($s->name)->qr();
            } catch (WahaException $e) {
                Log::warning('[WhatsApp] QR Code não lido: '.$e->getMessage());
            }
        }
        $c = $s->state === 'WORKING' && $s->connectionId ? WhatsAppConnection::query()->with(['access', 'aiAssistant:id,name'])->where('id', $s->connectionId)->first() : null;

        return [
            'id' => $s->id,
            'state' => match (true) {
                $c !== null => 'CONNECTED',
                in_array($s->state, ['PASSKEY_REQUIRED', 'PASSKEY_CONFIRMATION_REQUIRED', 'FAILED'], true) => 'FAILED',
                $s->state === 'SCAN_QR_CODE' => 'SCAN',
                default => 'STARTING',
            },
            'qr' => $qr,
            'message' => str_starts_with($s->state, 'PASSKEY') ? self::REASONS['PASSKEY'] : ($s->state === 'FAILED' ? self::REASONS[$s->stateReason ?? 'QR_EXPIRED'] ?? self::REASONS['REFUSED'] : null),
            // Só o código vencido pode ser trocado na hora: nos outros casos, insistir prejudica o número.
            'canRetry' => $s->state === 'FAILED' && in_array($s->stateReason ?? 'QR_EXPIRED', ['QR_EXPIRED', 'LOGGED_OUT'], true),
            'connection' => $c ? ConnectionService::view($c) : null,
        ];
    }

    // ---------------------------------------------------------------- situação

    /**
     * Situação informada pelo serviço, por evento ou por consulta. Fora de ordem, a mais nova vale.
     *
     * @param  array<string, mixed>  $me
     * @param  array<string, mixed>  $data
     */
    public function status(WhatsAppQrSession $s, string $state, array $me, array $data, Carbon $at): void
    {
        if (! in_array($state, self::STATES, true)) {
            return;
        }
        $reason = $state === 'FAILED' && is_array($data['reason'] ?? null) ? self::reason($data['reason']) : null;
        // A consulta não traz o motivo da falha; o evento, que pode chegar depois, traz.
        $explains = $reason !== null && $s->state === 'FAILED' && $s->stateReason === null;
        if ($at->lt($s->stateAt) && ! $explains) {
            return;
        }
        if ($state === 'WORKING') {
            $this->working($s, $me, $at);

            return;
        }
        $s->update(['state' => $state, 'stateAt' => $at] + ($state === 'STOPPED' ? [] : ['stateReason' => $reason['code'] ?? null]));
        $c = $s->connectionId ? WhatsAppConnection::query()->where('id', $s->connectionId)->first() : null;
        if (! $c || $c->status === 'DISCONNECTED') {
            return;
        }
        if ($reason !== null && $reason['restriction'] !== null) {
            $this->restrict($c, $reason['restriction'], $reason['until']);
        }
        $text = match (true) {
            ($reason['code'] ?? null) === self::UNSTABLE => null,
            $state === 'FAILED' => self::REASONS[$reason['code'] ?? 'LOGGED_OUT'],
            $state === 'SCAN_QR_CODE' => self::REASONS['LOGGED_OUT'],
            str_starts_with($state, 'PASSKEY') => self::REASONS['PASSKEY'],
            // STARTING e STOPPED: queda de rede ou serviço reiniciando. Volta sozinho.
            default => null,
        };
        if ($text === null) {
            return;
        }
        app(ConnectionService::class)->lost($c, $text);
        if ($explains) {
            WhatsAppConnection::query()->where('id', $c->id)->where('status', 'RECONNECT_REQUIRED')->update(['statusReason' => $text]);
        }
        if (in_array($reason['code'] ?? null, ['TEMPORARY_BAN', 'BANNED', 'LOCKED', 'OUTDATED', 'REFUSED'], true)) {
            try {
                // Parada, e não apagada: ninguém insiste durante o banimento, e depois dele a sessão ainda pode voltar.
                $this->platform->client($s->name)->stop();
            } catch (Throwable $e) {
                Log::warning('[WhatsApp] Sessão restrita não parada: '.$e->getMessage());
            }
        }
    }

    /** @param array<string, mixed> $r @return array{code: string, restriction: ?string, until: ?Carbon} */
    private static function reason(array $r): array
    {
        $code = (int) ($r['Reason'] ?? $r['reason'] ?? 0);
        $event = (string) ($r['event'] ?? '');
        $kind = match (true) {
            // Instabilidade do WhatsApp, e não recusa: a ligação volta sozinha ou na conferência seguinte.
            $event === 'ConnectFailure' && $code >= 500 => self::UNSTABLE,
            $event === 'TemporaryBan', $code === 402 => 'TEMPORARY_BAN',
            $code === 406 => 'BANNED',
            $code === 403 => 'LOCKED',
            $event === 'ClientOutdated', $code === 405 => 'OUTDATED',
            $event === 'LoggedOut' => 'LOGGED_OUT',
            $event === 'StreamReplaced' => 'REPLACED',
            default => 'REFUSED',
        };
        if (! in_array($kind, ['TEMPORARY_BAN', 'BANNED'], true)) {
            return ['code' => $kind, 'restriction' => null, 'until' => null];
        }
        // O prazo vem em nanossegundos.
        $seconds = is_numeric($r['Expire'] ?? null) ? (int) ((float) $r['Expire'] / 1_000_000_000) : 0;

        return ['code' => $kind, 'restriction' => $kind, 'until' => Carbon::now()->addSeconds($seconds > 0 ? min($seconds, 90 * 86400) : self::BAN_HOURS * 3600)];
    }

    /** O celular leu o código, ou a ligação voltou. @param array<string, mixed> $me */
    private function working(WhatsAppQrSession $s, array $me, Carbon $at): void
    {
        $digits = QrMessage::phone(is_string($me['id'] ?? null) ? $me['id'] : null);
        if ($digits === null) {
            return;
        }
        try {
            [$c, $paired, $replaced] = $this->attach($s, $digits, is_string($me['pushName'] ?? null) ? trim($me['pushName']) : '', $at);
        } catch (AppError|UniqueConstraintViolationException $e) {
            $code = $e instanceof AppError ? ($e->getMessage() === self::REASONS['OFFICIAL'] ? 'OFFICIAL' : 'PLAN_LIMIT') : 'OTHER_OFFICE';
            WhatsAppQrSession::query()->where('id', $s->id)->update(['state' => 'FAILED', 'stateReason' => $code, 'stateAt' => $at]);
            $this->remove($s->name);

            return;
        }
        if ($replaced !== null) {
            $this->remove($replaced);
        }
        $lock = $me['reachoutTimelock'] ?? null;
        if (is_array($lock) && ($lock['isActive'] ?? false) === true) {
            $this->restrict($c, 'NEW_CHATS', is_numeric($lock['timeEnforcementEnds'] ?? null) ? Carbon::createFromTimestampUTC((int) $lock['timeEnforcementEnds']) : null);
        }
        if ($paired) {
            $this->audit->log(['action' => 'whatsapp.connect', 'entity' => 'WhatsAppConnection', 'entityId' => $c->id, 'after' => ['phone' => $c->displayPhone, 'mode' => 'QR', 'acceptedById' => $s->acceptedById]]);
            QrHistory::begin($this->jobs, $c, $at);
        }
        $this->access->changed($c);
    }

    /** @return array{0: WhatsAppConnection, 1: bool, 2: ?string} número, se acabou de ser ligado e a sessão antiga dele */
    private function attach(WhatsAppQrSession $s, string $digits, string $name, Carbon $at): array
    {
        $max = $this->limits->limits($s->tenantId)['whatsappNumbers'];

        return Db::tx(function () use ($s, $digits, $name, $at, $max) {
            $this->limits->whatsappLock($s->tenantId);
            $row = WhatsAppQrSession::query()->where('id', $s->id)->lockForUpdate()->firstOrFail();
            $phoneId = 'qr:'.$digits;
            $c = WhatsAppConnection::query()->where('phoneNumberId', $phoneId)->lockForUpdate()->first();
            if ($c && $row->connectionId === $c->id && $c->status === 'ACTIVE') {
                $row->update(['state' => 'WORKING', 'stateReason' => null, 'stateAt' => $at]);

                return [$c, false, null];
            }
            $official = WhatsAppConnection::admin()->where('mode', '<>', 'QR')->where('status', '<>', 'DISCONNECTED')
                ->whereRaw('regexp_replace("displayPhone", \'\D\', \'\', \'g\') = ANY(?::text[])', [Db::arrayParam(Numbers::variants($digits))])->exists();
            if ($official) {
                throw Errors::conflict('WHATSAPP_IN_USE', self::REASONS['OFFICIAL']);
            }
            if ((! $c || $c->status === 'DISCONNECTED') && WhatsAppConnection::query()->where('status', '<>', 'DISCONNECTED')->where('phoneNumberId', '<>', $phoneId)->count() >= $max) {
                throw Errors::planLimit(self::REASONS['PLAN_LIMIT'], ['limit' => 'whatsappNumbers', 'max' => $max]);
            }
            $now = Carbon::now();
            $data = [
                'mode' => 'QR', 'wabaId' => self::NO_ACCOUNT, 'displayPhone' => (string) Numbers::display($digits), 'verifiedName' => $name !== '' ? mb_substr($name, 0, 200) : null,
                'status' => 'ACTIVE', 'statusReason' => null, 'disconnectedAt' => null, 'connectedById' => $row->acceptedById, 'groupsEnabled' => $row->groupsEnabled,
                'contactsSync' => 'RUNNING', 'historySync' => 'RUNNING', 'historyProgress' => 0,
            ];
            if (! $c) {
                $c = WhatsAppConnection::query()->create($data + ['tenantId' => $row->tenantId, 'phoneNumberId' => $phoneId, 'connectedAt' => $now, 'name' => $name !== '' ? mb_substr($name, 0, 60) : 'WhatsApp']);
            } else {
                InboundService::returning($c);
                // Queda curta mantém o tempo de uso do número; desconexão ou banimento recomeçam os limites baixos.
                $restart = $c->status === 'DISCONNECTED' || in_array($c->restriction, ['TEMPORARY_BAN', 'BANNED'], true);
                $banned = in_array($c->restriction, ['TEMPORARY_BAN', 'BANNED'], true);
                $c->update($data + ($restart ? ['connectedAt' => $now] : []) + ($banned ? ['restriction' => null, 'restrictedUntil' => null] : []));
            }
            $old = WhatsAppQrSession::query()->where('connectionId', $c->id)->where('id', '<>', $row->id)->first();
            $old?->delete();
            $row->update(['connectionId' => $c->id, 'state' => 'WORKING', 'stateReason' => null, 'stateAt' => $at]);

            return [$c, true, $old?->name];
        });
    }

    private function assertRoom(string $tenantId): void
    {
        $max = $this->limits->limits($tenantId)['whatsappNumbers'];
        $used = WhatsAppConnection::query()->where('status', '<>', 'DISCONNECTED')->count();
        if ($used >= $max) {
            throw Errors::planLimit($max === 0 ? 'O plano do escritório não inclui números de WhatsApp.' : self::REASONS['PLAN_LIMIT'], ['limit' => 'whatsappNumbers', 'used' => $used, 'max' => $max]);
        }
    }

    // ---------------------------------------------------------------- restrição

    /** Recusa de envio com código de restrição: consulta o prazo e para de arriscar o número. */
    public function restrictedBy(WhatsAppConnection $c, int $code): void
    {
        $until = null;
        try {
            $client = $this->client($c);
            $ends = $code === WahaException::NEW_CHATS ? $client->timelock()['endsAt'] : $client->capping()['endsAt'];
            $until = $ends !== null ? Carbon::createFromTimestampUTC($ends) : null;
        } catch (WahaException|AppError $e) {
            Log::warning('[WhatsApp] Prazo da restrição não lido: '.$e->getMessage());
        }
        $this->restrict($c, $code === WahaException::NEW_CHATS ? 'NEW_CHATS' : 'QUOTA', $until);
    }

    private function restrict(WhatsAppConnection $c, string $kind, ?Carbon $until): void
    {
        $until = $until?->isFuture() ? $until : Carbon::now()->addHours(self::BAN_HOURS);
        $known = $c->restriction === $kind && SendGuard::restricted($c);
        WhatsAppConnection::query()->where('id', $c->id)->update(['restriction' => $kind, 'restrictedUntil' => $until]);
        $c->refresh();
        $this->access->changed($c);
        // O banimento derruba a conexão, e o aviso da desconexão já o explica.
        if ($known || ! in_array($kind, ['NEW_CHATS', 'QUOTA'], true)) {
            return;
        }
        try {
            app(AlertsService::class)->notify(WhatsAppAccess::adminIds($c->tenantId), [
                'tenantId' => $c->tenantId, 'category' => 'INTEGRATION', 'important' => true, 'title' => "O WhatsApp restringiu o número {$c->displayPhone}",
                'body' => 'Até '.$until->copy()->setTimezone('America/Sao_Paulo')->format('d/m \à\s H:i').', responda só a quem escreveu há pouco. Não desconecte nem conecte de novo: isso piora a restrição.', 'link' => '/app/integrations/whatsapp', 'prefKey' => 'whatsapp',
            ]);
        } catch (Throwable $e) {
            Log::warning('[WhatsApp] Aviso de restrição não criado: '.$e->getMessage());
        }
    }

    // ---------------------------------------------------------------- ajustes e fim

    /** Mostrar ou esconder os grupos. O serviço refaz a ligação uma vez, sem parear de novo. */
    public function groups(WhatsAppConnection $c, bool $on): void
    {
        if ($c->groupsEnabled === $on) {
            return;
        }
        $s = WhatsAppQrSession::query()->where('connectionId', $c->id)->first();
        if ($s && $c->status === 'ACTIVE') {
            try {
                $this->platform->client($s->name)->configure(QrPlatform::webhookUrl(), Crypto::decrypt($s->secretEnc), $on);
            } catch (WahaException $e) {
                Log::warning('[WhatsApp] Grupos não ajustados: '.$e->getMessage());
                throw Errors::rule('WHATSAPP_QR_FAILED', 'Não foi possível mudar os grupos agora. Tente de novo em instantes.');
            }
        }
        $s?->update(['groupsEnabled' => $on]);
        $c->update(['groupsEnabled' => $on]);
        // A ligação leva alguns segundos para voltar.
        QrGroups::schedule($this->jobs, $c, 30000);
    }

    /** Tira o aparelho da lista do celular. */
    public function disconnect(WhatsAppConnection $c): void
    {
        $s = WhatsAppQrSession::query()->where('connectionId', $c->id)->first();
        if ($s) {
            $this->discard($s);
        }
    }

    private function discard(WhatsAppQrSession $s): void
    {
        $s->delete();
        $this->remove($s->name);
    }

    /** Sem o serviço no ar, a fila insiste: aparelho esquecido continuaria recebendo as conversas. */
    private function remove(string $name): void
    {
        try {
            $this->platform->client($name)->remove();
        } catch (Throwable $e) {
            Log::warning('[WhatsApp] Aparelho não removido na hora: '.$e->getMessage());
            $this->jobs->enqueue(self::JOB_REMOVE, ['name' => $name], ['delay' => 60000, 'attempts' => 8, 'backoff' => ['type' => 'exponential', 'delay' => 60000]]);
        }
    }

    public function removeSession(string $name): void
    {
        if (! WhatsAppQrSession::admin()->where('name', $name)->exists()) {
            $this->platform->client($name)->remove();
        }
    }

    /** Conferência periódica: sessões que sumiram, pararam ou ficaram sem dono. Não reinicia nada que esteja em pé. */
    public function check(): void
    {
        if (! $this->platform->configured()) {
            return;
        }
        try {
            $live = $this->platform->client('orvya')->sessions();
        } catch (WahaException $e) {
            Log::warning('[WhatsApp] Serviço do QR Code fora do ar: '.$e->getMessage());

            return;
        }
        $rows = WhatsAppQrSession::admin()->get();
        foreach ($rows as $s) {
            try {
                Ctx::runAsTenant($s->tenantId, fn () => $this->checkOne($s, in_array($s->name, $live, true)));
            } catch (Throwable $e) {
                Log::warning("[WhatsApp] Sessão {$s->id} não conferida: ".$e->getMessage());
            }
        }
        // Escritório excluído ou número apagado do banco: o aparelho não pode continuar ligado.
        foreach (array_diff(array_filter($live, static fn ($n) => str_starts_with($n, self::SESSION_PREFIX)), $rows->pluck('name')->all()) as $orphan) {
            try {
                $this->removeSession($orphan);
            } catch (Throwable $e) {
                Log::warning('[WhatsApp] Sessão sem dono não removida: '.$e->getMessage());
            }
        }
    }

    private function checkOne(WhatsAppQrSession $s, bool $exists): void
    {
        if ($s->connectionId === null) {
            if ($s->updatedAt->lt(Carbon::now()->subMinutes(self::ABANDONED_MINUTES))) {
                $this->discard($s);
            }

            return;
        }
        $c = WhatsAppConnection::query()->where('id', $s->connectionId)->first();
        if ($c?->status !== 'ACTIVE') {
            return;
        }
        if (! $exists) {
            app(ConnectionService::class)->lost($c, 'A sessão deste número não existe mais no serviço.');

            return;
        }
        $client = $this->platform->client($s->name);
        $info = (array) $client->info();
        $state = (string) ($info['status'] ?? '');
        if ($state === 'STOPPED' || ($state === 'FAILED' && $s->stateReason === self::UNSTABLE)) {
            // O serviço reiniciou e não a retomou, ou o WhatsApp esteve instável. Uma vez por conferência, sem insistir.
            $client->start(QrPlatform::webhookUrl(), Crypto::decrypt($s->secretEnc), $s->groupsEnabled);
        } elseif ($state === 'WORKING' && $c->groupsEnabled && WahaClient::lacksGroupEvents($info) && Cache::add('whatsapp:qr:group-events:'.$s->id, 1, 7 * 86400)) {
            // Conectado antes de o Orvya acompanhar os grupos. A ligação é refeita uma vez, sem parear de novo.
            $client->configure(QrPlatform::webhookUrl(), Crypto::decrypt($s->secretEnc), true);
            QrGroups::schedule($this->jobs, $c, 30000);
        } elseif ($state !== '' && $state !== $s->state) {
            $this->status($s, $state, (array) ($info['me'] ?? []), [], Carbon::now());
        }
    }
}
