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

    /** Uma página da janela de escolha. Por POST: a pesquisa não fica nos registros de acesso. */
    #[HttpCode(200)]
    public function browse()
    {
        $this->limit('browse', 600);

        return $this->drive->browse($this->body(Schemas::browse()));
    }
}
