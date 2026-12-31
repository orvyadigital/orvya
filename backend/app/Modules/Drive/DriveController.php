<?php

namespace App\Modules\Drive;

use App\Core\Context\Ctx;
use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\PublicRoute;
use App\Core\Http\Controller;
use App\Core\Services\RateLimitService;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\RedirectResponse;

/** Google Drive no app: a conexão de cada pessoa, os arquivos e a pasta dos cadastros. */
class DriveController extends Controller
{
    public function __construct(private DriveConnections $connections, private DriveFiles $files, private RateLimitService $rate) {}

    private function limit(string $what, int $max): void
    {
        $this->rate->hit("drive:$what:".Ctx::userId(), $max, 600);
    }

    public function status()
    {
        return $this->connections->status();
    }

    #[HttpCode(200)]
    public function connect()
    {
        return $this->connections->start();
    }

    /** Volta da janela do Google. Pública: a sessão vem do cookie e é conferida contra a tentativa. */
    #[PublicRoute]
    public function callback(Request $request)
    {
        return new RedirectResponse(rtrim((string) config('orvya.app_url'), '/').$this->connections->callback($request->query->all()), 302, [
            'Cache-Control' => 'no-store', 'Referrer-Policy' => 'no-referrer', 'Cross-Origin-Opener-Policy' => 'unsafe-none',
        ]);
    }

    #[HttpCode(200)]
    public function disconnect()
    {
        return $this->connections->disconnect();
    }

    #[HttpCode(200)]
    public function picker()
    {
        $this->limit('picker', 120);

        return $this->connections->picker();
    }

    public function download(string $id)
    {
        $this->limit('download', 200);

        return $this->files->download($this->param(Schemas::driveId(), $id), $this->query(Schemas::download())['format'] === 'pdf');
    }

    #[HttpCode(200)]
    public function save()
    {
        $this->limit('save', 100);

        return $this->files->save($this->body(Schemas::save()));
    }

    public function folder()
    {
        return $this->files->folder($this->query(Schemas::target()));
    }

    #[HttpCode(200)]
    public function setFolder()
    {
        $this->limit('folder', 60);

        return $this->files->setFolder($this->body(Schemas::folder()));
    }

    #[HttpCode(200)]
    public function removeFolder()
    {
        return $this->files->removeFolder($this->body(Schemas::target()));
    }
}
