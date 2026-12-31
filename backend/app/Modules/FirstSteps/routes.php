<?php

use App\Modules\FirstSteps\FirstStepsController as F;
use Illuminate\Support\Facades\Route;

Route::get('first-steps', [F::class, 'summary']);
Route::get('first-steps/page', [F::class, 'page']);
