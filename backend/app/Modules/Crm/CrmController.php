<?php

namespace App\Modules\Crm;

use App\Core\Http\Attributes\HttpCode;
use App\Core\Http\Controller;

/** CRM: o quadro das atividades por fase e o cadastro das fases. */
class CrmController extends Controller
{
    public function __construct(private BoardService $board, private StagesService $stages) {}

    public function board()
    {
        return $this->board->board($this->query(Schemas::boardQuery()));
    }

    public function column(string $id)
    {
        return $this->board->column($id, $this->query(Schemas::columnQuery()));
    }

    #[HttpCode(200)]
    public function move(string $id)
    {
        return $this->board->move($id, $this->body(Schemas::move()));
    }

    public function stages()
    {
        return $this->stages->list();
    }

    public function createStage()
    {
        return $this->stages->create($this->body(Schemas::stageCreate()));
    }

    public function updateStage(string $id)
    {
        return $this->stages->update($id, $this->body(Schemas::stage()));
    }

    public function reorderStages()
    {
        return $this->stages->reorder($this->body(Schemas::reorder())['ids']);
    }

    #[HttpCode(204)]
    public function removeStage(string $id)
    {
        $this->stages->remove($id);
    }
}
