<?php

namespace Tests\Feature;

use App\Core\Services\SettingsService;
use App\Core\Support\Crypto;
use App\Models\Contact;
use App\Models\OneDriveConnection;
use App\Models\OneDriveFolder;
use App\Modules\Drive\OneDrivePlatform;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * OneDrive de cada pessoa (docs/modulos/onedrive.md): o que é próprio da Microsoft. O que é comum aos dois serviços está no
 * DriveTest. A Microsoft é falsa: nenhuma chamada sai do teste.
 */
class OneDriveTest extends TestCase
{
    private const GRAPH = 'https://graph.microsoft.com/v1.0/me/drive';

    /** @var array<string, array<string, mixed>> itens do OneDrive falso */
    private array $items = [
        'A!pdf' => ['id' => 'A!pdf', 'name' => 'Contrato.pdf', 'size' => 9, 'webUrl' => 'https://onedrive.live.com/c', 'file' => ['mimeType' => 'application/pdf'], '@microsoft.graph.downloadUrl' => 'https://baixar.exemplo.test/contrato'],
        'A!docx' => ['id' => 'A!docx', 'name' => 'Petição.docx', 'size' => 9, 'webUrl' => 'https://onedrive.live.com/p', 'file' => ['mimeType' => 'application/x'], '@microsoft.graph.downloadUrl' => 'https://baixar.exemplo.test/peticao'],
        'A!pasta' => ['id' => 'A!pasta', 'name' => 'Cliente', 'webUrl' => 'https://onedrive.live.com/f', 'folder' => ['childCount' => 1]],
        'A!atalho' => ['id' => 'A!atalho', 'name' => 'De outra pessoa', 'folder' => [], 'remoteItem' => ['id' => 'x']],
    ];

    private string $scope = 'openid email profile https://graph.microsoft.com/Files.ReadWrite';

    /** A conta tem um OneDrive. */
    private bool $hasDrive = true;

    /** Resposta da Microsoft à conversão em PDF. */
    private int $convert = 302;

    /** Recusa do envio: situação e código. @var array{0: int, 1: string}|null */
    private ?array $uploadError = null;

    /** @var list<Request> */
    private array $sent = [];

    protected function setUp(): void
    {
        parent::setUp();
        config(['orvya.microsoft' => ['client_id' => '11111111-2222-3333-4444-555555555555', 'client_secret' => 'segredo']]);
        app(SettingsService::class)->set(OneDrivePlatform::SETTING_KEY, ['enabled' => true], null);
        Http::preventStrayRequests();
        Http::fake(function (Request $r) {
            $this->sent[] = $r;
            $no = static fn (int $status, string $code) => Http::response(['error' => ['code' => $code]], $status);
            $path = rawurldecode((string) parse_url($r->url(), PHP_URL_PATH));
            if (str_ends_with($path, '/token')) {
                return Http::response(['access_token' => 'acesso', 'refresh_token' => 'renovacao', 'expires_in' => 3599, 'scope' => $this->scope,
                    'id_token' => 'x.'.rtrim(strtr(base64_encode((string) json_encode(['preferred_username' => 'ana@exemplo.com.br', 'name' => 'Ana'])), '+/', '-_'), '=').'.x']);
            }
            if (str_starts_with($r->url(), 'https://baixar.exemplo.test/')) {
                return $r->hasHeader('Authorization') ? $no(401, 'tokenNaoEsperado') : Http::response('%PDF-1.4 ');
            }
            $path = substr($path, strlen('/v1.0/me/drive'));
            if ($path === '') {
                return $this->hasDrive ? Http::response(['id' => 'd']) : $no(404, 'ResourceNotFound');
            }
            if ($r->method() === 'PUT') {
                return $this->uploadError ? $no(...$this->uploadError) : Http::response(['id' => 'A!novo', 'name' => 'x', 'file' => [], 'webUrl' => 'https://onedrive.live.com/n'], 201);
            }
            if ($r->method() === 'POST') {
                return Http::response(['id' => 'A!nova', 'name' => $r['name'], 'folder' => [], 'webUrl' => 'https://onedrive.live.com/g'], 201);
            }
            if (str_ends_with($path, '/children') || str_contains($path, '/search(')) {
                return Http::response(['value' => array_values($this->items), '@odata.nextLink' => self::GRAPH.'/root/children?$skiptoken=2']);
            }
            if (str_ends_with($path, '/content')) {
                return $this->convert === 302 ? Http::response('', 302, ['Location' => 'https://baixar.exemplo.test/convertido']) : $no($this->convert, 'notSupported');
            }

            return isset($this->items[basename($path)]) ? Http::response($this->items[basename($path)]) : $no(404, 'itemNotFound');
        });
    }

    private function connect(array $o): void
    {
        OneDriveConnection::admin()->create(['tenantId' => $o['tenant']->id, 'userId' => $o['user']->id, 'email' => 'ana@exemplo.com.br', 'refreshTokenEnc' => Crypto::encrypt('renovacao'),
            'accessTokenEnc' => Crypto::encrypt('acesso'), 'accessTokenExpiresAt' => Carbon::now()->addHour()]);
    }

    /** Abre a tentativa e volta da Microsoft com `$back`. @return string o resultado mostrado à pessoa */
    private function returnWith(array $o, array $back): string
    {
        parse_str((string) parse_url($o['client']->post('/onedrive/connect')->assertOk()->json('url'), PHP_URL_QUERY), $q);
        $this->assertSame([OneDrivePlatform::SCOPE, 'S256'], [$q['scope'], $q['code_challenge_method']]);
        $location = (string) $o['client']->get('/onedrive/callback?'.http_build_query($back + ['state' => $q['state']]))->headers->get('Location');
        $this->assertStringContainsString('/conexao/onedrive?', $location);

        return substr($location, strrpos($location, '=') + 1);
    }

    public function test_conecta_e_a_permissao_pedida_nunca_e_a_de_administrador(): void
    {
        $this->assertStringNotContainsString('.All', OneDrivePlatform::SCOPE);
        $o = $this->createTenantWithOwner();
        $this->assertSame('conectado', $this->returnWith($o, ['code' => 'c']));
        $o['client']->get('/onedrive/status')->assertJson(['enabled' => true, 'connected' => true, 'email' => 'ana@exemplo.com.br', 'name' => 'Ana']);
        $o['client']->del('/onedrive/connection')->assertOk()->assertJson(['connected' => false]);
        $this->assertSame(0, OneDriveConnection::admin()->where('tenantId', $o['tenant']->id)->count());
    }

    public function test_usa_o_aplicativo_do_login_e_tem_o_proprio_interruptor(): void
    {
        $o = $this->createTenantWithOwner();
        $sa = $this->createSuperAdmin()['client'];
        $sa->get('/superadmin/integrations/onedrive')->assertOk()->assertJson(['source' => 'env', 'enabled' => true, 'active' => true, 'clientId' => '11111111-2222-3333-4444-555555555555']);
        $sa->put('/superadmin/integrations/onedrive/enabled', ['enabled' => false])->assertOk()->assertJson(['enabled' => false, 'active' => false]);
        $o['client']->get('/onedrive/status')->assertJson(['enabled' => false]);
        $this->getJson('/api/v1/public/settings')->assertOk()->assertJsonPath('microsoftLoginEnabled', true);

        config(['orvya.microsoft' => ['client_id' => null, 'client_secret' => null]]);
        $sa->put('/superadmin/integrations/onedrive/enabled', ['enabled' => true])->assertStatus(422)->assertJsonPath('error.code', 'ONEDRIVE_NOT_CONFIGURED');
    }

    public function test_a_volta_diz_por_que_nao_conectou(): void
    {
        $o = $this->createTenantWithOwner();
        $this->assertSame('cancelado', $this->returnWith($o, ['error' => 'access_denied']));
        $this->assertSame('aprovacao', $this->returnWith($o, ['error' => 'access_denied', 'error_description' => 'AADSTS90094: o administrador precisa autorizar.']));
        $this->hasDrive = false;
        $this->assertSame('sem-arquivos', $this->returnWith($o, ['code' => 'c']));
        $this->scope = 'openid email profile';
        $this->assertSame('sem-acesso', $this->returnWith($o, ['code' => 'c']));
        $this->assertSame(0, OneDriveConnection::admin()->where('tenantId', $o['tenant']->id)->count());
    }

    public function test_a_janela_lista_pastas_e_arquivos_sem_os_atalhos_de_outras_pessoas(): void
    {
        $o = $this->createTenantWithOwner();
        $o['client']->post('/onedrive/items', [])->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_NOT_CONNECTED');
        $this->connect($o);
        $page = $o['client']->post('/onedrive/items', ['folderId' => 'A!pasta'])->assertOk();
        $this->assertSame(['A!pdf', 'A!docx', 'A!pasta'], array_column($page->json('items'), 'id'));
        $this->assertStringNotContainsString('graph.microsoft.com', $page->json('next'));
        $o['client']->post('/onedrive/items', ['next' => $page->json('next')])->assertOk();
        $this->assertStringContainsString('skiptoken', end($this->sent)->url());

        // A aspa fecha o texto da pesquisa na Microsoft: precisa ir dobrada.
        $o['client']->post('/onedrive/items', ['q' => "D'Ávila"])->assertOk();
        $this->assertStringContainsString("(q='D''Ávila')", rawurldecode(end($this->sent)->url()));

        // Um endereço que não é da Microsoft não recebe o token.
        $count = count($this->sent);
        foreach (['qualquer', Crypto::encrypt('https://graph.microsoft.com.exemplo.test/v1.0/')] as $next) {
            $o['client']->post('/onedrive/items', ['next' => $next])->assertStatus(422);
        }
        $o['client']->post('/onedrive/items', ['folderId' => '../users'])->assertStatus(422);
        $this->assertCount($count, $this->sent);
    }

    public function test_traz_o_arquivo_e_converte_o_do_office(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $this->assertStringContainsString('Contrato.pdf', (string) $o['client']->get('/onedrive/files/A!pdf?format=pdf')->assertOk()->headers->get('Content-Disposition'));
        $this->assertStringEndsWith('/contrato', end($this->sent)->url());
        $this->assertStringContainsString('.pdf', (string) $o['client']->get('/onedrive/files/A!docx?format=pdf')->assertOk()->headers->get('Content-Disposition'));
        $this->assertStringEndsWith('/convertido', end($this->sent)->url());
        $this->convert = 406;
        $o['client']->get('/onedrive/files/A!docx?format=pdf')->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_EXPORT_TOO_LARGE');
        $o['client']->get('/onedrive/files/A!pasta')->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_UNSUPPORTED');
        $o['client']->get('/onedrive/files/A!atalho')->assertStatus(404);
        $o['client']->get('/onedrive/files/A!nenhum')->assertStatus(404);
    }

    public function test_pasta_do_contato_com_nome_que_o_onedrive_aceita(): void
    {
        [$o, $other] = [$this->createTenantWithOwner(), $this->createTenantWithOwner()];
        $this->connect($o);
        $contact = Contact::admin()->create(['tenantId' => $o['tenant']->id, 'kind' => 'COMPANY', 'name' => 'Silva/Souza: Advocacia.', 'createdById' => $o['user']->id]);
        $o['client']->put('/onedrive/folder', ['contactId' => $contact->id, 'folderId' => 'A!pdf'])->assertStatus(422);
        $o['client']->put('/onedrive/folder', ['contactId' => $contact->id, 'folderId' => 'A!pasta'])->assertOk()->assertJsonPath('folder.name', 'Cliente');
        $o['client']->put('/onedrive/folder', ['contactId' => $contact->id])->assertOk()->assertJsonPath('folder.name', 'Silva-Souza- Advocacia');
        $this->assertSame(1, OneDriveFolder::admin()->where('contactId', $contact->id)->count());
        $other['client']->get('/onedrive/folder?contactId='.$contact->id)->assertStatus(404);
        // A pasta do Google Drive é outra.
        $o['client']->get('/drive/folder?contactId='.$contact->id)->assertOk()->assertJson(['folder' => null]);
        $o['client']->del('/onedrive/folder', ['contactId' => $contact->id])->assertOk()->assertJson(['folder' => null]);
    }

    public function test_guarda_na_pasta_do_contato_ou_no_inicio_e_avisa_quando_falta_espaco(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $contact = Contact::admin()->create(['tenantId' => $o['tenant']->id, 'kind' => 'PERSON', 'name' => 'Maria', 'createdById' => $o['user']->id]);
        $id = $o['client']->upload('/documents', 'files', "%PDF-1.7\n%%EOF", 'Procuração.pdf', ['description' => 'Procuração', 'contactId' => $contact->id])->assertCreated()->json('0.id');
        $o['client']->put('/onedrive/folder', ['contactId' => $contact->id, 'folderId' => 'A!pasta'])->assertOk();
        $o['client']->post('/onedrive/files', ['documentId' => $id])->assertOk()->assertJson(['folder' => 'Cliente', 'url' => 'https://onedrive.live.com/n']);
        $this->assertStringContainsString('/items/A!pasta:/Procuração.pdf:/content?', rawurldecode(end($this->sent)->url()));
        $this->assertStringContainsString('conflictBehavior=rename', rawurldecode(end($this->sent)->url()));

        // A pasta foi apagada no OneDrive: vai para o início.
        unset($this->items['A!pasta']);
        $o['client']->post('/onedrive/files', ['documentId' => $id])->assertOk()->assertJson(['folder' => null]);
        $this->assertStringContainsString('/root:/Procuração.pdf:/content?', rawurldecode(end($this->sent)->url()));

        $this->uploadError = [507, 'insufficientStorage'];
        $o['client']->post('/onedrive/files', ['documentId' => $id])->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_FULL');
    }
}
