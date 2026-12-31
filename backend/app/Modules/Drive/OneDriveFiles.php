<?php

namespace App\Modules\Drive;

use App\Core\Errors\Errors;
use App\Core\Http\Http;
use App\Core\Services\AuditService;
use App\Models\OneDriveFolder;
use App\Modules\Documents\DocumentsService;
use App\Modules\Documents\Files;
use Symfony\Component\HttpFoundation\Response;

class OneDriveFiles extends CloudFiles
{
    protected const FOLDER = OneDriveFolder::class;

    public function __construct(OneDriveConnections $connections, DocumentsService $documents, AuditService $audit)
    {
        parent::__construct($connections, $documents, $audit);
    }

    /** `$pdf`: a tela precisa de um PDF, e o arquivo é do Office. Quem converte é a Microsoft. */
    public function download(string $id, bool $pdf): Response
    {
        /** @var OneDriveClient $drive */
        $drive = $this->connections->client();
        $f = $drive->file($id);
        $name = Files::fixFileName((string) ($f['name'] ?? 'arquivo'));
        if (! isset($f['file']) || isset($f['malware'])) {
            throw Errors::rule('DRIVE_UNSUPPORTED', "«{$name}» não é um arquivo que possa ser trazido.");
        }
        if ($pdf && ! str_ends_with(mb_strtolower($name), '.pdf')) {
            $bytes = $drive->pdf($id) ?? throw Errors::rule('DRIVE_EXPORT_TOO_LARGE', "A Microsoft não converteu «{$name}» em PDF. Salve-o em PDF no OneDrive e escolha o PDF.");

            return self::send($bytes, preg_replace('/\.[^.]+$/u', '', $name).'.pdf', Http::PDF);
        }
        self::fits($name, (int) ($f['size'] ?? 0));

        return self::send($drive->download($f), $name, (string) ($f['file']['mimeType'] ?? ''));
    }
}
