<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Akun Orang Tua · {{ config('app.name') }}</title>
    <style>
        :root {
            --ink: #0f172a;
            --muted: #64748b;
            --line: #dbe4ef;
            --brand: #0d9488;
            --brand-dark: #0f766e;
            --danger: #b91c1c;
            --ok: #047857;
            --warn: #b45309;
        }
        * { box-sizing: border-box; }
        body {
            margin: 0;
            min-height: 100vh;
            font-family: "Segoe UI", system-ui, sans-serif;
            color: var(--ink);
            background:
                radial-gradient(900px 420px at 8% -12%, #99f6e4 0%, transparent 55%),
                linear-gradient(160deg, #ecfdf5, #f8fafc 45%, #eff6ff);
        }
        .wrap { width: min(920px, calc(100% - 1.5rem)); margin: 0 auto; padding: 1.25rem 0 2rem; }
        header {
            display: flex;
            flex-wrap: wrap;
            gap: .75rem;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 1rem;
        }
        h1 { margin: 0; font-size: 1.35rem; }
        .meta { margin: .2rem 0 0; color: var(--muted); font-size: .92rem; }
        .btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-height: 42px;
            padding: 0 .95rem;
            border-radius: 11px;
            border: 1px solid var(--line);
            background: #fff;
            color: var(--ink);
            text-decoration: none;
            font-weight: 600;
            cursor: pointer;
        }
        .btn-primary { background: var(--brand); border-color: var(--brand); color: #fff; }
        .btn-primary:hover { background: var(--brand-dark); }
        .grid {
            display: grid;
            gap: 1rem;
            grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
        }
        .card {
            background: rgba(255,255,255,.94);
            border: 1px solid var(--line);
            border-radius: 18px;
            padding: 1.1rem 1.15rem 1.2rem;
            box-shadow: 0 12px 28px rgba(15, 23, 42, .05);
        }
        .card h2 { margin: 0 0 .35rem; font-size: 1.05rem; }
        .card p.desc { margin: 0 0 .9rem; color: var(--muted); font-size: .88rem; line-height: 1.45; }
        label { display: block; font-size: .8rem; font-weight: 600; margin-bottom: .3rem; }
        input {
            width: 100%;
            min-height: 44px;
            border: 1px solid var(--line);
            border-radius: 11px;
            padding: .55rem .8rem;
            font-size: 1rem;
            margin-bottom: .75rem;
            letter-spacing: .08em;
        }
        input:focus { outline: 2px solid rgba(13,148,136,.3); border-color: var(--brand); }
        .badge {
            display: inline-block;
            border-radius: 999px;
            padding: .2rem .55rem;
            font-size: .75rem;
            font-weight: 700;
            margin-bottom: .75rem;
        }
        .badge-ok { background: #ecfdf5; color: var(--ok); border: 1px solid #a7f3d0; }
        .badge-warn { background: #fffbeb; color: var(--warn); border: 1px solid #fde68a; }
        .alert {
            border-radius: 12px;
            padding: .75rem .9rem;
            margin-bottom: 1rem;
            font-size: .92rem;
        }
        .alert-ok { background: #ecfdf5; color: var(--ok); border: 1px solid #a7f3d0; }
        .alert-danger { background: #fef2f2; color: var(--danger); border: 1px solid #fecaca; }
        .alert-warn { background: #fffbeb; color: var(--warn); border: 1px solid #fde68a; }
        .actions { display: flex; justify-content: flex-end; }
    </style>
</head>
<body>
    <div class="wrap">
        <header>
            <div>
                <h1>{{ $siswa['nama'] }}</h1>
                <p class="meta">NIS {{ $siswa['nis'] }} · Pengaturan akun FacePay</p>
            </div>
            <form method="post" action="{{ route('ortu.logout') }}">
                @csrf
                <button class="btn" type="submit">Keluar</button>
            </form>
        </header>

        @if(session('ortu_success'))
            <div class="alert alert-ok">{{ session('ortu_success') }}</div>
        @endif
        @if(session('ortu_error'))
            <div class="alert alert-danger">{{ session('ortu_error') }}</div>
        @endif
        @if($errors->any())
            <div class="alert alert-danger">{{ $errors->first() }}</div>
        @endif
        @if($mustSetPassword)
            <div class="alert alert-warn">
                Anda masih memakai password default. Segera ubah password di formulir sebelah kiri.
            </div>
        @endif

        <div class="grid">
            <section class="card">
                <h2>Ubah Password</h2>
                <p class="desc">Password dipakai untuk masuk dashboard orang tua.</p>
                @if($passwordSet)
                    <span class="badge badge-ok">Password sudah diubah</span>
                @else
                    <span class="badge badge-warn">Masih default (6 digit akhir NIS)</span>
                @endif

                <form method="post" action="{{ route('ortu.password.update') }}">
                    @csrf
                    @if($passwordSet)
                        <label for="current_password">Password saat ini</label>
                        <input id="current_password" type="password" name="current_password" autocomplete="current-password" required>
                    @endif
                    <label for="password">Password baru (min. 6)</label>
                    <input id="password" type="password" name="password" autocomplete="new-password" minlength="6" required>
                    <label for="password_confirmation">Ulangi password baru</label>
                    <input id="password_confirmation" type="password" name="password_confirmation" autocomplete="new-password" minlength="6" required>
                    <div class="actions">
                        <button class="btn btn-primary" type="submit">Simpan Password</button>
                    </div>
                </form>
            </section>

            <section class="card">
                <h2>Ubah PIN FacePay</h2>
                <p class="desc">
                    PIN 3 digit dipakai saat potong saldo di kantin (Opsi 2).
                    @if(!$pinSet && $defaultPinHint)
                        Default saat ini: <strong>{{ $defaultPinHint }}</strong> (3 digit terakhir NIS).
                    @endif
                </p>
                @if($pinSet)
                    <span class="badge badge-ok">PIN khusus aktif</span>
                @else
                    <span class="badge badge-warn">Belum di-set (pakai 3 digit NIS)</span>
                @endif

                <form method="post" action="{{ route('ortu.pin.update') }}">
                    @csrf
                    @if($pinSet)
                        <label for="current_pin">PIN saat ini</label>
                        <input id="current_pin" type="password" name="current_pin" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="one-time-code" required>
                    @endif
                    <label for="pin">PIN baru (3 digit)</label>
                    <input id="pin" type="password" name="pin" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="new-password" required>
                    <label for="pin_confirmation">Ulangi PIN baru</label>
                    <input id="pin_confirmation" type="password" name="pin_confirmation" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="new-password" required>
                    <div class="actions">
                        <button class="btn btn-primary" type="submit">{{ $pinSet ? 'Ubah PIN' : 'Set PIN' }}</button>
                    </div>
                </form>
            </section>
        </div>
    </div>
</body>
</html>
