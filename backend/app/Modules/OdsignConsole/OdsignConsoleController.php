<?php

namespace App\Modules\OdsignConsole;

use App\Core\Context\Ctx;
use App\Core\Errors\AppError;
use App\Core\Errors\Errors;
use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\RequirePlatform;
use App\Core\Http\Attributes\RequirePlatformAreas;
use App\Core\Http\Controller;
use App\Core\Http\UploadFile;
use App\Core\Services\AuditService;
use App\Core\Services\RateLimitService;
use App\Core\Shared\Permissions;
use App\Core\Validation\Z;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

/**
 * Super Admin › ODSign. O acesso soma os dois lados: aqui, a permissão e a área do painel (AREAS); lá, os módulos da pessoa.
 * Sem área no atributo, qualquer pessoa da plataforma entra, e a área de cada caminho é conferida em `allow`.
 */
#[RequirePlatformAreas]
class OdsignConsoleController extends Controller
{
    /**
     * Área do painel de cada parte do Superadmin do ODSign: o começo do caminho ou, quando difere dele, os dois primeiros
     * trechos. `null` é de qualquer pessoa da plataforma. O que não está aqui não passa.
     */
    public const AREAS = [
        '' => 'PLATFORM',
        'contas' => 'CLIENTS', 'usuarios' => 'CLIENTS', 'equipe' => 'CLIENTS', 'links-curtos' => 'CLIENTS', 'buscar' => 'CLIENTS',
        'planos' => 'BILLING', 'funcionalidades' => 'BILLING', 'cobrancas' => 'BILLING', 'origem' => 'BILLING',
        'integracoes' => 'PLATFORM', 'atendimento' => 'PLATFORM', 'whatsapp' => 'PLATFORM', 'sms' => 'PLATFORM',
        'atividades' => 'PLATFORM', 'configuracoes' => 'PLATFORM', 'sistema/configuracoes' => 'PLATFORM',
        // O Sistema de lá: a página (`dashboard`) e as ações.
        'dashboard' => 'OPERATIONS', 'sistema' => 'OPERATIONS',
        // Os avisos da própria pessoa: lá, cada um só recebe os das áreas dele.
        'avisos' => null,
    ];

    /** Quem cuida das cobranças também procura a conta pelo nome, no filtro e nos cadastros. */
    private const ALSO = ['buscar' => 'BILLING'];

    /** Cobrança no cartão guardado da conta: a de uma fatura do uso ou a de tudo o que ela deve. */
    private const CARD_CHARGE = '#^cobrancas/.+/cobrar$#D';

    private const FILE_FIELDS = ['certificate' => 1, 'logo' => 1, 'favicon' => 1];

    public function __construct(private OdsignConsole $odsign, private RateLimitService $rate) {}

    #[RequirePlatform('platform.read')]
    public function show()
    {
        return $this->odsign->view();
    }

    #[RequirePlatform('platform.write')]
    #[RequirePlatformAreas('PLATFORM')]
    public function save()
    {
        $this->rate->hit('sa:sensitive:'.Ctx::userId(), 10, 600);
        $data = (array) $this->body(Z::object([
            'keyId' => Z::string()->trim()->regex('/^[A-Za-z0-9_-]{6,80}$/D', 'Copie o código como o ODSign mostrou.'),
            'secret' => Z::string()->trim()->regex('/^[A-Za-z0-9_-]{20,200}$/D', 'Copie o segredo como o ODSign mostrou.'),
        ]));
        $this->odsign->saveKey($data['keyId'], $data['secret']);

        return $this->odsign->view();
    }

    #[RequirePlatform('platform.write')]
    #[RequirePlatformAreas('PLATFORM')]
    public function remove()
    {
        $this->odsign->removeKey();

        return $this->odsign->view();
    }

    /** O que a pessoa informa para entrar com a conta do ODSign. */
    #[RequirePlatform('platform.read')]
    #[HttpCode(200)]
    public function signInAsks()
    {
        $this->rate->hit('odsign-console:sign-in:'.Ctx::userId(), 20, 600);

        return $this->odsign->read('POST', '/entrar/pedir', [], $this->email());
    }

    #[RequirePlatform('platform.read')]
    #[HttpCode(200)]
    public function signInCode()
    {
        $this->rate->hit('odsign-console:sign-in:'.Ctx::userId(), 20, 600);

        return $this->odsign->read('POST', '/entrar/codigo', [], $this->email());
    }

    #[RequirePlatform('platform.read')]
    #[HttpCode(200)]
    public function signIn()
    {
        $this->rate->hit('odsign-console:sign-in:'.Ctx::userId(), 20, 600);
        $proof = $this->proof();
        $this->odsign->signIn($this->email(), $proof['password'] ?? null, $proof['code'] ?? null);

        return $this->odsign->view();
    }

    #[RequirePlatform('platform.read')]
    public function signOut()
    {
        $this->odsign->signOut();

        return $this->odsign->view();
    }

    /** "Confirme que é você", com a senha ou o código do ODSign, antes de uma ação sensível. */
    #[RequirePlatform('platform.read')]
    #[HttpCode(200)]
    public function confirm()
    {
        $this->rate->hit('odsign-console:confirm:'.Ctx::userId(), 20, 600);
        $proof = $this->proof();

        return $this->odsign->read('POST', '/confirmar', ['password' => $proof['password'] ?? null, 'code' => $proof['code'] ?? null]);
    }

    #[RequirePlatform('platform.read')]
    #[HttpCode(200)]
    public function confirmCode()
    {
        $this->rate->hit('odsign-console:confirm:'.Ctx::userId(), 20, 600);

        return $this->odsign->read('POST', '/confirmar/codigo', []);
    }

    /** Endereço que abre o app do ODSign como a pessoa, só para consulta. */
    #[RequirePlatform('platform.impersonate.readonly')]
    #[RequirePlatformAreas('CLIENTS')]
    #[HttpCode(200)]
    public function impersonate(string $user)
    {
        $data = (array) $this->body(Z::object(['reason' => Z::string()->trim()->max(300)->optional()->nullable()]));
        abort_unless(ctype_digit($user), 404);
        $result = $this->odsign->read('POST', "/acessar-como/$user", ['reason' => $data['reason'] ?? null]);
        $this->log('acessar-como', $user);

        return $result;
    }

    /** Avisos do sino, os informados ou todos: só tira do contador da própria pessoa, então vale também para quem só consulta. */
    #[RequirePlatform('platform.read')]
    #[HttpCode(200)]
    public function readNotices()
    {
        $data = (array) $this->body(Z::object(['ids' => Z::array(Z::number()->int()->positive())->max(100)->optional()]));

        return $this->forward('POST', 'avisos/lidos', isset($data['ids']) ? ['ids' => $data['ids']] : []);
    }

    #[RequirePlatform('platform.read')]
    public function data(string $path = '')
    {
        $this->allow($path);

        return $this->forward('GET', $path);
    }

    #[RequirePlatform('platform.write')]
    #[HttpCode(200)]
    public function change(string $path = '')
    {
        $this->allow($path);
        $request = request();
        $files = $this->files($request);
        $body = (array) self::rawBody($request);
        // Uma por vez, de quem for: a mesma fatura chega ao cartão por mais de um caminho.
        $charge = preg_match(self::CARD_CHARGE, $path) ? Cache::lock('odsign-console:card-charge', 300) : null;
        if ($charge && ! $charge->get()) {
            throw Errors::conflict('ODSIGN_CHARGE_IN_PROGRESS', 'Já há uma cobrança no cartão em andamento no ODSign. Aguarde alguns minutos e confira a fatura antes de cobrar de novo.');
        }
        try {
            $result = $this->forward($request->method(), $path, $files ? $body + ['_files' => $files] : $body);
        } catch (AppError $e) {
            if ($e->status === 502) {
                // A trava da cobrança fica até vencer: sem a confirmação, o cartão ainda pode ser debitado lá.
                throw Errors::upstream('O ODSign não confirmou este pedido, que pode ter sido atendido. Confira a situação antes de repetir.');
            }
            $charge?->release();
            throw $e;
        }
        $charge?->release();
        $this->log($request->method(), $path);

        return $result;
    }

    private function allow(string $path): void
    {
        // O caminho é decodificado de novo do outro lado: com estes sinais, a área conferida aqui não seria a aberta lá.
        if (preg_match('/[%?#\\\\\x00-\x1F\x7F]/', $path)) {
            throw Errors::notFound();
        }
        $parts = explode('/', $path);
        $part = array_key_exists($two = implode('/', array_slice($parts, 0, 2)), self::AREAS) ? $two : $parts[0];
        if (! array_key_exists($part, self::AREAS) || array_intersect($parts, ['.', '..'])) {
            throw Errors::notFound();
        }
        if (! ($area = self::AREAS[$part])) {
            return;
        }
        $ctx = Ctx::get();
        $actor = ['platformAreas' => $ctx->platformAreas ?? [], 'isPrimarySuperAdmin' => (bool) $ctx->isPrimarySuperAdmin];
        // O início de lá junta as áreas: quem não vê a Plataforma não o abre.
        if (! Permissions::hasPlatformArea($actor, $area) && ! (isset(self::ALSO[$part]) && Permissions::hasPlatformArea($actor, self::ALSO[$part]))) {
            throw Errors::forbidden('Você não tem acesso a esta área do painel.');
        }
    }

    /** @param  array<string, mixed>|null  $body */
    private function forward(string $method, string $path, ?array $body = null): Response
    {
        $r = $this->odsign->call($method, '/superadmin'.($path === '' ? '' : '/'.implode('/', array_map(rawurlencode(...), explode('/', $path)))),
            $body, (string) request()->server->get('QUERY_STRING', ''));
        $this->odsign->check($r);
        // Só o que descreve o conteúdo volta ao navegador; arquivo nunca abre como página do painel.
        $headers = array_filter(['Content-Type' => $r->header('Content-Type'), 'Content-Disposition' => $r->header('Content-Disposition')]);
        if (! str_contains($r->header('Content-Type'), 'json') && ! preg_match('#^image/(png|jpe?g|webp|gif)\b#', $r->header('Content-Type'))) {
            $headers['Content-Disposition'] = str_starts_with($r->header('Content-Disposition'), 'attachment') ? $r->header('Content-Disposition') : 'attachment';
        }

        return new Response($r->body(), $r->status(), $headers + ['Cache-Control' => 'no-store, private', 'X-Content-Type-Options' => 'nosniff']);
    }

    /** @return array<string, array{name: string, data: string}> os arquivos do formulário, no corpo assinado */
    private function files(Request $request): array
    {
        UploadFile::expect($request, self::FILE_FIELDS);
        $out = [];
        foreach (array_keys(self::FILE_FIELDS) as $field) {
            if ($file = UploadFile::from($request, $field, 2 * 1024 * 1024)) {
                $out[$field] = ['name' => $file->originalname, 'data' => base64_encode($file->buffer)];
            }
        }

        return $out;
    }

    private function email(): string
    {
        return mb_strtolower(((array) $this->body(Z::object(['email' => Z::string()->trim()->email('Informe um e-mail válido.')->max(190)])))['email']);
    }

    /** @return array{password?: ?string, code?: ?string} */
    private function proof(): array
    {
        return (array) $this->body(Z::object([
            'password' => Z::string()->max(200)->optional()->nullable(), 'code' => Z::string()->trim()->max(20)->optional()->nullable(),
        ]));
    }

    /** O detalhe fica nas Atividades do ODSign; aqui, quem mexeu e em quê, sem os dados enviados. */
    private function log(string $method, string $path): void
    {
        app(AuditService::class)->log(['action' => 'odsignConsole.change', 'entity' => 'ODSign', 'entityId' => mb_substr($path, 0, 190), 'tenantId' => null, 'after' => ['pedido' => $method]]);
    }
}
