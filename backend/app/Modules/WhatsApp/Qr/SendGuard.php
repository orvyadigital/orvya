<?php

namespace App\Modules\WhatsApp\Qr;

use App\Core\Errors\Errors;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use Illuminate\Support\Carbon;

/**
 * Freios do número conectado por QR Code. O WhatsApp não publica limites para aparelho conectado; estes são do Orvya, abaixo
 * do que um atendimento humano movimentado faz, e mais baixos nas duas primeiras semanas. O que mais derruba número é
 * escrever para quem não espera a mensagem, e por isso quem nunca escreveu para o número não recebe nada daqui.
 *
 * Vale por número, e não por pessoa: para o WhatsApp, todo o escritório é um aparelho só.
 */
class SendGuard
{
    /** Dias desde a conexão => envios por hora, por dia e conversas paradas retomadas por dia. */
    private const STAGES = [7 => ['hour' => 30, 'day' => 150, 'cold' => 3], 14 => ['hour' => 60, 'day' => 300, 'cold' => 6], PHP_INT_MAX => ['hour' => 120, 'day' => 800, 'cold' => 15]];

    /** Sem mensagem do cliente há mais dias que isto, voltar a escrever é quase começar uma conversa. */
    private const COLD_DAYS = 30;

    /** Mensagens seguidas, em uma hora, sem resposta do cliente. */
    private const UNANSWERED = 15;

    /** Mesmo texto, a partir deste tamanho, para conversas diferentes em uma hora. */
    private const SAME_TEXT = 80;

    private const SAME_TEXT_CHATS = 5;

    /** Com o número restrito, só segue a conversa em que o cliente escreveu há pouco. */
    private const RESTRICTED_HOURS = 24;

    /** @return array{hour: int, day: int, cold: int} */
    public static function stage(WhatsAppConnection $c): array
    {
        $days = $c->connectedAt->diffInDays(Carbon::now());
        foreach (self::STAGES as $until => $limits) {
            if ($days < $until) {
                return $limits;
            }
        }

        return self::STAGES[PHP_INT_MAX];
    }

    public static function restricted(WhatsAppConnection $c): bool
    {
        return $c->restriction !== null && ($c->restrictedUntil === null || $c->restrictedUntil->isFuture());
    }

    /** Chamar com a conversa travada, antes de gravar a mensagem. */
    public function check(WhatsAppConnection $c, WhatsAppConversation $conversation, string $type, ?string $body): void
    {
        $now = Carbon::now();
        $last = $conversation->lastInboundAt;
        if (self::restricted($c) && ($last === null || $last->lt($now->copy()->subHours(self::RESTRICTED_HOURS)))) {
            throw self::refuse('O WhatsApp restringiu este número. Até '.self::when($c).', responda só a quem escreveu nas últimas '.self::RESTRICTED_HOURS.' horas. Não reconecte o número: isso piora a restrição.');
        }
        $limits = self::stage($c);
        $sent = fn (Carbon $since) => $this->sent($c, $since);
        if ($sent($now->copy()->subHour())->count() >= $limits['hour']) {
            throw self::refuse("Este número já enviou {$limits['hour']} mensagens na última hora. Para não arriscar um banimento, espere alguns minutos.");
        }
        if ($sent($now->copy()->subDay())->count() >= $limits['day']) {
            throw self::refuse("Este número já enviou {$limits['day']} mensagens em 24 horas. Para não arriscar um banimento, continue pelo celular ou amanhã.");
        }
        $unanswered = WhatsAppMessage::query()->where('conversationId', $conversation->id)->where('direction', 'OUT')->whereNotNull('clientId')->where('status', '<>', 'FAILED')
            ->where('sentAt', '>', $last !== null && $last->gt($now->copy()->subHour()) ? $last : $now->copy()->subHour())->count();
        if (! $conversation->isGroup && $unanswered >= self::UNANSWERED) {
            throw self::refuse('Já foram '.self::UNANSWERED.' mensagens seguidas sem resposta. Espere o cliente responder: insistir pode levar a denúncia e banimento.');
        }
        $cold = $now->copy()->subDays(self::COLD_DAYS);
        if (! $conversation->isGroup && $last?->lt($cold) && ! $this->wroteSince($conversation, $now->copy()->subDay())) {
            $resumed = $sent($now->copy()->subDay())->whereIn('conversationId', WhatsAppConversation::query()->where('connectionId', $c->id)->where('isGroup', false)->where('lastInboundAt', '<', $cold)->select('id'))->distinct()->count('conversationId');
            if ($resumed >= $limits['cold']) {
                throw self::refuse("Hoje já foram retomadas {$limits['cold']} conversas paradas há mais de ".self::COLD_DAYS.' dias. Para não arriscar um banimento, deixe esta para amanhã ou escreva pelo celular.');
            }
        }
        $body = trim((string) $body);
        if ($type === 'text' && mb_strlen($body) >= self::SAME_TEXT) {
            $chats = $sent($now->copy()->subHour())->where('body', $body)->where('conversationId', '<>', $conversation->id)->distinct()->count('conversationId');
            if ($chats >= self::SAME_TEXT_CHATS) {
                throw self::refuse('Este mesmo texto já foi para '.self::SAME_TEXT_CHATS.' conversas na última hora. Mensagem repetida é o que mais leva a banimento: escreva de outro jeito para cada cliente.');
            }
        }
    }

    /** Enviadas pelo Orvya neste número. */
    private function sent(WhatsAppConnection $c, Carbon $since)
    {
        return WhatsAppMessage::query()->whereIn('conversationId', WhatsAppConversation::query()->where('connectionId', $c->id)->where('lastMessageAt', '>', $since)->select('id'))
            ->where('direction', 'OUT')->whereNotNull('clientId')->where('status', '<>', 'FAILED')->where('sentAt', '>', $since);
    }

    private function wroteSince(WhatsAppConversation $conversation, Carbon $since): bool
    {
        return WhatsAppMessage::query()->where('conversationId', $conversation->id)->where('direction', 'OUT')->whereNotNull('clientId')->where('status', '<>', 'FAILED')->where('sentAt', '>', $since)->exists();
    }

    private static function when(WhatsAppConnection $c): string
    {
        return $c->restrictedUntil === null ? 'a restrição acabar' : $c->restrictedUntil->copy()->setTimezone('America/Sao_Paulo')->format('d/m \à\s H:i');
    }

    private static function refuse(string $message)
    {
        return Errors::rule('WHATSAPP_QR_LIMIT', $message);
    }
}
