<?php

namespace App\Modules\Drive;

use App\Core\Shared\Schemas\Common;
use App\Core\Validation\Schema;
use App\Core\Validation\Z;

final class Schemas
{
    /** ID de arquivo ou pasta: os do OneDrive pessoal têm `!`, os do Dropbox começam com `id:` e os do Box são números. */
    private const ITEM_ID = '/^[A-Za-z0-9_-][A-Za-z0-9_.!:-]{0,199}$/D';

    public static function itemId(): Schema
    {
        return Z::string()->regex(self::ITEM_ID, 'Arquivo inválido.');
    }

    public static function download(): Schema
    {
        return Z::object(['format' => Z::enum(['office', 'pdf'])->default('office')]);
    }

    /** Janela de escolha: uma pasta (sem ela, a raiz), a pesquisa ou a página seguinte. */
    public static function browse(): Schema
    {
        return Z::object([
            'folderId' => self::itemId()->optional()->nullable(), 'q' => Z::string()->trim()->max(100)->optional()->nullable(), 'next' => Z::string()->max(8000)->optional()->nullable(),
        ]);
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
        return Z::object(['matterId' => Common::optId(), 'contactId' => Common::optId(), 'consultationId' => Common::optId(), 'folderId' => self::itemId()->optional()->nullable()]);
    }

    /** Aplicativo no Dropbox ou no Box (Super Admin): segredo vazio mantém o salvo. */
    public static function keyPair(): Schema
    {
        return Z::object([
            'enabled' => Z::boolean(),
            'clientId' => Z::string()->trim()->regex('/^[a-z0-9]{10,64}$/iD', 'O Client ID só tem letras e números.'),
            'clientSecret' => Z::string()->trim()->max(300)->optional()->nullable(),
        ]);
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
}
