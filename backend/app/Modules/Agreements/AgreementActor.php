<?php

namespace App\Modules\Agreements;

use App\Core\Context\Ctx;
use App\Core\Context\MemberCtx;
use App\Core\Context\RequestCtx;
use App\Core\Database\Db;
use App\Core\Services\AuditService;
use App\Core\Support\Crypto;
use App\Models\AgreementSettings;
use App\Models\Membership;
use App\Models\User;
use Illuminate\Support\Carbon;
use RuntimeException;

/**
 * O usuário técnico "Assistente WhatsApp", em nome de quem as ferramentas e as rotinas de acordo agem. Não entra no sistema:
 * a conta é inativa, a senha é aleatória e ninguém a conhece, o e-mail usa um domínio que não existe e o vínculo com o
 * escritório é inativo, então ele também não ocupa vaga do plano.
 */
final class AgreementActor
{
    public const NAME = 'Assistente WhatsApp';

    /**
     * Executa no escritório da configuração, e só nele: o RLS e os filtros usam este contexto, seja qual for o pedido. Vê o
     * que é público no escritório; processo restrito fica com a equipe.
     *
     * @template T
     *
     * @param  callable(): T  $fn
     * @return T
     */
    public static function run(AgreementSettings $settings, callable $fn): mixed
    {
        $userId = $settings->technicalUserId ?? throw new RuntimeException('Acordos sem usuário técnico.');
        $current = Ctx::get();
        $ctx = new RequestCtx($current->requestId, $current->ip, $current->userAgent);
        $ctx->tenantId = $settings->tenantId;
        $ctx->userId = $userId;
        $ctx->userName = self::NAME;
        $ctx->member = new MemberCtx($userId, 'COORDINATOR', false, true, true, []);

        return Ctx::run($ctx, $fn);
    }

    /** Cria o usuário técnico do escritório, uma vez. */
    public static function ensure(AgreementSettings $settings): void
    {
        Db::adminTx(static function () use ($settings) {
            $row = AgreementSettings::admin()->lockForUpdate()->findOrFail($settings->id);
            if ($row->technicalUserId === null) {
                $now = Carbon::now();
                $user = User::admin()->create([
                    'email' => 'assistente-whatsapp.'.strtolower($row->tenantId).'@usuario.invalid', 'name' => self::NAME, 'isActive' => false,
                    'passwordHash' => password_hash(Crypto::token(48), PASSWORD_BCRYPT), 'passwordChangedAt' => $now, 'welcomeOabPending' => false,
                ]);
                Membership::admin()->create([
                    'tenantId' => $row->tenantId, 'userId' => $user->id, 'profile' => 'COLLABORATOR', 'isAdmin' => false,
                    'canAccessFinancial' => false, 'canAccessHonoraries' => false, 'status' => 'INACTIVE', 'acceptedAt' => $now,
                ]);
                $row->update(['technicalUserId' => $user->id]);
                app(AuditService::class)->log(['action' => 'agreement.user.create', 'entity' => 'User', 'entityId' => $user->id, 'tenantId' => $row->tenantId]);
            }
            $settings->technicalUserId = $row->technicalUserId;
        });
    }
}
