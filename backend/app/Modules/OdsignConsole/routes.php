<?php

use App\Modules\OdsignConsole\OdsignConsoleController as C;
use Illuminate\Support\Facades\Route;

// Console único (docs/modulos/console-odsign.md): a conexão, a entrada de cada pessoa e as rotas do Superadmin do ODSign (`data/…`).
Route::prefix('superadmin/odsign')->group(function () {
    Route::get('', [C::class, 'show']);
    Route::put('key', [C::class, 'save']);
    Route::delete('key', [C::class, 'remove']);
    Route::post('sign-in/asks', [C::class, 'signInAsks']);
    Route::post('sign-in/code', [C::class, 'signInCode']);
    Route::post('sign-in', [C::class, 'signIn']);
    Route::delete('sign-in', [C::class, 'signOut']);
    Route::post('confirm', [C::class, 'confirm']);
    Route::post('confirm/code', [C::class, 'confirmCode']);
    Route::post('impersonate/{user}', [C::class, 'impersonate']);
    Route::post('notices/read', [C::class, 'readNotices']);
    Route::get('data/{path?}', [C::class, 'data'])->where('path', '.*');
    Route::match(['post', 'put', 'delete'], 'data/{path?}', [C::class, 'change'])->where('path', '.*');
});
