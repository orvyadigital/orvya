<?php

namespace App\Modules\Drive;

use App\Core\Context\Ctx;
use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Attributes\PublicRoute;
use App\Core\Http\Controller;
use App\Core\Services\PersonalOauth;
use App\Core\Services\RateLimitService;
use Illuminate\Http\Request;

/** Google Drive, OneDrive, Dropbox ou Box no app: a conexão de cada pessoa, os arquivos e a pasta dos cadastros. */
abstract class CloudController extends Controller
{
    public function __construct(protected CloudConnections $connections, protected CloudFiles $files, private RateLimitService $rate) {}

    private function limit(string $what, int $max): void
    {
        $this->rate->hit($this->connections::AUDIT.":$what:".Ctx::userId(), $max, 600);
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

    /** Volta da janela do serviço. Pública: a sessão vem do cookie e é conferida contra a tentativa. */
    #[PublicRoute]
    public function callback(Request $request)
    {
        return PersonalOauth::redirect($this->connections->callback($request->query->all()));
    }

    #[HttpCode(200)]
    public function disconnect()
    {
        return $this->connections->disconnect();
    }

    /** Uma página da janela de escolha. Por POST: a pesquisa não fica nos registros de acesso. */
    #[HttpCode(200)]
    public function browse()
    {
        $this->limit('browse', 600);

        return $this->connections->browse($this->body(Schemas::browse()));
    }

    public function download(string $id)
    {
        $this->limit('download', 200);

        return $this->files->download($this->param(Schemas::itemId(), $id), $this->query(Schemas::download())['format'] === 'pdf');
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
