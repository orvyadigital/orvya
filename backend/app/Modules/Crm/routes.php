<?php

use App\Modules\Crm\CrmController as C;
use Illuminate\Support\Facades\Route;

Route::get('crm/board', [C::class, 'board']);
Route::get('crm/stages', [C::class, 'stages']);
Route::post('crm/stages', [C::class, 'createStage']);
Route::patch('crm/stages/reorder', [C::class, 'reorderStages']);
Route::put('crm/stages/{id}', [C::class, 'updateStage']);
Route::delete('crm/stages/{id}', [C::class, 'removeStage']);
Route::get('crm/stages/{id}/activities', [C::class, 'column']);
Route::post('crm/activities/{id}/move', [C::class, 'move']);
