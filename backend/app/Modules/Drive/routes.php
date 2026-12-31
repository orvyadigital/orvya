<?php

use App\Modules\Drive\BoxAdminController;
use App\Modules\Drive\BoxController;
use App\Modules\Drive\DriveAdminController;
use App\Modules\Drive\DriveController;
use App\Modules\Drive\DropboxAdminController;
use App\Modules\Drive\DropboxController;
use App\Modules\Drive\OneDriveAdminController;
use App\Modules\Drive\OneDriveController;
use Illuminate\Support\Facades\Route;

foreach (['drive' => DriveController::class, 'onedrive' => OneDriveController::class, 'dropbox' => DropboxController::class, 'box' => BoxController::class] as $prefix => $c) {
    Route::prefix($prefix)->group(function () use ($c) {
        Route::get('status', [$c, 'status']);
        Route::post('connect', [$c, 'connect']);
        Route::get('callback', [$c, 'callback']);
        Route::delete('connection', [$c, 'disconnect']);
        Route::post('items', [$c, 'browse']);
        Route::get('files/{id}', [$c, 'download']);
        Route::post('files', [$c, 'save']);
        Route::get('folder', [$c, 'folder']);
        Route::put('folder', [$c, 'setFolder']);
        Route::delete('folder', [$c, 'removeFolder']);
    });
}

foreach (['google-drive' => DriveAdminController::class, 'dropbox' => DropboxAdminController::class, 'box' => BoxAdminController::class] as $prefix => $c) {
    Route::prefix("superadmin/integrations/$prefix")->group(function () use ($c) {
        Route::get('', [$c, 'view']);
        Route::put('', [$c, 'save']);
        Route::put('enabled', [$c, 'enabled']);
        Route::delete('', [$c, 'remove']);
        Route::post('test', [$c, 'test']);
    });
}
// As credenciais do OneDrive são as do Login com Microsoft.
Route::prefix('superadmin/integrations/onedrive')->group(function () {
    Route::get('', [OneDriveAdminController::class, 'view']);
    Route::put('enabled', [OneDriveAdminController::class, 'enabled']);
    Route::post('test', [OneDriveAdminController::class, 'test']);
});
