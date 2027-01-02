<?php

namespace Tests\Feature;

use App\Core\Services\SettingsService;
use App\Core\Shared\Permissions;
use App\Models\AuditLog;
use App\Modules\OdsignConsole\OdsignConsole;
use App\Modules\OdsignConsole\OdsignConsoleController;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Factory;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\ApiClient;
use Tests\TestCase;

/** Console único (docs/modulos/console-odsign.md): a ligação, a entrada de cada pessoa, as áreas e a assinatura. O ODSign é falso. */
class OdsignConsoleTest extends TestCase
{
    private const SECRET = 'segredo-do-console-de-teste-0123456789';

    private const KEY = ['keyId' => 'con_teste123', 'secret' => self::SECRET];

    /** @var list<Request> */
    private array $sent = [];

    /** @var array<string, array{int, mixed, 2?: array<string, string>}> resposta por "MÉTODO caminho" */
    private array $answers = [];

    protected function setUp(): void
    {
        parent::setUp();
        config(['orvya.odsign.app_url' => 'https://odsign.teste']);
        Http::preventStrayRequests();
        Http::fake(function (Request $r) {
            $this->sent[] = $r;
            $path = substr((string) parse_url($r->url(), PHP_URL_PATH), strlen(OdsignConsole::PREFIX));
            if (! $this->signed($r)) {
                return Http::response(['message' => 'Chamada não reconhecida.', 'code' => 'signature'], 401);
            }
            if ($r->header('X-Console-Pessoa')[0] === '') {
                return Http::response(['message' => 'Não é da equipe.', 'code' => 'not_staff'], 403);
            }
            [$status, $body, $headers] = ($this->answers[$r->method().' '.$path] ?? match ($path) {
                '/entrar' => $r['password'] === 'certa' ? [200, ['linked_at' => time(), 'name' => 'Ana', 'email' => 'ana@odsign.teste']] : [422, ['message' => 'Senha incorreta.', 'errors' => ['current_password' => ['Senha incorreta.']]]],
                '/eu' => [200, ['person' => ['id' => 1, 'name' => 'Ana', 'email' => 'ana@odsign.teste'], 'modules' => ['accounts', 'users'], 'version' => '2.0.1']],
                default => [200, ['component' => 'X', 'props' => ['path' => $path]]],
            }) + [2 => []];

            return Http::response($body, $status, $headers);
        });
    }

    protected function tearDown(): void
    {
        app(SettingsService::class)->remove(OdsignConsole::SETTING_KEY);
        app(SettingsService::class)->remove(OdsignConsole::PEOPLE_KEY);
        parent::tearDown();
    }

    /** A conta do ODSign, com o texto na ordem de `Console::signature` de lá. */
    private function signed(Request $r): bool
    {
        $h = fn (string $name) => $r->header('X-Console-'.$name)[0] ?? '';
        $url = parse_url($r->url());
        $target = $url['path'].(isset($url['query']) ? '?'.$url['query'] : '');
        $text = implode("\n", [$h('Instante'), $r->method(), $target, $h('Pessoa'), $h('Sessao'), $h('Ip'), $h('Vinculo'), $h('Pedido'), hash('sha256', $r->body())]);

        return $h('Chave') === self::KEY['keyId'] && hash_equals(rtrim(strtr(base64_encode(hash_hmac('sha256', $text, self::SECRET, true)), '+/', '-_'), '='), $h('Assinatura'));
    }

    /** @param  list<string>|null  $areas */
    private function connected(?array $areas = null, string $role = 'SUPER_ADMIN'): ApiClient
    {
        $this->createSuperAdmin()['client']->put('/superadmin/odsign/key', self::KEY)->assertOk();
        $client = $this->createSuperAdmin($role, $areas)['client'];
        $client->post('/superadmin/odsign/sign-in', ['email' => 'Ana@odsign.teste', 'password' => 'certa'])->assertOk()->assertJsonPath('state', 'on');
        $this->sent = [];

        return $client;
    }

    public function test_starts_off_and_keeps_only_a_key_that_odsign_recognizes(): void
    {
        $admin = $this->createSuperAdmin()['client'];
        $admin->get('/superadmin/odsign')->assertOk()->assertJsonPath('state', 'off');
        $admin->get('/superadmin/odsign/data/contas')->assertStatus(409)->assertJsonPath('error.code', 'ODSIGN_OFF');
        $admin->put('/superadmin/odsign/key', ['secret' => str_repeat('x', 40)] + self::KEY)->assertStatus(422);
        $this->assertNull(app(SettingsService::class)->get(OdsignConsole::SETTING_KEY));

        $saved = $admin->put('/superadmin/odsign/key', self::KEY)->assertOk()->assertJsonPath('state', 'sign-in');
        $this->assertStringNotContainsString(self::SECRET, (string) $saved->getContent());
        $this->assertStringNotContainsString(self::SECRET, (string) json_encode(app(SettingsService::class)->get(OdsignConsole::SETTING_KEY)));
        $this->assertStringNotContainsString(self::SECRET, (string) AuditLog::admin()->where('entityId', OdsignConsole::SETTING_KEY)->get()->toJson());
        $admin->del('/superadmin/odsign/key')->assertOk()->assertJsonPath('state', 'off');
    }

    public function test_each_person_enters_with_their_own_odsign_account(): void
    {
        $this->createSuperAdmin()['client']->put('/superadmin/odsign/key', self::KEY)->assertOk();
        $ana = $this->createSuperAdmin()['client'];
        $ana->get('/superadmin/odsign/data/contas')->assertStatus(409)->assertJsonPath('error.code', 'ODSIGN_SIGN_IN');
        $ana->post('/superadmin/odsign/sign-in', ['email' => 'ana@odsign.teste', 'password' => 'errada'])->assertStatus(422);
        $ana->get('/superadmin/odsign')->assertJsonPath('state', 'sign-in');
        $ana->post('/superadmin/odsign/sign-in', ['email' => 'ana@odsign.teste', 'password' => 'certa'])->assertOk()->assertJsonPath('modules', ['accounts', 'users'])->assertJsonPath('version', '2.0.1');
        $ana->get('/superadmin/odsign/data/contas')->assertOk();
        $this->assertSame('ana@odsign.teste', end($this->sent)->header('X-Console-Pessoa')[0]);

        // Outra pessoa do painel não herda a entrada de Ana.
        $this->createSuperAdmin()['client']->get('/superadmin/odsign/data/contas')->assertStatus(409);
        $ana->del('/superadmin/odsign/sign-in')->assertOk()->assertJsonPath('state', 'sign-in');
        $ana->get('/superadmin/odsign/data/contas')->assertStatus(409);
    }

    public function test_reads_and_changes_go_signed_with_the_same_path_filters_and_types(): void
    {
        $client = $this->connected();
        $client->get('/superadmin/odsign/data/contas?view=trial&q=jo%C3%A3o')->assertOk()->assertJsonPath('props.path', '/superadmin/contas');
        $this->assertStringEndsWith('/superadmin/contas?view=trial&q=jo%C3%A3o', end($this->sent)->url());
        $client->put('/superadmin/odsign/data/contas/7', ['features' => ['x' => null, 'y' => true], 'days' => 3, 'nome' => 'José'])->assertOk();
        $sent = end($this->sent);
        $this->assertSame('PUT', $sent->method());
        $this->assertSame(['features' => ['x' => null, 'y' => true], 'days' => 3, 'nome' => 'José'], json_decode($sent->body(), true));
        $log = AuditLog::admin()->where('action', 'odsignConsole.change')->where('entityId', 'contas/7')->latest('createdAt')->first();
        $this->assertNotNull($log);
        $this->assertStringNotContainsString('José', (string) $log->toJson(JSON_UNESCAPED_UNICODE));
    }

    public function test_a_file_goes_inside_the_signed_body(): void
    {
        $this->connected()->upload('/superadmin/odsign/data/configuracoes/marca', 'logo', 'conteudo-do-logo', 'logo.png', ['name' => 'ODSign'])->assertOk();
        $body = json_decode(end($this->sent)->body(), true);
        $this->assertSame(['name' => 'logo.png', 'data' => base64_encode('conteudo-do-logo')], $body['_files']['logo']);
        $this->assertSame('ODSign', $body['name']);
    }

    public function test_the_refusals_of_odsign_arrive_in_the_format_of_the_panel(): void
    {
        $client = $this->connected();
        $this->answers['POST /superadmin/contas'] = [422, ['message' => 'Digite o nome.', 'errors' => ['name' => ['Digite o nome.'], 'current_password' => ['Senha incorreta.']], 'flash' => ['relatorio' => [1]]]];
        $client->post('/superadmin/odsign/data/contas', ['name' => ''])->assertStatus(422)->assertJsonPath('error.details.flash.relatorio', [1])->assertJsonPath('error.details.fieldErrors', [['path' => 'name', 'message' => 'Digite o nome.'], ['path' => 'password', 'message' => 'Senha incorreta.']]);
        $this->answers['POST /superadmin/contas'] = [423, ['message' => 'Confirme.', 'confirm' => ['method' => 'password', 'email' => 'a***@odsign.teste', 'phone' => null]]];
        $client->post('/superadmin/odsign/data/contas', ['name' => 'A'])->assertStatus(423)->assertJsonPath('error.code', 'ODSIGN_CONFIRM')->assertJsonPath('error.details.confirm.method', 'password');
        foreach ([[403, ['message' => 'Sem acesso.'], 403], [403, ['code' => 'link', 'message' => 'Entre.'], 409], [401, ['code' => 'signature'], 409], [404, [], 404], [405, [], 404], [409, ['message' => 'Repetido.'], 409], [500, ['message' => 'detalhe interno'], 502]] as [$status, $body, $expected]) {
            $this->answers['GET /superadmin/contas'] = [$status, $body];
            $r = $client->get('/superadmin/odsign/data/contas')->assertStatus($expected);
            $this->assertStringNotContainsString('detalhe interno', (string) $r->getContent());
        }
    }

    public function test_without_answer_the_panel_says_so_and_keeps_working(): void
    {
        $client = $this->connected();
        Http::swap(new Factory);
        Http::fake(fn () => throw new ConnectionException('fora do ar'));
        $client->get('/superadmin/odsign')->assertOk()->assertJsonPath('state', 'error');
        $client->get('/superadmin/odsign/data/contas')->assertStatus(502);
    }

    public function test_a_change_without_confirmation_says_to_check_before_repeating(): void
    {
        $check = 'pode ter sido atendido. Confira a situação antes de repetir.';
        $client = $this->connected();
        $this->answers['POST /superadmin/cobrancas/avulsa'] = [500, ['message' => 'detalhe interno']];
        $failed = $client->post('/superadmin/odsign/data/cobrancas/avulsa', ['value' => '10.00'])->assertStatus(502);
        $this->assertStringContainsString($check, (string) $failed->json('error.message'));
        Http::swap(new Factory);
        Http::fake(fn () => throw new ConnectionException('tempo esgotado'));
        $silent = $client->put('/superadmin/odsign/data/contas/7', ['name' => 'A'])->assertStatus(502);
        $this->assertStringContainsString($check, (string) $silent->json('error.message'));
        // Ler de novo não muda nada.
        $read = $client->get('/superadmin/odsign/data/contas')->assertStatus(502);
        $this->assertStringContainsString('Tente de novo em instantes', (string) $read->json('error.message'));
    }

    public function test_a_card_charge_goes_again_only_when_the_previous_one_is_known(): void
    {
        $client = $this->connected();
        $invoice = '/superadmin/odsign/data/cobrancas/uso/5/cobrar';
        // Cartão recusado é resposta: dá para cobrar de novo.
        $this->answers['POST /superadmin/cobrancas/uso/5/cobrar'] = [422, ['message' => 'Cartão recusado.']];
        $client->post($invoice)->assertStatus(422);
        $client->post($invoice)->assertStatus(422);

        $this->answers['POST /superadmin/cobrancas/uso/5/cobrar'] = [504, []];
        $client->post($invoice)->assertStatus(502);
        $this->answers = [];
        // Nem por outra pessoa do painel nem pela página da conta.
        $other = $this->connected();
        $other->post($invoice)->assertStatus(409)->assertJsonPath('error.code', 'ODSIGN_CHARGE_IN_PROGRESS');
        $client->post('/superadmin/odsign/data/cobrancas/uso/conta/7/cobrar')->assertStatus(409);
        $this->assertSame([], $this->sent);
        $client->post('/superadmin/odsign/data/cobrancas/9/reenviar')->assertOk();

        $this->travel(6)->minutes();
        $client->post($invoice)->assertOk();
        $client->post('/superadmin/odsign/data/cobrancas/uso/conta/7/cobrar')->assertOk();
    }

    public function test_the_areas_of_the_panel_limit_what_each_person_opens(): void
    {
        $client = $this->connected(['CLIENTS']);
        $client->get('/superadmin/odsign/data/contas')->assertOk();
        $client->get('/superadmin/odsign/data/usuarios/3')->assertOk();
        $before = count($this->sent);
        foreach (['', '/cobrancas', '/planos/cupons', '/integracoes', '/sistema', '/configuracoes/gerais'] as $path) {
            $client->get('/superadmin/odsign/data'.$path)->assertForbidden();
        }
        foreach (['/cli', '/rota-nova', '/Contas', '/..%2Fcli'] as $path) {
            $client->get('/superadmin/odsign/data'.$path)->assertNotFound();
        }
        $client->put('/superadmin/odsign/key', self::KEY)->assertForbidden();
        $this->assertCount($before, $this->sent);

        $billing = $this->connected(['BILLING']);
        $billing->get('/superadmin/odsign/data/buscar?q=acme')->assertOk();
        $billing->get('/superadmin/odsign/data/contas')->assertForbidden();
        $operations = $this->connected(['OPERATIONS']);
        $operations->get('/superadmin/odsign/data/buscar?q=acme')->assertForbidden();
        foreach (['dashboard', 'sistema/git'] as $path) {
            $operations->get("/superadmin/odsign/data/$path")->assertOk();
        }
    }

    public function test_the_settings_of_the_app_are_of_the_platform_and_the_actions_of_the_system_are_not(): void
    {
        $platform = $this->connected(['PLATFORM']);
        $platform->get('/superadmin/odsign/data')->assertOk();
        $platform->post('/superadmin/odsign/data/sistema/configuracoes', ['app_name' => 'ODSign'])->assertOk();
        $before = count($this->sent);
        $platform->get('/superadmin/odsign/data/dashboard')->assertForbidden();
        $platform->post('/superadmin/odsign/data/sistema/acao/clear-cache')->assertForbidden();
        // O caminho não sobe de pasta para trocar de área.
        $platform->post('/superadmin/odsign/data/sistema/configuracoes/../acao/clear-cache')->assertNotFound();
        // Nem um caminho que o outro lado leria de outro jeito.
        foreach (['sistema/%2563onfiguracoes', 'sistema/configuracoes%2523', 'sistema/configuracoes%23', 'sistema/configuracoes%3Fx', 'contas/100%25'] as $path) {
            $platform->get("/superadmin/odsign/data/$path")->assertNotFound();
        }
        $this->assertCount($before, $this->sent);

        $billing = $this->connected(['BILLING']);
        $billing->get('/superadmin/odsign/data/funcionalidades')->assertOk();
        $billing->post('/superadmin/odsign/data/sistema/configuracoes', ['app_name' => 'ODSign'])->assertForbidden();
    }

    public function test_everyone_reads_their_own_notices_and_it_is_not_an_activity(): void
    {
        $support = $this->connected(['CLIENTS'], 'SUPPORT');
        $support->get('/superadmin/odsign/data/avisos?cursor=20')->assertOk();
        $support->post('/superadmin/odsign/notices/read', ['ids' => [3, 4]])->assertOk();
        $sent = end($this->sent);
        $this->assertSame(['POST', ['ids' => [3, 4]]], [$sent->method(), json_decode($sent->body(), true)]);
        $this->assertStringEndsWith('/superadmin/avisos/lidos', $sent->url());
        $support->post('/superadmin/odsign/notices/read')->assertOk();
        $this->assertSame([], json_decode(end($this->sent)->body(), true));
        $support->post('/superadmin/odsign/notices/read', ['ids' => ['todos']])->assertStatus(422);
        $this->assertFalse(AuditLog::admin()->where('actorId', $support->userId)->where('action', 'odsignConsole.change')->exists());
    }

    public function test_support_only_reads_and_customers_do_not_get_in(): void
    {
        $support = $this->connected(['CLIENTS'], 'SUPPORT');
        $support->get('/superadmin/odsign/data/contas')->assertOk();
        $support->post('/superadmin/odsign/data/contas/7/status', ['status' => 'suspended'])->assertForbidden();
        $customer = $this->createTenantWithOwner()['client'];
        // Para o cliente, o painel nem existe.
        $customer->get('/superadmin/odsign')->assertNotFound();
        $customer->get('/superadmin/odsign/data/contas')->assertNotFound();
    }

    public function test_files_are_downloaded_and_never_open_as_a_page_of_the_panel(): void
    {
        $client = $this->connected();
        $this->answers['GET /superadmin/origem/exportar'] = [200, 'a;b', ['Content-Type' => 'text/csv; charset=UTF-8', 'Content-Disposition' => 'attachment; filename=origem.csv']];
        $this->assertStringContainsString('origem.csv', (string) $client->get('/superadmin/odsign/data/origem/exportar')->assertOk()->headers->get('Content-Disposition'));
        $this->answers['GET /superadmin/origem/exportar'] = [200, '<script>1</script>', ['Content-Type' => 'text/html', 'Content-Disposition' => 'inline']];
        $r = $client->get('/superadmin/odsign/data/origem/exportar')->assertOk();
        $this->assertSame('attachment', $r->headers->get('Content-Disposition'));
        $this->assertSame('nosniff', $r->headers->get('X-Content-Type-Options'));
    }

    public function test_impersonating_returns_the_address_and_is_registered(): void
    {
        $client = $this->connected();
        $this->answers['POST /acessar-como/9'] = [200, ['url' => 'https://odsign.teste/console/acessar-como/abc']];
        $client->post('/superadmin/odsign/impersonate/9', ['reason' => 'chamado'])->assertOk()->assertJsonPath('url', 'https://odsign.teste/console/acessar-como/abc');
        $this->assertTrue(AuditLog::admin()->where('action', 'odsignConsole.change')->where('entityId', '9')->exists());
        $client->post('/superadmin/odsign/impersonate/abc')->assertNotFound();
    }

    public function test_every_area_named_here_exists_in_the_panel(): void
    {
        // `null`: os avisos da própria pessoa, de qualquer área.
        $this->assertSame(['avisos'], array_keys(OdsignConsoleController::AREAS, null, true));
        $this->assertSame([], array_diff(array_unique(array_filter(OdsignConsoleController::AREAS)), Permissions::PLATFORM_AREAS));
    }
}
