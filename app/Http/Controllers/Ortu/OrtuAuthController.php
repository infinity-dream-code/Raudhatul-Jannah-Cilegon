<?php

namespace App\Http\Controllers\Ortu;

use App\Http\Controllers\Controller;
use App\Support\FacePay\FaceStudentRepository;
use App\Support\SmUserAuth;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;

class OrtuAuthController extends Controller
{
    public function showLogin(): View|RedirectResponse
    {
        if (session()->has('ortu_siswa')) {
            return redirect()->route('ortu.dashboard');
        }

        return view('ortu.login');
    }

    public function login(Request $request, FaceStudentRepository $faceRepo, SmUserAuth $auth): RedirectResponse
    {
        $data = $request->validate([
            'nis' => ['required', 'string', 'max:32'],
            'password' => ['required', 'string', 'max:100'],
        ], [
            'nis.required' => 'NIS wajib diisi.',
            'password.required' => 'Password wajib diisi.',
        ]);

        if (!$faceRepo->ping()) {
            return back()->withInput($request->only('nis'))
                ->with('ortu_error', 'Layanan FacePay sementara tidak tersedia.');
        }

        $result = $auth->verify(trim((string) $data['nis']), (string) $data['password']);
        if (!($result['ok'] ?? false)) {
            return back()->withInput($request->only('nis'))
                ->with('ortu_error', $result['error'] ?? 'Login gagal.');
        }

        $siswa = $faceRepo->findOrtuByNis(trim((string) $data['nis']));
        if (!$siswa) {
            return back()->withInput($request->only('nis'))
                ->with('ortu_error', 'Siswa tidak ditemukan atau tidak aktif.');
        }

        $request->session()->put('ortu_siswa', [
            'id' => $siswa['id'],
            'nis' => $siswa['nis'],
            'nama' => $siswa['nama'],
        ]);
        $request->session()->put('ortu_must_set_password', false);

        return redirect()->route('ortu.dashboard');
    }

    public function logout(Request $request): RedirectResponse
    {
        $request->session()->forget(['ortu_siswa', 'ortu_must_set_password']);

        return redirect()->route('ortu.login')->with('ortu_info', 'Anda sudah keluar.');
    }
}
