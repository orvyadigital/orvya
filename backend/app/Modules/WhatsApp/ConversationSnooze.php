<?php

namespace App\Modules\WhatsApp;

use App\Core\Context\Ctx;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppConversationState;
use App\Modules\Alerts\AlertsService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Throwable;

/** Conversas adiadas: na hora marcada, voltam às caixas e avisam quem as adiou. */
class ConversationSnooze
{
    private const BATCH = 200;

    public function __construct(private WhatsAppAccess $access, private AlertsService $alerts) {}

    /** @return int conversas que voltaram */
    public function wake(): int
    {
        $due = WhatsAppConversation::admin()->whereNotNull('snoozedUntil')->where('snoozedUntil', '<=', Carbon::now())->orderBy('snoozedUntil')->limit(self::BATCH)->get(['id', 'tenantId']);
        $done = 0;
        foreach ($due as $row) {
            try {
                $done += Ctx::runAsTenant($row->tenantId, fn () => $this->wakeOne($row->id)) ? 1 : 0;
            } catch (Throwable $e) {
                Log::warning("[WhatsApp] A conversa adiada {$row->id} volta na próxima tentativa: ".$e->getMessage());
            }
        }

        return $done;
    }

    private function wakeOne(string $id): bool
    {
        $c = WhatsAppConversation::query()->where('id', $id)->first();
        if (! $c) {
            return false;
        }
        // Quem adiou de novo neste instante não perde a hora nova.
        $woke = WhatsAppConversation::query()->where('id', $id)->whereNotNull('snoozedUntil')->where('snoozedUntil', '<=', Carbon::now())->update(['snoozedUntil' => null, 'snoozedById' => null]);
        if (! $woke) {
            return false;
        }
        ConversationLog::add($c, ConversationLog::WOKE, ['reason' => 'TIME']);
        $connection = WhatsAppConnection::query()->where('id', $c->connectionId)->firstOrFail();
        $people = $this->access->userIds($connection);
        // Quem adiou; se não atende mais o número, o responsável ou todos.
        $who = in_array($c->snoozedById, $people, true) ? [$c->snoozedById] : $this->access->alertIds($connection, $c);
        foreach ($who as $userId) {
            WhatsAppConversationState::upsertOne(['conversationId' => $c->id, 'userId' => $userId], ['tenantId' => $c->tenantId, 'conversationId' => $c->id, 'userId' => $userId, 'markedUnread' => true], ['markedUnread' => true]);
        }
        $this->access->changed($connection, $c->id);
        $this->alerts->notify($who, [
            'tenantId' => $c->tenantId, 'category' => 'OTHER', 'title' => 'A conversa com '.ConversationLog::nameOf($c).' no WhatsApp voltou do adiamento', 'link' => '/app/crm/conversas/'.$c->id, 'prefKey' => 'whatsapp',
        ]);

        return true;
    }
}
