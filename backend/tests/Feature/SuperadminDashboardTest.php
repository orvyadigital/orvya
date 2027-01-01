<?php

namespace Tests\Feature;

use App\Core\Services\SettingsService;
use App\Models\PlatformMetricSnapshot;
use App\Models\Subscription;
use App\Models\Tenant;
use App\Models\WebhookEvent;
use App\Modules\Subscription\BillingUtil;
use App\Modules\Subscription\MetricsService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Redis;
use Tests\TestCase;

require_once __DIR__.'/PlanosFixtures.php';

/**
 * `GET /superadmin/dashboard` (superadmin.overview do original): `mrrSeries` com doze meses, o MRR de cada mês vindo
 * do último snapshot do mês. Os valores do banco de testes são compartilhados: o teste confere a diferença que as
 * assinaturas dele produzem e um mês passado com snapshots próprios, devolvidos ao estado de antes no fim.
 */
class SuperadminDashboardTest extends TestCase
{
    use PlanosFixtures;

    /** @var array<string, array<string, mixed>|null> */
    private array $savedSnapshots = [];

    protected function tearDown(): void
    {
        foreach ($this->savedSnapshots as $date => $row) {
            PlatformMetricSnapshot::admin()->where('date', $date)->delete();
            if ($row !== null) {
                PlatformMetricSnapshot::admin()->insert($row);
            }
        }
        Redis::connection()->del('sa:dashboard');
        app(MetricsService::class)->snapshot();
        parent::tearDown();
    }

    /** @param array<string, mixed> $values */
    private function subscription(array $values): void
    {
        $t = $this->escritorio('PROFISSIONAL');
        Tenant::admin()->where('id', $t['tenant']->id)->update(['status' => $values['tenantStatus'] ?? 'ACTIVE']);
        unset($values['tenantStatus']);
        Subscription::admin()->where('tenantId', $t['tenant']->id)->update($values + ['isComplimentary' => false, 'contractedPrice' => null]);
    }

    /** Snapshot próprio num dia passado; o que havia no dia volta no tearDown. */
    private function snapshot(string $date, string $mrr): void
    {
        $existing = PlatformMetricSnapshot::admin()->where('date', $date)->first();
        $this->savedSnapshots[$date] ??= $existing ? array_map(static fn ($v) => is_array($v) ? json_encode($v) : $v, $existing->getAttributes()) : null;
        PlatformMetricSnapshot::admin()->where('date', $date)->delete();
        PlatformMetricSnapshot::admin()->create(['date' => BillingUtil::dateOf($date), 'mrr' => $mrr, 'payingTenants' => 1, 'trialTenants' => 0, 'pastDueTenants' => 0, 'suspendedTenants' => 0, 'canceledInDay' => 0, 'newTenants' => 0, 'newMrr' => '0', 'expansionMrr' => '0', 'contractionMrr' => '0', 'churnedMrr' => '0', 'receivedValue' => '0', 'overdueValue' => '0', 'byPlan' => new \stdClass]);
    }

    public function test_serie_de_mrr_com_assinaturas_de_valores_conhecidos(): void
    {
        $metrics = app(MetricsService::class);
        $before = (float) $metrics->snapshot()->mrr;

        $this->subscription(['status' => 'ACTIVE', 'cycle' => 'MONTHLY', 'customPrice' => '123.45']);
        $this->subscription(['status' => 'ACTIVE', 'cycle' => 'YEARLY', 'customPrice' => '1234.80']); // 102,90 por mês
        $this->subscription(['status' => 'PAST_DUE', 'cycle' => 'MONTHLY', 'customPrice' => '50.00', 'tenantStatus' => 'PAST_DUE']);
        // Fora do MRR: cortesia, cancelada e escritório excluído.
        $this->subscription(['status' => 'ACTIVE', 'cycle' => 'MONTHLY', 'customPrice' => '999.00', 'isComplimentary' => true]);
        $this->subscription(['status' => 'CANCELED', 'cycle' => 'MONTHLY', 'customPrice' => '888.00', 'tenantStatus' => 'CANCELED']);
        $deleted = $this->escritorio('PROFISSIONAL');
        Subscription::admin()->where('tenantId', $deleted['tenant']->id)->update(['status' => 'ACTIVE', 'cycle' => 'MONTHLY', 'customPrice' => '777.00', 'isComplimentary' => false]);
        Tenant::admin()->where('id', $deleted['tenant']->id)->update(['deletedAt' => Carbon::now()]);

        $expected = round($before + 123.45 + 102.90 + 50.00, 2);
        $this->assertEqualsWithDelta($expected, (float) $metrics->snapshot()->mrr, 0.001);

        // Mês passado com dois snapshots: vale o último do mês.
        $ym = substr(BillingUtil::todaySP(), 0, 7);
        $past = Carbon::parse("$ym-15T12:00:00Z")->subMonthsNoOverflow(2);
        $pastYm = $past->format('Y-m');
        $this->snapshot("$pastYm-05", '111.11');
        $this->snapshot("$pastYm-20", '222.22');

        $sa = $this->createSuperAdmin();
        Redis::connection()->del('sa:dashboard');
        $dashboard = $sa['client']->get('/superadmin/dashboard');
        $dashboard->assertOk();
        $series = $dashboard->json('mrrSeries');
        $this->assertCount(12, $series);
        $months = array_column($series, 'month');
        $this->assertSame($ym, end($months));
        $expectedMonths = [];
        for ($i = 11; $i >= 0; $i--) {
            $expectedMonths[] = Carbon::parse("$ym-15T12:00:00Z")->subMonthsNoOverflow($i)->format('Y-m');
        }
        $this->assertSame($expectedMonths, $months);
        $this->assertSame(['month', 'mrr'], array_keys($series[0]));
        $byMonth = array_column($series, 'mrr', 'month');
        $this->assertEqualsWithDelta($expected, (float) $byMonth[$ym], 0.001);
        $this->assertEqualsWithDelta(222.22, (float) $byMonth[$pastYm], 0.001);
        // Os demais meses seguem o último snapshot gravado no mês, ou zero sem snapshot.
        foreach ($byMonth as $month => $mrr) {
            if ($month === $ym || $month === $pastYm) {
                continue;
            }
            $last = PlatformMetricSnapshot::admin()->where('date', '>=', "$month-01")->where('date', '<', Carbon::parse("$month-01")->addMonthNoOverflow()->format('Y-m-d'))->orderByDesc('date')->first();
            $this->assertEqualsWithDelta($last ? (float) $last->mrr : 0.0, (float) $mrr, 0.001, $month);
        }
        $this->assertEqualsWithDelta($expected, (float) $dashboard->json('kpis.mrr'), 0.001);

        // Resposta em cache por 30 s: um snapshot novo só aparece depois de expirar.
        $this->subscription(['status' => 'ACTIVE', 'cycle' => 'MONTHLY', 'customPrice' => '10.00']);
        $metrics->snapshot();
        $this->assertEqualsWithDelta($expected, (float) array_column($sa['client']->get('/superadmin/dashboard')->json('mrrSeries'), 'mrr', 'month')[$ym], 0.001);
        Redis::connection()->del('sa:dashboard');
        $this->assertEqualsWithDelta($expected + 10.00, (float) array_column($sa['client']->get('/superadmin/dashboard')->json('mrrSeries'), 'mrr', 'month')[$ym], 0.001);
    }

    /** Painel do Orvya (BoardService): os indicadores e as pendências são só os das áreas de quem vê, no formato do ODSign. */
    public function test_indicadores_e_pendencias_sao_os_das_areas_de_quem_ve(): void
    {
        $trial = $this->escritorio('PROFISSIONAL');
        Tenant::admin()->where('id', $trial['tenant']->id)->update(['status' => 'TRIAL', 'trialEndsAt' => Carbon::now()->addDays(3)]);
        $event = WebhookEvent::admin()->create(['provider' => 'ASAAS', 'externalId' => 'evt_'.self::uid(8), 'eventType' => 'TESTE', 'payload' => [], 'status' => 'FAILED', 'receivedAt' => Carbon::now()]);
        $cards = ['CLIENTS' => ['active', 'trials', 'signups'], 'BILLING' => ['mrr'], 'PLATFORM' => [], 'OPERATIONS' => []];
        $own = ['CLIENTS' => 'ending', 'BILLING' => 'webhooks'];
        try {
            foreach ($cards as $area => $keys) {
                $board = $this->createSuperAdmin('SUPER_ADMIN', [$area])['client']->get('/superadmin/dashboard')->assertOk();
                $this->assertSame($keys, array_column($board->json('cards'), 'key'), $area);
                $pending = array_column($board->json('pending'), null, 'kind');
                foreach ($own as $owner => $kind) {
                    $this->assertSame($owner === $area, isset($pending[$kind]), "$area $kind");
                }
                foreach ($pending as $item) {
                    $this->assertGreaterThan(0, $item['count'], $item['kind']);
                    $this->assertContains($item['tone'], ['danger', 'warning', 'info'], $item['kind']);
                    $this->assertStringStartsWith('/superadmin/', $item['link']);
                }
            }
            Redis::connection()->del('sa:dashboard');
            $all = $this->createSuperAdmin()['client']->get('/superadmin/dashboard')->assertOk();
            $this->assertSame(['mrr', 'active', 'trials', 'signups'], array_column($all->json('cards'), 'key'));
            $this->assertSame([], array_diff(array_values($own), array_column($all->json('pending'), 'kind')));
        } finally {
            $event->delete();
        }
    }

    /** Com a manutenção ligada, o aplicativo não aparece como se estivesse tudo bem. */
    public function test_a_manutencao_aparece_na_saude_do_aplicativo(): void
    {
        $settings = app(SettingsService::class);
        $before = $settings->get('maintenance');
        $operations = $this->createSuperAdmin('SUPER_ADMIN', ['OPERATIONS'])['client'];
        $app = static fn () => collect($operations->get('/superadmin/dashboard')->json('services'))->firstWhere('key', 'api');
        try {
            $settings->set('maintenance', ['enabled' => false]);
            $this->assertSame('ok', $app()['status']);
            $settings->set('maintenance', ['enabled' => true, 'message' => 'Teste']);
            $this->assertSame(['warning', 'Em manutenção'], [$app()['status'], $app()['detail']]);
        } finally {
            $before === null ? $settings->remove('maintenance') : $settings->set('maintenance', $before);
        }
    }
}
