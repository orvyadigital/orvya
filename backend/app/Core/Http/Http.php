<?php

namespace App\Core\Http;

use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Respostas de arquivo e carimbos de nome, como `core/http.ts`. */
final class Http
{
    public const PDF = 'application/pdf';

    public const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    public const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    public const CSV = 'text/csv; charset=utf-8';

    public const ICS = 'text/calendar; charset=utf-8';

    /** Envia um arquivo gerado (PDF/XLSX/DOCX/CSV) com nome seguro. */
    public static function sendFile(string $buffer, string $fileName, string $contentType): Response
    {
        return new Response($buffer, 200, [
            'Content-Type' => $contentType,
            'Content-Disposition' => "attachment; filename*=UTF-8''".rawurlencode($fileName),
            'Content-Length' => (string) strlen($buffer),
        ]);
    }

    /** Envia em pedaços um arquivo grande demais para a memória. @param iterable<string> $chunks */
    public static function streamFile(iterable $chunks, int $size, string $fileName, string $contentType): StreamedResponse
    {
        return new StreamedResponse(static function () use ($chunks) {
            set_time_limit(0);
            foreach ($chunks as $chunk) {
                echo $chunk;
                if (connection_aborted()) {
                    break;
                }
                flush();
            }
        }, 200, [
            'Content-Type' => $contentType,
            'Content-Disposition' => "attachment; filename*=UTF-8''".rawurlencode($fileName),
            'Content-Length' => (string) $size,
            'Cache-Control' => 'private, no-store',
        ]);
    }

    public static function stamp(): string
    {
        return gmdate('Ymd-Hi');
    }
}
