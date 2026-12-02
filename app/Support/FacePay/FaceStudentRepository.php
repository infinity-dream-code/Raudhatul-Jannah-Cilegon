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
    public function clearDeletedFaceEmbeddings(): void
    {
        $this->ensureEmbeddingColumn();
        $this->ensureEmbeddingHashColumn();
        $this->ensureFaceApiColumn();
        $cleared = DB::connection($this->connectionName())->update(
            "UPDATE siswa
                SET embedding_human = NULL, embedding_faceapi = NULL, embedding_foto_hash = NULL
              WHERE (
                    (embedding_human IS NOT NULL AND embedding_human <> '')
                    OR (embedding_faceapi IS NOT NULL AND embedding_faceapi <> '')
                  )
                AND (foto_wajah IS NULL OR CHAR_LENGTH(foto_wajah) <= 30)"
        );
        if ($cleared > 0) {
            $this->forgetFaceApiCaches();
        }
    }

    public function syncEmbeddingsWithPhotos(): void
    {
        $this->clearDeletedFaceEmbeddings();
        $conn = DB::connection($this->connectionName());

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

        $replaced = $conn->update(
            "UPDATE siswa
                SET embedding_human = NULL, embedding_faceapi = NULL, embedding_foto_hash = NULL
              WHERE embedding_foto_hash IS NOT NULL AND embedding_foto_hash <> ''
                AND foto_wajah IS NOT NULL AND CHAR_LENGTH(foto_wajah) > 30
                AND embedding_foto_hash <> MD5(foto_wajah)"
        );
        if ($replaced > 0) {
            $this->forgetFaceApiCaches();
        }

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
            $this->forgetFaceApiCaches();
        }

        return $saved;
    }

    /**
     * Bandingkan satu descriptor kamera dengan descriptor foto_wajah di database.
     *
     * @param  list<float>  $descriptor
     * @return array{ready: int, matches: list<array{id: string, nis: string, nama: string, percent: int}>}
     */
    public function faceApiReadyCount(?string $unit = null): int
    {
        return count($this->cachedFaceApiRows($this->normalizeUnit($unit)));
    }

    /**
     * Daftar unit (code01) dari siswa aktif.
     *
     * @return list<array{code: string, name: string, count: int}>
     */
    public function listUnits(): array
    {
        $cacheKey = 'facepay_units_v2_'.$this->connectionName();
        $cached = Cache::get($cacheKey);
        if (is_array($cached)) {
            return $cached;
        }

        // Query mentah + cache: query builder + MAX(TRIM) di tabel siswa sangat lambat.
        $rows = DB::connection($this->connectionName())->select(
            "SELECT code01, MAX(code02) AS code02, COUNT(*) AS c
               FROM siswa
              WHERE aktif = 1
                AND code01 IS NOT NULL
                AND code01 <> ''
              GROUP BY code01
              ORDER BY code01"
        );

        $out = [];
        foreach ($rows as $row) {
            $code = trim((string) ($row->code01 ?? ''));
            if ($code === '') {
                continue;
            }
            $name = trim((string) ($row->code02 ?? ''));
            if ($name === '') {
                $name = 'Unit '.$code;
            }
            $out[] = [
                'code' => $code,
                'name' => $name,
                'count' => (int) ($row->c ?? 0),
            ];
        }

        Cache::put($cacheKey, $out, 600);

        return $out;
    }

    /**
     * Descriptor face-api yang sudah tersimpan. Tidak mengirim foto.
     *
     * @return list<array{id: string, nis: string, nama: string, unit: string, descriptor: list<float>}>
     */
    public function listFaceApiDescriptors(?string $unit = null): array
    {
        // Jangan sync MD5 di sini: lambat dan membuat dropdown unit menggantung.
        $this->ensureFaceApiColumn();
        $this->clearDeletedFaceEmbeddings();

        $unit = $this->normalizeUnit($unit);
        $out = [];
        foreach ($this->cachedFaceApiRows($unit) as $row) {
            $out[] = [
                'id' => $row['id'],
                'nis' => $row['nis'],
                'nama' => $row['nama'],
                'unit' => $row['unit'],
                'descriptor' => $row['descriptor'],
            ];
        }

        return $out;
    }

    public function countMissingFaceApi(?string $unit = null): int
    {
        $this->ensureFaceApiColumn();
        $unit = $this->normalizeUnit($unit);

        $query = DB::connection($this->connectionName())
            ->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('foto_wajah')
            ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
            ->where(function ($q) {
                $q->whereNull('embedding_faceapi')->orWhere('embedding_faceapi', '');
            });
        if ($unit !== null) {
            $query->where('code01', $unit);
        }

        return (int) $query->count();
    }

    /**
     * Foto siswa yang belum punya descriptor face-api. Pendaftaran terbaru didahulukan.
     *
     * @return array{total: int, data: list<array{id: string, nis: string, nama: string, unit: string, fotoWajah: string}>}
     */
    public function listMissingFaceApi(int $page, int $perPage, ?string $unit = null): array
    {
        $this->ensureFaceApiColumn();
        $perPage = max(1, min(4, $perPage));
        $page = max(1, $page);
        $unit = $this->normalizeUnit($unit);
        $conn = DB::connection($this->connectionName());
        $base = $conn->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('foto_wajah')
            ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
            ->where(function ($query) {
                $query->whereNull('embedding_faceapi')->orWhere('embedding_faceapi', '');
            });
        if ($unit !== null) {
            $base->where('code01', $unit);
        }

        $total = (int) (clone $base)->count();
        $rows = (clone $base)
            ->orderByDesc('id')
            ->forPage($page, $perPage)
            ->get(['id', 'nis', 'nama', 'code01', 'foto_wajah']);

        $data = [];
        foreach ($rows as $row) {
            $data[] = [
                'id' => (string) ($row->id ?? ''),
                'nis' => (string) ($row->nis ?? ''),
                'nama' => (string) ($row->nama ?? ''),
                'unit' => (string) ($row->code01 ?? ''),
                'fotoWajah' => (string) ($row->foto_wajah ?? ''),
            ];
        }

        return ['total' => $total, 'data' => $data];
    }

    public function matchFaceApi(array $descriptor, int $limit = 4, int $minPercent = 25, ?string $unit = null): array
    {
        $probe = $this->normalizeFaceApi($descriptor);
        $rows = $this->cachedFaceApiRows($this->normalizeUnit($unit));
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
     * @return list<array{id: string, nis: string, nama: string, unit: string, descriptor: list<float>}>
     */
    private function cachedFaceApiRows(?string $unit = null): array
    {
        $this->ensureFaceApiColumn();
        $unit = $this->normalizeUnit($unit);

        $cached = Cache::get($this->faceApiCacheKey($unit));
        if (is_array($cached)) {
            return $cached;
        }

        $query = DB::connection($this->connectionName())
            ->table('siswa')
            ->where('aktif', 1)
            ->whereNotNull('embedding_faceapi')
            ->where('embedding_faceapi', '!=', '')
            ->whereNotNull('foto_wajah')
            ->whereRaw('CHAR_LENGTH(foto_wajah) > 30')
            ->orderBy('nama')
            ->orderBy('nis');
        if ($unit !== null) {
            $query->where('code01', $unit);
        }

        $rows = $query->get(['id', 'nis', 'nama', 'code01', 'embedding_faceapi']);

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
                'unit' => (string) ($row->code01 ?? ''),
                'descriptor' => $descriptor,
            ];
        }

        Cache::put($this->faceApiCacheKey($unit), $out, $out === [] ? 5 : 60);

        return $out;
    }

    private function faceApiCacheKey(?string $unit = null): string
    {
        return 'facepay_faceapi_rows_'.$this->connectionName().'_'.($unit ?? 'all');
    }

    private function forgetFaceApiCaches(): void
    {
        Cache::forget($this->faceApiCacheKey(null));
        try {
            foreach ($this->listUnits() as $unit) {
                Cache::forget($this->faceApiCacheKey($unit['code']));
            }
        } catch (Throwable $e) {
            // ignore: cache akan kedaluwarsa sendiri
        }
    }

    private function normalizeUnit(?string $unit): ?string
    {
        $unit = trim((string) $unit);
        if ($unit === '' || strcasecmp($unit, 'all') === 0) {
            return null;
        }

        return $unit;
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

    public function ensureAuthColumns(): void
    {
        $cacheKey = 'facepay_auth_cols_'.$this->connectionName();
        if (Cache::get($cacheKey)) {
            return;
        }

        $conn = DB::connection($this->connectionName());
        foreach ([
            'password' => 'VARCHAR(255) NULL',
            'pin' => 'VARCHAR(255) NULL',
        ] as $column => $definition) {
            $has = $conn->selectOne(
                "SELECT COUNT(*) AS c
                   FROM information_schema.COLUMNS
                  WHERE TABLE_SCHEMA = DATABASE()
                    AND TABLE_NAME = 'siswa'
                    AND COLUMN_NAME = ?",
                [$column]
            );
            if ((int) ($has->c ?? 0) > 0) {
                continue;
            }
            $conn->statement("ALTER TABLE siswa ADD COLUMN {$column} {$definition}");
        }

        Cache::put($cacheKey, 1, 3600);
    }

    /**
     * @return array{id: string, nis: string, nama: string, password: ?string, pin: ?string}|null
     */
    public function findOrtuByNis(string $nis): ?array
    {
        $this->ensureAuthColumns();
        $nis = trim($nis);
        if ($nis === '') {
            return null;
        }

        $row = DB::connection($this->connectionName())
            ->table('siswa')
            ->where('aktif', 1)
            ->where('nis', $nis)
            ->first(['id', 'nis', 'nama', 'password', 'pin']);

        if (!$row) {
            // Coba tanpa leading zero / digits only match
            $digits = preg_replace('/\D/', '', $nis) ?? '';
            if ($digits !== '' && $digits !== $nis) {
                $row = DB::connection($this->connectionName())
                    ->table('siswa')
                    ->where('aktif', 1)
                    ->whereRaw("REPLACE(REPLACE(REPLACE(nis,' ',''),'-',''),'.','') = ?", [$digits])
                    ->first(['id', 'nis', 'nama', 'password', 'pin']);
            }
        }

        if (!$row) {
            return null;
        }

        return [
            'id' => (string) ($row->id ?? ''),
            'nis' => (string) ($row->nis ?? ''),
            'nama' => (string) ($row->nama ?? ''),
            'password' => isset($row->password) ? (string) $row->password : null,
            'pin' => isset($row->pin) ? (string) $row->pin : null,
        ];
    }

    /**
     * @return array{ok: bool, siswa?: array{id: string, nis: string, nama: string}, error?: string, must_set_password?: bool}
     */
    public function attemptOrtuLogin(string $nis, string $password): array
    {
        $siswa = $this->findOrtuByNis($nis);
        if (!$siswa) {
            return ['ok' => false, 'error' => 'NIS tidak ditemukan atau siswa tidak aktif.'];
        }

        $stored = trim((string) ($siswa['password'] ?? ''));
        $ok = false;
        if ($stored === '') {
            // Password belum di-set: izinkan default (6 digit terakhir NIS).
            $ok = hash_equals(FaceAuth::defaultPasswordFromNis($siswa['nis']), $password)
                || hash_equals(trim($siswa['nis']), $password);
        } else {
            $ok = FaceAuth::verifyPassword($password, $stored);
        }

        if (!$ok) {
            return ['ok' => false, 'error' => 'Password salah.'];
        }

        // Upgrade plain/md5 ke hash Laravel saat login berhasil.
        if ($stored !== '' && !(str_starts_with($stored, '$2y$') || str_starts_with($stored, '$argon'))) {
            $this->updateOrtuPassword($siswa['id'], $password);
        }

        return [
            'ok' => true,
            'must_set_password' => $stored === '',
            'siswa' => [
                'id' => $siswa['id'],
                'nis' => $siswa['nis'],
                'nama' => $siswa['nama'],
            ],
        ];
    }

    public function updateOrtuPassword(string $siswaId, string $newPassword): bool
    {
        $this->ensureAuthColumns();
        $siswaId = trim($siswaId);
        if ($siswaId === '' || strlen($newPassword) < 6) {
            return false;
        }

        return DB::connection($this->connectionName())
            ->table('siswa')
            ->where('id', $siswaId)
            ->update([
                'password' => FaceAuth::hashPassword($newPassword),
                'updated_at' => now(),
            ]) >= 0;
    }

    public function updateOrtuPin(string $siswaId, string $newPin, ?string $currentPin = null): array
    {
        $this->ensureAuthColumns();
        $siswaId = trim($siswaId);
        $newPin = preg_replace('/\D/', '', $newPin) ?? '';
        if ($siswaId === '' || strlen($newPin) !== 3) {
            return ['ok' => false, 'error' => 'PIN harus 3 digit angka.'];
        }

        $row = DB::connection($this->connectionName())
            ->table('siswa')
            ->where('id', $siswaId)
            ->first(['id', 'nis', 'pin']);
        if (!$row) {
            return ['ok' => false, 'error' => 'Siswa tidak ditemukan.'];
        }

        $stored = trim((string) ($row->pin ?? ''));
        if ($stored !== '') {
            if (!FaceAuth::verifyPin((string) $currentPin, $stored, (string) ($row->nis ?? ''))) {
                return ['ok' => false, 'error' => 'PIN saat ini salah.'];
            }
        }

        DB::connection($this->connectionName())
            ->table('siswa')
            ->where('id', $siswaId)
            ->update([
                'pin' => FaceAuth::hashPin($newPin),
                'updated_at' => now(),
            ]);

        return ['ok' => true];
    }

    public function pinIsSet(string $siswaId): bool
    {
        $this->ensureAuthColumns();
        $pin = DB::connection($this->connectionName())
            ->table('siswa')
            ->where('id', $siswaId)
            ->value('pin');

        return trim((string) $pin) !== '';
    }

    public function passwordIsSet(string $siswaId): bool
    {
        $this->ensureAuthColumns();
        $password = DB::connection($this->connectionName())
            ->table('siswa')
            ->where('id', $siswaId)
            ->value('password');

        return trim((string) $password) !== '';
    }

    public function verifyFacePayPin(string $siswaIdOrNis, string $pin): bool
    {
        $this->ensureAuthColumns();
        $key = trim($siswaIdOrNis);
        $pin = preg_replace('/\D/', '', $pin) ?? '';
        if ($key === '' || strlen($pin) !== 3) {
            return false;
        }

        $row = DB::connection($this->connectionName())
            ->table('siswa')
            ->where(function ($q) use ($key) {
                $q->where('id', $key)->orWhere('nis', $key);
            })
            ->first(['nis', 'pin']);
        if (!$row) {
            return false;
        }

        return FaceAuth::verifyPin($pin, isset($row->pin) ? (string) $row->pin : null, (string) ($row->nis ?? ''));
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
