<?php

namespace App\Modules\Auth;

use App\Core\Http\Attributes\AllowReadOnly;
use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\NoTenant;
use App\Core\Http\Attributes\PublicRoute;
use App\Core\Http\Controller;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

/** Login com a Microsoft (OpenID Connect, escopos `openid email profile`). */
class MicrosoftAuthController extends Controller
{
    public function __construct(private MicrosoftAuthService $microsoft) {}

    /** Botão da Microsoft: grava o estado (state, nonce e PKCE) e redireciona. */
    #[PublicRoute]
    public function start(Request $request)
    {
        $q = Schemas::microsoftStart()->safeParse($request->query->all());
        $url = $q['success'] ? $this->microsoft->start($request, $q['data']) : $this->microsoft->appUrl('/login?erroMicrosoft=falhou');

        return new RedirectResponse($url, 302, ['Cache-Control' => 'no-store']);
    }

    /** URI de redirecionamento do aplicativo no Microsoft Entra: `<APP_URL>/api/v1/auth/microsoft/callback`. */
    #[PublicRoute]
    public function callback(Request $request)
    {
        $url = $this->microsoft->callback($request, $request->query->all());

        return new RedirectResponse($url, 302, ['Cache-Control' => 'no-store', 'Referrer-Policy' => 'no-referrer']);
    }

    #[PublicRoute]
    public function signupInfo(Request $request)
    {
        return $this->microsoft->signupInfo($request);
    }

    #[PublicRoute]
    #[HttpCode(201)]
    public function signup(Request $request)
    {
        return $this->microsoft->signup($request, $this->body(Schemas::googleSignup()));
    }

    /** Meu perfil › Identificação: devolve o endereço da Microsoft para conectar a conta. */
    #[NoTenant]
    #[AllowReadOnly]
    #[HttpCode(200)]
    public function link()
    {
        return $this->microsoft->startLink($this->body(Schemas::googlePassword())['password']);
    }

    #[NoTenant]
    #[AllowReadOnly]
    #[HttpCode(204)]
    public function unlink()
    {
        $this->microsoft->unlink($this->body(Schemas::googlePassword())['password']);
    }
}
