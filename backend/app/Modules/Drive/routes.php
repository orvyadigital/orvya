<?php

use App\Modules\Drive\DriveAdminController;
use App\Modules\Drive\DriveController;
use App\Modules\Drive\OneDriveAdminController;
use App\Modules\Drive\OneDriveController;
use Illuminate\Support\Facades\Route;

foreach (['drive' => DriveController::class, 'onedrive' => OneDriveController::class] as $prefix => $c) {
    Route::prefix($prefix)->group(function () use ($c) {
        Route::get('status', [$c, 'status']);
        Route::post('connect', [$c, 'connect']);
        Route::get('callback', [$c, 'callback']);
        Route::delete('connection', [$c, 'disconnect']);
        Route::get('files/{id}', [$c, 'download']);
        Route::post('files', [$c, 'save']);
        Route::get('folder', [$c, 'folder']);
        Route::put('folder', [$c, 'setFolder']);
        Route::delete('folder', [$c, 'removeFolder']);
    });
}
// A janela de escolha: a do próprio Google e, no OneDrive, a do Orvya.
Route::post('drive/picker', [DriveController::class, 'picker']);
Route::post('onedrive/items', [OneDriveController::class, 'browse']);

Route::prefix('superadmin/integrations/google-drive')->group(function () {
    Route::get('', [DriveAdminController::class, 'view']);
    Route::put('', [DriveAdminController::class, 'save']);
    Route::put('enabled', [DriveAdminController::class, 'enabled']);
    Route::delete('', [DriveAdminController::class, 'remove']);
    Route::post('test', [DriveAdminController::class, 'test']);
});
Route::prefix('superadmin/integrations/onedrive')->group(function () {
    Route::get('', [OneDriveAdminController::class, 'view']);
    Route::put('enabled', [OneDriveAdminController::class, 'enabled']);
    Route::post('test', [OneDriveAdminController::class, 'test']);
});
