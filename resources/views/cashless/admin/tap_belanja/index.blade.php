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
        .opsi2-toolbar {
            display: grid;
            grid-template-columns: repeat(4, max-content);
            gap: 0.5rem;
            margin-bottom: 0.75rem;
        }
        .opsi2-toolbar .btn { min-height: 40px; }
        .opsi2-app .k-stage {
            width: 100%;
            max-width: none;
            aspect-ratio: 16 / 10;
            min-height: 360px;
            border-radius: 16px;
        }
        .opsi2-app .k-stage video {
            width: 100%;
            height: 100%;
            max-height: none;
            object-fit: cover;
            background: #000;
            display: block;
        }
        .opsi2-app #opsi2-list .list-group-item {
            padding-top: 0.85rem;
            padding-bottom: 0.85rem;
        }
        @media (max-width: 991.98px) {
            .tap-belanja-page { padding-top: 0.25rem !important; padding-bottom: 0.5rem !important; }
            .tap-belanja-page .page-heading { font-size: 1.15rem; margin-bottom: 0.6rem !important; }
            .tap-belanja-page .tap-tabs {
                flex-wrap: nowrap;
                overflow-x: auto;
                gap: 0.35rem;
                margin-bottom: 0.75rem !important;
                padding-bottom: 0.15rem;
            }
            .tap-belanja-page .tap-tabs .nav-link { white-space: nowrap; }
            .opsi2-toolbar { grid-template-columns: 1fr 1fr; }
            .opsi2-toolbar .btn { width: 100%; }
            .opsi2-toolbar .btn:last-child:nth-child(odd) { grid-column: 1 / -1; }
            .opsi2-app .k-stage {
                aspect-ratio: auto;
                height: 46vh;
                min-height: 240px;
                max-height: 460px;
            }
            .opsi2-app .k-stage video {
                width: 100% !important;
                height: 100% !important;
                min-height: 0 !important;
                max-height: none !important;
                border-radius: 0;
            }
            .opsi2-app .opsi2-note { display: none; }
            .opsi2-app .opsi2-pay-actions { display: grid !important; grid-template-columns: 1fr 1fr; }
            .opsi2-app .opsi2-pay-actions .btn { width: 100%; }
        }
    </style>
@endsection

@section('content')
    <div class="container-xxl py-4 tap-belanja-page">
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
            };
        </script>
        <script src="{{ asset('js/cashless/tap-belanja-face.js') }}?v=20261130q"></script>
        <script src="{{ asset('js/cashless/tap-belanja-face-opsi2.js') }}?v=20261201b"></script>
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

