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

    /**
     * Daftar id + panjang foto, tanpa mengirim byte gambar.
     * Dipakai untuk cek cache descriptor di browser.
     *
     * @return list<array{id: string, fotoLen: int}>
     */
    public function listFotoMeta(): array
    {
        $rows = DB::connection($this->connectionName())
            ->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('foto_wajah')
            ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
            ->orderBy('id')
            ->selectRaw('id, CHAR_LENGTH(foto_wajah) AS foto_len')
            ->get();

        $out = [];
        foreach ($rows as $row) {
            $out[] = [
                'id' => (string) ($row->id ?? ''),
                'fotoLen' => (int) ($row->foto_len ?? 0),
            ];
        }

        return $out;
    }

    public function ensureEmbeddingColumn(): void
    {
        $conn = DB::connection($this->connectionName());
        $has = $conn->selectOne(
            "SELECT COUNT(*) AS c
               FROM information_schema.COLUMNS
              WHERE TABLE_SCHEMA = DATABASE()
                AND TABLE_NAME = 'siswa'
                AND COLUMN_NAME = 'embedding_human'"
        );
        if ((int) ($has->c ?? 0) > 0) {
            return;
        }

        $conn->statement('ALTER TABLE siswa ADD COLUMN embedding_human MEDIUMTEXT NULL');
    }

    /**
     * Vektor wajah yang sudah tersimpan. Tidak mengirim foto.
     *
     * @return list<array{id: string, nis: string, nama: string, embedding: list<float>}>
     */
    public function listEmbeddings(): array
    {
        $this->ensureEmbeddingColumn();

        $rows = DB::connection($this->connectionName())
            ->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('embedding_human')
            ->where('embedding_human', '!=', '')
            ->orderBy('nama')
            ->orderBy('nis')
            ->get(['id', 'nis', 'nama', 'embedding_human']);

        $out = [];
        foreach ($rows as $row) {
            $decoded = json_decode((string) ($row->embedding_human ?? ''), true);
            if (!is_array($decoded) || count($decoded) < 32) {
                continue;
            }

            $out[] = [
                'id' => (string) ($row->id ?? ''),
                'nis' => (string) ($row->nis ?? ''),
                'nama' => (string) ($row->nama ?? ''),
                'embedding' => array_map('floatval', $decoded),
            ];
        }

        return $out;
    }

    /**
     * @param  list<array{id?: string, embedding?: list<float>}>  $items
     */
    public function saveEmbeddings(array $items): int
    {
        $this->ensureEmbeddingColumn();
        $saved = 0;
        $conn = DB::connection($this->connectionName());

        foreach ($items as $item) {
            $id = trim((string) ($item['id'] ?? ''));
            $embedding = $item['embedding'] ?? null;
            if ($id === '' || !is_array($embedding) || count($embedding) < 32) {
                continue;
            }

            $saved += $conn->table('siswa')->where('id', $id)->update([
                'embedding_human' => json_encode(array_map('floatval', $embedding)),
            ]);
        }

        return $saved;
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
