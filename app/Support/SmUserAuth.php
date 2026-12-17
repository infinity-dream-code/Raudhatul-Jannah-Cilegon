<?php

namespace App\Support;

use App\Support\FacePay\FaceAuth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Password login ortu diambil dari tabel smuser / sm_user (akun Android).
 */
final class SmUserAuth
{
    /**
     * @return array{ok: bool, error?: string, nis?: string, nama?: string, password_set?: bool}
     */
    public function verify(string $nis, string $password): array
    {
        $nis = trim($nis);
        $password = (string) $password;
        if ($nis === '' || $password === '') {
            return ['ok' => false, 'error' => 'NIS dan password wajib diisi.'];
        }

        $schema = $this->schema();
        if ($schema === null) {
            return ['ok' => false, 'error' => 'Tabel akun login (smuser) tidak ditemukan.'];
        }

        $row = $this->findRow($schema, $nis);
        if ($row === null) {
            return ['ok' => false, 'error' => 'NIS atau password salah.'];
        }

        $stored = trim((string) ($row->{$schema['password']} ?? ''));
        if ($stored === '' || !$this->matches($password, $stored, $row, $schema)) {
            return ['ok' => false, 'error' => 'NIS atau password salah.'];
        }

        $statusCol = $schema['status'] ?? null;
        if ($statusCol !== null && $this->isDisabled($row->{$statusCol} ?? null)) {
            return ['ok' => false, 'error' => 'Akun ini tidak aktif.'];
        }

        $nameCol = $schema['name'] ?? null;

        return [
            'ok' => true,
            'nis' => trim((string) ($row->{$schema['user']} ?? $nis)),
            'nama' => $nameCol ? trim((string) ($row->{$nameCol} ?? '')) : '',
            'password_set' => true,
        ];
    }

    public function hasPassword(string $nis): bool
    {
        $schema = $this->schema();
        if ($schema === null) {
            return false;
        }
        $row = $this->findRow($schema, $nis);
        if ($row === null) {
            return false;
        }

        return trim((string) ($row->{$schema['password']} ?? '')) !== '';
    }

    /**
     * @return array{ok: bool, error?: string}
     */
    public function changePassword(string $nis, string $current, string $newPassword): array
    {
        $nis = trim($nis);
        $newPassword = (string) $newPassword;
        if ($nis === '' || strlen($newPassword) < 6) {
            return ['ok' => false, 'error' => 'Password baru minimal 6 karakter.'];
        }

        $schema = $this->schema();
        if ($schema === null) {
            return ['ok' => false, 'error' => 'Tabel akun login (smuser) tidak ditemukan.'];
        }

        $row = $this->findRow($schema, $nis);
        if ($row === null) {
            return ['ok' => false, 'error' => 'Akun login tidak ditemukan.'];
        }

        $stored = trim((string) ($row->{$schema['password']} ?? ''));
        if ($stored !== '' && !$this->matches((string) $current, $stored, $row, $schema)) {
            return ['ok' => false, 'error' => 'Password saat ini salah.'];
        }

        $key = $row->{$schema['user']} ?? null;
        if ($key === null || trim((string) $key) === '') {
            return ['ok' => false, 'error' => 'Akun login tidak valid.'];
        }

        $encoded = $this->encode($newPassword, $stored);
        DB::connection($schema['connection'])
            ->table($schema['table'])
            ->where($schema['user'], $key)
            ->update([
                $schema['password'] => $encoded,
            ]);

        $saved = DB::connection($schema['connection'])
            ->table($schema['table'])
            ->where($schema['user'], $key)
            ->value($schema['password']);
        if (!hash_equals($encoded, trim((string) $saved))) {
            return ['ok' => false, 'error' => 'Password tidak tersimpan.'];
        }

        return ['ok' => true];
    }

    /**
     * @param  array{connection: string, table: string, user: string, password: string, name: ?string, status: ?string, salt: ?string}  $schema
     */
    private function findRow(array $schema, string $nis): ?object
    {
        $keys = $this->lookupKeys($schema['connection'], $nis);
        if ($keys === []) {
            return null;
        }

        $userCol = $schema['user'];
        $query = DB::connection($schema['connection'])->table($schema['table']);
        $query->where(function ($q) use ($userCol, $keys) {
            foreach ($keys as $key) {
                $q->orWhere($userCol, $key);
                $q->orWhereRaw('TRIM(`'.$userCol.'`) = ?', [$key]);
            }
        });

        $row = $query->first();

        return $row ?: null;
    }

    /**
     * @return list<string>
     */
    private function lookupKeys(string $connection, string $nis): array
    {
        $nis = trim($nis);
        $keys = [];
        $push = function (string $value) use (&$keys): void {
            $value = trim($value);
            if ($value !== '' && !in_array($value, $keys, true)) {
                $keys[] = $value;
            }
        };

        $push($nis);
        $digits = preg_replace('/\D/', '', $nis) ?? '';
        $push($digits);
        if ($digits !== '') {
            $push(ltrim($digits, '0'));
        }

        try {
            $cust = DB::connection($connection)->selectOne(
                'SELECT TRIM(CAST(CUSTID AS CHAR)) AS custid, TRIM(CAST(NOCUST AS CHAR)) AS nocust
                   FROM scctcust
                  WHERE TRIM(CAST(NOCUST AS CHAR)) = ?
                     OR TRIM(CAST(CUSTID AS CHAR)) = ?
                  LIMIT 1',
                [$nis, $nis !== '' ? $nis : $digits]
            );
            if ($cust) {
                $push((string) ($cust->nocust ?? ''));
                $push((string) ($cust->custid ?? ''));
            }
        } catch (Throwable) {
            // smuser bisa ada di DB yang tidak punya scctcust
        }

        return $keys;
    }

    /**
     * @param  array{salt: ?string}  $schema
     */
    private function matches(string $plain, string $stored, object $row, array $schema): bool
    {
        if (FaceAuth::verifyPassword($plain, $stored)) {
            return true;
        }

        $stored = trim($stored);
        if ($stored !== '' && strlen($stored) === 40 && ctype_xdigit($stored)) {
            return hash_equals(strtolower($stored), sha1($plain));
        }

        $saltCol = $schema['salt'] ?? null;
        $salt = $saltCol ? trim((string) ($row->{$saltCol} ?? '')) : '';
        if ($salt === '' || $stored === '') {
            return false;
        }

        $candidates = [
            md5($plain.$salt),
            md5($salt.$plain),
            md5($plain.':'.$salt),
            sha1($plain.$salt),
            sha1($salt.$plain),
        ];
        $storedLower = strtolower($stored);
        foreach ($candidates as $candidate) {
            if (hash_equals($storedLower, strtolower($candidate))) {
                return true;
            }
        }

        return false;
    }

    private function encode(string $plain, string $previous): string
    {
        $previous = trim($previous);
        if (str_starts_with($previous, '$2y$') || str_starts_with($previous, '$argon')) {
            return Hash::make($plain);
        }
        if (strlen($previous) === 40 && ctype_xdigit($previous)) {
            return sha1($plain);
        }

        return md5($plain);
    }

    private function isDisabled(mixed $value): bool
    {
        $status = strtolower(trim((string) $value));

        return in_array($status, ['0', 'n', 'nonaktif', 'inactive', 'disabled', 'blokir'], true);
    }

    /**
     * @return array{connection: string, table: string, user: string, password: string, name: ?string, status: ?string, salt: ?string}|null
     */
    private function schema(): ?array
    {
        $cacheKey = 'smuser_auth_schema_v1';
        $cached = Cache::get($cacheKey);
        if (is_array($cached) && isset($cached['table'], $cached['user'], $cached['password'], $cached['connection'])) {
            return $cached;
        }

        foreach (['DATA_MYSQL', 'FACE_MYSQL'] as $connection) {
            try {
                $tables = DB::connection($connection)->select(
                    "SELECT TABLE_NAME AS name
                       FROM information_schema.TABLES
                      WHERE TABLE_SCHEMA = DATABASE()
                        AND LOWER(TABLE_NAME) IN ('smuser', 'sm_user')"
                );
            } catch (Throwable $e) {
                Log::warning('smuser schema lookup failed', [
                    'connection' => $connection,
                    'message' => $e->getMessage(),
                ]);
                continue;
            }

            $names = [];
            foreach ($tables as $table) {
                $name = trim((string) ($table->name ?? ''));
                if ($name !== '') {
                    $names[strtolower($name)] = $name;
                }
            }

            $table = $names['smuser'] ?? $names['sm_user'] ?? null;
            if ($table === null) {
                continue;
            }

            $columns = $this->columns($connection, $table);
            $user = $this->pick($columns, ['userlogin', 'userid', 'user_id', 'username', 'user', 'login', 'nim', 'nis', 'nocust', 'kodeuser', 'iduser']);
            $password = $this->pick($columns, ['kunci', 'password', 'passwd', 'pwd', 'pass', 'userpassword', 'user_password', 'katasandi']);
            if ($user === null || $password === null) {
                Log::warning('smuser columns incomplete', [
                    'connection' => $connection,
                    'table' => $table,
                    'columns' => array_keys($columns),
                ]);
                continue;
            }

            $schema = [
                'connection' => $connection,
                'table' => $table,
                'user' => $user,
                'password' => $password,
                'name' => $this->pick($columns, ['nama', 'name', 'namauser', 'nmcust', 'fullname']),
                'status' => $this->pick($columns, ['status', 'aktif', 'active', 'stuser', 'isactive']),
                'salt' => $this->pick($columns, ['salt', 'usersalt', 'pwd_salt', 'passsalt']),
            ];
            Cache::put($cacheKey, $schema, 3600);

            return $schema;
        }

        return null;
    }

    /**
     * @return array<string, string> lowercase => actual column
     */
    private function columns(string $connection, string $table): array
    {
        $rows = DB::connection($connection)->select(
            'SELECT COLUMN_NAME AS name
               FROM information_schema.COLUMNS
              WHERE TABLE_SCHEMA = DATABASE()
                AND TABLE_NAME = ?',
            [$table]
        );
        $out = [];
        foreach ($rows as $row) {
            $name = trim((string) ($row->name ?? ''));
            if ($name !== '' && preg_match('/^[A-Za-z0-9_]+$/', $name)) {
                $out[strtolower($name)] = $name;
            }
        }

        return $out;
    }

    /**
     * @param  array<string, string>  $columns
     * @param  list<string>  $candidates
     */
    private function pick(array $columns, array $candidates): ?string
    {
        foreach ($candidates as $candidate) {
            if (isset($columns[$candidate])) {
                return $columns[$candidate];
            }
        }

        return null;
    }
}
