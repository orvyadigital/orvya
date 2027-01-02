<?php

namespace Tests\Feature;

use App\Core\Support\Crypto;
use App\Models\Contact;
use App\Models\DropboxConnection;
use App\Models\DropboxFolder;
use App\Modules\Drive\DropboxPlatform;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Dropbox de cada pessoa (docs/modulos/dropbox.md): o que é próprio dele. O que é comum aos serviços está no DriveTest. O Dropbox é
 * falso: nenhuma chamada sai do teste.
 */
class DropboxTest extends TestCase
{
    /** @var array<string, array<string, mixed>> itens do Dropbox falso */
    private array $items = [
        'id:pdf' => ['.tag' => 'file', 'id' => 'id:pdf', 'name' => 'Contrato.pdf', 'size' => 9, 'path_display' => '/Contrato.pdf', 'path_lower' => '/contrato.pdf', 'is_downloadable' => true],
        'id:docx' => ['.tag' => 'file', 'id' => 'id:docx', 'name' => 'Petição.docx', 'size' => 9, 'path_display' => '/Petição.docx', 'path_lower' => '/petição.docx', 'is_downloadable' => true],
        'id:xlsx' => ['.tag' => 'file', 'id' => 'id:xlsx', 'name' => 'Custas.xlsx', 'size' => 9, 'path_display' => '/Custas.xlsx', 'path_lower' => '/custas.xlsx', 'is_downloadable' => true],
        'id:paper' => ['.tag' => 'file', 'id' => 'id:paper', 'name' => 'Notas.paper', 'size' => 9, 'path_display' => '/Notas.paper', 'path_lower' => '/notas.paper', 'is_downloadable' => false],
        'id:pasta' => ['.tag' => 'folder', 'id' => 'id:pasta', 'name' => 'Cliente', 'path_display' => '/Ação/Cliente', 'path_lower' => '/ação/cliente'],
        'id:ver' => ['.tag' => 'folder', 'id' => 'id:ver', 'name' => 'Só para ver', 'path_display' => '/Só para ver', 'path_lower' => '/só para ver', 'sharing_info' => ['read_only' => true]],
    ];

    private string $scope = DropboxPlatform::SCOPE;

    /** Recusa do envio. */
    private ?string $uploadError = null;

    /** Recusa da conversão em PDF. */
    private ?string $previewError = null;

    /** @var list<Request> */
    private array $sent = [];

    protected function setUp(): void
    {
        parent::setUp();
        config(['orvya.dropbox.client_id' => 'chavedoapp', 'orvya.dropbox.client_secret' => 'segredo']);
        Http::preventStrayRequests();
        Http::fake(function (Request $r) {
            $this->sent[] = $r;
            $no = static fn (string $summary, int $status = 409) => Http::response(['error_summary' => "$summary/..", 'error' => []], $status);
            $path = substr((string) parse_url($r->url(), PHP_URL_PATH), 1);
            if ($path === 'oauth2/token') {
                return Http::response(['access_token' => 'acesso', 'refresh_token' => 'renovacao', 'expires_in' => 14400, 'scope' => $this->scope]);
            }
            $ask = (array) json_decode($r->header('Dropbox-API-Arg')[0] ?? $r->body(), true);

            return match ($path) {
                '2/check/app' => $r->hasHeader('Authorization', 'Basic '.base64_encode('chavedoapp:segredo')) ? Http::response(['result' => $ask['query']]) : $no('invalid_client', 401),
                '2/auth/token/revoke' => Http::response('null'),
                '2/users/get_current_account' => Http::response(['email' => 'ana@exemplo.com.br', 'name' => ['display_name' => 'Ana']]),
                '2/files/list_folder', '2/files/list_folder/continue' => Http::response(['entries' => array_values($this->items), 'cursor' => 'cursor-do-dropbox', 'has_more' => $path === '2/files/list_folder']),
                '2/files/search_v2' => Http::response(['matches' => [['metadata' => ['.tag' => 'metadata', 'metadata' => $this->items['id:pdf']]]], 'has_more' => false]),
                '2/files/get_metadata' => isset($this->items[$ask['path']]) ? Http::response($this->items[$ask['path']]) : $no('path/not_found'),
                '2/files/download' => Http::response('%PDF-1.4 '),
                '2/files/get_preview' => $this->previewError ? $no($this->previewError) : Http::response('%PDF-1.4 convertido'),
                '2/files/create_folder_v2' => Http::response(['metadata' => ['id' => 'id:nova', 'name' => basename($ask['path']), 'path_display' => $ask['path'], 'path_lower' => mb_strtolower($ask['path'])]]),
                '2/files/upload' => $this->uploadError ? $no($this->uploadError) : Http::response(['id' => 'id:novo', 'name' => basename($ask['path']), 'path_display' => $ask['path'], 'path_lower' => mb_strtolower($ask['path'])]),
                default => $no('inesperado', 404),
            };
        });
    }

    private function connect(array $o): void
    {
        DropboxConnection::admin()->create(['tenantId' => $o['tenant']->id, 'userId' => $o['user']->id, 'email' => 'ana@exemplo.com.br', 'refreshTokenEnc' => Crypto::encrypt('renovacao-antiga'),
            'accessTokenEnc' => Crypto::encrypt('acesso'), 'accessTokenExpiresAt' => Carbon::now()->addHour()]);
    }

    /** Abre a tentativa e volta do Dropbox com `$back`. @return string o resultado mostrado à pessoa */
    private function returnWith(array $o, array $back): string
    {
        parse_str((string) parse_url($o['client']->post('/dropbox/connect')->assertOk()->json('url'), PHP_URL_QUERY), $q);
        $this->assertSame(['offline', 'S256', DropboxPlatform::SCOPE], [$q['token_access_type'], $q['code_challenge_method'], $q['scope']]);
        $location = (string) $o['client']->get('/dropbox/callback?'.http_build_query($back + ['state' => $q['state']]))->headers->get('Location');
        $this->assertStringContainsString('/conexao/dropbox?', $location);

        return substr($location, strrpos($location, '=') + 1);
    }

    /** O último pedido com arquivo: o que se pediu ao Dropbox. @return array<string, mixed> */
    private function lastArg(): array
    {
        $header = (string) end($this->sent)->header('Dropbox-API-Arg')[0];
        // Um cabeçalho só leva ASCII.
        $this->assertMatchesRegularExpression('/^[\x20-\x7E]+$/D', $header);

        return json_decode($header, true);
    }

    /** @return int pedidos de retirada de acesso */
    private function revoked(): int
    {
        return count(array_filter($this->sent, static fn (Request $r) => str_ends_with($r->url(), '/2/auth/token/revoke')));
    }

    public function test_conecta_com_todas_as_permissoes_e_desconectar_retira_o_acesso(): void
    {
        $o = $this->createTenantWithOwner();
        $this->assertSame('cancelado', $this->returnWith($o, ['error' => 'access_denied']));
        $this->scope = 'account_info.read files.metadata.read files.content.read';
        $this->assertSame('sem-acesso', $this->returnWith($o, ['code' => 'c']));
        $this->assertSame(0, DropboxConnection::admin()->where('tenantId', $o['tenant']->id)->count());

        $this->scope = DropboxPlatform::SCOPE;
        $this->assertSame('conectado', $this->returnWith($o, ['code' => 'c']));
        $this->assertSame(0, $this->revoked());
        $o['client']->get('/dropbox/status')->assertJson(['enabled' => true, 'connected' => true, 'email' => 'ana@exemplo.com.br', 'name' => 'Ana']);
        $o['client']->del('/dropbox/connection')->assertOk()->assertJson(['connected' => false]);
        $this->assertSame(1, $this->revoked());
        $this->assertSame(0, DropboxConnection::admin()->where('tenantId', $o['tenant']->id)->count());
    }

    public function test_conectar_de_novo_retira_a_permissao_anterior(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $this->assertSame('conectado', $this->returnWith($o, ['code' => 'c']));
        $this->assertSame(1, $this->revoked());
        $this->assertSame('renovacao', Crypto::decrypt(DropboxConnection::admin()->where('tenantId', $o['tenant']->id)->sole()->refreshTokenEnc));
    }

    public function test_a_janela_lista_em_ordem_sem_o_que_nao_se_baixa(): void
    {
        $o = $this->createTenantWithOwner();
        $o['client']->post('/dropbox/items', [])->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_NOT_CONNECTED');
        $this->connect($o);
        $page = $o['client']->post('/dropbox/items', [])->assertOk();
        $this->assertSame(['Cliente', 'Contrato.pdf', 'Custas.xlsx', 'Petição.docx', 'Só para ver'], array_column($page->json('items'), 'name'));
        $this->assertSame('application/pdf', $page->json('items.1.mimeType'));
        $this->assertSame('https://www.dropbox.com/home/A%C3%A7%C3%A3o/Cliente', $page->json('items.0.url'));
        $this->assertSame('https://www.dropbox.com/home?preview=Contrato.pdf', $page->json('items.1.url'));
        $this->assertStringNotContainsString('cursor-do-dropbox', $page->json('next'));
        $o['client']->post('/dropbox/items', ['next' => $page->json('next')])->assertOk()->assertJsonPath('next', null);
        $this->assertSame('cursor-do-dropbox', end($this->sent)['cursor']);
        $o['client']->post('/dropbox/items', ['q' => 'contrato'])->assertOk()->assertJsonPath('items.0.id', 'id:pdf');

        // Nem um caminho nem outro endereço da API chegam ao Dropbox pela tela.
        $count = count($this->sent);
        foreach ([['next' => 'qualquer'], ['next' => Crypto::encrypt((string) json_encode(['/files/delete_v2', 'x']))], ['folderId' => '/Clientes']] as $bad) {
            $o['client']->post('/dropbox/items', $bad)->assertStatus(422);
        }
        $o['client']->post('/dropbox/items', ['folderId' => 'rev-012345'])->assertStatus(404);
        $this->assertCount($count, $this->sent);
    }

    public function test_traz_o_arquivo_e_converte_o_que_o_dropbox_converte(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $this->assertStringContainsString('Contrato.pdf', (string) $o['client']->get('/dropbox/files/id:pdf?format=pdf')->assertOk()->headers->get('Content-Disposition'));
        $this->assertStringEndsWith('/2/files/download', end($this->sent)->url());
        $this->assertStringContainsString('.pdf', (string) $o['client']->get('/dropbox/files/id:docx?format=pdf')->assertOk()->headers->get('Content-Disposition'));
        $this->assertStringEndsWith('/2/files/get_preview', end($this->sent)->url());
        $this->previewError = 'in_progress';
        $o['client']->get('/dropbox/files/id:docx?format=pdf')->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_CONVERTING');
        $this->previewError = 'unsupported_extension';
        $o['client']->get('/dropbox/files/id:xlsx?format=pdf')->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_EXPORT_TOO_LARGE');
        $o['client']->get('/dropbox/files/id:pasta')->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_UNSUPPORTED');
        $o['client']->get('/dropbox/files/id:nenhum')->assertStatus(404);
    }

    public function test_guarda_na_pasta_do_contato_ou_no_inicio_e_avisa_quando_falta_espaco(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $contact = Contact::admin()->create(['tenantId' => $o['tenant']->id, 'kind' => 'PERSON', 'name' => 'Maria/Silva', 'createdById' => $o['user']->id]);
        $id = $o['client']->upload('/documents', 'files', "%PDF-1.7\n%%EOF", 'Procuração.pdf', ['description' => 'Procuração', 'contactId' => $contact->id])->assertCreated()->json('0.id');
        $o['client']->put('/dropbox/folder', ['contactId' => $contact->id, 'folderId' => 'id:pdf'])->assertStatus(422);
        // Numa pasta em que a pessoa só pode ver, nada poderia ser salvo.
        $o['client']->put('/dropbox/folder', ['contactId' => $contact->id, 'folderId' => 'id:ver'])->assertStatus(422);
        $o['client']->put('/dropbox/folder', ['contactId' => $contact->id])->assertOk()->assertJsonPath('folder.name', 'Maria-Silva');
        $o['client']->put('/dropbox/folder', ['contactId' => $contact->id, 'folderId' => 'id:pasta'])->assertOk()->assertJsonPath('folder.name', 'Cliente');
        $this->assertSame(1, DropboxFolder::admin()->where('contactId', $contact->id)->count());

        $o['client']->post('/dropbox/files', ['documentId' => $id])->assertOk()->assertJson(['folder' => 'Cliente']);
        $this->assertSame(['/ação/cliente/Procuração.pdf', 'add', true], [$this->lastArg()['path'], $this->lastArg()['mode'], $this->lastArg()['autorename']]);

        // A pasta foi apagada no Dropbox: vai para o início.
        unset($this->items['id:pasta']);
        $o['client']->post('/dropbox/files', ['documentId' => $id])->assertOk()->assertJson(['folder' => null]);
        $this->assertSame('/Procuração.pdf', $this->lastArg()['path']);

        $this->uploadError = 'path/insufficient_space';
        $o['client']->post('/dropbox/files', ['documentId' => $id])->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_FULL');
    }

    public function test_painel_salva_testa_e_liga(): void
    {
        config(['orvya.dropbox.client_id' => null, 'orvya.dropbox.client_secret' => null]);
        $o = $this->createTenantWithOwner();
        $sa = $this->createSuperAdmin()['client'];
        $o['client']->get('/dropbox/status')->assertJson(['enabled' => false]);
        $sa->put('/superadmin/integrations/dropbox/enabled', ['enabled' => true])->assertStatus(422)->assertJsonPath('error.code', 'DROPBOX_NOT_CONFIGURED');
        $sa->put('/superadmin/integrations/dropbox', ['enabled' => true, 'clientId' => 'chavedoapp', 'clientSecret' => 'errado'])->assertStatus(422);
        $saved = $sa->put('/superadmin/integrations/dropbox', ['enabled' => true, 'clientId' => 'chavedoapp', 'clientSecret' => 'segredo'])->assertOk()->assertJson(['source' => 'db', 'active' => true, 'secretMasked' => '••••redo', 'lastTest' => ['ok' => true]]);
        $this->assertStringNotContainsString('segredo', $saved->getContent());
        $sa->post('/superadmin/integrations/dropbox/test')->assertOk()->assertJson(['ok' => true]);
        $o['client']->get('/dropbox/status')->assertJson(['enabled' => true, 'connected' => false]);

        // O segredo guardado é do Client ID salvo com ele, e o último teste, das credenciais que o fizeram.
        $sa->put('/superadmin/integrations/dropbox', ['enabled' => true, 'clientId' => 'outrachave1'])->assertStatus(422)->assertJsonPath('error.details.fieldErrors.0.path', 'clientSecret');
        $sa->put('/superadmin/integrations/dropbox', ['enabled' => true, 'clientId' => 'chavedoapp'])->assertOk()->assertJsonPath('lastTest.ok', true);
        $sa->put('/superadmin/integrations/dropbox', ['enabled' => false, 'clientId' => 'outrachave1', 'clientSecret' => 'outro'])->assertOk()->assertJsonPath('lastTest', null);
        $sa->del('/superadmin/integrations/dropbox')->assertOk();
    }
}
