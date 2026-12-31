<?php

namespace Tests\Feature;

use App\Core\Support\Crypto;
use App\Models\BoxConnection;
use App\Models\Contact;
use App\Modules\Drive\BoxPlatform;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;
use Tests\TestCase;

/**
 * Box de cada pessoa (docs/modulos/box.md): o que é próprio dele. O que é comum aos serviços está no DriveTest. O Box é falso:
 * nenhuma chamada sai do teste.
 */
class BoxTest extends TestCase
{
    /** @var array<string, array<string, mixed>> itens do Box falso */
    private array $items = [
        '11' => ['type' => 'folder', 'id' => '11', 'name' => 'Cliente', 'item_status' => 'active', 'permissions' => ['can_upload' => true]],
        '12' => ['type' => 'folder', 'id' => '12', 'name' => 'Só para ver', 'item_status' => 'active', 'permissions' => ['can_upload' => false]],
        '21' => ['type' => 'file', 'id' => '21', 'name' => 'Contrato.pdf', 'size' => 9, 'item_status' => 'active'],
        '22' => ['type' => 'file', 'id' => '22', 'name' => 'Custas.xlsx', 'size' => 9, 'item_status' => 'active'],
        '23' => ['type' => 'file', 'id' => '23', 'name' => 'Apagado.pdf', 'size' => 9, 'item_status' => 'trashed'],
        '31' => ['type' => 'web_link', 'id' => '31', 'name' => 'Site'],
    ];

    /** Itens que a pasta diz ter. */
    private int $total = 6;

    /** Nome => conteúdo do que já existe onde se envia. @var array<string, string> */
    private array $there = [];

    private string $pdfUrl = 'https://dl.boxcloud.com/pdf/{+asset_path}';

    /** Consultas até a conversão ficar pronta. */
    private int $pending = 1;

    /** O que acontece enquanto o Box renova o acesso. */
    private ?\Closure $duringRenewal = null;

    private int $renewals = 0;

    /** @var list<Request> */
    private array $sent = [];

    protected function setUp(): void
    {
        parent::setUp();
        Sleep::fake();
        config(['orvya.box.client_id' => 'aplicativodobox', 'orvya.box.client_secret' => 'segredo']);
        Http::preventStrayRequests();
        Http::fake(function (Request $r) {
            $this->sent[] = $r;
            $no = static fn (int $status, string $code, array $extra = []) => Http::response(['type' => 'error', 'code' => $code] + $extra, $status);
            $url = strtok($r->url(), '?');
            parse_str((string) parse_url($r->url(), PHP_URL_QUERY), $q);
            if ($url === 'https://api.box.com/oauth2/token') {
                if ($r['grant_type'] === 'refresh_token') {
                    if ($r['refresh_token'] === 'orvya-teste-de-credenciais') {
                        return $no(400, '', ['error' => $r['client_secret'] === 'segredo' ? 'invalid_grant' : 'invalid_client']);
                    }
                    $this->renewals++;
                    $this->duringRenewal?->__invoke();
                }

                return Http::response(['access_token' => 'acesso', 'refresh_token' => "renovacao-{$this->renewals}", 'expires_in' => 4100]);
            }
            if ($url === 'https://api.box.com/oauth2/revoke') {
                return Http::response('');
            }
            if (str_starts_with($url, 'https://dl.boxcloud.com/livre/')) {
                return $r->hasHeader('Authorization') ? $no(401, 'tokenNaoEsperado') : Http::response('%PDF-1.4 ');
            }
            if (str_starts_with($url, 'https://dl.boxcloud.com/pdf')) {
                return str_ends_with($url, '/info') ? Http::response(['status' => ['state' => $this->pending-- > 0 ? 'pending' : 'success']]) : Http::response('%PDF-1.4 convertido');
            }
            if ($r->method() === 'OPTIONS' || $url === 'https://upload.box.com/api/2.0/files/content') {
                $name = $r->method() === 'OPTIONS' ? $r['name'] : json_decode((string) collect($r->data())->firstWhere('name', 'attributes')['contents'], true)['name'];
                if (isset($this->there[$name])) {
                    return $no(409, 'item_name_in_use', ['context_info' => ['conflicts' => ['type' => 'file', 'id' => '90', 'sha1' => sha1($this->there[$name])]]]);
                }

                return $r->method() === 'OPTIONS' ? Http::response(['upload_url' => 'https://upload.box.com/x']) : Http::response(['entries' => [['type' => 'file', 'id' => '99', 'name' => $name]]], 201);
            }
            $path = substr($url, strlen('https://api.box.com/2.0'));
            if ($path === '/users/me') {
                return Http::response(['name' => 'Ana', 'login' => 'ana@exemplo.com.br']);
            }
            if ($path === '/folders' && $r->method() === 'POST') {
                return isset($this->there[$r['name']]) ? $no(409, 'item_name_in_use', ['context_info' => ['conflicts' => [['type' => 'folder', 'id' => '80']]]]) : Http::response(['type' => 'folder', 'id' => '81', 'name' => $r['name']], 201);
            }
            if ($path === '/search' || str_ends_with($path, '/items')) {
                return Http::response(['total_count' => $this->total, 'entries' => array_values($this->items)]);
            }
            if (str_ends_with($path, '/content')) {
                return Http::response('', 302, ['Location' => 'https://dl.boxcloud.com/livre/1']);
            }
            if (($q['fields'] ?? '') === 'representations') {
                return Http::response(['representations' => ['entries' => [['representation' => 'pdf', 'status' => ['state' => 'none'], 'info' => ['url' => 'https://dl.boxcloud.com/pdf/info'], 'content' => ['url_template' => $this->pdfUrl]]]]]);
            }
            $item = $this->items[basename($path)] ?? null;

            return $item && str_starts_with($path, "/{$item['type']}s/") ? Http::response($item) : $no(404, 'not_found');
        });
    }

    private function connect(array $o, int $minutes = 60): BoxConnection
    {
        return BoxConnection::admin()->create(['tenantId' => $o['tenant']->id, 'userId' => $o['user']->id, 'email' => 'ana@exemplo.com.br', 'refreshTokenEnc' => Crypto::encrypt('renovacao-antiga'),
            'accessTokenEnc' => Crypto::encrypt('acesso'), 'accessTokenExpiresAt' => Carbon::now()->addMinutes($minutes)]);
    }

    private function returnWith(array $o, array $back): string
    {
        parse_str((string) parse_url($o['client']->post('/box/connect')->assertOk()->json('url'), PHP_URL_QUERY), $q);
        $this->assertSame(BoxPlatform::SCOPE, $q['scope']);
        $location = (string) $o['client']->get('/box/callback?'.http_build_query($back + ['state' => $q['state']]))->headers->get('Location');
        $this->assertStringContainsString('/conexao/box?', $location);

        return substr($location, strrpos($location, '=') + 1);
    }

    /** @return list<string> os tokens cujo acesso foi retirado */
    private function revoked(): array
    {
        return array_values(array_map(static fn (Request $r) => $r['token'], array_filter($this->sent, static fn (Request $r) => str_ends_with($r->url(), '/oauth2/revoke'))));
    }

    public function test_conecta_e_a_permissao_anterior_sai_ao_conectar_de_novo_e_ao_desconectar(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $this->assertSame('conectado', $this->returnWith($o, ['code' => 'c']));
        $this->assertSame(['renovacao-antiga'], $this->revoked());
        // O Box não documenta o PKCE: o verificador não vai.
        $this->assertFalse(array_any($this->sent, static fn (Request $r) => str_contains($r->body(), 'code_verifier')));
        $o['client']->get('/box/status')->assertJson(['enabled' => true, 'connected' => true, 'email' => 'ana@exemplo.com.br', 'name' => 'Ana']);
        $o['client']->del('/box/connection')->assertOk()->assertJson(['connected' => false]);
        $this->assertSame(['renovacao-antiga', 'renovacao-0'], $this->revoked());
    }

    public function test_a_renovacao_guarda_o_token_novo_e_nao_desfaz_uma_conexao_refeita(): void
    {
        $o = $this->createTenantWithOwner();
        $c = $this->connect($o, 1);
        $o['client']->post('/box/items', [])->assertOk();
        $this->assertSame('renovacao-1', Crypto::decrypt($c->refresh()->refreshTokenEnc));

        // Enquanto o Box responde, a pessoa conecta de novo: vale a conexão nova.
        BoxConnection::admin()->where('id', $c->id)->update(['accessTokenExpiresAt' => Carbon::now()]);
        $this->duringRenewal = static fn () => BoxConnection::admin()->where('id', $c->id)->update(['refreshTokenEnc' => Crypto::encrypt('refeita'), 'accessTokenEnc' => Crypto::encrypt('acesso-refeito'), 'accessTokenExpiresAt' => Carbon::now()->addHour()]);
        $o['client']->post('/box/items', [])->assertOk();
        $this->assertSame('refeita', Crypto::decrypt($c->refresh()->refreshTokenEnc));
        $this->assertTrue(end($this->sent)->hasHeader('Authorization', 'Bearer acesso-refeito'));
    }

    public function test_a_janela_lista_so_arquivos_e_pastas_pagina_por_pagina(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $this->total = 101;
        $page = $o['client']->post('/box/items', ['folderId' => '11'])->assertOk();
        $this->assertNotContains('Site', array_column($page->json('items'), 'name'));
        $this->assertSame(['https://app.box.com/folder/11', 'https://app.box.com/file/21'], [$page->json('items.0.url'), $page->json('items.2.url')]);
        $o['client']->post('/box/items', ['next' => $page->json('next')])->assertOk()->assertJsonPath('next', null);
        $this->assertStringContainsString('/folders/11/items', end($this->sent)->url());
        $this->assertStringContainsString('offset=100', end($this->sent)->url());
        $o['client']->post('/box/items', ['q' => 'contrato'])->assertOk();
        $this->assertStringContainsString('content_types=name', end($this->sent)->url());
        $o['client']->post('/box/items', ['next' => 'qualquer'])->assertStatus(422);
    }

    public function test_traz_o_arquivo_sem_mandar_o_token_e_espera_a_conversao(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $this->assertStringContainsString('Contrato.pdf', (string) $o['client']->get('/box/files/21')->assertOk()->headers->get('Content-Disposition'));
        $this->assertStringContainsString('Custas.pdf', (string) $o['client']->get('/box/files/22?format=pdf')->assertOk()->headers->get('Content-Disposition'));
        $this->pending = 100;
        $o['client']->get('/box/files/22?format=pdf')->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_CONVERTING');
        $o['client']->get('/box/files/23')->assertStatus(404);

        // Um endereço que não é do Box não recebe o token.
        [$this->pending, $this->pdfUrl] = [0, 'https://boxcloud.com.exemplo.test/{+asset_path}'];
        $o['client']->get('/box/files/22?format=pdf')->assertStatus(502);
        $this->assertFalse(array_any($this->sent, static fn (Request $r) => str_contains($r->url(), 'exemplo.test')));
    }

    public function test_guarda_sem_repetir_o_mesmo_arquivo_e_numera_o_diferente(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $contact = Contact::admin()->create(['tenantId' => $o['tenant']->id, 'kind' => 'PERSON', 'name' => 'Maria', 'createdById' => $o['user']->id]);
        $pdf = "%PDF-1.7\n%%EOF";
        $id = $o['client']->upload('/documents', 'files', $pdf, 'Procuração.pdf', ['description' => 'Procuração', 'contactId' => $contact->id])->assertCreated()->json('0.id');
        $o['client']->put('/box/folder', ['contactId' => $contact->id, 'folderId' => '12'])->assertStatus(422);
        $o['client']->put('/box/folder', ['contactId' => $contact->id, 'folderId' => '11'])->assertOk()->assertJsonPath('folder.name', 'Cliente');
        $o['client']->post('/box/files', ['documentId' => $id])->assertOk()->assertJson(['folder' => 'Cliente', 'url' => 'https://app.box.com/file/99']);

        $this->there = ['Procuração.pdf' => 'outro conteúdo'];
        $o['client']->post('/box/files', ['documentId' => $id])->assertOk();
        $this->assertStringContainsString('(2).pdf', json_decode((string) collect(end($this->sent)->data())->firstWhere('name', 'attributes')['contents'], true)['name']);

        $this->there = ['Procuração.pdf' => $pdf];
        $count = count($this->sent);
        $o['client']->post('/box/files', ['documentId' => $id])->assertOk()->assertJson(['url' => 'https://app.box.com/file/90']);
        // A pasta e a consulta do nome: o arquivo não foi enviado de novo.
        $this->assertCount($count + 2, $this->sent);
    }

    public function test_pasta_com_nome_repetido_ganha_um_numero(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $contact = Contact::admin()->create(['tenantId' => $o['tenant']->id, 'kind' => 'PERSON', 'name' => 'Maria 😀', 'createdById' => $o['user']->id]);
        $this->there = ['Maria' => ''];
        $o['client']->put('/box/folder', ['contactId' => $contact->id])->assertOk()->assertJsonPath('folder.name', 'Maria (2)');
    }

    public function test_painel_salva_e_testa(): void
    {
        config(['orvya.box.client_id' => null, 'orvya.box.client_secret' => null]);
        $sa = $this->createSuperAdmin()['client'];
        $sa->put('/superadmin/integrations/box', ['enabled' => true, 'clientId' => 'aplicativodobox', 'clientSecret' => 'errado'])->assertStatus(422);
        $sa->put('/superadmin/integrations/box', ['enabled' => true, 'clientId' => 'aplicativodobox', 'clientSecret' => 'segredo'])->assertOk()->assertJson(['source' => 'db', 'active' => true]);
        $sa->post('/superadmin/integrations/box/test')->assertOk()->assertJson(['ok' => true]);
    }
}
