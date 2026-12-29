<?php

namespace App\Modules\WhatsApp\Qr;

use App\Core\Errors\Errors;
use App\Models\WhatsAppConnection;
use App\Models\WhatsAppConversation;
use App\Models\WhatsAppMessage;
use Illuminate\Support\Carbon;

/**
 * Freios do número conectado por QR Code. Desde 29/12/2026, por decisão do dono, o escritório escreve primeiro e não há limite de
 * mensagens por hora nem por dia. Ficam a espera quando o próprio WhatsApp restringe o número e os dois sinais mais claros de
 * mensagem indesejada: insistir com quem não responde e mandar o mesmo texto para muita gente.
 *
 * Vale por número, e não por pessoa: para o WhatsApp, todo o escritório é um aparelho só.
 */
class SendGuard
{
    /** Mensagens seguidas, em uma hora, sem resposta do cliente. */
    private const UNANSWERED = 15;

    /** Mesmo texto, a partir deste tamanho, para conversas diferentes em uma hora. */
    private const SAME_TEXT = 80;

    private const SAME_TEXT_CHATS = 5;

    /** Com o número restrito, só segue a conversa em que o cliente escreveu há pouco. */
    private const RESTRICTED_HOURS = 24;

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
        $unanswered = WhatsAppMessage::query()->where('conversationId', $conversation->id)->where('direction', 'OUT')->whereNotNull('clientId')->where('status', '<>', 'FAILED')
            ->where('sentAt', '>', $last !== null && $last->gt($now->copy()->subHour()) ? $last : $now->copy()->subHour())->count();
        if (! $conversation->isGroup && $unanswered >= self::UNANSWERED) {
            throw self::refuse('Já foram '.self::UNANSWERED.' mensagens seguidas sem resposta. Espere o cliente responder: insistir pode levar a denúncia e banimento.');
        }
        $body = trim((string) $body);
        if ($type === 'text' && mb_strlen($body) >= self::SAME_TEXT) {
            $chats = $this->sent($c, $now->copy()->subHour())->where('body', $body)->where('conversationId', '<>', $conversation->id)->distinct()->count('conversationId');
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

    private static function when(WhatsAppConnection $c): string
    {
        return $c->restrictedUntil === null ? 'a restrição acabar' : $c->restrictedUntil->copy()->setTimezone('America/Sao_Paulo')->format('d/m \à\s H:i');
    }

    private static function refuse(string $message)
    {
        return Errors::rule('WHATSAPP_QR_LIMIT', $message);
    }
}
