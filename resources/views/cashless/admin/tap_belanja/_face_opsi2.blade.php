<div class="cashless-face-wrap opsi2-app">
    @unless($faceDbReady ?? false)
        <div class="alert alert-warning">
            Layanan FacePay sementara tidak tersedia. Hubungi admin ICT.
        </div>
    @endunless

    <div class="d-flex flex-wrap gap-2 mb-3">
        <button type="button" class="btn btn-success btn-sm" id="opsi2-cam-start">Aktifkan kamera</button>
        <button type="button" class="btn btn-outline-secondary btn-sm" id="opsi2-cam-stop" hidden>Hentikan</button>
        <button type="button" class="btn btn-outline-secondary btn-sm" id="opsi2-cam-flip" hidden>Ganti kamera</button>
        <button type="button" class="btn btn-outline-primary btn-sm" id="opsi2-reload">Segarkan data</button>
    </div>

    <div id="opsi2-status" class="k-status mb-2" role="status">Kamera langsung menyala. Wajah dibandingkan ke data yang sudah ada di database.</div>

    <div class="row g-3">
        <div class="col-lg-7">
            <div class="k-stage" id="opsi2-video-wrap">
                <video id="opsi2-video" playsinline autoplay muted style="width:100%;border-radius:12px;background:#000;min-height:280px;"></video>
            </div>
            <p class="text-muted small mt-2 mb-0">
                Foto siswa tidak diunduh dan tidak diproses. Kemiripan dibaca dari data wajah yang sudah tersimpan di database.
                Hasil scan menampilkan beberapa anak yang paling mirip, masing-masing satu kali.
                Daftar tidak berubah-ubah supaya mudah dipilih, lalu admin yang menekan untuk bayar.
            </p>
        </div>
        <div class="col-lg-5">
            <div class="card">
                <div class="card-header fw-semibold">Wajah mirip</div>
                <div id="opsi2-list" class="list-group list-group-flush">
                    <div class="list-group-item text-muted">Arahkan wajah ke kamera.</div>
                </div>
                <div class="card-body border-top py-3">
                    <button type="button" class="btn btn-outline-primary w-100" id="opsi2-rescan">Cari kemiripan lagi</button>
                </div>
            </div>

            <div id="opsi2-pay" class="card mt-3" hidden>
                <div class="card-body">
                    <h5 class="card-title mb-3">Bayar kantin</h5>
                    <dl class="row mb-3">
                        <dt class="col-5">Nama</dt>
                        <dd class="col-7" id="opsi2-nama">—</dd>
                        <dt class="col-5">Saldo</dt>
                        <dd class="col-7" id="opsi2-saldo">—</dd>
                        <dt class="col-5">Limit harian</dt>
                        <dd class="col-7" id="opsi2-limit">—</dd>
                        <dt class="col-5">Sisa limit</dt>
                        <dd class="col-7" id="opsi2-sisa-limit">—</dd>
                        <dt class="col-5">Sisa setelah potong</dt>
                        <dd class="col-7" id="opsi2-sisa">—</dd>
                    </dl>
                    <div class="mb-3">
                        <label class="form-label" for="opsi2-nominal">Nominal (Rp)</label>
                        <input type="number" id="opsi2-nominal" class="form-control" min="100" step="100" value="1000">
                    </div>
                    <div class="mb-3">
                        <label class="form-label" for="opsi2-keterangan">Keterangan</label>
                        <input type="text" id="opsi2-keterangan" class="form-control" maxlength="50" placeholder="Opsional, max 50 karakter" autocomplete="off">
                    </div>
                    <p id="opsi2-error" class="text-danger small" hidden></p>
                    <div class="d-flex gap-2 justify-content-end">
                        <button type="button" class="btn btn-outline-secondary" id="opsi2-cancel">Batal</button>
                        <button type="button" class="btn btn-primary" id="opsi2-confirm" disabled>Potong saldo</button>
                    </div>
                </div>
            </div>
        </div>
    </div>
</div>
