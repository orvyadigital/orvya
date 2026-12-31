<?php

use App\Modules\Drive\DriveAdminController as A;
use App\Modules\Drive\DriveController as D;
use Illuminate\Support\Facades\Route;

Route::prefix('drive')->group(function () {
    Route::get('status', [D::class, 'status']);
    Route::post('connect', [D::class, 'connect']);
    Route::get('callback', [D::class, 'callback']);
    Route::delete('connection', [D::class, 'disconnect']);
    Route::post('picker', [D::class, 'picker']);
    Route::get('files/{id}', [D::class, 'download']);
    Route::post('files', [D::class, 'save']);
    Route::get('folder', [D::class, 'folder']);
    Route::put('folder', [D::class, 'setFolder']);
    Route::delete('folder', [D::class, 'removeFolder']);
});

Route::prefix('superadmin/integrations/google-drive')->group(function () {
    Route::get('', [A::class, 'view']);
    Route::put('', [A::class, 'save']);
    Route::put('enabled', [A::class, 'enabled']);
    Route::delete('', [A::class, 'remove']);
    Route::post('test', [A::class, 'test']);
});
