<?php

namespace App\Modules\Drive;

use App\Core\Services\RateLimitService;

class DriveController extends CloudController
{
    public function __construct(DriveConnections $connections, DriveFiles $files, RateLimitService $rate)
    {
        parent::__construct($connections, $files, $rate);
    }
}
