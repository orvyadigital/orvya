<?php

namespace App\Modules\Drive;

use App\Core\Services\AuditService;
use App\Models\BoxFolder;
use App\Modules\Documents\DocumentsService;

class BoxFiles extends CloudFiles
{
    use BringsFiles;

    protected const FOLDER = BoxFolder::class;

    public function __construct(BoxConnections $connections, DocumentsService $documents, AuditService $audit)
    {
        parent::__construct($connections, $documents, $audit);
    }
}
