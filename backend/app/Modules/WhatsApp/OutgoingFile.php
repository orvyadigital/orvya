<?php

namespace App\Modules\WhatsApp;

use App\Core\Errors\Errors;

/** Arquivo aceito pelo WhatsApp: o tipo vem do conteúdo (e da extensão, nos documentos), nunca do que o navegador diz. */
final class OutgoingFile
{
    public const MAX_BYTES = 25 * 1024 * 1024;

    private const DOCUMENTS = [
        'pdf' => 'application/pdf', 'doc' => 'application/msword', 'xls' => 'application/vnd.ms-excel', 'ppt' => 'application/vnd.ms-powerpoint',
        'docx' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'pptx' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'txt' => 'text/plain', 'csv' => 'text/plain',
    ];

    private const MB = 1024 * 1024;

    /** @param 'image'|'video'|'audio'|'document' $type */
    private function __construct(public readonly string $type, public readonly string $mime, public readonly string $name, public readonly string $bytes) {}

    public static function from(string $bytes, string $name, string $field = 'file'): self
    {
        $size = strlen($bytes);
        if ($size === 0) {
            throw Errors::field($field, 'O arquivo está vazio.');
        }
        if ($size > self::MAX_BYTES) {
            throw Errors::field($field, 'O arquivo passa de 25 MB.');
        }
        $name = mb_substr(trim((string) preg_replace('/[\x00-\x1F\x7F]+/u', '', basename(str_replace('\\', '/', $name)))), 0, 200) ?: 'arquivo';
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        $mime = (string) (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes);
        if (in_array($mime, ['image/jpeg', 'image/png'], true)) {
            return self::limited('image', $mime, $name, $bytes, 5, 'A imagem passa de 5 MB, o limite do WhatsApp.', $field);
        }
        if (in_array($mime, ['video/mp4', 'video/3gpp'], true) && ! in_array($ext, ['m4a', 'aac'], true)) {
            return self::limited('video', $mime, $name, $bytes, 16, 'O vídeo passa de 16 MB, o limite do WhatsApp.', $field);
        }
        $audio = match (true) {
            $mime === 'audio/mpeg' => 'audio/mpeg',
            in_array($mime, ['audio/x-m4a', 'audio/mp4', 'video/mp4'], true) => 'audio/mp4',
            in_array($mime, ['audio/aac', 'audio/x-hx-aac-adts'], true) => 'audio/aac',
            $mime === 'audio/amr' => 'audio/amr',
            in_array($mime, ['audio/ogg', 'application/ogg'], true) => 'audio/ogg',
            default => null,
        };
        if ($audio !== null) {
            return self::limited('audio', $audio, $name, $bytes, 16, 'O áudio passa de 16 MB, o limite do WhatsApp.', $field);
        }
        $document = self::DOCUMENTS[$ext] ?? null;
        $matches = match ($ext) {
            'pdf' => $mime === 'application/pdf',
            'docx', 'xlsx', 'pptx' => str_starts_with($bytes, "PK\x03\x04"),
            'doc', 'xls', 'ppt' => str_starts_with($bytes, "\xD0\xCF\x11\xE0"),
            'txt', 'csv' => ! str_contains($bytes, "\0"),
            default => false,
        };
        if ($document === null || ! $matches) {
            throw Errors::field($field, 'O WhatsApp não aceita este arquivo. Envie PDF, Word, Excel, PowerPoint, texto, foto (JPG ou PNG), vídeo MP4 ou áudio.');
        }

        return new self('document', $document, $name, $bytes);
    }

    private static function limited(string $type, string $mime, string $name, string $bytes, int $mb, string $message, string $field): self
    {
        if (strlen($bytes) > $mb * self::MB) {
            throw Errors::field($field, $message);
        }

        /** @var 'image'|'video'|'audio' $type */
        return new self($type, $mime, $name, $bytes);
    }
}
