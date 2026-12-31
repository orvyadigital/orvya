<?php

namespace App\Modules\Drive;

use App\Core\Shared\Schemas\Common;
use App\Core\Validation\Schema;
use App\Core\Validation\Z;

final class Schemas
{
    /** ID de arquivo ou pasta do Google Drive. */
    private const DRIVE_ID = '/^[A-Za-z0-9_-]{5,200}$/D';

    public static function driveId(): Schema
    {
        return Z::string()->regex(self::DRIVE_ID, 'Arquivo do Google Drive inválido.');
    }

    public static function download(): Schema
    {
        return Z::object(['format' => Z::enum(['office', 'pdf'])->default('office')]);
    }

    public static function save(): Schema
    {
        return Z::object([
            'documentId' => Common::optId(), 'envelopeId' => Common::optId(),
            'kind' => Z::enum(['signed', 'original', 'package', 'final', 'certificate', 'timestamp'])->optional(),
        ])->refine(static fn ($v) => ! empty($v['documentId']) !== ! empty($v['envelopeId']), 'Escolha um documento ou um envelope.');
    }

    public static function target(): Schema
    {
        return Z::object(['matterId' => Common::optId(), 'contactId' => Common::optId(), 'consultationId' => Common::optId()]);
    }

    public static function folder(): Schema
    {
        return Z::object(['matterId' => Common::optId(), 'contactId' => Common::optId(), 'consultationId' => Common::optId(), 'folderId' => self::driveId()->optional()->nullable()]);
    }

    /** Aplicativo no Google Cloud (Super Admin): segredos vazios mantêm os salvos. */
    public static function platform(): Schema
    {
        return Z::object([
            'enabled' => Z::boolean(),
            'clientId' => Z::string()->trim()->max(300)->regex('/^[\w.-]+\.apps\.googleusercontent\.com$/D', 'O Client ID termina em .apps.googleusercontent.com.'),
            'clientSecret' => Z::string()->trim()->max(300)->optional()->nullable(),
            'apiKey' => Z::string()->trim()->max(200)->optional()->nullable(),
            'projectNumber' => Z::string()->trim()->regex('/^\d{6,20}$/D', 'O número do projeto só tem algarismos.'),
        ]);
    }

    public static function enabled(): Schema
    {
        return Z::object(['enabled' => Z::boolean()]);
    }
}
