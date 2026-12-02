@extends('cashless.layouts.admin')
@section('title',$dataTitle??$mainTitle??$title??'Dashboard')
@section('style')
    <link rel="stylesheet" href="{{asset('main/libs/apex-charts/apex-charts.css')}}"/>
    <link rel="stylesheet" href="{{ asset('css/cashless-face-pay.css') }}?v=1"/>
    <link rel="stylesheet" href="{{ asset('vendor/toastify/toastify.min.css') }}?v=1"/>
    <style>
        .cashless-face-wrap .k-modal { position: fixed; inset: 0; z-index: 1090; display: flex; align-items: center; justify-content: center; }
        .cashless-face-wrap .k-modal[hidden] { display: none !important; }
        .cashless-face-wrap .k-modal__backdrop { position: absolute; inset: 0; background: rgba(0,0,0,.45); }
        .cashless-face-wrap .k-modal__dialog { position: relative; z-index: 1; max-width: 480px; width: calc(100% - 2rem); }
        .cashless-face-wrap .k-stage { position: relative; }
        .cashless-face-wrap .k-stage__overlay { position: absolute; inset: 0; pointer-events: none; }
        .cashless-face-wrap .k-target { position: absolute; border: 2px solid #22c55e; border-radius: 8px; box-sizing: border-box; }

        .tap-belanja-page {
            --tb-ink: #1f2937;
            --tb-muted: #6b7280;
            --tb-line: #e5e7eb;
            --tb-soft: #f3f4f6;
            --tb-brand: #2563eb;
            --tb-ok: #15803d;
            --tb-ok-soft: #dcfce7;
            width: 100%;
            max-width: 1320px;
            margin: 0 auto;
            padding: 1rem 0.75rem 1.5rem;
            color: var(--tb-ink);
        }
        .tap-belanja-page .page-heading { letter-spacing: -0.02em; }
        .tap-belanja-page .tap-tabs {
            display: flex;
            gap: 0.35rem;
            padding: 0.25rem;
            margin-bottom: 0.85rem;
            background: var(--tb-soft);
            border-radius: 14px;
        }
        .tap-belanja-page .tap-tabs .nav-item { flex: 1 1 0; min-width: 0; }
        .tap-belanja-page .tap-tabs .nav-link {
            width: 100%;
            border: 0;
            border-radius: 10px;
            color: var(--tb-muted);
            background: transparent;
            font-size: 0.86rem;
            font-weight: 600;
            padding: 0.55rem 0.4rem;
            text-align: center;
            white-space: nowrap;
        }
        .tap-belanja-page .tap-tabs .nav-link.active {
            color: #fff;
            background: var(--tb-brand);
            box-shadow: 0 8px 18px rgba(37, 99, 235, 0.22);
        }

        .opsi2-shell { display: grid; gap: 0.65rem; }
        .opsi2-unit-bar {
            display: grid;
            gap: 0.35rem;
            padding: 0.7rem 0.8rem;
            border: 1px solid var(--tb-line);
            border-radius: 14px;
            background: #fff;
        }
        .opsi2-unit-label {
            margin: 0;
            font-size: 0.8rem;
            font-weight: 600;
            color: var(--tb-muted);
        }
        .opsi2-unit-select {
            min-height: 44px;
            border-radius: 12px;
            font-weight: 600;
        }
        .opsi2-toolbar {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
            gap: 0.45rem;
        }
        .opsi2-toolbar .btn {
            min-height: 42px;
            border-radius: 12px;
            font-weight: 600;
            font-size: 0.88rem;
            padding: 0.45rem 0.55rem;
        }
        .opsi2-status {
            margin: 0;
            padding: 0.7rem 0.85rem;
            border-radius: 12px;
            background: #ecfdf3;
            color: var(--tb-ok);
            font-size: 0.9rem;
            line-height: 1.35;
        }
        .opsi2-status.k-status--warn,
        .opsi2-status.is-warn {
            background: #fff7ed;
            color: #b54708;
        }
        .opsi2-layout {
            display: grid;
            grid-template-columns: minmax(0, 1.35fr) minmax(280px, 0.9fr);
            gap: 0.85rem;
            align-items: start;
        }
        .opsi2-app .k-stage {
            width: 100%;
            max-width: none;
            aspect-ratio: 16 / 10;
            min-height: 360px;
            border-radius: 18px;
            overflow: hidden;
            background: #0f172a;
            box-shadow: 0 14px 34px rgba(15, 23, 42, 0.18);
        }
        .opsi2-app .k-stage video {
            width: 100%;
            height: 100%;
            object-fit: cover;
            background: #000;
            display: block;
        }
        .opsi2-result-card,
        .opsi2-pay-card {
            background: #fff;
            border: 1px solid var(--tb-line);
            border-radius: 16px;
            overflow: hidden;
            box-shadow: 0 8px 24px rgba(15, 23, 42, 0.05);
        }
        .opsi2-result-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 0.75rem;
            padding: 0.75rem 0.9rem;
            border-bottom: 1px solid var(--tb-line);
            background: #fafafa;
        }
        .opsi2-result-head .btn {
            border-radius: 999px;
            min-height: 34px;
            padding: 0.25rem 0.8rem;
            font-weight: 600;
        }
        .opsi2-list { display: grid; }
        .opsi2-list-empty {
            padding: 1rem 0.9rem;
            color: var(--tb-muted);
            font-size: 0.92rem;
        }
        .opsi2-match {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 0.75rem;
            width: 100%;
            border: 0;
            border-top: 1px solid var(--tb-line);
            background: #fff;
            text-align: left;
            padding: 0.85rem 0.9rem;
            cursor: pointer;
        }
        .opsi2-match:first-child { border-top: 0; }
        .opsi2-match:active,
        .opsi2-match:hover { background: #f8fafc; }
        .opsi2-match__meta {
            display: grid;
            gap: 0.1rem;
            min-width: 0;
        }
        .opsi2-match__meta strong {
            font-size: 0.95rem;
            line-height: 1.25;
        }
        .opsi2-match__meta small {
            color: var(--tb-muted);
            font-size: 0.78rem;
        }
        .opsi2-match__pct {
            flex: 0 0 auto;
            min-width: 3.1rem;
            text-align: center;
            border-radius: 999px;
            padding: 0.35rem 0.55rem;
            background: #f1f5f9;
            color: #475569;
            font-weight: 700;
            font-size: 0.9rem;
        }
        .opsi2-match__pct.is-strong {
            background: var(--tb-ok-soft);
            color: #166534;
        }
        .opsi2-pay-card { margin-top: 0.75rem; padding: 0.9rem; }
        .opsi2-pay-title {
            margin: 0 0 0.75rem;
            font-size: 1.05rem;
            font-weight: 700;
        }
        .opsi2-pin-name {
            margin: 0;
            color: var(--tb-muted);
            font-size: 0.9rem;
        }
        .opsi2-pin-input {
            letter-spacing: 0.45em;
            font-size: 1.35rem;
            font-weight: 700;
            text-align: center;
            min-height: 52px;
        }
        .opsi2-pay-meta {
            display: grid;
            gap: 0.45rem;
            margin: 0 0 0.85rem;
        }
        .opsi2-pay-meta > div {
            display: grid;
            grid-template-columns: 1fr 1.2fr;
            gap: 0.5rem;
            font-size: 0.9rem;
        }
        .opsi2-pay-meta dt {
            margin: 0;
            color: var(--tb-muted);
            font-weight: 500;
        }
        .opsi2-pay-meta dd {
            margin: 0;
            text-align: right;
            font-weight: 600;
        }
        .opsi2-pay-actions {
            display: grid;
            grid-template-columns: 1fr 1.2fr;
            gap: 0.5rem;
        }
        .opsi2-pay-actions .btn {
            min-height: 44px;
            border-radius: 12px;
            font-weight: 600;
        }

        @media (max-width: 991.98px) {
            body.tap-belanja-dense .layout-navbar.container-xxl {
                margin-left: 0 !important;
                margin-right: 0 !important;
                max-width: none !important;
                border-radius: 0 !important;
            }
            body.tap-belanja-dense .layout-page {
                padding-left: 0 !important;
                padding-right: 0 !important;
            }
            body.tap-belanja-dense .content-wrapper > .container-p-y,
            body.tap-belanja-dense .content-wrapper > .container-fluid {
                padding: 0 !important;
            }
            body.tap-belanja-dense .content-footer { display: none !important; }

            .tap-belanja-page {
                max-width: none !important;
                width: 100% !important;
                margin: 0 !important;
                padding: 0.4rem 0.55rem 0.85rem !important;
            }
            .tap-belanja-page .page-heading {
                font-size: 1.08rem;
                margin-bottom: 0.45rem !important;
            }
            .tap-belanja-page .tap-tabs {
                margin-bottom: 0.55rem;
                overflow-x: auto;
                -webkit-overflow-scrolling: touch;
            }
            .tap-belanja-page .tap-tabs .nav-link {
                font-size: 0.78rem;
                padding: 0.5rem 0.25rem;
            }
            .opsi2-shell { gap: 0.45rem; }
            .opsi2-toolbar {
                grid-template-columns: repeat(2, minmax(0, 1fr));
                gap: 0.35rem;
            }
            .opsi2-toolbar .btn[hidden] { display: none !important; }
            .opsi2-toolbar .btn {
                min-height: 40px;
                font-size: 0.82rem;
            }
            .opsi2-status {
                padding: 0.55rem 0.7rem;
                font-size: 0.82rem;
                border-radius: 10px;
            }
            .opsi2-layout {
                grid-template-columns: 1fr;
                gap: 0.55rem;
            }
            .opsi2-app .k-stage {
                aspect-ratio: auto;
                height: min(52vh, 480px);
                min-height: 260px;
                border-radius: 14px;
                box-shadow: none;
            }
            .opsi2-result-card,
            .opsi2-pay-card { border-radius: 14px; }
            .opsi2-result-head { padding: 0.65rem 0.75rem; }
            .opsi2-match { padding: 0.75rem; }
            .opsi2-note { display: none; }
        }
    </style>
@endsection

@section('content')
    <script>document.body.classList.add('tap-belanja-dense');</script>
    <div class="tap-belanja-page">
        <h3 class="page-heading fw-bold mb-3">{{ $mainTitle ?? $title ?? 'Tap Belanja' }}</h3>

        <ul class="nav nav-pills mb-4 tap-tabs" role="tablist">
            <li class="nav-item">
                <button class="nav-link active" id="tab-rfid-btn" data-bs-toggle="pill" data-bs-target="#tab-rfid" type="button" role="tab">RFID / Tap kartu</button>
            </li>
            <li class="nav-item">
                <button class="nav-link" id="tab-face-btn" data-bs-toggle="pill" data-bs-target="#tab-face" type="button" role="tab">Wajah (FacePay)</button>
            </li>
            <li class="nav-item">
                <button class="nav-link" id="tab-face2-btn" data-bs-toggle="pill" data-bs-target="#tab-face2" type="button" role="tab">Wajah Opsi 2</button>
            </li>
        </ul>

        <div class="tab-content">
            <div class="tab-pane fade show active" id="tab-rfid" role="tabpanel">
    <div class="d-flex justify-content-center align-items-center" style="min-height: 60vh;">
        <div class="w-100 m-auto" style="max-width: 640px;">
            <form id="form-data">
                <div class="card">
                    <div class="card-body">
                        <fieldset class="form-fieldset pb-0">
                            <div class="col mb-5">
                                <div class="input-group">
                                    <span class="input-group-text" style="width: 120px;">TAP ID</span>
                                    <input type="text" class="form-control form-control-lg" placeholder="TAP ID"
                                           name="tap_id" id="tap_id" aria-describedby="tap_id" enterkeyhint="done" inputmode="numeric">
                                </div>
                            </div>
                            <div class="col mb-5">
                                <div class="input-group">
                                    <span class="input-group-text" style="width: 120px;">NAMA</span>
                                    <input type="text" class="form-control form-control-lg" placeholder="NAMA"
                                           name="nama"
                                           id="nama" aria-describedby="nama" readonly>
                                </div>
                            </div>
                            <div class="col mb-5">
                                <div class="input-group">
                                    <span class="input-group-text" style="width: 120px;">SALDO</span>
                                    <input type="text" class="form-control form-control-lg" placeholder="SALDO"
                                           name="saldo"
                                           id="saldo" aria-describedby="saldo" readonly>
                                </div>
                            </div>
                            <div class="col mb-5">
                                <div class="input-group">
                                    <span class="input-group-text" style="width: 120px;">LIMIT HARIAN</span>
                                    <input type="text" class="form-control form-control-lg" placeholder="LIMIT HARIAN"
                                           id="limit_harian" readonly tabindex="-1">
                                </div>
                            </div>
                            <div class="col mb-5">
                                <div class="input-group">
                                    <span class="input-group-text" style="width: 120px;">SISA LIMIT</span>
                                    <input type="text" class="form-control form-control-lg" placeholder="SISA LIMIT HARI INI"
                                           id="sisa_limit_harian" readonly tabindex="-1">
                                </div>
                            </div>
                            <div class="col mb-5">
                                <div class="input-group">
                                    <span class="input-group-text" style="width: 120px;">BELANJA</span>
                                    <input type="text" class="form-control form-control-lg formattedNumber"
                                           placeholder="BELANJA" name="belanja" id="belanja" aria-describedby="belanja" enterkeyhint="done" inputmode="numeric">
                                </div>
                            </div>
                            <div class="col mb-5">
                                <div class="input-group">
                                    <span class="input-group-text" style="width: 120px;">KETERANGAN</span>
                                    <input type="text" class="form-control form-control-lg"
                                           placeholder="Opsional, max 50 karakter"
                                           name="keterangan" id="keterangan" maxlength="50" autocomplete="off">
                                </div>
                            </div>
                        </fieldset>
                    </div>
                    <div class="card-footer text-end">
                        <button type="submit" class="btn btn-primary">Proses</button>
                    </div>
                </div>
            </form>
        </div>
    </div>
            </div>

            <div class="tab-pane fade" id="tab-face" role="tabpanel">
                @include('cashless.admin.tap_belanja._face')
            </div>

            <div class="tab-pane fade" id="tab-face2" role="tabpanel">
                @include('cashless.admin.tap_belanja._face_opsi2')
            </div>
        </div>
    </div>
@endsection
@section('errorInputHelper', true)
@section('script')
    @if($faceDbReady ?? false)
        <script src="{{ asset('vendor/toastify/toastify.min.js') }}?v=1"></script>
        <script src="{{ asset('vendor/face-api/face-api.min.js') }}?v=1"></script>
        <script src="{{ asset('js/cashless/presensi-camera.js') }}?v=1"></script>
        <script>
            window.TAP_BELANJA_FACE = {
                referencesUrl: @json(route('cashless.admin.tap-belanja.face-references')),
                embeddingsUrl: @json(route('cashless.admin.tap-belanja.face-embeddings')),
                matchUrl: @json(route('cashless.admin.tap-belanja.face-match')),
                descriptorsUrl: @json(route('cashless.admin.tap-belanja.face-descriptors')),
                saldoUrl: @json(route('cashless.admin.tap-belanja.get-saldo-nis')),
                paymentUrl: @json(route('cashless.admin.tap-belanja.payment-nis')),
                csrf: @json(csrf_token()),
                modelUrl: @json(asset('vendor/face-api/weights')),
                humanUrl: @json(asset('vendor/human/human.js')),
                humanModelUrl: @json(asset('vendor/human/models')),
                humanFrameUrl: @json(asset('js/cashless/human-frame.html')),
                units: @json($faceUnits ?? []),
            };
        </script>
        <script src="{{ asset('js/cashless/tap-belanja-face.js') }}?v=20261130q"></script>
        <script src="{{ asset('js/cashless/tap-belanja-face-opsi2.js') }}?v=20261202a"></script>
        <script defer>
            document.addEventListener('DOMContentLoaded', function () {
                var faceTab = document.getElementById('tab-face-btn');
                var faceTab2 = document.getElementById('tab-face2-btn');
                var started = false;
                function bootFace() {
                    if (window.CashlessTapBelanjaFaceOpsi2) window.CashlessTapBelanjaFaceOpsi2.stop();
                    if (!window.CashlessTapBelanjaFace) return;
                    if (!started) {
                        started = true;
                        if (window.CashlessTapBelanjaFace.ensureRefs) {
                            window.CashlessTapBelanjaFace.ensureRefs();
                        }
                    }
                }
                if (faceTab) {
                    faceTab.addEventListener('shown.bs.tab', bootFace);
                }
                if (faceTab2) {
                    faceTab2.addEventListener('shown.bs.tab', function () {
                        if (window.CashlessTapBelanjaFace) window.CashlessTapBelanjaFace.stopCamera();
                        if (window.CashlessTapBelanjaFaceOpsi2) window.CashlessTapBelanjaFaceOpsi2.init();
                    });
                }
            });
        </script>
    @endif
    <script type="text/javascript" defer>
        document.addEventListener("DOMContentLoaded", function () {
            function formatRupiah(amount) {
                if (amount === null || amount === undefined || amount === '') return 'Rp 0';
                const num = Math.round(Number(amount));
                return 'Rp. ' + num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
            }

            let currentIDStatus = false;
            const tapIdInput = document.getElementById('tap_id');
            tapIdInput.focus();
            document.getElementById('form-data').addEventListener('submit', async function (e) {
                e.preventDefault();
                clearErrorMessages('form-data');
                const form = e.target;
                let request = false;
                const formData = new FormData(this);
                let tap_id = (formData.get('tap_id') || '').toString().trim();
                let belanja = formData.get('belanja');

                if (!tap_id && !belanja) {
                    warningAlert('Silahkan tap kartu terlebih dahulu', 'tap_id');
                } else if (tap_id && !belanja) {
                    loadingAlert("Memproses Kartu...");
                    request = cashlessRequest('/cashless/admin/tap-belanja/get-saldo', {
                        method: "POST",
                        body: formData
                    });
                } else if (tap_id && belanja) {
                    loadingAlert("Memproses Belanja...");
                    request = cashlessRequest('/cashless/admin/tap-belanja/payment', {
                        method: "POST",
                        body: formData
                    });
                }

                if (request) {
                    let processForm = await cashlessSubmit(request);
                    if (processForm.success === true) {
                        const result = processForm.data.data;
                        if (tap_id && !belanja) {
                            // Terima array [id, saldo, nama] (minimal 3 elemen)
                            const ok = Array.isArray(result) && result.length >= 3 && result[2] !== undefined;
                            if (!ok) {
                                warningAlert('Data tidak ditemukan, silahkan tap kartu yang valid', 'tap_id');
                                document.getElementById('saldo').value = 0;
                                document.getElementById('nama').value = '';
                            } else {
                                const batasanUtang = Number(processForm.data.batasan_utang) || 0;
                                document.getElementById('belanja').setAttribute('max', Math.max(0, (Number(result[1]) || 0) + batasanUtang));
                                document.getElementById('saldo').value = result[1];
                                document.getElementById('nama').value = result[2];
                                const limitHarian = Number(processForm.data.limit_harian) || 0;
                                const sisaLimit = processForm.data.sisa_limit_harian;
                                document.getElementById('limit_harian').value =
                                    limitHarian > 0 ? formatRupiah(limitHarian) : 'Tanpa limit';
                                document.getElementById('sisa_limit_harian').value =
                                    (sisaLimit === null || sisaLimit === undefined) ? 'Tanpa limit' : formatRupiah(sisaLimit);
                                currentIDStatus = true;
                                Swal.close();
                            }
                        } else if (tap_id && belanja) {
                            const hasil = processForm.data;
                            switch (hasil.code) {
                                case 1000:
                                    form.reset();
                                    let message = hasil.message;
                                    let nama = hasil.data.nama;
                                    let sisa = formatRupiah(hasil.data.sisa_saldo ?? 0);
                                    successAlert(`${message} <br> Nama Siswa : ${nama} <br> Sisa Saldo : ${sisa}` , 'tap_id');
                                    currentIDStatus = false;
                                    break;
                                case 2001:
                                    warningAlert(hasil.message, 'belanja');
                                    break;
                                case 2002:
                                    warningAlert(hasil.message);
                                    break;
                                case 2003:
                                    warningAlert(hasil.message);
                                    break;
                                case 9999:
                                    warningAlert(hasil.message);
                                    break;
                                default:
                                    warningAlert(hasil.message ?? "Terjadi kesalahan, silahkan hubungi admin");
                                    break;
                            }
                        }
                    } else {
                        if (tap_id && !belanja) {
                            warningAlert(
                                'Data tidak ditemukan, silahkan tap kartu yang valid',
                                'tap_id'
                            )
                            currentIDStatus = false
                        }
                        if (processForm.errors) {
                            processErrors(processForm.errors, 'tap_id');
                        }
                    }
                }
            });

            document.addEventListener('keypress', function (e) {
                const allowedClasses = ['formattedNumber', 'onlyNumber', 'onlyNumberWithPrefix'];
                if (allowedClasses.some(cls => e.target.classList.contains(cls))) {
                    const charCode = e.which || e.keyCode;
                    if (
                        charCode === 13 ||
                        charCode === 8  ||
                        charCode === 0
                    ) {
                        return;
                    }

                    if (charCode < 48 || charCode > 57) {
                        e.preventDefault();
                    }
                }
            });

            document.addEventListener('paste', function (e) {
                const allowedClasses = ['formattedNumber', 'onlyNumber'];
                if (allowedClasses.some(cls => e.target.classList.contains(cls))) {
                    const inputElement = e.target;
                    const oldElementValue = inputElement.value;
                    if (inputElement.hasAttribute('readonly') || inputElement.disabled) {
                        e.preventDefault();
                        return;
                    }
                    e.preventDefault();
                    const clipboardData = (e.clipboardData || window.clipboardData).getData('text');
                    const sanitizedValue = clipboardData.replace(/[^0-9]/g, '');
                    const sanitizedOldElementValue = oldElementValue.replace(/[^0-9]/g, '');
                    if (sanitizedValue) {
                        let parsedNumber = parseInt(sanitizedValue, 10);
                        parsedNumber = parsedNumber + parseInt(sanitizedOldElementValue,10);

                        if (inputElement.hasAttribute('max')) {
                            const maxValue = parseInt(inputElement.getAttribute('max'), 10);
                            if (!isNaN(maxValue) && parsedNumber > maxValue) {
                                parsedNumber = maxValue;
                            }
                        }
                        if (inputElement.hasAttribute('min')) {
                            const minValue = parseInt(inputElement.getAttribute('min'), 10);
                            if (!isNaN(minValue) && parsedNumber < minValue) {
                                parsedNumber = minValue;
                            }
                        }
                        if (inputElement.classList.contains('onlyNumber')){
                            inputElement.value = parsedNumber;
                        }else{
                            inputElement.value = parsedNumber.toLocaleString('id-ID');
                        }
                    }
                }
            });

            document.addEventListener('input', function (e) {
                const allowedClasses = ['formattedNumber', 'onlyNumber'];
                if (allowedClasses.some(cls => e.target.classList.contains(cls))) {
                    const inputElement = e.target;
                    const formattedValue = inputElement.value;
                    // const cursorPosition = inputElement.selectionStart;
                    let parsedNumber = parseInt(formattedValue.replace(/\./g, ''), 10);
                    if (!isNaN(parsedNumber)) {
                        if (inputElement.hasAttribute('max')) {
                            const maxValue = parseInt(inputElement.getAttribute('max'), 10);
                            if (!isNaN(maxValue) && parsedNumber > maxValue) {
                                parsedNumber = maxValue;
                            }
                        }
                        if (inputElement.hasAttribute('min')) {
                            const minValue = parseInt(inputElement.getAttribute('min'), 10);
                            if (!isNaN(minValue) && parsedNumber < minValue) {
                                parsedNumber = minValue;
                            }
                        }
                        let formattedString;
                        if (inputElement.classList.contains('formattedNumber')) {
                            formattedString = parsedNumber.toLocaleString('id-ID');
                        } else {
                            formattedString = parsedNumber;
                        }
                        inputElement.value = formattedString;
                        // const newCursorPosition = Math.max(0, cursorPosition + (formattedString.length - formattedValue.length));
                        // inputElement.setSelectionRange(newCursorPosition, newCursorPosition);
                    }
                }
            });
        });
    </script>
@endsection

