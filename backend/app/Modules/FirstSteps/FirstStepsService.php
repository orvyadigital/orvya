<?php

namespace App\Modules\FirstSteps;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Services\FeatureAccess;
use App\Core\Services\PersonalOauth;
use App\Core\Shared\Permissions;
use App\Models\Activity;
use App\Models\Contact;
use App\Models\FinancialAccount;
use App\Models\Matter;
use App\Models\Membership;
use App\Models\OdsignConnection;
use App\Models\PublicationSearch;
use App\Models\User;
use App\Models\WhatsAppConnection;
use App\Modules\Drive\BoxConnections;
use App\Modules\Drive\CloudConnections;
use App\Modules\Drive\DriveConnections;
use App\Modules\Drive\DropboxConnections;
use App\Modules\Drive\OneDriveConnections;
use App\Modules\Odsign\OdsignPlatform;
use App\Modules\WhatsApp\WhatsAppPlatform;
use Illuminate\Support\Carbon;

/**
 * Primeiros passos (31/12/2026, docs/modulos/primeiros-passos.md), no desenho dos do ODSign: a página com tudo o que vale a
 * pena deixar pronto e o cartão no pé do menu lateral, só com o essencial. Ninguém marca nada: cada passo lê a situação de
 * verdade, e o que não vale para a pessoa (permissão, plano ou integração) nem aparece nem conta. Os textos ficam em
 * frontend/apps/web/src/modules/firstSteps/steps.ts.
 */
class FirstStepsService
{
    /** Os do cartão do menu, na ordem: as integrações primeiro. `cloud` junta as nuvens: uma basta. */
    public const CARD = ['cloud', 'matters', 'activity', 'phone'];

    /** Linhas do cartão. */
    public const ROWS = 3;

    /** Os da página, por assunto. */
    public const PAGE = [
        'connect' => ['google-drive', 'onedrive', 'dropbox', 'box', 'whatsapp', 'charges'],
        'start' => ['matters', 'contacts', 'activity', 'publications'],
        'prepare' => ['odsign', 'team'],
        'account' => ['phone', 'photo'],
    ];

    /** O app abre na página enquanto nenhum destes foi feito: os outros podem vir prontos do cadastro ou do convite. */
    public const OPENING = ['google-drive', 'onedrive', 'dropbox', 'box', 'matters', 'contacts', 'activity', 'publications'];

    /** @var array<string, class-string<CloudConnections>> */
    private const CLOUDS = [
        'google-drive' => DriveConnections::class,
        'onedrive' => OneDriveConnections::class,
        'dropbox' => DropboxConnections::class,
        'box' => BoxConnections::class,
    ];

    /** @var array<string, array{enabled: bool, connected: bool, status: ?string, email: ?string, name: ?string, connectedAt: ?string}> */
    private array $clouds = [];

    private ?User $user = null;

    /** Os passos são da própria pessoa: quem acessa como outra não os tem. */
    private static function assertOwn(): void
    {
        if (! PersonalOauth::ownAccount()) {
            throw Errors::notFound();
        }
    }

    /**
     * O cartão do menu e se o app abre na página. O cartão mostra os próximos passos; com algum feito, o último concluído e os
     * próximos depois dele. Tudo feito: os últimos.
     *
     * @return array{card: array{steps: list<array{key: string, done: bool}>, done: int, total: int}, opens: bool}
     */
    public function summary(): array
    {
        self::assertOwn();
        [$done, $left] = collect($this->steps(self::CARD))->partition('done');
        $shown = $left->isEmpty() ? min(self::ROWS, $done->count()) : min(1, $done->count());
        // Com um só, não há o que comparar.
        $last = $done->count() > $shown ? $done->sortBy(fn (array $s) => $this->doneAt($s['key'])?->getTimestamp() ?? 0) : $done;

        return [
            'card' => [
                'steps' => [...($shown ? $last->take(-$shown)->values() : []), ...$left->take(self::ROWS - $shown)->values()],
                'done' => $done->count(),
                'total' => $done->count() + $left->count(),
            ],
            'opens' => $this->opens(),
        ];
    }

    /** @return array{groups: list<array{key: string, steps: list<array{key: string, done: bool}>}>} */
    public function page(): array
    {
        self::assertOwn();

        return ['groups' => collect(self::PAGE)->map(fn (array $keys, string $group) => ['key' => $group, 'steps' => $this->steps($keys)])
            ->filter(static fn (array $g) => $g['steps'] !== [])->values()->all()];
    }

    private function opens(): bool
    {
        foreach (self::OPENING as $key) {
            if ($this->done($key)) {
                return false;
            }
        }

        return true;
    }

    /** @param  list<string>  $keys  @return list<array{key: string, done: bool}> */
    private function steps(array $keys): array
    {
        return collect($keys)->map(fn (string $key) => ['key' => $key, 'done' => $this->done($key)])->filter(static fn (array $s) => $s['done'] !== null)->values()->all();
    }

    /** Feito, por fazer ou nulo: não vale para esta pessoa. */
    private function done(string $key): ?bool
    {
        $member = Ctx::member();

        return match ($key) {
            'cloud' => $this->cloud(),
            'google-drive', 'onedrive', 'dropbox', 'box' => $this->cloud($key),
            'matters' => Matter::query()->whereNull('deletedAt')->exists(),
            'contacts' => Contact::query()->whereNull('deletedAt')->exists(),
            'activity' => $this->activities()->exists(),
            'publications' => $this->allowed('publications.access', 'publications') ? PublicationSearch::query()->where('isActive', true)->exists() : null,
            'whatsapp' => $member->isAdmin && app(WhatsAppPlatform::class)->availableFor(Ctx::tenantId())
                ? WhatsAppConnection::query()->where('status', 'ACTIVE')->exists() : null,
            'odsign' => $this->allowed('admin.access', 'odsign') && app(OdsignPlatform::class)->configured()
                ? OdsignConnection::query()->where('status', 'ACTIVE')->exists() : null,
            'charges' => $this->allowed('financial.access', 'financial') ? FinancialAccount::query()->where('chargeEnabled', true)->exists() : null,
            'team' => $member->isAdmin ? Membership::query()->where('isCustomerPortal', false)->whereIn('status', ['ACTIVE', 'INVITED'])->count() > 1 : null,
            'phone' => filled($this->user()->phone),
            'photo' => filled($this->user()->photoKey),
            default => null,
        };
    }

    /** Quando o passo do cartão foi feito; o celular não guarda a data. */
    private function doneAt(string $key): ?Carbon
    {
        $at = match ($key) {
            'cloud' => collect(self::CLOUDS)->keys()->map(fn (string $cloud) => $this->status($cloud))->where('connected', true)->min('connectedAt'),
            'matters' => Matter::query()->whereNull('deletedAt')->min('createdAt'),
            'activity' => $this->activities()->min('createdAt'),
            default => null,
        };

        return $at === null ? null : Carbon::parse($at);
    }

    /** As que a pessoa criou; o registro do histórico não é uma atividade a fazer. */
    private function activities()
    {
        return Activity::query()->whereNull('deletedAt')->where('type', '!=', 'RECORD')->where('createdById', Ctx::userId());
    }

    private function allowed(string $action, string $feature): bool
    {
        return Permissions::can(Ctx::member(), $action) && FeatureAccess::enabled($feature, Ctx::tenantId());
    }

    private function user(): User
    {
        if ($this->user?->id !== Ctx::userId()) {
            $this->user = User::admin()->findOrFail(Ctx::userId(), ['id', 'phone', 'photoKey']);
        }

        return $this->user;
    }

    /** @return array{enabled: bool, connected: bool, status: ?string, email: ?string, name: ?string, connectedAt: ?string} */
    private function status(string $cloud): array
    {
        return $this->clouds[$cloud] ??= app(self::CLOUDS[$cloud])->status();
    }

    /** Uma nuvem ou, sem `$only`, qualquer uma delas. */
    private function cloud(?string $only = null): ?bool
    {
        $offered = collect($only ? [$only] : array_keys(self::CLOUDS))->map(fn (string $cloud) => $this->status($cloud))->where('enabled', true);

        return $offered->isEmpty() ? null : $offered->contains('connected', true);
    }
}
