<?php

namespace Tests\Feature;

use App\Core\Context\Ctx;
use App\Core\Errors\Errors;
use App\Core\Services\PersonalOauth;
use App\Core\Services\SettingsService;
use App\Core\Support\Crypto;
use App\Models\CaptainUsage;
use App\Models\ChatgptConnection;
use App\Modules\Captain\Chatgpt\ChatgptLlm;
use App\Modules\Captain\Chatgpt\ChatgptPlatform;
use App\Modules\Captain\Office\FakeOfficeLlm;
use App\Modules\Captain\Office\OfficeLlm;
use App\Modules\Captain\Office\OfficeLlmClient;
use App\Modules\Captain\Office\OfficeLlmException;
use App\Modules\Captain\Office\OfficePolicy;
use App\Modules\Captain\Tools\ToolApprovalRequired;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * ChatGPT de cada pessoa (docs/modulos/chatgpt.md): conexão por OAuth com PKCE, quem responde a quem conectou e o motor da
 * Responses API. A OpenAI é falsa: nenhuma chamada sai do teste.
 */
class ChatgptTest extends TestCase
{
    private FakeOfficeLlm $llm;

    private string $scope = ChatgptPlatform::SCOPES;

    private string $nonce = '';

    private bool $refreshRefused = false;

    /** @var string|array<string, string> como a OpenAI diz o motivo: um texto ou um objeto */
    private string|array $refreshError = 'invalid_grant';

    /** @var list<array{int, list<array<string, mixed>>|array<string, mixed>}> respostas de /responses, na ordem */
    private array $answers = [];

    /** @var list<Request> */
    private array $sent = [];

    /** @var list<string> tokens de renovação usados */
    private array $renewals = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->llm = new FakeOfficeLlm;
        $this->app->instance(OfficeLlm::class, $this->llm);
        config(['orvya.captain.anthropic_key' => 'sk-ant-plataforma-'.str_repeat('x', 20), 'orvya.chatgpt.client_id' => 'oaiapp_teste']);
        $this->createSuperAdmin()['client']->put('/superadmin/captain/offices/policy', ['enabled' => true])->assertOk();
        Http::preventStrayRequests();
        Http::fake(function (Request $r) {
            $this->sent[] = $r;
            $path = (string) parse_url($r->url(), PHP_URL_PATH);
            if (str_ends_with($path, '/oauth/token')) {
                if ($r['grant_type'] === 'refresh_token' && $this->refreshRefused) {
                    return Http::response(['error' => $this->refreshError], 400);
                }
                $claims = ['iss' => 'https://auth.openai.com', 'aud' => 'oaiapp_teste', 'exp' => time() + 600, 'nonce' => $this->nonce, 'email' => 'ana@exemplo.com.br', 'name' => 'Ana'];

                return Http::response(['access_token' => 'acesso', 'refresh_token' => 'renovacao', 'expires_in' => 3600, 'scope' => $this->scope,
                    'id_token' => 'x.'.rtrim(strtr(base64_encode((string) json_encode($claims)), '+/', '-_'), '=').'.x']);
            }
            if (str_ends_with($path, '/models')) {
                return Http::response(['models' => [['slug' => 'gpt-oculto', 'visibility' => 'hide'], ['slug' => 'gpt-a', 'display_name' => 'GPT A', 'visibility' => 'list'], ['slug' => 'gpt-b', 'visibility' => 'list']]]);
            }
            if (str_ends_with($path, '/responses')) {
                [$status, $body] = array_shift($this->answers);

                return Http::response($status === 200 ? implode('', array_map(static fn (array $e) => 'data: '.json_encode($e)."\n\n", $body)) : $body, $status);
            }

            return Http::response([]);
        });
    }

    protected function tearDown(): void
    {
        app(SettingsService::class)->remove(OfficePolicy::KEY);
        parent::tearDown();
    }

    /** @return list<array<string, mixed>> */
    private static function text(string $text): array
    {
        return [
            ['type' => 'response.output_text.delta', 'output_index' => 0, 'delta' => $text],
            ['type' => 'response.output_item.done', 'output_index' => 0, 'item' => ['type' => 'message', 'content' => [['type' => 'output_text', 'text' => $text]]]],
            ['type' => 'response.completed', 'response' => ['usage' => ['input_tokens' => 10, 'output_tokens' => 5, 'input_tokens_details' => ['cached_tokens' => 4]]]],
        ];
    }

    /** @return list<array<string, mixed>> */
    private static function toolCall(string $name, string $arguments): array
    {
        return [
            ['type' => 'response.output_item.done', 'output_index' => 0, 'item' => ['type' => 'function_call', 'call_id' => 'call_1', 'namespace' => 'orvya', 'name' => $name, 'arguments' => $arguments]],
            ['type' => 'response.completed', 'response' => ['usage' => ['input_tokens' => 10, 'output_tokens' => 5]]],
        ];
    }

    /** @param array<string, mixed> $o */
    private function connect(array $o): void
    {
        ChatgptConnection::admin()->create(['tenantId' => $o['tenant']->id, 'userId' => $o['user']->id, 'email' => 'ana@exemplo.com.br', 'refreshTokenEnc' => Crypto::encrypt('renovacao'),
            'accessTokenEnc' => Crypto::encrypt('acesso'), 'accessTokenExpiresAt' => Carbon::now()->addHour()]);
    }

    /**
     * @param  array<string, mixed>  $o
     * @return array<string, string>
     */
    private function begin(array $o): array
    {
        parse_str((string) parse_url((string) $o['client']->post('/chatgpt/connect')->assertOk()->json('url'), PHP_URL_QUERY), $q);
        $this->nonce = $q['nonce'];

        return $q;
    }

    public function test_conecta_a_conta_da_pessoa_e_recusa_quem_nao_deu_o_acesso(): void
    {
        $o = $this->createTenantWithOwner();
        $o['client']->get('/chatgpt/status')->assertOk()->assertJson(['enabled' => true, 'connected' => false]);

        $this->scope = 'openid email';
        $q = $this->begin($o);
        $this->assertSame(['S256', ChatgptPlatform::SCOPES], [$q['code_challenge_method'], $q['scope']]);
        $this->assertStringEndsWith('?resultado=sem-acesso', (string) $o['client']->get('/chatgpt/callback?code=c&state='.$q['state'])->headers->get('Location'));

        $this->scope = ChatgptPlatform::SCOPES;
        $q = $this->begin($o);
        $this->nonce = 'outro';
        $this->assertStringEndsWith('?resultado=falhou', (string) $o['client']->get('/chatgpt/callback?code=c&state='.$q['state'])->headers->get('Location'));

        $q = $this->begin($o);
        $this->assertStringEndsWith('?resultado=conectado', (string) $o['client']->get('/chatgpt/callback?code=c&state='.$q['state'])->headers->get('Location'));
        $o['client']->get('/chatgpt/status')->assertJson(['connected' => true, 'email' => 'ana@exemplo.com.br']);
        $this->assertNotSame('renovacao', ChatgptConnection::admin()->where('tenantId', $o['tenant']->id)->sole()->refreshTokenEnc);
    }

    public function test_quem_conectou_usa_o_proprio_plano_e_o_escritorio_nao_gasta_creditos(): void
    {
        $o = $this->createTenantWithOwner();
        $o['client']->get('/captain/status')->assertJsonPath('engine', 'orvya');
        $this->connect($o);
        $o['client']->get('/captain/status')->assertJson(['engine' => 'chatgpt', 'ready' => true, 'canUse' => true]);

        $this->answers = [[200, self::text('Texto do ChatGPT.')]];
        $o['client']->post('/captain/tasks/rewrite', ['operation' => 'simple', 'text' => 'Fica intimada'])->assertOk()->assertJsonPath('text', 'Texto do ChatGPT.');
        $this->assertSame([], $this->llm->calls);
        $body = end($this->sent)->data();
        $this->assertSame([false, true, 'gpt-a'], [$body['store'], $body['stream'], $body['model']]);
        $this->assertArrayNotHasKey('max_output_tokens', $body);
        $u = CaptainUsage::admin()->where('tenantId', $o['tenant']->id)->sole();
        $this->assertSame(['gpt-a', 6, 4, 0.0, 0.0], [$u->model, $u->inputTokens, $u->cacheReadTokens, (float) $u->costUsd, (float) $u->credits]);

        // O escritório desliga: volta o Orvya IA.
        $o['client']->put('/captain/account', ['features' => ['chatgpt' => false]])->assertOk();
        $o['client']->get('/chatgpt/status')->assertJson(['enabled' => false]);
        $o['client']->get('/captain/status')->assertJsonPath('engine', 'orvya');
    }

    public function test_a_conta_de_uma_pessoa_nao_responde_por_outra(): void
    {
        [$a, $b] = [$this->createTenantWithOwner(), $this->createTenantWithOwner()];
        $this->connect($a);
        $this->llm->script = [['text' => 'Orvya IA']];
        $b['client']->post('/captain/tasks/rewrite', ['operation' => 'fix', 'text' => 'texto'])->assertOk()->assertJsonPath('text', 'Orvya IA');
        $b['client']->get('/chatgpt/models')->assertStatus(422)->assertJsonPath('error.code', 'CHATGPT_NOT_CONNECTED');
    }

    public function test_limite_do_plano_e_acesso_retirado_dizem_o_que_fazer(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $this->answers = [[429, ['error' => ['code' => 'subscription_sharing_usage_limit_exceeded']]]];
        $r = $o['client']->post('/captain/tasks/rewrite', ['operation' => 'fix', 'text' => 'texto'])->assertStatus(429);
        $this->assertStringContainsString('limite de uso do seu plano do ChatGPT', (string) $r->json('error.message'));

        ChatgptConnection::admin()->where('tenantId', $o['tenant']->id)->update(['accessTokenExpiresAt' => Carbon::now()->subMinute()]);
        $this->refreshRefused = true;
        $o['client']->post('/captain/tasks/rewrite', ['operation' => 'fix', 'text' => 'texto'])->assertStatus(422)->assertJsonPath('error.code', 'CHATGPT_RECONNECT');
        $o['client']->get('/chatgpt/status')->assertJson(['connected' => false, 'status' => 'RECONNECT_REQUIRED']);
        $o['client']->get('/captain/status')->assertJsonPath('engine', 'orvya');
    }

    public function test_token_ilegivel_pede_para_conectar_de_novo(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        ChatgptConnection::admin()->where('tenantId', $o['tenant']->id)->update(['accessTokenEnc' => self::unreadableSecret(), 'refreshTokenEnc' => self::unreadableSecret()]);
        $o['client']->get('/chatgpt/status')->assertJson(['connected' => false, 'status' => 'RECONNECT_REQUIRED']);
        $o['client']->get('/captain/status')->assertJsonPath('engine', 'orvya');
        // Nada é gravado: com a chave certa, a conexão volta a valer.
        $this->assertSame('ACTIVE', ChatgptConnection::admin()->where('tenantId', $o['tenant']->id)->sole()->status);
    }

    public function test_recusa_da_openai_em_objeto_tambem_pede_para_conectar_de_novo(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        ChatgptConnection::admin()->where('tenantId', $o['tenant']->id)->update(['accessTokenExpiresAt' => Carbon::now()->subMinute()]);
        [$this->refreshRefused, $this->refreshError] = [true, ['code' => 'refresh_token_expired']];
        $o['client']->get('/chatgpt/models')->assertStatus(422)->assertJsonPath('error.code', 'CHATGPT_RECONNECT');
        $o['client']->get('/chatgpt/status')->assertJson(['connected' => false, 'status' => 'RECONNECT_REQUIRED']);
    }

    public function test_duas_acoes_ao_mesmo_tempo_renovam_uma_vez_e_a_conexao_refeita_fica(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $row = static fn () => ChatgptConnection::query()->where('tenantId', $o['tenant']->id);
        ChatgptConnection::admin()->where('tenantId', $o['tenant']->id)->update(['accessTokenExpiresAt' => Carbon::now()->subMinute()]);
        Ctx::runAsTenant($o['tenant']->id, function () use ($row) {
            [$a, $b] = [$row()->sole(), $row()->sole()];
            $renew = function (array $body) {
                $this->renewals[] = $body['refresh_token'];

                return ['access_token' => 'novo', 'refresh_token' => 'renovacao-2', 'expires_in' => 3600];
            };
            $reconnect = Errors::rule('CHATGPT_RECONNECT', 'Conecte de novo.');
            $this->assertSame(['novo', 'novo'], [PersonalOauth::accessToken($a, $renew, $reconnect), PersonalOauth::accessToken($b, $renew, $reconnect)]);
            $this->assertSame(['renovacao'], $this->renewals);

            // A recusa de um token antigo não derruba a conexão feita depois dele.
            $row()->update(['refreshTokenEnc' => Crypto::encrypt('de outra conexão')]);
            PersonalOauth::refused($a);
            $this->assertSame('ACTIVE', $row()->sole()->status);
        });
    }

    public function test_escolhe_so_um_modelo_do_plano(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $o['client']->get('/chatgpt/models')->assertOk()->assertJsonPath('model', 'gpt-a')->assertJsonCount(2, 'models');
        $o['client']->put('/chatgpt/model', ['model' => 'gpt-oculto'])->assertStatus(422);
        $o['client']->put('/chatgpt/model', ['model' => 'gpt-b'])->assertOk()->assertJsonPath('model', 'gpt-b');
        $o['client']->del('/chatgpt/connection')->assertOk()->assertJson(['connected' => false]);
        $this->assertSame(0, ChatgptConnection::admin()->where('tenantId', $o['tenant']->id)->count());
    }

    public function test_motor_usa_as_ferramentas_e_pausa_para_confirmar(): void
    {
        $tools = [
            ['name' => 'ver_agenda', 'description' => 'Agenda', 'schema' => ['type' => 'object', 'properties' => (object) []]],
            ['name' => 'web_search', 'description' => 'Busca', 'schema' => [], 'server' => ['type' => 'web_search']],
        ];
        $question = [['role' => 'user', 'content' => 'O que tenho hoje?']];
        $this->answers = [[200, self::toolCall('ver_agenda', '{"dia":"hoje"}')], [200, self::text('Uma audiência.')]];
        $events = [];
        $token = static fn (?string $failed = null) => 'acesso';
        $r = app(ChatgptLlm::class)->run($token, 'gpt-a', 'Instruções', $question, $tools, static fn (string $name, array $input) => ['dia' => $input['dia']], static function (string $type, array $data) use (&$events) {
            $events[] = [$type, $data];
        });
        $this->assertSame(['Uma audiência.', ['ver_agenda'], [['text', ['text' => 'Uma audiência.']]]], [$r['text'], $r['tools'], $events]);
        $body = end($this->sent)->data();
        $this->assertSame(['namespace', ['ver_agenda']], [$body['tools'][0]['type'], array_column($body['tools'][0]['tools'], 'name')]);
        $this->assertSame(['message', 'function_call', 'function_call_output'], array_column($body['input'], 'type'));
        $this->assertSame('{"dia":"hoje"}', $body['input'][1]['arguments']);

        // A pausa guarda a conversa no formato do outro motor.
        $this->answers = [[200, self::toolCall('ver_agenda', '{}')]];
        $r = app(ChatgptLlm::class)->run($token, 'gpt-a', 'Instruções', $question, $tools, static fn () => throw new ToolApprovalRequired('Criar tarefa'));
        $this->assertTrue($r['paused']);
        $this->assertSame(['call_1', 'Criar tarefa'], [$r['pending'][0]['id'], $r['pending'][0]['summary']]);
        $this->assertSame('tool_use', $r['transcript'][1]['content'][0]['type']);
    }

    public function test_token_recusado_no_meio_e_renovado_sem_derrubar_a_conexao(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        ChatgptConnection::admin()->where('tenantId', $o['tenant']->id)->update(['accessTokenEnc' => Crypto::encrypt('antigo')]);
        $this->answers = [[401, ['error' => ['code' => 'token_expired']]], [200, self::text('Pronto.')]];
        $o['client']->post('/captain/tasks/rewrite', ['operation' => 'fix', 'text' => 'texto'])->assertOk()->assertJsonPath('text', 'Pronto.');
        $this->assertTrue(end($this->sent)->hasHeader('Authorization', 'Bearer acesso'));
        $o['client']->get('/chatgpt/status')->assertJson(['connected' => true]);
    }

    public function test_resposta_que_passa_do_tempo_do_site_termina_com_aviso_e_com_o_gasto(): void
    {
        $inicio = $_SERVER['REQUEST_TIME_FLOAT'];
        OfficeLlmClient::$web = true;
        $_SERVER['REQUEST_TIME_FLOAT'] = microtime(true);
        $this->answers = [[200, self::toolCall('ver_agenda', '{}')], [200, self::text('Tarde demais.')]];
        try {
            app(ChatgptLlm::class)->run(static fn (?string $failed = null) => 'acesso', 'gpt-a', 'Instruções', [['role' => 'user', 'content' => 'Oi']],
                [['name' => 'ver_agenda', 'description' => 'Agenda', 'schema' => []]], static function () {
                    $_SERVER['REQUEST_TIME_FLOAT'] -= 300;

                    return ['dia' => 'hoje'];
                });
            $this->fail('A resposta devia ter parado no prazo.');
        } catch (OfficeLlmException $e) {
            $this->assertSame('O ChatGPT demorou demais para responder. Tente de novo ou peça menos de uma vez.', $e->userMessage);
            $this->assertSame([10, 1], [$e->usage['inputTokens'], count($this->answers)], 'o gasto da primeira volta fica, e a segunda não é pedida');
        } finally {
            OfficeLlmClient::$web = false;
            $_SERVER['REQUEST_TIME_FLOAT'] = $inicio;
        }
    }

    public function test_pedido_interrompido_e_refeito_avisa_que_a_tentativa_anterior_nao_vale(): void
    {
        $added = ['type' => 'response.output_item.added', 'output_index' => 0, 'item' => ['type' => 'function_call', 'call_id' => 'call_1', 'name' => 'ver_agenda']];
        $this->answers = [[200, [$added]], [200, [$added, ...self::toolCall('ver_agenda', '{}')]], [200, self::text('Pronto.')]];
        $events = [];
        app(ChatgptLlm::class)->run(static fn (?string $failed = null) => 'acesso', 'gpt-a', 'Instruções', [['role' => 'user', 'content' => 'Oi']],
            [['name' => 'ver_agenda', 'description' => 'Agenda', 'schema' => []]], static fn () => ['ok' => 1], 4000, static function (string $type) use (&$events) {
                $events[] = $type;
            });
        $this->assertSame(['tool', 'retry', 'tool', 'text'], $events);
    }

    public function test_resposta_cortada_nao_executa_a_ferramenta_pela_metade(): void
    {
        $cut = ['type' => 'response.incomplete', 'response' => ['usage' => []]];
        $this->answers = [[200, [self::text('Só o começo')[0], $cut]]];
        $r = app(ChatgptLlm::class)->run(static fn (?string $failed = null) => 'acesso', 'gpt-a', 'Instruções', [['role' => 'user', 'content' => 'Oi']]);
        $this->assertSame([true, 'Só o começo'], [$r['cut'] ?? false, $r['text']]);

        $this->answers = [[200, [self::toolCall('ver_agenda', '{"dia":"ho')[0], $cut]]];
        $this->expectException(OfficeLlmException::class);
        app(ChatgptLlm::class)->run(static fn (?string $failed = null) => 'acesso', 'gpt-a', 'Instruções', [['role' => 'user', 'content' => 'Oi']],
            [['name' => 'ver_agenda', 'description' => 'Agenda', 'schema' => []]], fn () => $this->fail('A ferramenta não podia rodar.'));
    }
}
