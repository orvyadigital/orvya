<?php

namespace App\Modules\FirstSteps;

use App\Core\Http\Controller;

/** Primeiros passos (docs/modulos/primeiros-passos.md): o cartão do menu lateral e a página. */
class FirstStepsController extends Controller
{
    public function __construct(private FirstStepsService $steps) {}

    public function summary()
    {
        return $this->steps->summary();
    }

    public function page()
    {
        return $this->steps->page();
    }
}
