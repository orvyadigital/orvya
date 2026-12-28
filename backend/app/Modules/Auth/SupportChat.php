<?php

namespace App\Modules\Auth;

use App\Models\User;
use App\Modules\Atende\AtendeIdentity;

/** Chat do atendimento (Libredesk) dentro do app dos escritórios: o `supportChat` do /auth/me. */
final class SupportChat
{
    /** Validade do JWT do usuário: o /auth/me renova a cada carregamento do app. */
    private const JWT_TTL = 86400;

    /**
     * O endereço, a caixa e o login assinado (JWT HS256), que o Libredesk confere para abrir a conversa já identificada.
     * Sem a configuração completa, ou para a equipe da plataforma, null: o app não carrega o chat.
     *
     * @return array{baseUrl: string, inboxId: string, userJwt: string}|null
     */
    public static function for(User $user): ?array
    {
        $atende = config('orvya.atende');
        if (! $atende['url'] || ! $atende['inbox_id'] || ! $atende['secret'] || $user->platformRole !== 'NONE') {
            return null;
        }

        return ['baseUrl' => $atende['url'], 'inboxId' => $atende['inbox_id'], 'userJwt' => self::jwt($user, $atende['secret'])];
    }

    /**
     * Os campos que o Libredesk lê do token (cmd/chat.go, `Claims`): id externo, e-mail e nome. O id vai assinado: é por ele
     * que as ferramentas do atendimento reconhecem quem está logado.
     */
    private static function jwt(User $user, string $secret): string
    {
        $name = trim((string) $user->name);
        [$first, $last] = array_pad(preg_split('/\s+/', $name, 2) ?: [], 2, '');
        $now = time();
        $claims = array_filter([
            'external_user_id' => AtendeIdentity::externalIdFor($user->id),
            'email' => $user->email,
            'first_name' => $first,
            'last_name' => $last,
            'iat' => $now,
            'exp' => $now + self::JWT_TTL,
        ], static fn ($value) => $value !== '' && $value !== null);

        $encode = static fn (string $data): string => rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
        $unsigned = $encode(json_encode(['alg' => 'HS256', 'typ' => 'JWT'], JSON_THROW_ON_ERROR)).'.'
            .$encode(json_encode($claims, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

        return $unsigned.'.'.$encode(hash_hmac('sha256', $unsigned, $secret, true));
    }
}
