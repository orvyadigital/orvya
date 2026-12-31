<?php

namespace App\Modules\Drive;

use App\Core\Errors\Errors;
use App\Core\Http\Http;
use App\Modules\Documents\Files;
use Symfony\Component\HttpFoundation\Response;

/** Arquivos escolhidos no Dropbox e no Box: vêm como são, ou em PDF, convertidos pelo próprio serviço, quando a tela precisa. */
trait BringsFiles
{
    public function download(string $id, bool $pdf): Response
    {
        /** @var DropboxClient|BoxClient $drive */
        $drive = $this->connections->client();
        $f = $drive->file($id);
        $name = Files::fixFileName($f['name'] !== '' ? $f['name'] : 'arquivo');
        self::fits($name, $f['size']);
        if ($pdf && ! str_ends_with(mb_strtolower($name), '.pdf')) {
            $service = $this->connections::NAME;
            $bytes = $drive->pdf($id) ?? throw Errors::rule('DRIVE_EXPORT_TOO_LARGE', "O $service não converteu «{$name}» em PDF. Salve-o em PDF no $service e escolha o PDF.");

            return self::send($bytes, preg_replace('/\.[^.]+$/u', '', $name).'.pdf', Http::PDF);
        }

        return self::send($drive->download($id), $name, $f['mimeType']);
    }
}
