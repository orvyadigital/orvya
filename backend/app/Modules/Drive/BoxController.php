<?php

namespace App\Modules\Drive;

use App\Core\Services\RateLimitService;

class BoxController extends CloudController
{
    public function __construct(BoxConnections $connections, BoxFiles $files, RateLimitService $rate)
    {
        parent::__construct($connections, $files, $rate);
    }
}
