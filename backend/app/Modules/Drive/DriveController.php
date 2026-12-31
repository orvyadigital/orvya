<?php

namespace App\Modules\Drive;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Services\RateLimitService;

class DriveController extends CloudController
{
    public function __construct(private DriveConnections $drive, DriveFiles $files, RateLimitService $rate)
    {
        parent::__construct($drive, $files, $rate);
    }

    #[HttpCode(200)]
    public function picker()
    {
        $this->limit('picker', 120);

        return $this->drive->picker();
    }
}
