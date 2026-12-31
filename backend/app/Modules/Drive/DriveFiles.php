<?php

namespace App\Modules\Drive;

use App\Core\Errors\Errors;
use App\Core\Http\Http;
use App\Core\Services\AuditService;
use App\Modules\Documents\DocumentsService;
use App\Modules\Documents\Files;
use Symfony\Component\HttpFoundation\Response;

class DriveFiles extends CloudFiles
{
    /** Documentos do próprio Google não têm arquivo: saem no formato do Office ou em PDF. */
    private const EXPORT = [
        'application/vnd.google-apps.document' => ['docx', Http::DOCX],
        'application/vnd.google-apps.spreadsheet' => ['xlsx', Http::XLSX],
        'application/vnd.google-apps.presentation' => ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
        'application/vnd.google-apps.drawing' => ['pdf', Http::PDF],
    ];

    public function __construct(DriveConnections $connections, DocumentsService $documents, AuditService $audit)
    {
        parent::__construct($connections, $documents, $audit);
    }

    public function download(string $id, bool $pdf): Response
    {
        /** @var DriveClient $drive */
        $drive = $this->connections->client();
        $f = $drive->file($id);
        $name = Files::fixFileName((string) ($f['name'] ?? 'arquivo'));
        $mime = (string) ($f['mimeType'] ?? '');
        if (str_starts_with($mime, 'application/vnd.google-apps.')) {
            $as = self::EXPORT[$mime] ?? throw Errors::rule('DRIVE_UNSUPPORTED', "«{$name}» não é um arquivo que possa ser trazido. Guarde o link dele nos documentos.");
            [$ext, $target] = $pdf ? ['pdf', Http::PDF] : $as;

            return self::send($drive->export($id, $target), "$name.$ext", $target);
        }
        if (($f['capabilities']['canDownload'] ?? true) === false) {
            throw Errors::forbidden("O dono de «{$name}» não permite baixar o arquivo.", 'DRIVE_FORBIDDEN');
        }
        self::fits($name, (int) ($f['size'] ?? 0));

        return self::send($drive->download($id), $name, $mime);
    }
}
