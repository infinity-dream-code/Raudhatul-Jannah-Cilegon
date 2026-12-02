<div class="cashless-face-wrap opsi2-app">
    @unless($faceDbReady ?? false)
        <div class="alert alert-warning mb-2">
            Layanan FacePay sementara tidak tersedia. Hubungi admin ICT.
        </div>
    @endunless

    <div class="opsi2-shell">
        <div class="opsi2-unit-bar">
            <label class="opsi2-unit-label" for="opsi2-unit">Unit yang discan</label>
            <select id="opsi2-unit" class="form-select opsi2-unit-select">
                @php
                    $preloadUnits = $faceUnits ?? [];
                @endphp
                @if(count($preloadUnits))
                    @foreach($preloadUnits as $unit)
                        <option value="{{ $unit['code'] }}">
                            {{ $unit['name'] }} ({{ (int) ($unit['count'] ?? 0) }} siswa)
                        </option>
                    @endforeach
                @else
                    <option value="">Memuat unit…</option>
                @endif
            </select>
        </div>

        <div class="opsi2-toolbar" role="toolbar" aria-label="Kontrol kamera">
            <button type="button" class="btn btn-success" id="opsi2-cam-start">Aktifkan</button>
            <button type="button" class="btn btn-outline-secondary" id="opsi2-cam-stop" hidden>Hentikan</button>
            <button type="button" class="btn btn-outline-secondary" id="opsi2-cam-flip" hidden>Ganti</button>
            <button type="button" class="btn btn-outline-primary" id="opsi2-reload">Segarkan</button>
        </div>

        <div id="opsi2-status" class="opsi2-status" role="status">Kamera langsung menyala. Kemiripan memakai model yang sama dengan tab Wajah.</div>

        <div class="opsi2-layout">
            <section class="opsi2-camera-panel">
                <div class="k-stage" id="opsi2-video-wrap">
                    <video id="opsi2-video" playsinline webkit-playsinline autoplay muted></video>
                </div>
                <p class="text-muted small mt-2 mb-0 opsi2-note">
                    Kemiripan memakai model yang sama dengan tab Wajah. Foto hanya diambil untuk siswa yang angkanya belum tersimpan.
                    Hasil scan menampilkan beberapa anak yang paling mirip, masing-masing satu kali.
                    Daftar tidak berubah-ubah supaya mudah dipilih, lalu admin yang menekan untuk bayar.
                </p>
            </section>

            <section class="opsi2-result-panel">
                <div class="opsi2-result-card">
                    <div class="opsi2-result-head">
                        <strong>Wajah mirip</strong>
                        <button type="button" class="btn btn-sm btn-outline-primary" id="opsi2-rescan">Cari lagi</button>
                    </div>
                    <div id="opsi2-list" class="opsi2-list">
                        <div class="opsi2-list-empty">Arahkan wajah ke kamera.</div>
                    </div>
                </div>

                <div id="opsi2-pin" class="opsi2-pay-card" hidden>
                    <h5 class="opsi2-pay-title">Masukkan PIN</h5>
                    <p class="opsi2-pin-name mb-2">Siswa: <strong id="opsi2-pin-siswa">—</strong></p>
                    <div class="mb-2">
                        <label class="form-label" for="opsi2-pin-input">PIN FacePay (3 digit)</label>
                        <input
                            type="password"
                            inputmode="numeric"
                            pattern="[0-9]*"
                            maxlength="3"
                            id="opsi2-pin-input"
                            class="form-control opsi2-pin-input"
                            autocomplete="one-time-code"
                            placeholder="•••"
                        >
                    </div>
                    <p id="opsi2-pin-error" class="text-danger small mb-2" hidden></p>
                    <div class="opsi2-pay-actions">
                        <button type="button" class="btn btn-outline-secondary" id="opsi2-pin-cancel">Batal</button>
                        <button type="button" class="btn btn-primary" id="opsi2-pin-ok">Lanjut</button>
                    </div>
                </div>

                <div id="opsi2-pay" class="opsi2-pay-card" hidden>
                    <h5 class="opsi2-pay-title">Bayar kantin</h5>
                    <dl class="opsi2-pay-meta">
                        <div><dt>Nama</dt><dd id="opsi2-nama">—</dd></div>
                        <div><dt>Saldo</dt><dd id="opsi2-saldo">—</dd></div>
                        <div><dt>Limit harian</dt><dd id="opsi2-limit">—</dd></div>
                        <div><dt>Sisa limit</dt><dd id="opsi2-sisa-limit">—</dd></div>
                        <div><dt>Sisa setelah potong</dt><dd id="opsi2-sisa">—</dd></div>
                    </dl>
                    <div class="mb-2">
                        <label class="form-label" for="opsi2-nominal">Nominal (Rp)</label>
                        <input type="number" id="opsi2-nominal" class="form-control" min="100" step="100" value="1000">
                    </div>
                    <div class="mb-2">
                        <label class="form-label" for="opsi2-keterangan">Keterangan</label>
                        <input type="text" id="opsi2-keterangan" class="form-control" maxlength="50" placeholder="Opsional, max 50 karakter" autocomplete="off">
                    </div>
                    <p id="opsi2-error" class="text-danger small mb-2" hidden></p>
                    <div class="opsi2-pay-actions">
                        <button type="button" class="btn btn-outline-secondary" id="opsi2-cancel">Batal</button>
                        <button type="button" class="btn btn-primary" id="opsi2-confirm" disabled>Potong saldo</button>
                    </div>
                </div>
            </section>
        </div>
    </div>
</div>
