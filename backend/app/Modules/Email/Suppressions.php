<?php

namespace App\Modules\Email;

use App\Core\Errors\Errors;
use App\Models\EmailSuppression;
use App\Models\OutboundMessage;
use Illuminate\Support\Carbon;

/**
 * Endereços que não recebem e-mails da plataforma. Devolução permanente (5.x.x: caixa inexistente, domínio sem e-mail)
 * bloqueia até alguém remover; devoluções temporárias (4.x.x: caixa cheia, servidor fora) só bloqueiam a partir da
 * terceira em 7 dias, por 7 dias. Os e-mails de acesso (redefinição de senha, códigos, troca de e-mail) ignoram o
 * bloqueio (são a forma de a pessoa recuperar a conta), salvo devolução 5.1.x: a caixa não existe.
 */
final class Suppressions
{
    public const SOFT_LIMIT = 3;

    public const SOFT_WINDOW_DAYS = 7;

    /** Um servidor tenta entregar por até 5 dias antes de devolver. */
    private const PROOF_DAYS = 6;

    /** Modelos que saem mesmo para endereço bloqueado. */
    public const BYPASS_TEMPLATES = ['password.reset', 'signup-verification', 'login-code', 'user.email.changed', 'smtp.test', 'phone.changed', 'account.deletion.requested', 'support.verification'];

    public static function normalize(string $email): string
    {
        return mb_strtolower(trim($email));
    }

    /** Bloqueio que vale agora para o endereço (null: pode enviar). */
    public static function activeFor(string $email): ?EmailSuppression
    {
        $row = EmailSuppression::admin()->where('email', self::normalize($email))->where('active', true)->first();
        if (! $row) {
            return null;
        }
        if ($row->suppressedUntil && $row->suppressedUntil->isPast()) {
            $row->update(['active' => false, 'bounceCount' => 0]);

            return null;
        }

        return $row;
    }

    /**
     * Bloqueio que impede este envio. Os modelos de acesso passam por cima, exceto quando a caixa comprovadamente não
     * existe (devolução 5.1.x: usuário ou domínio inexistente): reenviar só gera nova devolução e piora a reputação.
     * O teste de SMTP sempre sai.
     */
    public static function blocking(string $email, string $template): ?EmailSuppression
    {
        if ($template === 'smtp.test') {
            return null;
        }
        $row = self::activeFor($email);
        if (! $row || ! in_array($template, self::BYPASS_TEMPLATES, true)) {
            return $row;
        }

        // Com prazo para acabar, a devolução não provou de qual envio é: não segura o e-mail de acesso.
        return $row->reason === 'HARD_BOUNCE' && $row->suppressedUntil === null && str_starts_with(ltrim((string) $row->detail), '5.1.') ? $row : null;
    }

    /**
     * Antes de dizer "enviado" a quem está na tela: o envio a um endereço bloqueado é cancelado em silêncio. Com `$field`, a
     * mensagem sai no campo do formulário.
     */
    public static function assertDeliverable(string $email, string $template, ?string $field = null): void
    {
        if (! self::blocking($email, $template)) {
            return;
        }
        $message = 'Este e-mail não recebe mensagens do Orvya: os envios anteriores voltaram ou o endereço foi bloqueado. Confira o endereço com a pessoa.';
        throw $field !== null ? Errors::field($field, $message) : Errors::rule('EMAIL_SUPPRESSED', $message);
    }

    /**
     * De qual envio é a devolução: 'MESSAGE' quando o relatório cita o Message-ID de um e-mail nosso a esse endereço (só quem
     * o recebeu o conhece); 'RECENT' quando houve envio a ele há pouco, mas o relatório não cita o Message-ID (a Mail API não
     * deixa escolhê-lo); null quando não há envio nenhum.
     */
    public static function proofOf(string $email, string $source): ?string
    {
        $sent = static fn () => OutboundMessage::admin()->where('channel', 'EMAIL')->whereRaw('lower("to") = ?', [self::normalize($email)]);
        preg_match_all('/\boutbound-([a-z0-9]{10,40})@/i', $source, $m);
        $ids = array_slice(array_values(array_unique($m[1])), 0, 20);
        if ($ids !== [] && $sent()->whereIn('id', $ids)->exists()) {
            return 'MESSAGE';
        }

        return $sent()->whereIn('status', ['SENT', 'BOUNCED'])->where('sentAt', '>=', Carbon::now()->subDays(self::PROOF_DAYS))->exists() ? 'RECENT' : null;
    }

    /**
     * Registra a devolução de `$email`. `$status` é o código do relatório de entrega (5.1.1, 4.2.2…). Sem `$proven`
     * ({@see proofOf}), a permanente bloqueia só por alguns dias e não segura os e-mails de acesso.
     */
    public static function recordBounce(string $email, string $status, string $detail, bool $proven = true): EmailSuppression
    {
        $email = self::normalize($email);
        $now = Carbon::now();
        $hard = str_starts_with($status, '5');
        $row = EmailSuppression::admin()->where('email', $email)->first();
        $recent = $row && $row->lastEventAt && $row->lastEventAt->gt($now->copy()->subDays(self::SOFT_WINDOW_DAYS));
        $count = ($recent ? (int) $row->bounceCount : 0) + 1;
        $data = ['reason' => $hard ? 'HARD_BOUNCE' : 'SOFT_BOUNCE', 'detail' => mb_substr(trim($status.' '.$detail), 0, 500), 'bounceCount' => $count, 'lastEventAt' => $now];
        if ($hard) {
            $permanent = $proven || ($row && $row->active && $row->suppressedUntil === null);
            $data += ['active' => true, 'suppressedUntil' => $permanent ? null : $now->copy()->addDays(self::SOFT_WINDOW_DAYS)];
        } elseif ($row && $row->active && $row->suppressedUntil === null) {
            // Já bloqueado sem prazo, à mão ou por devolução permanente: a temporária só conta. O detalhe também fica: é por
            // ele que os e-mails de acesso sabem se a caixa existe.
            unset($data['reason'], $data['detail']);
        } elseif ($count >= self::SOFT_LIMIT) {
            $data += ['active' => true, 'suppressedUntil' => $now->copy()->addDays(self::SOFT_WINDOW_DAYS)];
        } elseif (! $row || $row->reason !== 'HARD_BOUNCE') {
            $data += ['active' => false];
        } else {
            // Já bloqueado por devolução permanente: a temporária não desbloqueia.
            unset($data['reason']);
        }
        $row = $row ? tap($row)->update($data) : EmailSuppression::admin()->create(['email' => $email] + $data);
        self::markBounced($email, $status.' '.$detail);

        return $row;
    }

    /** O último e-mail enviado ao endereço (até 3 dias antes) passa a constar como devolvido. */
    private static function markBounced(string $email, string $detail): void
    {
        $row = OutboundMessage::admin()->where('channel', 'EMAIL')->whereRaw('lower("to") = ?', [$email])->where('status', 'SENT')
            ->where('sentAt', '>=', Carbon::now()->subDays(3))->orderByDesc('sentAt')->first(['id']);
        if ($row) {
            OutboundMessage::admin()->where('id', $row->id)->update(['status' => 'BOUNCED', 'error' => 'Devolvido: '.mb_substr(trim($detail), 0, 1900)]);
        }
    }

    public static function block(string $email, ?string $detail = null): EmailSuppression
    {
        $email = self::normalize($email);
        $data = ['reason' => 'MANUAL', 'detail' => $detail, 'active' => true, 'suppressedUntil' => null, 'lastEventAt' => Carbon::now()];
        $row = EmailSuppression::admin()->where('email', $email)->first();

        return $row ? tap($row)->update($data) : EmailSuppression::admin()->create(['email' => $email] + $data);
    }

    public static function release(string $email): bool
    {
        return EmailSuppression::admin()->where('email', self::normalize($email))->update(['active' => false, 'bounceCount' => 0, 'suppressedUntil' => null]) > 0;
    }
}
