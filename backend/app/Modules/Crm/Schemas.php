<?php

namespace App\Modules\Crm;

use App\Core\Shared\Enums;
use App\Core\Shared\Schemas\Activities;
use App\Core\Validation\Schema;
use App\Core\Validation\Z;
use App\Modules\Tags\Schemas as Tags;

/** Validação do quadro do CRM e das fases dele. */
final class Schemas
{
    /** Fases por escritório: cada uma é uma coluna do quadro. */
    public const MAX_STAGES = 20;

    public const DUE = ['TODAY', 'OVERDUE', 'UPCOMING'];

    public const SORTS = ['dueDate', 'priority', 'title', 'createdAt'];

    public static function stage(): Schema
    {
        return Z::object([
            'name' => Z::string('Obrigatório')->trim()->min(1, 'Obrigatório')->max(40, 'Máximo de 40 caracteres'),
            // A mesma paleta das etiquetas: as famílias de cor da marca.
            'color' => Z::enum(Tags::COLORS, 'Escolha a cor'),
        ]);
    }

    /** A situação da fase só se escolhe na criação: mudá-la depois tiraria da coluna as atividades que estão nela. */
    public static function stageCreate(): Schema
    {
        return self::stage()->extend(['status' => Z::enum(Enums::ACTIVITY_STATUSES, 'Escolha a situação')->default('OPEN')]);
    }

    public static function reorder(): Schema
    {
        return Z::object(['ids' => Z::array(Z::string()->min(1))->min(1)->max(self::MAX_STAGES)]);
    }

    public static function move(): Schema
    {
        return Z::object([
            'stageId' => Z::string('Escolha o status')->min(1, 'Escolha o status'),
            'result' => Z::string()->trim()->max(5000, 'Use até 5.000 caracteres.')->optional(),
        ]);
    }

    public static function boardQuery(): Schema
    {
        return Z::object([
            'types' => Activities::csvList()->pipe(Z::array(Z::enum(Enums::ACTIVITY_TYPES))->optional()),
            'people' => Activities::csvList(),
            'roles' => Activities::csvList(),
            'q' => Z::string()->optional(),
            'priority' => Z::coerceNumber()->int()->min(0)->max(3)->optional(),
            'due' => Z::enum(self::DUE)->optional(),
            'sort' => Z::string()->optional(),
            'limit' => Z::coerceNumber()->int()->min(1)->max(100)->default(25),
        ]);
    }

    public static function columnQuery(): Schema
    {
        return self::boardQuery()->extend(['cursor' => Z::string()->optional()]);
    }
}
