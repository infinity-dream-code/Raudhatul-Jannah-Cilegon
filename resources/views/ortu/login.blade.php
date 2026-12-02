<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Login Orang Tua · {{ config('app.name') }}</title>
    <style>
        :root {
            --bg1: #ecfdf5;
            --bg2: #f0f9ff;
            --ink: #0f172a;
            --muted: #64748b;
            --line: #dbe4ef;
            --brand: #0d9488;
            --brand-dark: #0f766e;
            --danger: #b91c1c;
            --ok: #047857;
        }
        * { box-sizing: border-box; }
        body {
            margin: 0;
            min-height: 100vh;
            font-family: "Segoe UI", system-ui, sans-serif;
            color: var(--ink);
            background:
                radial-gradient(900px 420px at 10% -10%, #99f6e4 0%, transparent 55%),
                radial-gradient(800px 400px at 100% 0%, #bae6fd 0%, transparent 50%),
                linear-gradient(160deg, var(--bg1), var(--bg2));
            display: grid;
            place-items: center;
            padding: 1.25rem;
        }
        .card {
            width: min(420px, 100%);
            background: rgba(255,255,255,.92);
            border: 1px solid var(--line);
            border-radius: 20px;
            padding: 1.4rem 1.35rem 1.5rem;
            box-shadow: 0 18px 40px rgba(15, 23, 42, .08);
        }
        h1 { margin: 0 0 .35rem; font-size: 1.35rem; }
        .sub { margin: 0 0 1.1rem; color: var(--muted); font-size: .92rem; line-height: 1.45; }
        label { display: block; font-size: .82rem; font-weight: 600; margin-bottom: .35rem; }
        input {
            width: 100%;
            min-height: 46px;
            border: 1px solid var(--line);
            border-radius: 12px;
            padding: .65rem .85rem;
            font-size: 1rem;
            margin-bottom: .85rem;
        }
        input:focus { outline: 2px solid rgba(13,148,136,.35); border-color: var(--brand); }
        button {
            width: 100%;
            min-height: 48px;
            border: 0;
            border-radius: 12px;
            background: var(--brand);
            color: #fff;
            font-weight: 700;
            font-size: 1rem;
            cursor: pointer;
        }
        button:hover { background: var(--brand-dark); }
        .alert {
            border-radius: 12px;
            padding: .7rem .85rem;
            margin-bottom: .9rem;
            font-size: .9rem;
        }
        .alert-danger { background: #fef2f2; color: var(--danger); border: 1px solid #fecaca; }
        .alert-info { background: #ecfeff; color: #0e7490; border: 1px solid #a5f3fc; }
        .hint { margin-top: .9rem; font-size: .82rem; color: var(--muted); line-height: 1.4; }
    </style>
</head>
<body>
    <form class="card" method="post" action="{{ route('ortu.login') }}">
        @csrf
        <h1>Dashboard Orang Tua</h1>
        <p class="sub">Login dengan NIS anak untuk ubah password &amp; PIN FacePay.</p>

        @if(session('ortu_error'))
            <div class="alert alert-danger">{{ session('ortu_error') }}</div>
        @endif
        @if(session('ortu_info'))
            <div class="alert alert-info">{{ session('ortu_info') }}</div>
        @endif
        @if($errors->any())
            <div class="alert alert-danger">{{ $errors->first() }}</div>
        @endif

        <label for="nis">NIS</label>
        <input id="nis" name="nis" value="{{ old('nis') }}" required autocomplete="username" placeholder="NIS siswa">

        <label for="password">Password</label>
        <input id="password" type="password" name="password" required autocomplete="current-password" placeholder="Password">

        <button type="submit">Masuk</button>
        <p class="hint">
            Password default (jika belum diubah): <strong>6 digit terakhir NIS</strong>.
            PIN FacePay default: <strong>3 digit terakhir NIS</strong>.
        </p>
    </form>
</body>
</html>
