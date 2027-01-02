<?php

namespace Tests\Feature;

use App\Core\Services\MicrosoftOidcService;
use App\Core\Services\SettingsService;
use App\Models\GlobalSetting;
use App\Models\Membership;
use App\Models\Session;
use App\Models\TenantAttribution;
use App\Models\User;
use App\Modules\Auth\MicrosoftAuthService;
use App\Modules\Drive\OneDrivePlatform;
use Illuminate\Http\Client\Request as ClientRequest;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** Entrar, cadastrar, aceitar convite e ligar a conta com a Microsoft, com o endereço de tokens dela simulado. */
class MicrosoftAuthTest extends TestCase
{
    use AcessoFixtures;

    private const CLIENT_ID = '11111111-2222-4333-8444-555555555555';

    private const APP = 'http://localhost:5173';

    /** @var array<string, mixed> declarações do próximo ID token, sobre as de uma conta pessoal válida */
    private array $claims = [];

    /** @var array{0: array<string, mixed>, 1: int}|null resposta de erro do endereço de tokens */
    private ?array $failure = null;

    /** @var list<array<string, string>> */
    private array $calls = [];

    private string $nonce = '';

    protected function setUp(): void
    {
        parent::setUp();
        config(['orvya.microsoft' => ['client_id' => self::CLIENT_ID, 'client_secret' => 'segredo-teste']]);
        Http::preventStrayRequests();
        Http::fake([MicrosoftOidcService::TOKEN_URL => function (ClientRequest $request) {
            $this->calls[] = $request->data();
            if ($this->failure) {
                return Http::response(...$this->failure);
            }
            $tid = $this->claims['tid'] ?? MicrosoftOidcService::PERSONAL_TENANT;
            $claims = $this->claims + ['iss' => "https://login.microsoftonline.com/$tid/v2.0", 'aud' => self::CLIENT_ID, 'tid' => $tid, 'name' => 'Pessoa Microsoft', 'nonce' => $this->nonce, 'nbf' => time(), 'exp' => time() + 3600];

            return Http::response(['id_token' => 'e30.'.rtrim(strtr(base64_encode((string) json_encode($claims)), '+/', '-_'), '=').'.x']);
        }]);
    }

    /** @return array{0: string, 1: string} oid e e-mail da conta Microsoft que responde a seguir */
    private function conta(array $claims = [], ?string $email = null): array
    {
        $oid = (string) Str::uuid();
        $email ??= 'ms-'.self::uid().'@outlook.com';
        $this->claims = $claims + ['oid' => $oid, 'email' => $email];

        return [$this->claims['oid'], $email];
    }

    /** Conta de uma empresa: cada uma tem o próprio diretório. */
    private static function empresa(array $claims = []): array
    {
        return $claims + ['tid' => (string) Str::uuid()];
    }

    /** Volta da Microsoft para um endereço de autorização: o destino, sem o domínio do app. */
    private function voltar(AcessoAgent $agent, string $url): string
    {
        parse_str((string) parse_url($url, PHP_URL_QUERY), $q);
        $this->nonce = $q['nonce'];
        $location = (string) $agent->get('/auth/microsoft/callback?code=codigo&state='.$q['state'])->assertStatus(302)->headers->get('Location');

        return Str::after($location, self::APP);
    }

    private function iniciar(AcessoAgent $agent, string $query = 'purpose=LOGIN'): string
    {
        return (string) $agent->get("/auth/microsoft/start?$query")->assertStatus(302)->headers->get('Location');
    }

    private function entrar(AcessoAgent $agent, string $query = 'purpose=LOGIN'): string
    {
        return $this->voltar($agent, $this->iniciar($agent, $query));
    }

    private function ligar(User $user, string $oid, ?string $tid = null): string
    {
        $sub = ($tid ?? MicrosoftOidcService::PERSONAL_TENANT).'.'.$oid;
        User::admin()->where('id', $user->id)->update(['microsoftSub' => $sub, 'microsoftLinkedAt' => Carbon::now()]);

        return $sub;
    }

    public function test_inicio_leva_a_microsoft_com_pkce_e_so_os_escopos_de_identificacao(): void
    {
        $url = $this->iniciar(AcessoAgent::guest($this));
        $this->assertSame(MicrosoftOidcService::AUTH_URL, strtok($url, '?'));
        parse_str((string) parse_url($url, PHP_URL_QUERY), $q);
        $this->assertSame([self::CLIENT_ID, 'code', 'openid email profile', 'S256', MicrosoftOidcService::redirectUri()], [$q['client_id'], $q['response_type'], $q['scope'], $q['code_challenge_method'], $q['redirect_uri']]);
        $this->assertStringEndsWith('/api/v1/auth/microsoft/callback', $q['redirect_uri']);
        $this->getJson('/api/v1/public/settings')->assertOk()->assertJsonPath('microsoftLoginEnabled', true);
    }

    public function test_sem_aplicativo_o_botao_some_e_o_inicio_volta_com_aviso(): void
    {
        config(['orvya.microsoft' => ['client_id' => null, 'client_secret' => null]]);
        $this->getJson('/api/v1/public/settings')->assertOk()->assertJsonPath('microsoftLoginEnabled', false);
        $this->assertSame(self::APP.'/login?erroMicrosoft=indisponivel', $this->iniciar(AcessoAgent::guest($this)));
    }

    public function test_cadastro_com_conta_pessoal_e_novo_acesso(): void
    {
        [, $email] = $this->conta();
        $agent = AcessoAgent::guest($this);
        $this->assertSame('/signup?microsoft=1&aviso=sem-conta', $this->entrar($agent, 'purpose=LOGIN&utm_source=google&gclid=TESTE'));
        $this->assertSame(['authorization_code', 'codigo'], [$this->calls[0]['grant_type'], $this->calls[0]['code']]);
        $agent->get('/auth/microsoft/signup')->assertOk()->assertExactJson(['email' => $email, 'name' => 'Pessoa Microsoft']);
        $agent->post('/auth/microsoft/signup', ['officeName' => 'Escritório '.self::uid(), 'name' => 'Pessoa Microsoft'])->assertStatus(201)->assertJsonPath('redirectTo', '/app/workspace');
        $agent->get('/auth/me')->assertOk()->assertJsonPath('user.microsoft.email', $email)->assertJsonPath('user.hasPassword', false);
        $origin = TenantAttribution::admin()->where('tenantId', User::admin()->where('email', $email)->value('lastTenantId'))->firstOrFail();
        $this->assertSame(['MICROSOFT', 'google', 'TESTE'], [$origin->channel, $origin->utmSource, $origin->gclid]);
        // A identidade pendente é de uso único, e a senha aleatória não abre a conta.
        $agent->post('/auth/microsoft/signup', ['name' => 'Pessoa'])->assertStatus(422)->assertJsonPath('error.code', 'MICROSOFT_SIGNUP_EXPIRED');
        AcessoAgent::guest($this)->login($email, 'qualquer-senha-123')->assertStatus(401);

        $again = AcessoAgent::guest($this);
        $this->assertSame('/app/matters', $this->entrar($again, 'purpose=LOGIN&next=/app/matters'));
        $again->get('/auth/me')->assertOk()->assertJsonPath('user.email', $email);
    }

    /** O e-mail de uma conta de empresa é o que o administrador dela escreveu: sozinho, não prova nada. */
    public function test_email_de_empresa_so_vale_com_o_dominio_confirmado(): void
    {
        $owner = $this->escritorio();
        $this->conta(self::empresa(), $owner['email']);
        $agent = AcessoAgent::guest($this);
        $this->assertSame('/login?erroMicrosoft=email-nao-verificado', $this->entrar($agent));
        $this->conta(self::empresa(['xms_edov' => false]));
        $this->assertSame('/signup?erroMicrosoft=email-nao-verificado', $this->entrar($agent, 'purpose=SIGNUP'));
        foreach ([true, 1, '1', 'true'] as $confirmed) {
            $this->conta(self::empresa(['xms_edov' => $confirmed]));
            $this->assertSame('/signup?microsoft=1', $this->entrar($agent, 'purpose=SIGNUP'));
        }
        $agent->get('/auth/me')->assertStatus(401);
    }

    public function test_email_ja_cadastrado_nunca_e_ligado_sozinho(): void
    {
        $owner = $this->escritorio();
        $this->conta([], $owner['email']);
        $agent = AcessoAgent::guest($this);
        $this->assertSame('/login?erroMicrosoft=vinculo-necessario', $this->entrar($agent));
        $agent->get('/auth/me')->assertStatus(401);
        $this->assertNull(User::admin()->find($owner['user']->id)->microsoftSub);
    }

    /** Conta já ligada entra mesmo sem e-mail confirmado; o mesmo `oid` em outro diretório é outra pessoa. */
    public function test_a_conta_e_o_diretorio_com_o_identificador(): void
    {
        $owner = $this->escritorio();
        $company = self::empresa();
        [$oid] = $this->conta($company);
        $this->ligar($owner['user'], $oid, $company['tid']);
        $this->assertSame('/app/workspace', $this->entrar(AcessoAgent::guest($this)));
        $this->conta(self::empresa(['oid' => $oid]));
        $this->assertSame('/login?erroMicrosoft=email-nao-verificado', $this->entrar(AcessoAgent::guest($this)));
    }

    public static function tokensRecusados(): array
    {
        return [
            'outro aplicativo' => [['aud' => '99999999-2222-4333-8444-555555555555']],
            'emissor de outro diretório' => [['iss' => 'https://login.microsoftonline.com/00000000-0000-4000-8000-000000000000/v2.0']],
            'diretório fora do formato' => [['tid' => 'common', 'iss' => 'https://login.microsoftonline.com/common/v2.0']],
            'sem identificador' => [['oid' => '']],
            'vencido' => [['exp' => 1]],
            'nonce de outro acesso' => [['nonce' => 'outro']],
        ];
    }

    #[DataProvider('tokensRecusados')]
    public function test_id_token_que_nao_confere_e_recusado(array $claims): void
    {
        $owner = $this->escritorio();
        [$oid] = $this->conta();
        $this->ligar($owner['user'], $oid);
        $this->claims = $claims + $this->claims;
        $agent = AcessoAgent::guest($this);
        $this->assertSame('/login?erroMicrosoft=falhou', $this->entrar($agent));
        $agent->get('/auth/me')->assertStatus(401);
    }

    public function test_estado_trocado_cancelamento_e_recusa_da_microsoft_voltam_com_aviso(): void
    {
        $this->conta();
        $agent = AcessoAgent::guest($this);
        $back = static fn ($r) => Str::after((string) $r->headers->get('Location'), self::APP);
        $this->assertSame('/login?erroMicrosoft=sessao-expirada', $back($agent->get('/auth/microsoft/callback?code=x&state=y')));
        $this->iniciar($agent);
        $this->assertSame('/login?erroMicrosoft=falhou', $back($agent->get('/auth/microsoft/callback?code=x&state=y')));
        parse_str((string) parse_url($this->iniciar($agent), PHP_URL_QUERY), $q);
        $this->assertSame('/login?erroMicrosoft=cancelado', $back($agent->get("/auth/microsoft/callback?error=access_denied&state={$q['state']}")));
        $this->assertSame([], $this->calls);
        $this->failure = [['error' => 'invalid_grant', 'error_codes' => [70000]], 400];
        $this->assertSame('/login?erroMicrosoft=falhou', $this->entrar($agent));
    }

    public function test_meu_perfil_liga_e_desliga_a_conta_com_a_senha_atual(): void
    {
        $owner = $this->escritorio();
        $intruder = $this->escritorio();
        $owner['agent']->post('/auth/microsoft/link', ['password' => 'errada'])->assertStatus(422);
        [$oid] = $this->conta(self::empresa());
        $url = $owner['agent']->post('/auth/microsoft/link', ['password' => self::PASSWORD])->assertOk()->json('url');
        $this->assertStringContainsString('login_hint='.urlencode($owner['email']), $url);
        // O cookie do fluxo na sessão de outra pessoa não liga a conta.
        $intruder['agent']->cookies[MicrosoftAuthService::OAUTH_COOKIE] = $owner['agent']->cookies[MicrosoftAuthService::OAUTH_COOKIE];
        $this->assertSame('/app/profile/security?erroMicrosoft=sessao-expirada', $this->voltar($intruder['agent'], $url));

        $other = AcessoAgent::guest($this);
        $other->login($owner['email'])->assertOk();
        $url = $owner['agent']->post('/auth/microsoft/link', ['password' => self::PASSWORD])->json('url');
        $this->assertSame('/app/profile/security?microsoft=conectada', $this->voltar($owner['agent'], $url));
        $this->assertStringEndsWith(".$oid", User::admin()->find($owner['user']->id)->microsoftSub);
        $other->get('/auth/me')->assertStatus(401);

        $url = $intruder['agent']->post('/auth/microsoft/link', ['password' => self::PASSWORD])->json('url');
        $this->assertSame('/app/profile/security?erroMicrosoft=conta-ligada', $this->voltar($intruder['agent'], $url));

        $session = AcessoAgent::guest($this);
        $this->assertSame('/app/workspace', $this->entrar($session));
        $owner['agent']->del('/auth/microsoft/link', ['password' => 'errada'])->assertStatus(422);
        $owner['agent']->del('/auth/microsoft/link', ['password' => self::PASSWORD])->assertStatus(204);
        $session->get('/auth/me')->assertStatus(401);
        $this->assertNull(User::admin()->find($owner['user']->id)->microsoftSub);
        $this->assertSame(1, Session::admin()->where('userId', $owner['user']->id)->whereNull('revokedAt')->count());
    }

    public function test_convite_pede_o_mesmo_email_confirmado(): void
    {
        $owner = $this->escritorio();
        $email = 'convidado-'.self::uid().'@outlook.com';
        $invited = User::admin()->create(['email' => $email, 'name' => 'Convidado', 'passwordHash' => '!invite:'.self::uid()]);
        ['token' => $token, 'membership' => $membership] = $this->conviteDe($owner['tenant']->id, $invited->id);
        $start = "purpose=INVITE&invite=$token";
        $this->conta();
        $this->assertSame("/invite/$token?erroMicrosoft=convite-email", $this->entrar(AcessoAgent::guest($this), $start));
        $this->conta(self::empresa(), $email);
        $this->assertSame("/invite/$token?erroMicrosoft=email-nao-verificado", $this->entrar(AcessoAgent::guest($this), $start));
        $this->assertSame('INVITED', Membership::admin()->find($membership->id)->status);

        $this->conta([], $email);
        $agent = AcessoAgent::guest($this);
        $this->assertSame('/app/workspace', $this->entrar($agent, $start));
        $this->assertSame('ACTIVE', Membership::admin()->find($membership->id)->status);
        $agent->get('/auth/me')->assertJsonPath('tenant.id', $owner['tenant']->id)->assertJsonPath('user.microsoft.email', $email);
    }

    /** Quem só entra com a Microsoft não deixa outro escritório definir a senha da conta pelo convite. */
    public function test_convite_de_outro_escritorio_nao_define_a_senha_da_conta(): void
    {
        [, $email] = $this->conta();
        $agent = AcessoAgent::guest($this);
        $this->entrar($agent, 'purpose=SIGNUP');
        $agent->post('/auth/microsoft/signup', ['name' => 'Pessoa Microsoft'])->assertStatus(201);
        $user = User::admin()->where('email', $email)->firstOrFail();
        $other = $this->escritorio();
        ['token' => $token] = $this->conviteDe($other['tenant']->id, $user->id);
        $guest = AcessoAgent::guest($this);
        $guest->get("/auth/invite/$token")->assertOk()->assertJson(['requiresMicrosoft' => true, 'requiresGoogle' => false, 'hasPassword' => false]);
        $guest->post('/auth/accept-invite', ['token' => $token, 'name' => 'Intruso', 'password' => 'Outra-Senha-Segura-2026!'])->assertStatus(422)->assertJsonPath('error.code', 'MICROSOFT_SIGNIN_REQUIRED');
        $this->assertSame('/app/workspace', $this->entrar($agent, "purpose=INVITE&invite=$token"));
        $agent->get('/auth/me')->assertJsonPath('tenant.id', $other['tenant']->id);
    }

    public static function respostasDoTeste(): array
    {
        return [
            'credenciais aceitas' => [['error' => 'invalid_grant', 'error_codes' => [70000]], 400, true, null],
            'segredo errado' => [['error' => 'invalid_client', 'error_codes' => [7000215]], 401, false, 'MICROSOFT_INVALID_SECRET'],
            'segredo vencido' => [['error' => 'invalid_client', 'error_codes' => [7000222]], 401, false, 'MICROSOFT_INVALID_SECRET'],
            'aplicativo inexistente' => [['error' => 'unauthorized_client', 'error_codes' => [700016]], 400, false, 'MICROSOFT_UNKNOWN_CLIENT'],
            'fora do ar' => [[], 503, false, 'MICROSOFT_ERROR'],
        ];
    }

    #[DataProvider('respostasDoTeste')]
    public function test_super_admin_testa_o_aplicativo(array $body, int $status, bool $ok, ?string $code): void
    {
        $this->failure = [$body, $status];
        $r = $this->superAdmin()['agent']->post('/superadmin/integrations/microsoft/test')->assertOk();
        $this->assertSame([$ok, $code], [$r->json('ok'), $r->json('code')]);
        $this->assertStringNotContainsString('segredo-teste', $r->getContent());
    }

    public function test_painel_so_troca_o_client_id_com_o_segredo_dele(): void
    {
        config(['orvya.microsoft' => ['client_id' => null, 'client_secret' => null]]);
        // `invalid_grant` no código inventado: a Microsoft aceitou as credenciais.
        $this->failure = [['error' => 'invalid_grant', 'error_codes' => [70000]], 400];
        $settings = app(SettingsService::class);
        $testeDoOneDrive = OneDrivePlatform::SETTING_KEY.'.lastTest';
        $sa = $this->createSuperAdmin()['client'];
        [$um, $outro] = ['aaaaaaaa-2222-4333-8444-555555555555', 'bbbbbbbb-2222-4333-8444-555555555555'];
        $salvar = static fn (string $id, ?string $segredo = null) => $sa->put('/superadmin/integrations/microsoft', ['enabled' => true, 'clientId' => $id, 'clientSecret' => $segredo]);
        try {
            $salvar($um, 'segredo-um')->assertOk()->assertJsonPath('lastTest.ok', true);
            $settings->set($testeDoOneDrive, ['ok' => true, 'at' => '2027-01-02T12:00:00Z']);
            $salvar($outro)->assertStatus(422)->assertJsonPath('error.details.fieldErrors.0.path', 'clientSecret');
            $salvar(strtoupper($um))->assertOk()->assertJsonPath('clientId', $um)->assertJsonPath('lastTest.ok', true);
            $this->assertNotNull(GlobalSetting::admin()->find($testeDoOneDrive));
            $salvar($outro, 'segredo-do-outro')->assertOk()->assertJsonPath('clientId', $outro);
            $this->assertNull(GlobalSetting::admin()->find($testeDoOneDrive), 'o OneDrive usa o mesmo aplicativo');
        } finally {
            $sa->del('/superadmin/integrations/microsoft');
            $settings->remove($testeDoOneDrive);
        }
    }
}
