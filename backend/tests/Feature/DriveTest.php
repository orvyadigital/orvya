<?php

namespace Tests\Feature;

use App\Core\Support\Crypto;
use App\Models\Contact;
use App\Models\Document;
use App\Models\GoogleDriveConnection;
use App\Models\GoogleDriveFolder;
use App\Models\Matter;
use App\Models\Session;
use App\Modules\Drive\DrivePlatform;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Google Drive de cada pessoa (docs/modulos/google-drive.md): conexão por OAuth com PKCE, arquivos trazidos e guardados e a
 * pasta dos cadastros. O Google é falso: nenhuma chamada sai do teste.
 */
class DriveTest extends TestCase
{
    /** @var array<string, array<string, mixed>> arquivos do Drive falso */
    private array $drive = [
        'arquivoPdf' => ['id' => 'arquivoPdf', 'name' => 'Contrato.pdf', 'mimeType' => 'application/pdf', 'size' => '9'],
        'documentoG' => ['id' => 'documentoG', 'name' => 'Petição', 'mimeType' => 'application/vnd.google-apps.document'],
        'pastaCliente' => ['id' => 'pastaCliente', 'name' => 'Cliente', 'mimeType' => 'application/vnd.google-apps.folder', 'webViewLink' => 'https://drive.google.com/drive/folders/pastaCliente'],
    ];

    private string $scope = DrivePlatform::SCOPE;

    /** @var string|array<string, mixed>|null motivo com que o Google recusa a renovação */
    private string|array|null $refreshError = null;

    /** O endereço de tokens do Google não responde. */
    private bool $tokenDown = false;

    /** O Google recusa qualquer token de acesso, mesmo o recém-renovado. */
    private bool $apiRefused = false;

    /** @var list<Request> */
    private array $sent = [];

    protected function setUp(): void
    {
        parent::setUp();
        config(['orvya.google_drive.client_id' => 'cliente', 'orvya.google_drive.client_secret' => 'segredo']);
        Http::preventStrayRequests();
        Http::fake(function (Request $r) {
            $this->sent[] = $r;
            $path = (string) parse_url($r->url(), PHP_URL_PATH);
            if ($path === '/token') {
                if ($this->tokenDown) {
                    throw new ConnectionException('tempo esgotado');
                }
                if ($r['grant_type'] === 'refresh_token' && $this->refreshError !== null) {
                    return Http::response(['error' => $this->refreshError], 400);
                }

                return Http::response(['access_token' => 'acesso', 'refresh_token' => 'renovacao', 'expires_in' => 3599, 'scope' => $this->scope]);
            }
            if ($path === '/revoke') {
                return Http::response([]);
            }
            if ($this->apiRefused) {
                return Http::response(['error' => ['errors' => [['reason' => 'authError']]]], 401);
            }
            if ($path === '/drive/v3/about') {
                return Http::response(['user' => ['displayName' => 'Ana', 'emailAddress' => 'ana@exemplo.com.br']]);
            }
            if ($path === '/upload/drive/v3/files') {
                return Http::response([], 200, ['Location' => 'https://www.googleapis.com/upload/sessao']);
            }
            if ($path === '/upload/sessao') {
                return Http::response(['id' => 'novo', 'name' => 'x', 'webViewLink' => 'https://drive.google.com/file/d/novo']);
            }
            if ($path === '/drive/v3/files') {
                return Http::response(['id' => 'pastaNova', 'name' => $r['name'], 'mimeType' => $r['mimeType'], 'webViewLink' => 'https://drive.google.com/drive/folders/pastaNova']);
            }
            if (str_ends_with($path, '/export')) {
                return Http::response('%PDF-1.4 x');
            }
            $file = $this->drive[basename($path)] ?? null;
            if (! $file) {
                return Http::response(['error' => ['errors' => [['reason' => 'notFound']]]], 404);
            }

            return str_contains($r->url(), 'alt=media') ? Http::response('%PDF-1.4 ') : Http::response($file);
        });
    }

    private function connect(array $o, string $email = 'ana@exemplo.com.br'): void
    {
        GoogleDriveConnection::admin()->create(['tenantId' => $o['tenant']->id, 'userId' => $o['user']->id, 'email' => $email, 'refreshTokenEnc' => Crypto::encrypt('renovacao'),
            'accessTokenEnc' => Crypto::encrypt('acesso'), 'accessTokenExpiresAt' => Carbon::now()->addHour()]);
    }

    /** @return array<string, string> */
    private static function queryOf(string $url): array
    {
        parse_str((string) parse_url($url, PHP_URL_QUERY), $q);

        return $q;
    }

    public function test_conecta_a_conta_da_pessoa_e_a_tentativa_vale_uma_vez(): void
    {
        $o = $this->createTenantWithOwner();
        $o['client']->get('/drive/status')->assertOk()->assertJson(['enabled' => true, 'connected' => false]);
        $q = self::queryOf($o['client']->post('/drive/connect')->assertOk()->json('url'));
        $this->assertSame([DrivePlatform::SCOPE, 'S256', 'offline'], [$q['scope'], $q['code_challenge_method'], $q['access_type']]);

        $back = '/drive/callback?'.http_build_query(['code' => 'c', 'state' => $q['state']]);
        $this->assertStringEndsWith('?resultado=conectado', (string) $o['client']->get($back)->headers->get('Location'));
        $this->assertStringEndsWith('?resultado=expirado', (string) $o['client']->get($back)->headers->get('Location'));
        $o['client']->get('/drive/status')->assertJson(['connected' => true, 'email' => 'ana@exemplo.com.br']);

        $row = GoogleDriveConnection::admin()->where('tenantId', $o['tenant']->id)->firstOrFail();
        $this->assertNotSame('renovacao', $row->refreshTokenEnc);
        $token = collect($this->sent)->first(fn (Request $r) => str_ends_with($r->url(), '/token'));
        $this->assertSame($q['code_challenge'], rtrim(strtr(base64_encode(hash('sha256', $token['code_verifier'], true)), '+/', '-_'), '='));
    }

    public function test_a_volta_de_outra_sessao_ou_sem_o_acesso_ao_drive_nao_conecta(): void
    {
        [$a, $b] = [$this->createTenantWithOwner(), $this->createTenantWithOwner()];
        $state = self::queryOf($a['client']->post('/drive/connect')->json('url'))['state'];
        $this->assertStringEndsWith('?resultado=sessao', (string) $b['client']->get("/drive/callback?code=c&state=$state")->headers->get('Location'));

        $this->scope = 'openid';
        $state = self::queryOf($a['client']->post('/drive/connect')->json('url'))['state'];
        $this->assertStringEndsWith('?resultado=sem-acesso', (string) $a['client']->get("/drive/callback?code=c&state=$state")->headers->get('Location'));
        $this->assertSame(0, GoogleDriveConnection::admin()->whereIn('tenantId', [$a['tenant']->id, $b['tenant']->id])->count());
    }

    public function test_traz_o_arquivo_e_converte_o_documento_do_google(): void
    {
        $o = $this->createTenantWithOwner();
        $o['client']->get('/drive/files/arquivoPdf')->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_NOT_CONNECTED');
        $this->connect($o);
        $this->assertStringContainsString('Contrato.pdf', (string) $o['client']->get('/drive/files/arquivoPdf')->assertOk()->headers->get('Content-Disposition'));
        $pdf = $o['client']->get('/drive/files/documentoG?format=pdf')->assertOk();
        $this->assertStringContainsString('.pdf', (string) $pdf->headers->get('Content-Disposition'));
        $this->assertStringContainsString(rawurlencode('application/pdf'), end($this->sent)->url());
        $o['client']->get('/drive/files/naoExiste')->assertStatus(404);
    }

    public function test_acesso_retirado_no_google_pede_para_conectar_de_novo(): void
    {
        // O segundo motivo é o da conta conectada com um Client ID que foi trocado depois.
        foreach (['invalid_grant', 'unauthorized_client'] as $error) {
            $o = $this->createTenantWithOwner();
            $this->connect($o);
            GoogleDriveConnection::admin()->where('tenantId', $o['tenant']->id)->update(['accessTokenExpiresAt' => Carbon::now()->subMinute()]);
            $this->refreshError = $error;
            $o['client']->post('/drive/items')->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_RECONNECT');
            $o['client']->get('/drive/status')->assertJson(['connected' => false, 'status' => 'RECONNECT_REQUIRED']);
        }
    }

    public function test_token_novo_recusado_ou_ilegivel_pede_para_conectar_de_novo(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $this->apiRefused = true;
        $o['client']->get('/drive/files/arquivoPdf')->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_RECONNECT');
        $o['client']->get('/drive/status')->assertJson(['connected' => false, 'status' => 'RECONNECT_REQUIRED']);

        // Cifrado com uma chave que já não existe.
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        GoogleDriveConnection::admin()->where('tenantId', $o['tenant']->id)->update(['accessTokenEnc' => self::unreadableSecret(), 'refreshTokenEnc' => self::unreadableSecret()]);
        $o['client']->post('/drive/items')->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_RECONNECT');
        $o['client']->get('/drive/status')->assertJson(['connected' => false, 'status' => 'RECONNECT_REQUIRED']);
        // Nada é gravado: com a chave certa, a conexão volta a valer.
        $this->assertSame('ACTIVE', GoogleDriveConnection::admin()->where('tenantId', $o['tenant']->id)->sole()->status);
    }

    public function test_google_sem_resposta_na_renovacao_mantem_a_conta_conectada(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        GoogleDriveConnection::admin()->where('tenantId', $o['tenant']->id)->update(['accessTokenExpiresAt' => Carbon::now()->subMinute()]);
        // O erro também pode vir como objeto.
        $this->refreshError = ['code' => 503, 'message' => 'indisponível'];
        $o['client']->post('/drive/items')->assertStatus(502);
        $this->tokenDown = true;
        $o['client']->post('/drive/items')->assertStatus(502)->assertJsonPath('error.message', 'Não foi possível falar com o Google Drive. Tente de novo em instantes.');
        $o['client']->get('/drive/status')->assertJson(['connected' => true]);
    }

    public function test_quem_acessa_como_outra_pessoa_nao_usa_a_conta_dela(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $sa = $this->createSuperAdmin();
        Session::admin()->where('userId', $o['user']->id)->update(['impersonatedBy' => $sa['user']->id, 'impersonationMode' => 'READ_ONLY', 'impersonationReason' => 'Chamado',
            'impersonationEndsAt' => Carbon::now()->addHour()]);
        $o['client']->get('/drive/status')->assertOk()->assertJson(['enabled' => false, 'connected' => false, 'email' => null]);
        $o['client']->get('/drive/files/arquivoPdf')->assertStatus(422)->assertJsonPath('error.code', 'DRIVE_UNAVAILABLE');
        $this->assertSame([], $this->sent);
    }

    public function test_pasta_do_contato_e_do_escritorio_e_so_o_vinculo_sai(): void
    {
        [$o, $other] = [$this->createTenantWithOwner(), $this->createTenantWithOwner()];
        $this->connect($o);
        $contact = Contact::admin()->create(['tenantId' => $o['tenant']->id, 'kind' => 'PERSON', 'name' => 'Maria', 'createdById' => $o['user']->id]);
        $o['client']->put('/drive/folder', ['contactId' => $contact->id, 'folderId' => 'arquivoPdf'])->assertStatus(422);
        $o['client']->put('/drive/folder', ['contactId' => $contact->id, 'folderId' => 'pastaCliente'])->assertOk()->assertJsonPath('folder.name', 'Cliente');
        $o['client']->put('/drive/folder', ['contactId' => $contact->id])->assertOk()->assertJsonPath('folder.name', 'Maria');
        $this->assertSame(1, GoogleDriveFolder::admin()->where('contactId', $contact->id)->count());
        $other['client']->get('/drive/folder?contactId='.$contact->id)->assertStatus(404);
        $o['client']->del('/drive/folder', ['contactId' => $contact->id])->assertOk()->assertJson(['folder' => null]);
    }

    public function test_a_pasta_e_de_quem_edita_a_ficha_e_a_do_contato_nao_recebe_documento_de_processo_restrito(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $base = ['tenantId' => $o['tenant']->id, 'createdById' => $o['user']->id];
        $contact = Contact::admin()->create($base + ['kind' => 'PERSON', 'name' => 'Maria']);
        $matter = Matter::admin()->create($base + ['type' => 'CASE', 'title' => 'Inventário', 'responsibleId' => $o['user']->id]);
        $o['client']->put('/drive/folder', ['contactId' => $contact->id, 'folderId' => 'pastaCliente'])->assertOk();

        $member = $this->addMember($o['tenant']->id, 'COLLABORATOR')['client'];
        $member->get('/drive/folder?contactId='.$contact->id)->assertOk()->assertJson(['folder' => ['name' => 'Cliente'], 'canEdit' => false]);
        $member->put('/drive/folder', ['contactId' => $contact->id])->assertStatus(403);
        $member->del('/drive/folder', ['contactId' => $contact->id])->assertStatus(403);

        $id = $o['client']->upload('/documents', 'files', "%PDF-1.7\n%%EOF", 'Partilha.pdf', ['description' => 'Partilha', 'matterId' => $matter->id, 'contactId' => $contact->id])->assertCreated()->json('0.id');
        $folder = static fn () => $o['client']->post('/drive/files', ['documentId' => $id])->assertOk()->json('folder');
        $this->assertSame('Cliente', $folder());
        foreach ([['visibility' => 'PRIVATE'], ['visibility' => 'PUBLIC', 'judicialSecrecy' => true]] as $restricted) {
            Matter::admin()->where('id', $matter->id)->update($restricted);
            $this->assertNull($folder());
        }
        $o['client']->put('/drive/folder', ['matterId' => $matter->id, 'folderId' => 'pastaCliente'])->assertOk();
        $this->assertSame('Cliente', $folder());
    }

    public function test_desconectar_apaga_os_tokens(): void
    {
        [$o, $other] = [$this->createTenantWithOwner(), $this->createTenantWithOwner()];
        $email = self::uid(8).'@exemplo.com.br';
        $this->connect($o, $email);
        $this->connect($other, $email);
        // A mesma conta serve a outro escritório: retirar o acesso no Google derrubaria os dois.
        $o['client']->del('/drive/connection')->assertOk()->assertJson(['connected' => false]);
        $this->assertSame(0, GoogleDriveConnection::admin()->where('tenantId', $o['tenant']->id)->count());
        $this->assertSame([], $this->sent);
        $other['client']->del('/drive/connection')->assertOk()->assertJson(['connected' => false]);
        $this->assertStringEndsWith('/revoke', end($this->sent)->url());
    }

    public function test_painel_liga_so_com_o_client_id_e_o_segredo(): void
    {
        config(['orvya.google_drive.client_id' => null, 'orvya.google_drive.client_secret' => null]);
        $o = $this->createTenantWithOwner();
        $sa = $this->createSuperAdmin()['client'];
        $sa->put('/superadmin/integrations/google-drive/enabled', ['enabled' => true])->assertStatus(422)->assertJsonPath('error.code', 'GOOGLE_NOT_CONFIGURED');
        $saved = $sa->put('/superadmin/integrations/google-drive', ['enabled' => true, 'clientId' => 'orvya.apps.googleusercontent.com', 'clientSecret' => 'segredo'])
            ->assertOk()->assertJson(['source' => 'db', 'active' => true, 'secretMasked' => '••••redo']);
        $this->assertStringNotContainsString('segredo', $saved->getContent());
        $o['client']->get('/drive/status')->assertJson(['enabled' => true, 'connected' => false]);
        $sa->del('/superadmin/integrations/google-drive')->assertOk()->assertJson(['source' => null, 'active' => false]);
        $o['client']->get('/drive/status')->assertJson(['enabled' => false]);
    }

    public function test_guarda_um_documento_inexistente_responde_404(): void
    {
        $o = $this->createTenantWithOwner();
        $this->connect($o);
        $o['client']->post('/drive/files', ['documentId' => 'nao-existe'])->assertStatus(404);
        $o['client']->post('/drive/files', [])->assertStatus(422);
        $this->assertSame(0, Document::admin()->where('tenantId', $o['tenant']->id)->count());
    }
}
