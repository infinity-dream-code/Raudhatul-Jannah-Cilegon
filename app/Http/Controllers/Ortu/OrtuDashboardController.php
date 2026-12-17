<?php

namespace App\Http\Controllers\Ortu;

use App\Http\Controllers\Controller;
use App\Support\FacePay\FaceAuth;
use App\Support\FacePay\FaceStudentRepository;
use App\Support\SmUserAuth;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\View\View;

class OrtuDashboardController extends Controller
{
    public function index(Request $request, FaceStudentRepository $faceRepo, SmUserAuth $auth): View
    {
        $session = $request->session()->get('ortu_siswa', []);
        $siswaId = (string) ($session['id'] ?? '');
        $fresh = $faceRepo->findOrtuByNis((string) ($session['nis'] ?? ''));
        $nis = (string) ($fresh['nis'] ?? $session['nis'] ?? '');

        return view('ortu.dashboard', [
            'siswa' => [
                'id' => $siswaId,
                'nis' => $nis,
                'nama' => (string) ($fresh['nama'] ?? $session['nama'] ?? 'Siswa'),
            ],
            'pinSet' => $siswaId !== '' ? $faceRepo->pinIsSet($siswaId) : false,
            'passwordSet' => $nis !== '' ? $auth->hasPassword($nis) : false,
            'mustSetPassword' => (bool) $request->session()->get('ortu_must_set_password', false),
            'defaultPinHint' => FaceAuth::defaultPinFromNis((string) ($fresh['nis'] ?? $session['nis'] ?? '')),
        ]);
    }

    public function updatePassword(Request $request, FaceStudentRepository $faceRepo, SmUserAuth $auth): RedirectResponse
    {
        $session = $request->session()->get('ortu_siswa', []);
        $siswaId = (string) ($session['id'] ?? '');
        if ($siswaId === '') {
            return redirect()->route('ortu.login');
        }

        $data = $request->validate([
            'current_password' => ['nullable', 'string', 'max:100'],
            'password' => ['required', 'string', 'min:6', 'max:100', 'confirmed'],
        ], [
            'password.required' => 'Password baru wajib diisi.',
            'password.min' => 'Password baru minimal 6 karakter.',
            'password.confirmed' => 'Konfirmasi password tidak cocok.',
        ]);

        $fresh = $faceRepo->findOrtuByNis((string) ($session['nis'] ?? ''));
        if (!$fresh) {
            return back()->with('ortu_error', 'Data siswa tidak ditemukan.');
        }

        $changed = $auth->changePassword(
            (string) ($fresh['nis'] ?? ''),
            (string) ($data['current_password'] ?? ''),
            (string) $data['password']
        );
        if (!($changed['ok'] ?? false)) {
            return back()->with('ortu_error', $changed['error'] ?? 'Gagal ubah password.');
        }

        $request->session()->forget('ortu_must_set_password');

        return back()->with('ortu_success', 'Password berhasil diubah.');
    }

    public function updatePin(Request $request, FaceStudentRepository $faceRepo): RedirectResponse
    {
        $session = $request->session()->get('ortu_siswa', []);
        $siswaId = (string) ($session['id'] ?? '');
        if ($siswaId === '') {
            return redirect()->route('ortu.login');
        }

        $data = $request->validate([
            'current_pin' => ['nullable', 'digits:3'],
            'pin' => ['required', 'digits:3', 'confirmed'],
        ], [
            'pin.required' => 'PIN baru wajib diisi.',
            'pin.digits' => 'PIN harus 3 digit angka.',
            'pin.confirmed' => 'Konfirmasi PIN tidak cocok.',
            'current_pin.digits' => 'PIN saat ini harus 3 digit.',
        ]);

        $result = $faceRepo->updateOrtuPin(
            $siswaId,
            (string) $data['pin'],
            isset($data['current_pin']) ? (string) $data['current_pin'] : null
        );

        if (!($result['ok'] ?? false)) {
            return back()->with('ortu_error', $result['error'] ?? 'Gagal mengubah PIN.');
        }

        return back()->with('ortu_success', 'PIN FacePay berhasil disimpan.');
    }
}
