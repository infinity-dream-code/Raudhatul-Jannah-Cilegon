<?php

namespace App\Support\FacePay;

use Illuminate\Support\Facades\Hash;

/**
 * Password login ortu + PIN FacePay (3 digit) di tabel siswa.
 */
final class FaceAuth
{
    public static function hashPassword(string $password): string
    {
        return Hash::make($password);
    }

    public static function verifyPassword(string $plain, ?string $stored): bool
    {
        $stored = trim((string) $stored);
        $plain = (string) $plain;
        if ($stored === '' || $plain === '') {
            return false;
        }

        // Hash Laravel
        if (str_starts_with($stored, '$2y$') || str_starts_with($stored, '$argon')) {
            return Hash::check($plain, $stored);
        }

        // Legacy MD5 (lowercase)
        if (strlen($stored) === 32 && ctype_xdigit($stored)) {
            return hash_equals(strtolower($stored), md5($plain));
        }

        // Plain (migrasi awal) — bandingkan lalu sebaiknya di-hash ulang saat login
        return hash_equals($stored, $plain);
    }

    public static function hashPin(string $pin): string
    {
        return Hash::make($pin);
    }

    public static function verifyPin(string $plain, ?string $stored, string $nisFallback = ''): bool
    {
        $plain = preg_replace('/\D/', '', (string) $plain) ?? '';
        if (strlen($plain) !== 3) {
            return false;
        }

        $stored = trim((string) $stored);
        if ($stored !== '') {
            if (str_starts_with($stored, '$2y$') || str_starts_with($stored, '$argon')) {
                return Hash::check($plain, $stored);
            }
            if (strlen($stored) === 32 && ctype_xdigit($stored)) {
                return hash_equals(strtolower($stored), md5($plain));
            }

            return hash_equals($stored, $plain);
        }

        // Belum set PIN: fallback 3 digit terakhir NIS / CustID digits
        $digits = preg_replace('/\D/', '', $nisFallback) ?? '';
        if (strlen($digits) < 3) {
            return false;
        }

        return hash_equals(substr($digits, -3), $plain);
    }

    public static function defaultPasswordFromNis(string $nis): string
    {
        $digits = preg_replace('/\D/', '', $nis) ?? '';
        if ($digits === '') {
            return trim($nis);
        }

        return strlen($digits) >= 6 ? substr($digits, -6) : $digits;
    }

    public static function defaultPinFromNis(string $nis): string
    {
        $digits = preg_replace('/\D/', '', $nis) ?? '';
        if (strlen($digits) < 3) {
            return '';
        }

        return substr($digits, -3);
    }
}
