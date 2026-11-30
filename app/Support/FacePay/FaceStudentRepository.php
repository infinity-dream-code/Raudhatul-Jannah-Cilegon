<?php

namespace App\Support\FacePay;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

class FaceStudentRepository
{
    public function connectionName(): string
    {
        return (string) config('facepay.connection', 'FACE_MYSQL');
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listWithFoto(?int $page = null, int $perPage = 25): array
    {
        $query = DB::connection($this->connectionName())
            ->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('foto_wajah')
            ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
            ->orderBy('nama')
            ->orderBy('nis')
            ->select(['id', 'nis', 'nisn', 'nama', 'kelas_id', 'jenis_kelamin', 'aktif', 'foto_wajah']);

        if ($page !== null) {
            $perPage = max(5, min(50, $perPage));
            $query->forPage(max(1, $page), $perPage);
        }

        $out = [];
        foreach ($query->get() as $row) {
            $out[] = [
                'id' => (string) ($row->id ?? ''),
                'nis' => (string) ($row->nis ?? ''),
                'nisn' => (string) ($row->nisn ?? ''),
                'nama' => (string) ($row->nama ?? ''),
                'kelasId' => (string) ($row->kelas_id ?? ''),
                'jenisKelamin' => (string) ($row->jenis_kelamin ?? 'L'),
                'aktif' => (bool) ((int) ($row->aktif ?? 1)),
                'fotoWajah' => (string) ($row->foto_wajah ?? ''),
                'hasFoto' => true,
            ];
        }

        return $out;
    }

    public function countWithFoto(): int
    {
        return (int) DB::connection($this->connectionName())
            ->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('foto_wajah')
            ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
            ->count();
    }

    public function ping(): bool
    {
        return $this->pingStatus()['ok'];
    }

    /**
     * @return array{ok: bool}
     */
    public function pingStatus(): array
    {
        $conn = $this->connectionName();

        try {
            DB::connection($conn)->select('SELECT 1 AS ok');
            DB::connection($conn)->table('siswa')->limit(1)->get(['id']);

            return ['ok' => true];
        } catch (Throwable $e) {
            Log::warning('FacePay DB unavailable', [
                'message' => $e->getMessage(),
            ]);

            return ['ok' => false];
        }
    }
}
