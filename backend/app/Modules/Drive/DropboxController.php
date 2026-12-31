<?php

namespace App\Modules\Drive;

use App\Core\Services\RateLimitService;

class DropboxController extends CloudController
{
    public function __construct(DropboxConnections $connections, DropboxFiles $files, RateLimitService $rate)
    {
        parent::__construct($connections, $files, $rate);
    }
}
