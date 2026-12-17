<?php

namespace App\Http\Controllers\Ortu;

use App\Http\Controllers\Controller;
use App\Support\FacePay\FaceAuth;
use App\Support\FacePay\FaceStudentRepository;
use App\Support\SmUserAuth;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class OrtuApiController extends Controller
{
    public function login(Request $request, SmUserAuth $auth, FaceStudentRepository $faceRepo): JsonResponse
    {
        $nis = trim((string) $request->input('nis', ''));
        $password = (string) $request->input('password', '');
        if ($nis === '' || $password === '') {
            return response()->json(['ok' => false, 'error' => 'NIS dan password wajib diisi'], 422);
        }

        $result = $auth->verify($nis, $password);
        if (!($result['ok'] ?? false)) {
            return response()->json([
                'ok' => false,
                'error' => $result['error'] ?? 'NIS atau password salah.',
            ], 422);
        }

        if (!$faceRepo->ping()) {
            return response()->json([
                'ok' => false,
                'error' => 'Data siswa FacePay tidak tersedia.',
            ], 503);
        }

        $siswa = $faceRepo->findOrtuByNis($result['nis'] ?? $nis);
        if (!$siswa || ($siswa['id'] ?? '') === '') {
            return response()->json([
                'ok' => false,
                'error' => 'Siswa tidak ditemukan atau tidak aktif.',
            ], 404);
        }

        return response()->json([
            'ok' => true,
            'data' => [
                'id' => $siswa['id'],
                'nis' => $siswa['nis'],
                'nama' => $siswa['nama'] !== '' ? $siswa['nama'] : (string) ($result['nama'] ?? ''),
            ],
        ]);
    }

    public function status(Request $request, FaceStudentRepository $faceRepo, SmUserAuth $auth): JsonResponse
    {
        $siswa = $this->resolveSiswa($request, $faceRepo);
        if (!$siswa) {
            return response()->json(['ok' => false, 'error' => 'Siswa tidak ditemukan'], 404);
        }

        return response()->json([
            'ok' => true,
            'data' => [
                'id' => $siswa['id'],
                'nis' => $siswa['nis'],
                'nama' => $siswa['nama'],
                'pinSet' => trim((string) ($siswa['pin'] ?? '')) !== '',
                'passwordSet' => $auth->hasPassword($siswa['nis']),
                'defaultPinHint' => FaceAuth::defaultPinFromNis($siswa['nis']),
            ],
        ]);
    }

    public function updatePassword(Request $request, FaceStudentRepository $faceRepo, SmUserAuth $auth): JsonResponse
    {
        $siswa = $this->resolveSiswa($request, $faceRepo);
        if (!$siswa) {
            return response()->json(['ok' => false, 'error' => 'Siswa tidak ditemukan'], 404);
        }

        $newPassword = (string) $request->input('password', '');
        $confirm = (string) $request->input('password_confirmation', $request->input('passwordConfirmation', ''));
        if (strlen($newPassword) < 6) {
            return response()->json(['ok' => false, 'error' => 'Password baru minimal 6 karakter'], 422);
        }
        if ($confirm !== '' && !hash_equals($newPassword, $confirm)) {
            return response()->json(['ok' => false, 'error' => 'Konfirmasi password tidak cocok'], 422);
        }

        $result = $auth->changePassword(
            $siswa['nis'],
            (string) $request->input('current_password', $request->input('currentPassword', '')),
            $newPassword
        );
        if (!($result['ok'] ?? false)) {
            return response()->json(['ok' => false, 'error' => $result['error'] ?? 'Gagal ubah password'], 422);
        }

        return response()->json(['ok' => true, 'message' => 'Password berhasil diubah']);
    }

    public function updatePin(Request $request, FaceStudentRepository $faceRepo): JsonResponse
    {
        $siswa = $this->resolveSiswa($request, $faceRepo);
        if (!$siswa) {
            return response()->json(['ok' => false, 'error' => 'Siswa tidak ditemukan'], 404);
        }

        $pin = preg_replace('/\D/', '', (string) $request->input('pin', '')) ?? '';
        $confirm = preg_replace('/\D/', '', (string) $request->input('pin_confirmation', $request->input('pinConfirmation', ''))) ?? '';
        if (strlen($pin) !== 3) {
            return response()->json(['ok' => false, 'error' => 'PIN harus 3 digit'], 422);
        }
        if ($confirm !== '' && !hash_equals($pin, $confirm)) {
            return response()->json(['ok' => false, 'error' => 'Konfirmasi PIN tidak cocok'], 422);
        }

        $result = $faceRepo->updateOrtuPin(
            $siswa['id'],
            $pin,
            (string) $request->input('current_pin', $request->input('currentPin', ''))
        );

        if (!($result['ok'] ?? false)) {
            return response()->json(['ok' => false, 'error' => $result['error'] ?? 'Gagal ubah PIN'], 422);
        }

        return response()->json(['ok' => true, 'message' => 'PIN berhasil disimpan']);
    }

    /**
     * @return array{id: string, nis: string, nama: string, password: ?string, pin: ?string}|null
     */
    private function resolveSiswa(Request $request, FaceStudentRepository $faceRepo): ?array
    {
        if (!$faceRepo->ping()) {
            return null;
        }

        $nis = trim((string) $request->input('nis', ''));
        $siswaId = trim((string) $request->input('siswaId', $request->input('siswa_id', '')));
        if ($nis === '' && $siswaId === '') {
            return null;
        }

        $siswa = $nis !== '' ? $faceRepo->findOrtuByNis($nis) : null;
        if (!$siswa && $siswaId !== '') {
            $row = $faceRepo->findOrtuByNis($siswaId);
            $siswa = $row;
        }

        if (!$siswa) {
            return null;
        }

        if ($siswaId !== '' && $siswa['id'] !== $siswaId && $siswa['nis'] !== $siswaId) {
            // Jika id dikirim, harus cocok.
            $byId = null;
            try {
                $faceRepo->ensureAuthColumns();
                $byId = \Illuminate\Support\Facades\DB::connection($faceRepo->connectionName())
                    ->table('siswa')
                    ->where('aktif', 1)
                    ->where('id', $siswaId)
                    ->first(['id', 'nis', 'nama', 'password', 'pin']);
            } catch (\Throwable) {
                $byId = null;
            }
            if ($byId) {
                $siswa = [
                    'id' => (string) $byId->id,
                    'nis' => (string) $byId->nis,
                    'nama' => (string) $byId->nama,
                    'password' => isset($byId->password) ? (string) $byId->password : null,
                    'pin' => isset($byId->pin) ? (string) $byId->pin : null,
                ];
            } elseif ($siswa['id'] !== $siswaId) {
                return null;
            }
        }

        return $siswa;
    }
}
