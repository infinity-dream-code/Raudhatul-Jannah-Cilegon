<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| API Routes
|--------------------------------------------------------------------------
|
| Here is where you can register API routes for your application. These
| routes are loaded by the RouteServiceProvider and all of them will
| be assigned to the "api" middleware group. Make something great!
|
*/

Route::middleware('auth:sanctum')->get('/user', function (Request $request) {
    return $request->user();
});

Route::prefix('ortu')->group(function () {
    Route::post('/login', [\App\Http\Controllers\Ortu\OrtuApiController::class, 'login']);
    Route::post('/status', [\App\Http\Controllers\Ortu\OrtuApiController::class, 'status']);
    Route::post('/password', [\App\Http\Controllers\Ortu\OrtuApiController::class, 'updatePassword']);
    Route::post('/pin', [\App\Http\Controllers\Ortu\OrtuApiController::class, 'updatePin']);
});
