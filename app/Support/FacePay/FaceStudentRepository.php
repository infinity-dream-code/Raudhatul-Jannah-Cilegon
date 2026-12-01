<?php

namespace App\Support\FacePay;

use Illuminate\Support\Facades\Cache;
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

    public function ensureEmbeddingHashColumn(): void
    {
        $conn = DB::connection($this->connectionName());
        $has = $conn->selectOne(
            "SELECT COUNT(*) AS c
               FROM information_schema.COLUMNS
              WHERE TABLE_SCHEMA = DATABASE()
                AND TABLE_NAME = 'siswa'
                AND COLUMN_NAME = 'embedding_foto_hash'"
        );
        if ((int) ($has->c ?? 0) > 0) {
            return;
        }

        $conn->statement('ALTER TABLE siswa ADD COLUMN embedding_foto_hash VARCHAR(32) NULL');
    }

    /**
     * Samakan embedding_human dengan foto_wajah: hapus angka kalau foto hilang atau berganti,
     * lalu jalankan pengisian untuk foto yang belum punya angka.
     */
    public function syncEmbeddingsWithPhotos(): void
    {
        $this->ensureEmbeddingColumn();
        $this->ensureEmbeddingHashColumn();
        $this->ensureFaceApiColumn();
        Cache::forget($this->faceApiCacheKey());
        $conn = DB::connection($this->connectionName());

        $conn->statement(
            "UPDATE siswa
                SET embedding_human = NULL, embedding_faceapi = NULL, embedding_foto_hash = NULL
              WHERE (
                    (embedding_human IS NOT NULL AND embedding_human <> '')
                    OR (embedding_faceapi IS NOT NULL AND embedding_faceapi <> '')
                  )
                AND (foto_wajah IS NULL OR CHAR_LENGTH(foto_wajah) <= 30)"
        );

        if (!Cache::add('facepay_embed_photo_sync', 1, 60)) {
            return;
        }

        $conn->statement(
            "UPDATE siswa
                SET embedding_foto_hash = MD5(foto_wajah)
              WHERE foto_wajah IS NOT NULL AND CHAR_LENGTH(foto_wajah) > 30
                AND (embedding_foto_hash IS NULL OR embedding_foto_hash = '')
                AND (
                    (embedding_human IS NOT NULL AND embedding_human <> '')
                    OR (embedding_faceapi IS NOT NULL AND embedding_faceapi <> '')
                )"
        );

        $conn->statement(
            "UPDATE siswa
                SET embedding_human = NULL, embedding_faceapi = NULL, embedding_foto_hash = NULL
              WHERE embedding_foto_hash IS NOT NULL AND embedding_foto_hash <> ''
                AND foto_wajah IS NOT NULL AND CHAR_LENGTH(foto_wajah) > 30
                AND embedding_foto_hash <> MD5(foto_wajah)"
        );

        $pending = (int) $conn->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('foto_wajah')
            ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
            ->where(function ($query) {
                $query->whereNull('embedding_human')->orWhere('embedding_human', '');
            })
            ->count();

        if ($pending > 0) {
            $this->startEmbeddingFill();
        }
    }

    /**
     * Vektor wajah yang sudah tersimpan. Tidak mengirim foto.
     *
     * @return list<array{id: string, nis: string, nama: string, embedding: list<float>}>
     */
    public function listEmbeddings(): array
    {
        $this->syncEmbeddingsWithPhotos();

        $rows = DB::connection($this->connectionName())
            ->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('embedding_human')
            ->where('embedding_human', '!=', '')
            ->whereNotNull('foto_wajah')
            ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
            ->whereNotNull('embedding_foto_hash')
            ->where('embedding_foto_hash', '!=', '')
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
        $this->ensureEmbeddingHashColumn();
        $saved = 0;
        $conn = DB::connection($this->connectionName());

        foreach ($items as $item) {
            $id = trim((string) ($item['id'] ?? ''));
            $embedding = $item['embedding'] ?? null;
            if ($id === '' || !is_array($embedding) || count($embedding) < 32) {
                continue;
            }

            $saved += $conn->table('siswa')
                ->where('id', $id)
                ->whereNotNull('foto_wajah')
                ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
                ->update([
                    'embedding_human' => json_encode(array_map('floatval', $embedding)),
                    'embedding_foto_hash' => DB::raw('MD5(foto_wajah)'),
                ]);
        }

        return $saved;
    }

    private function startEmbeddingFill(): void
    {
        $lock = storage_path('app/_embed_running.lock');
        if (is_file($lock) && (time() - (int) filemtime($lock)) < 7200) {
            return;
        }

        $script = storage_path('app/_embed_fill.php');
        if (!is_file($script)) {
            return;
        }

        file_put_contents($lock, (string) getmypid());
        $php = PHP_BINARY;
        if (PHP_OS_FAMILY === 'Windows') {
            pclose(popen('start /B "" '.escapeshellarg($php).' '.escapeshellarg($script), 'r'));

            return;
        }

        exec(escapeshellarg($php).' '.escapeshellarg($script).' > /dev/null 2>&1 &');
    }

    public function ensureFaceApiColumn(): void
    {
        $conn = DB::connection($this->connectionName());
        $has = $conn->selectOne(
            "SELECT COUNT(*) AS c
               FROM information_schema.COLUMNS
              WHERE TABLE_SCHEMA = DATABASE()
                AND TABLE_NAME = 'siswa'
                AND COLUMN_NAME = 'embedding_faceapi'"
        );
        if ((int) ($has->c ?? 0) > 0) {
            return;
        }

        $conn->statement('ALTER TABLE siswa ADD COLUMN embedding_faceapi MEDIUMTEXT NULL');
    }

    /**
     * Simpan descriptor face-api dari foto_wajah. Siswa tanpa foto tidak diubah.
     *
     * @param  list<array{id?: string, descriptor?: list<float>}>  $items
     */
    public function saveFaceApiDescriptors(array $items): int
    {
        $this->ensureFaceApiColumn();
        $this->ensureEmbeddingHashColumn();
        $saved = 0;
        $conn = DB::connection($this->connectionName());

        foreach ($items as $item) {
            $id = trim((string) ($item['id'] ?? ''));
            $descriptor = $this->normalizeFaceApi($item['descriptor'] ?? null);
            if ($id === '' || $descriptor === null) {
                continue;
            }

            $saved += $conn->table('siswa')
                ->where('id', $id)
                ->where('aktif', 1)
                ->whereNotNull('foto_wajah')
                ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
                ->update([
                    'embedding_faceapi' => json_encode($descriptor),
                    'embedding_foto_hash' => DB::raw('MD5(foto_wajah)'),
                ]);
        }

        if ($saved > 0) {
            Cache::forget($this->faceApiCacheKey());
        }

        return $saved;
    }

    /**
     * Bandingkan satu descriptor kamera dengan descriptor foto_wajah di database.
     *
     * @param  list<float>  $descriptor
     * @return array{ready: int, matches: list<array{id: string, nis: string, nama: string, percent: int}>}
     */
    public function faceApiReadyCount(): int
    {
        return count($this->cachedFaceApiRows());
    }

    /**
     * Descriptor face-api yang sudah tersimpan. Tidak mengirim foto.
     *
     * @return list<array{id: string, nis: string, nama: string, descriptor: list<float>}>
     */
    public function listFaceApiDescriptors(): array
    {
        $this->syncEmbeddingsWithPhotos();

        $out = [];
        foreach ($this->cachedFaceApiRows() as $row) {
            $out[] = [
                'id' => $row['id'],
                'nis' => $row['nis'],
                'nama' => $row['nama'],
                'descriptor' => $row['descriptor'],
            ];
        }

        return $out;
    }

    public function countMissingFaceApi(): int
    {
        $this->ensureFaceApiColumn();

        return (int) DB::connection($this->connectionName())
            ->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('foto_wajah')
            ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
            ->where(function ($query) {
                $query->whereNull('embedding_faceapi')->orWhere('embedding_faceapi', '');
            })
            ->count();
    }

    /**
     * Foto siswa yang belum punya descriptor face-api. Pendaftaran terbaru didahulukan.
     *
     * @return array{total: int, data: list<array{id: string, nis: string, nama: string, fotoWajah: string}>}
     */
    public function listMissingFaceApi(int $page, int $perPage): array
    {
        $this->ensureFaceApiColumn();
        $perPage = max(1, min(4, $perPage));
        $page = max(1, $page);
        $conn = DB::connection($this->connectionName());
        $base = $conn->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('foto_wajah')
            ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
            ->where(function ($query) {
                $query->whereNull('embedding_faceapi')->orWhere('embedding_faceapi', '');
            });

        $total = (int) (clone $base)->count();
        $rows = (clone $base)
            ->orderByDesc('id')
            ->forPage($page, $perPage)
            ->get(['id', 'nis', 'nama', 'foto_wajah']);

        $data = [];
        foreach ($rows as $row) {
            $data[] = [
                'id' => (string) ($row->id ?? ''),
                'nis' => (string) ($row->nis ?? ''),
                'nama' => (string) ($row->nama ?? ''),
                'fotoWajah' => (string) ($row->foto_wajah ?? ''),
            ];
        }

        return ['total' => $total, 'data' => $data];
    }

    public function matchFaceApi(array $descriptor, int $limit = 4, int $minPercent = 25): array
    {
        $probe = $this->normalizeFaceApi($descriptor);
        $rows = $this->cachedFaceApiRows();
        if ($probe === null) {
            return ['ready' => count($rows), 'matches' => []];
        }

        $best = [];
        foreach ($rows as $row) {
            $distance = $this->euclidean($probe, $row['descriptor']);
            $percent = (int) round((1 - $distance) * 100);
            if ($percent < 0) {
                $percent = 0;
            }
            if ($percent > 99) {
                $percent = 99;
            }
            if ($percent < $minPercent) {
                continue;
            }

            $key = $row['id'] !== '' ? 'id:'.$row['id'] : 'nis:'.$row['nis'];
            if ($key === 'id:' || $key === 'nis:') {
                continue;
            }
            if (!isset($best[$key]) || $percent > $best[$key]['percent']) {
                $best[$key] = [
                    'id' => $row['id'],
                    'nis' => $row['nis'],
                    'nama' => $row['nama'],
                    'percent' => $percent,
                ];
            }
        }

        $matches = array_values($best);
        usort($matches, function (array $a, array $b): int {
            return $b['percent'] <=> $a['percent'];
        });

        return [
            'ready' => count($rows),
            'matches' => array_slice($matches, 0, max(1, $limit)),
        ];
    }

    /**
     * @return list<array{id: string, nis: string, nama: string, descriptor: list<float>}>
     */
    private function cachedFaceApiRows(): array
    {
        $this->ensureFaceApiColumn();

        $cached = Cache::get($this->faceApiCacheKey());
        if (is_array($cached)) {
            return $cached;
        }

        $rows = DB::connection($this->connectionName())
            ->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('embedding_faceapi')
            ->where('embedding_faceapi', '!=', '')
            ->whereNotNull('foto_wajah')
            ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
            ->orderBy('nama')
            ->orderBy('nis')
            ->get(['id', 'nis', 'nama', 'embedding_faceapi']);

        $out = [];
        foreach ($rows as $row) {
            $decoded = json_decode((string) ($row->embedding_faceapi ?? ''), true);
            $descriptor = $this->normalizeFaceApi($decoded);
            if ($descriptor === null) {
                continue;
            }
            $out[] = [
                'id' => (string) ($row->id ?? ''),
                'nis' => (string) ($row->nis ?? ''),
                'nama' => (string) ($row->nama ?? ''),
                'descriptor' => $descriptor,
            ];
        }

        Cache::put($this->faceApiCacheKey(), $out, $out === [] ? 5 : 60);

        return $out;
    }

    private function faceApiCacheKey(): string
    {
        return 'facepay_faceapi_rows_'.$this->connectionName();
    }

    /**
     * @return list<float>|null
     */
    private function normalizeFaceApi(mixed $descriptor): ?array
    {
        if (!is_array($descriptor) || count($descriptor) !== 128) {
            return null;
        }

        $out = [];
        foreach ($descriptor as $value) {
            if (!is_numeric($value)) {
                return null;
            }
            $number = (float) $value;
            if (!is_finite($number)) {
                return null;
            }
            $out[] = $number;
        }

        return $out;
    }

    /**
     * @param  list<float>  $left
     * @param  list<float>  $right
     */
    private function euclidean(array $left, array $right): float
    {
        $sum = 0.0;
        $count = min(count($left), count($right));
        for ($i = 0; $i < $count; $i++) {
            $delta = $left[$i] - $right[$i];
            $sum += $delta * $delta;
        }

        return sqrt($sum);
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
