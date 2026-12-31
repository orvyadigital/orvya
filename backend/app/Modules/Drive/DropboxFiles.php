<?php

namespace App\Modules\Drive;

use App\Core\Services\AuditService;
use App\Models\DropboxFolder;
use App\Modules\Documents\DocumentsService;

class DropboxFiles extends CloudFiles
{
    use BringsFiles;

    protected const FOLDER = DropboxFolder::class;

    public function __construct(DropboxConnections $connections, DocumentsService $documents, AuditService $audit)
    {
        parent::__construct($connections, $documents, $audit);
    }
}
