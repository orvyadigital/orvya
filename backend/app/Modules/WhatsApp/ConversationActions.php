<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Core\Database\Db;
use App\Core\Errors\Errors;
use App\Core\Services\AuditService;
use App\Core\Services\StorageService;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppConversationEvent;
use App\Models\WhatsAppConversationState;
use App\Models\WhatsAppMessage;
use App\Modules\Tags\TagsService;
use App\Modules\Tenants\PlanLimitsService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Menu de cada conversa da lista, como o do WhatsApp Web. Fixar, favoritar, silenciar e marcar como não lida são de cada
 * pessoa; as listas (etiquetas do escritório), o bloqueio, limpar e apagar valem para todos que atendem o número.
 */
class ConversationActions
{
    /** Como no WhatsApp. */
    public const MAX_PINNED = 3;

    /** "Sempre": a data que nunca chega. */
    private const ALWAYS = '9999-12-31 00:00:00';

    public function __construct(private WhatsAppAccess $access, private AuditService $audit) {}

    /** @param array{pinned?: bool, favorite?: bool, unread?: bool, mute?: ?string} $b */
    public function state(string $id, array $b): void
    {
        $c = $this->access->conversation($id);
        $now = Carbon::now();
        $patch = [];
        if (isset($b['pinned'])) {
            $patch['pinnedAt'] = $b['pinned'] ? $now : null;
        }
        if (isset($b['favorite'])) {
            $patch['favoriteAt'] = $b['favorite'] ? $now : null;
        }
        if (isset($b['unread'])) {
            $patch['markedUnread'] = $b['unread'];
        }
        if (array_key_exists('mute', $b)) {
            $patch['mutedUntil'] = match ($b['mute']) {
                'HOURS_8' => $now->copy()->addHours(8),
                'WEEK' => $now->copy()->addWeek(),
                'ALWAYS' => Carbon::parse(self::ALWAYS, 'UTC'),
                default => null,
            };
        }
        if ($patch === []) {
            return;
        }
        $userId = Ctx::userId();
        Db::tx(static function () use ($c, $userId, $patch) {
            Db::app()->statement('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', ["whatsapp-state:$userId"]);
            if (! empty($patch['pinnedAt'])
                && WhatsAppConversationState::query()->where('userId', $userId)->whereNotNull('pinnedAt')->where('conversationId', '<>', $c->id)->count() >= self::MAX_PINNED) {
                throw Errors::rule('WHATSAPP_PIN_LIMIT', 'Você pode fixar até '.self::MAX_PINNED.' conversas.');
            }
            $row = WhatsAppConversationState::query()->where('conversationId', $c->id)->where('userId', $userId)->first();
            if ($row) {
                $row->update($patch);
            } else {
                WhatsAppConversationState::query()->create($patch + ['tenantId' => $c->tenantId, 'conversationId' => $c->id, 'userId' => $userId]);
            }
        });
        // As outras abas da mesma pessoa.
        $this->access->changedFor($userId, $c);
    }

    /** @param list<string> $tagIds */
    public function lists(string $id, array $tagIds): void
    {
        $c = $this->access->conversation($id);
        Db::tx(static function () use ($c, $tagIds) {
            $c->update(['tagIds' => app(TagsService::class)->validTags($tagIds)]);
        });
        $this->access->changed($this->connection($c), $c->id);
    }

    public function block(string $id, bool $blocked): void
    {
        $c = $this->access->conversation($id);
        if (($c->blockedAt !== null) === $blocked) {
            return;
        }
        $connection = $this->connection($c);
        if ($connection->status !== 'ACTIVE') {
            throw Errors::conflict('WHATSAPP_RECONNECT_REQUIRED', 'Este número está desconectado. Um administrador precisa conectá-lo de novo em Configurações › Integrações › WhatsApp.');
        }
        if ($connection->mode === 'QR') {
            // O aparelho conectado não bloqueia no WhatsApp: o Orvya para de enviar e de avisar, e o bloqueio de verdade é no celular.
            $this->blocked($c, $connection, $blocked);

            return;
        }
        if ($blocked && ! SendService::windowEndsAt($c)) {
            throw Errors::rule('WHATSAPP_BLOCK_UNAVAILABLE', 'O WhatsApp só deixa bloquear quem escreveu nas últimas 24 horas.');
        }
        $service = app(ConnectionService::class);
        try {
            $service->client($connection)->block($connection->phoneNumberId, $c->waId, $c->bsuid, $blocked);
        } catch (MetaException $e) {
            $service->observe($connection, $e->metaCode, $e->revoked());
            throw $e->toAppError();
        }
        $this->blocked($c, $connection, $blocked);
    }

    private function blocked(WhatsAppConversation $c, WhatsAppConnection $connection, bool $blocked): void
    {
        $c->update(['blockedAt' => $blocked ? Carbon::now() : null]);
        $this->audit->log(['action' => $blocked ? 'whatsapp.conversation.block' : 'whatsapp.conversation.unblock', 'entity' => 'WhatsAppConversation', 'entityId' => $c->id]);
        $this->access->changed($connection, $c->id);
    }

    /** Apaga as mensagens, as notas da equipe e os arquivos; a conversa continua na lista, com os vínculos. */
    public function clear(string $id): void
    {
        $c = $this->access->conversation($id);
        [$files, $count] = Db::tx(static function () use ($c) {
            WhatsAppConversation::query()->where('id', $c->id)->lockForUpdate()->first(['id']);
            // A que está saindo agora fica: o envio ainda vai gravar a situação dela.
            $q = WhatsAppMessage::query()->where('conversationId', $c->id)->where('status', '<>', 'SENDING');
            $files = self::files($q);
            $count = $q->delete();
            WhatsAppConversationEvent::query()->where('conversationId', $c->id)->where('type', ConversationLog::NOTE)->delete();
            WhatsAppConversation::query()->where('id', $c->id)->update(['lastPreview' => null, 'lastDirection' => null, 'unreadCount' => 0]);

            return [$files, $count];
        });
        $this->removed('whatsapp.conversation.clear', $c, $files, $count);
    }

    /** Apaga a conversa inteira. Uma nova mensagem do cliente começa outra. */
    public function delete(string $id): void
    {
        $c = $this->access->conversation($id);
        if ($c->blockedAt !== null) {
            throw Errors::rule('WHATSAPP_BLOCKED', 'Desbloqueie o contato antes de apagar a conversa.');
        }
        [$files, $count] = Db::tx(static function () use ($c) {
            WhatsAppConversation::query()->where('id', $c->id)->lockForUpdate()->first(['id']);
            $q = WhatsAppMessage::query()->where('conversationId', $c->id);
            $photo = WhatsAppConversation::query()->where('id', $c->id)->value('photoKey');
            $result = [self::files($q) + ($photo ? [$photo => 0] : []), $q->count()];
            // As mensagens e o que cada pessoa marcou saem em cascata.
            WhatsAppConversation::query()->where('id', $c->id)->delete();

            return $result;
        });
        $this->removed('whatsapp.conversation.delete', $c, $files, $count);
    }

    /** @return array<string, int> chave do arquivo e o tamanho dele */
    private static function files($messages): array
    {
        return (clone $messages)->whereNotNull('mediaKey')->pluck('mediaSize', 'mediaKey')->map(static fn ($size) => (int) $size)->all();
    }

    /** @param array<string, int> $files */
    private function removed(string $action, WhatsAppConversation $c, array $files, int $count): void
    {
        $storage = app(StorageService::class);
        $failed = 0;
        foreach (array_keys($files) as $key) {
            try {
                $storage->remove($key);
            } catch (Throwable) {
                $failed++;
            }
        }
        if ($failed) {
            Log::error("[WhatsApp] $failed arquivos da conversa {$c->id} não foram removidos.");
        }
        if (array_sum($files) > 0) {
            app(PlanLimitsService::class)->addStorage(-array_sum($files), $c->tenantId);
        }
        $this->audit->log(['action' => $action, 'entity' => 'WhatsAppConversation', 'entityId' => $c->id, 'before' => ['contactId' => $c->contactId, 'matterId' => $c->matterId, 'messages' => $count]]);
        $this->access->changed($this->connection($c), $c->id);
    }

    private function connection(WhatsAppConversation $c): WhatsAppConnection
    {
        return WhatsAppConnection::query()->where('id', $c->connectionId)->firstOrFail();
    }
}
