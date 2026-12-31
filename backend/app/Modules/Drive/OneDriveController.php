<?php

namespace App\Modules\Drive;

use App\Core\Services\RateLimitService;

class OneDriveController extends CloudController
{
    public function __construct(OneDriveConnections $connections, OneDriveFiles $files, RateLimitService $rate)
    {
        parent::__construct($connections, $files, $rate);
    }
}
