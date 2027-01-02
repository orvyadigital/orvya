<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Jobs\JobsService;
use App\Core\Services\AuditService;
use App\Core\Services\RateLimitService;
use App\Core\Support\Crypto;
use App\Models\Alert;
use App\Models\CaptainAssistant;
use App\Models\Membership;
use App\Models\Team;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConnectionAccess;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Modules\Alerts\AlertsService;
use App\Modules\Tenants\PlanLimitsService;
use App\Modules\WhatsApp\Qr\QrConnection;
use App\Modules\WhatsApp\Qr\QrPlatform;
use App\Modules\WhatsApp\Qr\SendGuard;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Números de WhatsApp do escritório, ligados pela janela da Meta (cadastro incorporado).
 *
 * A tela só entrega o código e os ids que a janela informou. O servidor troca o código, confere com o próprio token
 * quais contas foram autorizadas e lê o número na Meta: id vindo do navegador nunca vale sozinho. Quem diz se o número
 * segue no celular (coexistência) também é a Meta, porque ativar na Cloud API um número em coexistência desligaria o
 * aplicativo do celular.
 */
class ConnectionService
{
    public const JOB_START = 'whatsapp.connection.start';

    /** Prazo da Meta para pedir os contatos e o histórico do celular. */
    private const SYNC_HOURS = 24;

    /** O que `store` grava ao conectar, devolvido se a Meta não concluir. */
    private const CONNECTION_COLUMNS = ['mode', 'wabaId', 'businessId', 'displayPhone', 'verifiedName', 'qualityRating', 'tokenEnc', 'pinEnc', 'status', 'statusReason', 'paymentIssueAt',
        'disconnectedAt', 'connectedById', 'connectedAt', 'contactsSync', 'historySync', 'historyProgress', 'syncDeadlineAt', 'remindersAt'];

    public function __construct(
        private WhatsAppPlatform $platform,
        private WhatsAppAccess $access,
        private PlanLimitsService $limits,
        private JobsService $jobs,
        private AuditService $audit,
        private RateLimitService $rate,
    ) {}

    public function client(WhatsAppConnection $c): MetaClient
    {
        if ($c->mode === 'QR') {
            throw Errors::rule('WHATSAPP_QR_UNSUPPORTED', 'Número conectado por QR Code não tem este recurso. Ele só existe na conexão oficial da Meta.');
        }
        if ($c->status !== 'ACTIVE' || ! $c->tokenEnc) {
            throw Errors::conflict('WHATSAPP_RECONNECT_REQUIRED', 'Este número está desconectado. Um administrador precisa conectá-lo de novo em Configurações › Integrações › WhatsApp.');
        }
        $p = $this->platform->required();

        return new MetaClient($p['appId'], $p['appSecret'], Crypto::decrypt($c->tokenEnc));
    }

    // ---------------------------------------------------------------- telas

    /** @return array<string, mixed> */
    public function overview(): array
    {
        $credentials = $this->platform->officialFor(Ctx::tenantId()) ? $this->platform->credentials() : null;
        $limit = $this->limits->limits()['whatsappNumbers'];
        $rows = WhatsAppConnection::query()->with(['access', 'aiAssistant:id,name'])->orderByRaw("status = 'DISCONNECTED'")->orderBy('connectedAt')->get();

        return [
            'limit' => $limit,
            'used' => $rows->where('status', '<>', 'DISCONNECTED')->count(),
            // Dados públicos do aplicativo, que a janela da Meta exige no navegador.
            'signup' => $credentials ? ['appId' => $credentials['appId'], 'configId' => $credentials['configId'], 'version' => MetaClient::VERSION] : null,
            // Conexão por QR Code, que não é oficial, liberada à parte pela plataforma.
            'qr' => app(QrPlatform::class)->releasedFor(Ctx::tenantId()),
            'items' => $rows->map(fn (WhatsAppConnection $c) => self::view($c))->all(),
        ];
    }

    /** @return array<string, mixed> */
    public static function view(WhatsAppConnection $c): array
    {
        return [
            'id' => $c->id, 'name' => $c->name, 'mode' => $c->mode, 'displayPhone' => $c->displayPhone, 'verifiedName' => $c->verifiedName,
            'qualityRating' => $c->qualityRating, 'status' => $c->status, 'statusReason' => $c->statusReason, 'suspended' => $c->suspended,
            'needsPin' => $c->status === 'ACTIVE' && $c->mode === 'CLOUD' && $c->pinEnc === null,
            'paymentIssue' => $c->paymentIssueAt !== null,
            'paymentUrl' => 'https://business.facebook.com/billing_hub/accounts/details?'.http_build_query(array_filter(['business_id' => $c->businessId, 'asset_id' => $c->wabaId, 'account_type' => 'whatsapp-business-account'])),
            'accessMode' => $c->accessMode,
            'userIds' => $c->access->pluck('userId')->filter()->values()->all(), 'teamIds' => $c->access->pluck('teamId')->filter()->values()->all(),
            'aiMode' => $c->aiMode, 'aiAssistantId' => $c->aiAssistantId, 'aiAssistantName' => $c->aiAssistant?->name,
            'contactsSync' => $c->contactsSync, 'historySync' => $c->historySync, 'historyProgress' => $c->historyProgress,
            'groupsEnabled' => $c->groupsEnabled, 'restriction' => SendGuard::restricted($c) ? $c->restriction : null, 'restrictedUntil' => SendGuard::restricted($c) ? $c->restrictedUntil?->toIso8601String() : null,
            // Sem limite por hora e por dia desde 29/12/2026; o campo fica para as telas já abertas.
            'limits' => null,
            'lastEventAt' => $c->lastWebhookAt?->toIso8601String(), 'connectedAt' => $c->connectedAt->toIso8601String(), 'disconnectedAt' => $c->disconnectedAt?->toIso8601String(),
        ];
    }

    // ---------------------------------------------------------------- conectar

    /** @param array{code: string, phoneNumberId?: ?string, wabaId?: ?string, businessId?: ?string} $input @return array<string, mixed> */
    public function connect(#[\SensitiveParameter] array $input): array
    {
        $ctx = Ctx::get();
        if ($ctx->impersonatedBy) {
            throw Errors::forbidden('Encerre o acesso como outra pessoa antes de conectar o WhatsApp.');
        }
        $this->rate->hit('whatsapp:connect:'.Ctx::tenantId(), 20, 3600);
        if (! $this->platform->officialFor(Ctx::tenantId())) {
            throw Errors::rule('WHATSAPP_UNAVAILABLE', 'A conexão oficial da Meta não está disponível para o seu escritório.');
        }
        $p = $this->platform->required();
        $app = new MetaClient($p['appId'], $p['appSecret']);
        try {
            $token = $app->exchange($input['code']);
            $info = $app->inspect($token);
            if ($token === '' || ! $info['valid'] || $info['appId'] !== $p['appId']) {
                throw Errors::rule('WHATSAPP_NOT_AUTHORIZED', 'A Meta não confirmou a autorização. Clique em Conectar e comece de novo.');
            }
            if (array_diff(['whatsapp_business_management', 'whatsapp_business_messaging'], $info['scopes']) !== []) {
                throw Errors::rule('WHATSAPP_SCOPES', 'Faltou autorizar o acesso às mensagens na janela da Meta. Conecte de novo e aceite tudo o que ela pede.');
            }
            $meta = $app->withToken($token);
            [$wabaId, $phone] = $this->choose($meta, $info['wabaIds'], $input['wabaId'] ?? null, $input['phoneNumberId'] ?? null);
            $this->assertNotElsewhere($meta, $wabaId, $phone);
        } catch (MetaException $e) {
            Log::warning('[WhatsApp] Conexão recusada pela Meta: '.$e->getMessage());
            throw $e->toAppError();
        }
        $before = WhatsAppConnection::query()->where('phoneNumberId', (string) $phone['id'])->where('status', '<>', 'DISCONNECTED')->first();
        $connection = $this->store($wabaId, $phone, $token, $input['businessId'] ?? null);
        try {
            // A linha existe antes da assinatura: o primeiro evento já encontra o número.
            $meta->subscribe($wabaId, WhatsAppPlatform::callbackUrl(), $p['verifyToken']);
            if ($connection->mode === 'CLOUD') {
                $this->activate($connection, $meta, null, $before?->pinEnc);
            }
        } catch (MetaException $e) {
            Log::warning('[WhatsApp] Conexão não concluída: '.$e->getMessage());
            // O número que já estava ligado volta a ser o que era: refazer a conexão não pode derrubá-lo.
            WhatsAppConnection::query()->where('id', $connection->id)->update($before ? array_intersect_key($before->getAttributes(), array_flip(self::CONNECTION_COLUMNS))
                : ['status' => 'DISCONNECTED', 'tokenEnc' => null, 'disconnectedAt' => Carbon::now(), 'statusReason' => 'A Meta não concluiu a conexão.']);
            throw $e->toAppError();
        }
        $this->audit->log(['action' => 'whatsapp.connect', 'entity' => 'WhatsAppConnection', 'entityId' => $connection->id, 'after' => ['phone' => $connection->displayPhone, 'mode' => $connection->mode]]);
        $this->jobs->enqueue(self::JOB_START, ['id' => $connection->id], ['attempts' => 5, 'backoff' => ['type' => 'exponential', 'delay' => 30000]]);

        return self::view($this->fresh($connection->id));
    }

    /**
     * Conta e número autorizados. Os ids da janela só escolhem entre o que o token alcança; sem eles (a janela pode
     * fechar antes de avisar), vale o único número disponível.
     *
     * @param  list<string>  $granted
     * @return array{0: string, 1: array<string, mixed>}
     */
    private function choose(MetaClient $meta, array $granted, ?string $wabaId, ?string $phoneNumberId): array
    {
        if ($wabaId !== null && $granted !== [] && ! in_array($wabaId, $granted, true)) {
            throw Errors::rule('WHATSAPP_NOT_AUTHORIZED', 'A conta escolhida não foi autorizada. Conecte de novo pela janela da Meta.');
        }
        $found = [];
        foreach ($wabaId !== null ? [$wabaId] : array_slice($granted, 0, 20) as $id) {
            foreach ($meta->phones($id) as $phone) {
                if ($phoneNumberId === null || (string) ($phone['id'] ?? '') === $phoneNumberId) {
                    $found[] = [$id, $phone];
                }
            }
        }

        return match (count($found)) {
            0 => throw Errors::rule('WHATSAPP_NO_PHONE', 'Nenhum número foi escolhido na janela da Meta. Conecte de novo e vá até o fim.'),
            1 => $found[0],
            default => throw Errors::rule('WHATSAPP_MANY_PHONES', 'A conta tem mais de um número e a Meta não informou qual foi escolhido. Conecte de novo e vá até a última tela.'),
        };
    }

    /** O aplicativo da Meta atende outros sistemas: tomar o endereço de um deles pararia o atendimento de lá. */
    private function assertNotElsewhere(MetaClient $meta, string $wabaId, array $phone): void
    {
        $urls = [$meta->wabaOverride($wabaId), $phone['webhook_configuration']['phone_number'] ?? null];
        foreach ($urls as $url) {
            if (is_string($url) && $url !== '' && $url !== WhatsAppPlatform::callbackUrl()) {
                throw Errors::conflict('WHATSAPP_IN_USE', 'Este número já está ligado a outro sistema de atendimento. Desconecte-o de lá antes de conectar ao Orvya.');
            }
        }
    }

    /** @param array<string, mixed> $phone */
    private function store(string $wabaId, array $phone, #[\SensitiveParameter] string $token, ?string $businessId): WhatsAppConnection
    {
        $tenantId = Ctx::tenantId();
        $phoneId = (string) $phone['id'];
        $coexistence = ($phone['is_on_biz_app'] ?? false) === true;
        $now = Carbon::now();
        $max = $this->limits->limits($tenantId)['whatsappNumbers'];
        try {
            return Db::tx(function () use ($tenantId, $wabaId, $phone, $phoneId, $token, $businessId, $coexistence, $now, $max) {
                $this->limits->whatsappLock($tenantId);
                $row = WhatsAppConnection::query()->where('phoneNumberId', $phoneId)->lockForUpdate()->first();
                $used = WhatsAppConnection::query()->where('status', '<>', 'DISCONNECTED')->where('phoneNumberId', '<>', $phoneId)->count();
                if ((! $row || $row->status === 'DISCONNECTED') && $used >= $max) {
                    throw Errors::planLimit($max === 0 ? 'O plano do escritório não inclui números de WhatsApp.' : 'O escritório já usa todos os números de WhatsApp do plano.', ['limit' => 'whatsappNumbers', 'used' => $used, 'max' => $max]);
                }
                $data = [
                    'mode' => $coexistence ? 'COEXISTENCE' : 'CLOUD', 'wabaId' => $wabaId, 'businessId' => $businessId,
                    'displayPhone' => (string) ($phone['display_phone_number'] ?? ''), 'verifiedName' => $phone['verified_name'] ?? null, 'qualityRating' => $phone['quality_rating'] ?? null,
                    'tokenEnc' => Crypto::encrypt($token), 'status' => 'ACTIVE', 'statusReason' => null, 'paymentIssueAt' => null, 'disconnectedAt' => null,
                    'connectedById' => Ctx::userId(), 'connectedAt' => $now,
                    'contactsSync' => $coexistence ? 'REQUESTED' : 'NONE', 'historySync' => $coexistence ? 'REQUESTED' : 'NONE', 'historyProgress' => 0,
                    'syncDeadlineAt' => $coexistence ? $now->copy()->addHours(self::SYNC_HOURS) : null, 'remindersAt' => null,
                    // Já ativo na Cloud API: não há PIN a pedir. Fora dela, o número precisa ser ativado de novo, mesmo que já tenha sido.
                    'pinEnc' => ($phone['platform_type'] ?? null) === 'CLOUD_API' && ! $coexistence ? Crypto::encrypt('') : null,
                ];
                if ($row) {
                    InboundService::returning($row);
                    $row->update($data);

                    return $row;
                }

                return WhatsAppConnection::query()->create($data + ['tenantId' => $tenantId, 'phoneNumberId' => $phoneId, 'name' => mb_substr((string) ($phone['verified_name'] ?? '') ?: 'WhatsApp', 0, 60)]);
            });
        } catch (UniqueConstraintViolationException) {
            throw Errors::conflict('WHATSAPP_OTHER_OFFICE', 'Este número já está conectado a outro escritório no Orvya.');
        }
    }

    /** Ativa na Cloud API o número que não está no celular, com o PIN que o Orvya já usou nele, se houver. Com outro PIN na Meta, a tela pede o dele. */
    private function activate(WhatsAppConnection $c, MetaClient $meta, #[\SensitiveParameter] ?string $pin, #[\SensitiveParameter] ?string $usedPinEnc = null): void
    {
        if ($c->mode !== 'CLOUD' || $c->pinEnc !== null) {
            return;
        }
        $used = $usedPinEnc !== null ? Crypto::decrypt($usedPinEnc) : '';
        $new = $pin ?? ($used !== '' ? $used : str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT));
        try {
            $meta->register($c->phoneNumberId, $new);
        } catch (MetaException $e) {
            if ($e->metaCode === 133005 && $pin === null) {
                return; // a conexão fica, e a tela pede o PIN (needsPin)
            }
            throw $e;
        }
        $c->update(['pinEnc' => Crypto::encrypt($new)]);
    }

    /** @return array<string, mixed> */
    public function register(string $id, #[\SensitiveParameter] string $pin): array
    {
        $this->rate->hit('whatsapp:pin:'.Ctx::tenantId(), 6, 3600);
        $c = $this->fresh($id);
        try {
            $this->activate($c, $this->client($c), $pin);
        } catch (MetaException $e) {
            throw $e->metaCode === 133005 ? Errors::field('pin', (string) MetaException::describe(133005)) : $e->toAppError();
        }

        return self::view($this->fresh($id));
    }

    /** Depois de conectar: contatos e histórico do celular (uma vez cada, em até 24 h), os modelos aprovados e os de lembrete do Orvya. */
    public function start(string $id): void
    {
        $c = WhatsAppConnection::query()->where('id', $id)->where('status', 'ACTIVE')->first();
        if (! $c) {
            return;
        }
        $meta = $this->client($c);
        $failed = null;
        if ($c->mode === 'COEXISTENCE' && $c->syncDeadlineAt?->isFuture()) {
            foreach (['contactsSync' => 'smb_app_state_sync', 'historySync' => 'history'] as $column => $type) {
                if ($c->{$column} !== 'REQUESTED') {
                    continue;
                }
                try {
                    $meta->syncApp($c->phoneNumberId, $type);
                    WhatsAppConnection::query()->where('id', $id)->where($column, 'REQUESTED')->update([$column => 'RUNNING']);
                } catch (MetaException $e) {
                    Log::warning("[WhatsApp] Importação $type não pedida: ".$e->getMessage());
                    if ($e->transient()) {
                        $failed = $e;
                    } else {
                        WhatsAppConnection::query()->where('id', $id)->update([$column => 'FAILED']);
                    }
                }
            }
        }
        app(TemplatesService::class)->sync($c);
        // Depois da leitura acima, que apaga daqui o modelo que a Meta ainda não listou.
        app(ReminderTemplates::class)->enqueue($c);
        $this->access->changed($c);
        if ($failed) {
            throw $failed;
        }
    }

    // ---------------------------------------------------------------- ajustes

    /** @param array{name?: string, accessMode?: string, userIds?: list<string>, teamIds?: list<string>, aiMode?: string, aiAssistantId?: ?string, groupsEnabled?: bool} $input @return array<string, mixed> */
    public function update(string $id, array $input): array
    {
        $c = $this->fresh($id);
        $data = array_intersect_key($input, ['name' => 1, 'accessMode' => 1, 'aiMode' => 1, 'aiAssistantId' => 1]);
        if (! empty($data['aiAssistantId']) && ! CaptainAssistant::query()->where('id', $data['aiAssistantId'])->where('enabled', true)->exists()) {
            throw Errors::field('aiAssistantId', 'Escolha um assistente ativo.');
        }
        if ($c->mode === 'QR' && ($data['aiMode'] ?? null) === 'AUTO') {
            throw Errors::field('aiMode', 'Resposta automática em número conectado por QR Code leva a banimento. Use as sugestões, com alguém conferindo antes de enviar.');
        }
        // Fora do escritório, a IA só fala com o assistente que o administrador escolheu para este número.
        if (($data['aiMode'] ?? $c->aiMode) === 'AUTO' && ! (array_key_exists('aiAssistantId', $data) ? $data['aiAssistantId'] : $c->aiAssistantId)) {
            throw Errors::field('aiAssistantId', 'Escolha o assistente que vai responder aos clientes.');
        }
        $before = array_intersect_key(self::view($c), $data + ['userIds' => 1, 'teamIds' => 1, 'groupsEnabled' => 1]);
        if ($c->mode === 'QR' && isset($input['groupsEnabled'])) {
            app(QrConnection::class)->groups($c, $input['groupsEnabled']);
        }
        Db::tx(function () use ($c, $data, $input) {
            $c->update($data);
            if (! isset($input['userIds']) && ! isset($input['teamIds'])) {
                return;
            }
            $users = Membership::query()->whereIn('userId', $input['userIds'] ?? [])->where('status', 'ACTIVE')->where('isCustomerPortal', false)->pluck('userId')->all();
            $teams = Team::query()->whereIn('id', $input['teamIds'] ?? [])->pluck('id')->all();
            WhatsAppConnectionAccess::query()->where('connectionId', $c->id)->delete();
            foreach ([...array_map(static fn ($u) => ['userId' => $u], $users), ...array_map(static fn ($t) => ['teamId' => $t], $teams)] as $target) {
                WhatsAppConnectionAccess::query()->create(['tenantId' => $c->tenantId, 'connectionId' => $c->id] + $target);
            }
        });
        $view = self::view($this->fresh($id));
        $this->audit->log(['action' => 'whatsapp.settings', 'entity' => 'WhatsAppConnection', 'entityId' => $id, 'before' => $before, 'after' => array_intersect_key($view, $before)]);

        return $view;
    }

    /** Desconecta no Orvya. As conversas ficam para consulta; no celular, o WhatsApp continua funcionando. */
    public function disconnect(string $id): array
    {
        $c = $this->fresh($id);
        if ($c->status !== 'DISCONNECTED') {
            // A assinatura é da conta inteira: com outro número dela ligado, a conta continua assinada.
            $qr = $c->mode === 'QR';
            $shared = $qr || WhatsAppConnection::admin()->where('wabaId', $c->wabaId)->where('id', '<>', $c->id)->where('status', '<>', 'DISCONNECTED')->exists();
            if (! $shared && $c->tokenEnc && $c->status === 'ACTIVE') {
                try {
                    $this->client($c)->unsubscribe($c->wabaId);
                } catch (MetaException|AppError $e) {
                    Log::warning('[WhatsApp] Assinatura da conta não retirada: '.$e->getMessage());
                }
            }
            WhatsAppConnection::query()->where('id', $id)->update(['status' => 'DISCONNECTED', 'tokenEnc' => null, 'pinEnc' => null, 'statusReason' => null, 'suspended' => false, 'disconnectedAt' => Carbon::now()]);
            if ($qr) {
                app(QrConnection::class)->disconnect($c);
            }
            $this->audit->log(['action' => 'whatsapp.disconnect', 'entity' => 'WhatsAppConnection', 'entityId' => $id, 'before' => ['phone' => $c->displayPhone]]);
            $this->limits->reconcileWhatsapp($c->tenantId);
        }

        return $this->overview();
    }

    /**
     * Exclui a caixa de entrada de um número desconectado: conversas, mensagens, arquivos, avisos, modelos e o próprio
     * número. Contatos, processos e o que já virou documento continuam. Não dá para desfazer.
     */
    public function destroy(string $id): array
    {
        $c = $this->fresh($id);
        $people = $this->access->userIds($c);
        [$conversations, $messages, $files] = Db::tx(function () use ($c) {
            // A mesma trava de quem conecta: reconectar o número reaproveita esta linha.
            $this->limits->whatsappLock($c->tenantId);
            $row = WhatsAppConnection::query()->where('id', $c->id)->lockForUpdate()->first(['id', 'status']) ?? throw Errors::notFound('Número não encontrado.');
            if ($row->status !== 'DISCONNECTED') {
                throw Errors::conflict('WHATSAPP_CONNECTED', 'Desconecte o número antes de excluir a caixa de entrada.');
            }
            $conversations = WhatsAppConversation::query()->where('connectionId', $c->id)->pluck('id')->all();
            $q = WhatsAppMessage::query()->whereIn('conversationId', WhatsAppConversation::query()->where('connectionId', $c->id)->select('id'));
            $files = (clone $q)->whereNotNull('mediaKey')->pluck('mediaSize', 'mediaKey')->map(static fn ($size) => (int) $size)->all()
                // Fotos de perfil não contam no espaço usado.
                + WhatsAppConversation::query()->where('connectionId', $c->id)->whereNotNull('photoKey')->pluck('photoKey')->mapWithKeys(static fn ($key) => [$key => 0])->all();
            $messages = $q->count();
            // Conversas, mensagens, o que cada pessoa marcou, acessos e modelos saem em cascata.
            WhatsAppConnection::query()->where('id', $c->id)->delete();

            return [$conversations, $messages, $files];
        });
        $this->audit->log(['action' => 'whatsapp.inbox.delete', 'entity' => 'WhatsAppConnection', 'entityId' => $id,
            'before' => ['name' => $c->name, 'phone' => $c->displayPhone, 'conversations' => count($conversations), 'messages' => $messages, 'files' => count($files)]]);
        $this->discard($c->tenantId, $conversations, $files);
        $this->access->changed($c, null, $people);

        return $this->overview();
    }

    /**
     * O que a cascata do banco não leva. Falha aqui não desfaz a exclusão: fica no registro.
     *
     * @param  list<string>  $conversations
     * @param  array<string, int>  $files  chave do arquivo e o tamanho dele
     */
    private function discard(string $tenantId, array $conversations, array $files): void
    {
        try {
            // Os avisos do sino levam o nome do cliente e abririam uma conversa que não existe mais.
            foreach (array_chunk($conversations, 500) as $ids) {
                Alert::admin()->where('tenantId', $tenantId)->whereIn('link', array_map(static fn ($c) => '/app/crm/conversas/'.$c, $ids))->delete();
            }
            if (array_sum($files) > 0) {
                $this->limits->addStorage(-array_sum($files), $tenantId);
            }
        } catch (Throwable $e) {
            Log::error('[WhatsApp] Avisos ou espaço usado da caixa excluída não conferidos: '.$e->getMessage());
        }
        // Meses de histórico têm milhares de arquivos: saem pela fila, sem prender a tela.
        foreach (array_chunk(array_keys($files), 200) as $keys) {
            try {
                $this->jobs->enqueue(MediaService::JOB_REMOVE, ['keys' => $keys], ['attempts' => 5, 'backoff' => ['type' => 'exponential', 'delay' => 30000]]);
            } catch (Throwable $e) {
                Log::error('[WhatsApp] '.count($keys).' arquivos da caixa excluída não foram removidos: '.$e->getMessage());
            }
        }
    }

    /** A Meta encerrou a conexão (pelo celular, por inatividade ou token vencido): avisa os administradores uma vez. */
    public function lost(WhatsAppConnection $c, string $reason): void
    {
        $changed = WhatsAppConnection::query()->where('id', $c->id)->where('status', 'ACTIVE')->update(['status' => 'RECONNECT_REQUIRED', 'statusReason' => mb_substr($reason, 0, 300)]);
        if (! $changed) {
            return;
        }
        $this->access->changed($c);
        try {
            app(AlertsService::class)->notify(WhatsAppAccess::adminIds($c->tenantId), [
                'tenantId' => $c->tenantId, 'category' => 'INTEGRATION', 'important' => true, 'title' => "O WhatsApp {$c->displayPhone} foi desconectado",
                'body' => $reason.' As conversas continuam guardadas, mas nada novo chega nem sai até conectar de novo.', 'link' => '/app/integrations/whatsapp', 'prefKey' => 'whatsapp',
            ]);
        } catch (Throwable $e) {
            Log::warning('[WhatsApp] Aviso de desconexão não criado: '.$e->getMessage());
        }
    }

    /** Falha de envio que diz algo sobre a conexão: token vencido ou conta sem forma de pagamento. */
    public function observe(WhatsAppConnection $c, ?int $metaCode, bool $revoked = false): void
    {
        if ($revoked) {
            $this->lost($c, 'A autorização dada à Meta deixou de valer.');
        } elseif ($metaCode === MetaException::PAYMENT) {
            WhatsAppConnection::query()->where('id', $c->id)->whereNull('paymentIssueAt')->update(['paymentIssueAt' => Carbon::now()]);
        }
    }

    private function fresh(string $id): WhatsAppConnection
    {
        return WhatsAppConnection::query()->with(['access', 'aiAssistant:id,name'])->where('id', $id)->first() ?? throw Errors::notFound('Número não encontrado.');
    }
}
