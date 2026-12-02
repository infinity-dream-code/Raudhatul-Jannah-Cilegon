<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class CheckOrtuSession
{
    public function handle(Request $request, Closure $next): Response
    {
        $siswa = $request->session()->get('ortu_siswa');
        if (!is_array($siswa) || empty($siswa['id']) || empty($siswa['nis'])) {
            return redirect()->route('ortu.login')
                ->with('ortu_error', 'Silakan login dulu.');
        }

        return $next($request);
    }
}
