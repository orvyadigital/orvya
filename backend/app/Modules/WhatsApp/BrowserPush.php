<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Core\Database\Cuid;
use App\Core\Database\Db;
use App\Core\Errors\Errors;
use App\Core\Jobs\JobsService;
use App\Core\Services\RateLimitService;
use App\Models\UserPreference;
use App\Models\WebPushSubscription;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use App\Modules\Alerts\WebPushClient;
use App\Modules\WhatsApp\Qr\GroupPeople;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Notificações das conversas no navegador, como as do WhatsApp Web: uma por mensagem recebida, mesmo com o Orvya fechado.
 * Cada pessoa liga no navegador em que quer receber e escolhe o que recebe em Conversas › Notificações
 * (`notificationPrefs.whatsappWeb`). O sino continua à parte, com um aviso por conversa.
 */
class BrowserPush
{
    public const JOB = 'whatsapp.push';

    public const MESSAGE = 'MESSAGE';

    public const REACTION = 'REACTION';

    /** O Orvya IA passou a conversa para a equipe: avisa também quem a silenciou. */
    public const HANDOFF = 'HANDOFF';

    /** Evento atrasado da Meta não vira notificação fora de hora. */
    private const MAX_AGE_HOURS = 6;

    private const BODY = 180;

    public function __construct(private WebPushClient $client, private JobsService $jobs, private WhatsAppAccess $access, private WhatsAppPlatform $platform) {}

    // ---------------------------------------------------------------- navegadores

    /** @param array{endpoint: string, keys: array{p256dh: string, auth: string}} $b */
    public function subscribe(array $b): void
    {
        $ctx = Ctx::get();
        // Quem opera pela conta de outra pessoa não passa a receber as mensagens dela.
        if ($ctx->impersonatedBy || ! $ctx->sessionId) {
            throw Errors::notFound();
        }
        if (! WebPushClient::allowed($b['endpoint']) || ! WebPushClient::validKeys($b['keys']['p256dh'], $b['keys']['auth'])) {
            throw Errors::field('endpoint', 'Este navegador não é compatível com as notificações.');
        }
        Db::adminTx(static function () use ($ctx, $b) {
            // Uma sessão é um navegador: o endereço novo substitui o anterior.
            WebPushSubscription::admin()->where('sessionId', $ctx->sessionId)->where('endpoint', '<>', $b['endpoint'])->delete();
            $now = Carbon::now();
            Db::admin()->statement(<<<'SQL'
                INSERT INTO "WebPushSubscription" ("id", "userId", "sessionId", "endpoint", "p256dh", "auth", "createdAt", "lastSeenAt")
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT ("endpoint") DO UPDATE SET "userId" = EXCLUDED."userId", "sessionId" = EXCLUDED."sessionId",
                  "p256dh" = EXCLUDED."p256dh", "auth" = EXCLUDED."auth", "lastSeenAt" = EXCLUDED."lastSeenAt"
                SQL, [Cuid::generate(), Ctx::userId(), $ctx->sessionId, $b['endpoint'], $b['keys']['p256dh'], $b['keys']['auth'], $now, $now]);
        });
    }

    public function unsubscribe(string $endpoint): void
    {
        WebPushSubscription::admin()->where('userId', Ctx::userId())->where('endpoint', $endpoint)->delete();
    }

    /** "Enviar notificação de teste", só para o navegador que pediu. */
    public function test(string $endpoint): void
    {
        app(RateLimitService::class)->hit('whatsapp:push-test:'.Ctx::userId(), 10, 600);
        $s = WebPushSubscription::admin()->where('userId', Ctx::userId())->where('endpoint', $endpoint)->first() ?? throw Errors::rule('PUSH_NOT_REGISTERED', 'Ative as notificações neste navegador e tente de novo.');
        $prefs = self::prefs(UserPreference::admin()->where('userId', $s->userId)->value('notificationPrefs'));
        if ($this->deliver($s, ['title' => 'Orvya', 'body' => 'As notificações do WhatsApp estão funcionando.', 'tag' => 'whatsapp-teste', 'link' => '/app/crm/conversas', 'silent' => ! $prefs['sound'], 'test' => true], 'teste') !== 'sent') {
            throw Errors::rule('PUSH_FAILED', 'O navegador não aceitou a notificação. Desative e ative as notificações e tente de novo.');
        }
    }

    // ---------------------------------------------------------------- envio

    /** Melhor esforço: a mensagem já está gravada, e uma falha aqui não pode devolver o evento da Meta para a fila. */
    public function queue(string $kind, WhatsAppConversation $conversation, ?string $messageId = null, ?string $emoji = null): void
    {
        if ($this->client->publicKey() === null) {
            return;
        }
        try {
            $this->jobs->enqueue(self::JOB, ['id' => $conversation->id, 'kind' => $kind, 'messageId' => $messageId, 'emoji' => $emoji],
                // Uma tentativa: repetir tocaria de novo em quem já recebeu. O evento repetido da Meta cai no mesmo `jobId`.
                ['attempts' => 1] + ($kind === self::MESSAGE ? ['jobId' => 'wa-push-'.$messageId] : []));
        } catch (Throwable $e) {
            Log::warning('[WhatsApp] Notificação do navegador não enfileirada: '.$e->getMessage());
        }
    }

    /** @param array{id: string, kind: string, messageId?: ?string, emoji?: ?string} $d @return int notificações enviadas */
    public function run(array $d): int
    {
        $conversation = WhatsAppConversation::query()->where('id', $d['id'])->first();
        $connection = $conversation ? WhatsAppConnection::query()->where('id', $conversation->connectionId)->first() : null;
        if (! $conversation || ! $connection || ! $this->platform->availableFor($connection->tenantId)) {
            return 0;
        }
        $message = ! empty($d['messageId']) ? WhatsAppMessage::query()->where('id', $d['messageId'])->first() : null;
        if ($d['kind'] === self::MESSAGE && (! $message || $message->revokedAt !== null || $conversation->unreadCount === 0 || $message->sentAt->lt(Carbon::now()->subHours(self::MAX_AGE_HOURS)))) {
            return 0;
        }
        $users = $d['kind'] === self::HANDOFF ? $this->access->alertIds($connection, $conversation) : $this->access->listenerIds($connection, $conversation);
        $browsers = $this->browsers($users, $connection->tenantId);
        if ($browsers->isEmpty()) {
            return 0;
        }
        $prefs = UserPreference::admin()->whereIn('userId', $browsers->pluck('userId')->unique()->values()->all())->pluck('notificationPrefs', 'userId');
        $name = ($conversation->contactId ? $conversation->contact?->name : null) ?? $conversation->profileName ?? Numbers::display($conversation->waId) ?? 'WhatsApp';
        // Segredo de justiça: o texto não sai do Orvya nem cifrado, porque ficaria na tela do computador.
        $secret = Transcriber::secret($conversation);
        // Em grupo, o título é o do grupo e o texto começa por quem escreveu.
        $author = $message && $conversation->isGroup && $message->authorId !== null ? GroupPeople::of($conversation)->who($message->authorId, $message->authorPhone, $message->authorName)['name'].': ' : '';
        $text = $message ? InboundService::readable($conversation, $message) : null;
        $sent = 0;
        foreach ($browsers as $browser) {
            $p = self::prefs($prefs[$browser->userId] ?? null);
            if ($d['kind'] === self::REACTION && ! $p['reactions']) {
                continue;
            }
            $preview = $p['preview'] && ! $secret;
            $body = match ($d['kind']) {
                self::REACTION => $preview && $message ? 'Reagiu com '.($d['emoji'] ?? '').' a: '.MessageParser::preview($message->type, $text) : 'Reagiu a uma mensagem',
                self::HANDOFF => 'Espera atendimento da equipe',
                default => $preview && $message ? $author.MessageParser::preview($message->type, $text) : 'Nova mensagem',
            };
            $sent += $this->deliver($browser, [
                'title' => mb_substr($name, 0, 120), 'body' => mb_substr((string) preg_replace('/\s+/u', ' ', (string) $body), 0, self::BODY), 'tag' => 'whatsapp-'.$conversation->id,
                'link' => '/app/crm/conversas/'.$conversation->id, 'silent' => ! $p['sound'],
            ], $conversation->id) === 'sent' ? 1 : 0;
        }

        return $sent;
    }

    /** @param array<string, mixed> $payload */
    private function deliver(WebPushSubscription $s, array $payload, string $topic): string
    {
        try {
            $r = $this->client->send($s, $payload, $topic);
        } catch (Throwable $e) {
            Log::warning('[WhatsApp] Notificação do navegador não enviada: '.$e->getMessage());

            return 'failed';
        }
        if ($r === 'gone') {
            WebPushSubscription::admin()->where('id', $s->id)->where('endpoint', $s->endpoint)->delete();
        }

        return $r;
    }

    /** Navegadores com a sessão ainda válida e aberta neste escritório. @param list<string> $userIds @return Collection<int, WebPushSubscription> */
    private function browsers(array $userIds, string $tenantId): Collection
    {
        $now = Carbon::now();

        return $userIds === [] ? new Collection : WebPushSubscription::admin()->whereIn('userId', $userIds)
            ->whereHas('session', static fn ($s) => $s->where('tenantId', $tenantId)->whereNull('revokedAt')->where('expiresAt', '>', $now)->where('absoluteExpiresAt', '>', $now))
            ->orderBy('createdAt')->get();
    }

    /** Os padrões são os do WhatsApp Web. @return array{reactions: bool, sound: bool, preview: bool} */
    public static function prefs(mixed $all): array
    {
        $p = is_array($all) && is_array($all['whatsappWeb'] ?? null) ? $all['whatsappWeb'] : [];

        return ['reactions' => ($p['reactions'] ?? false) === true, 'sound' => ($p['sound'] ?? true) !== false, 'preview' => ($p['preview'] ?? true) !== false];
    }
}
