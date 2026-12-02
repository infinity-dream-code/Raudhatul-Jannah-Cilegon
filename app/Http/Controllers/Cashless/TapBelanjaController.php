<?php

namespace App\Http\Controllers\Cashless;

use App\Http\Controllers\Controller;
use App\Models\SmBatasan;
use App\Models\ValidationMessage;
use App\Support\FacePay\FaceKantinBelanjaLog;
use App\Support\FacePay\FaceStudentRepository;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Validator;

class TapBelanjaController extends Controller
{
    public string $title;

    public function __construct()
    {
        $this->title = 'Tap Belanja';
    }

    public function index(FaceStudentRepository $faceRepo)
    {
        $faceStatus = $faceRepo->pingStatus();
        $this->warmCashlessDb();

        $faceUnits = [];
        if ($faceStatus['ok']) {
            try {
                $faceUnits = $faceRepo->listUnits();
            } catch (\Throwable $e) {
                Log::warning('face units preload failed', ['message' => $e->getMessage()]);
            }
        }

        return view('cashless.admin.tap_belanja.index', [
            'title' => $this->title,
            'faceDbReady' => $faceStatus['ok'],
            'faceUnits' => $faceUnits,
        ]);
    }

    public function faceReferences(Request $request, FaceStudentRepository $faceRepo): JsonResponse
    {
        $faceStatus = $faceRepo->pingStatus();
        if (!$faceStatus['ok']) {
            return response()->json([
                'ok' => false,
                'error' => 'Layanan FacePay sementara tidak tersedia. Hubungi admin ICT.',
            ], 502);
        }

        if ($request->boolean('meta')) {
            try {
                return response()->json([
                    'ok' => true,
                    'data' => $faceRepo->listFotoMeta(),
                ]);
            } catch (\Throwable $e) {
                Log::error('face meta failed', ['message' => $e->getMessage()]);

                return response()->json([
                    'ok' => false,
                    'error' => 'Gagal memeriksa data wajah.',
                ], 500);
            }
        }

        if ($request->boolean('missing')) {
            $page = max(1, (int) $request->query('page', 1));
            $perPage = max(1, min(4, (int) $request->query('per_page', 2)));
            $unit = trim((string) $request->query('unit', ''));

            try {
                @ini_set('memory_limit', '512M');
                $result = $faceRepo->listMissingFaceApi($page, $perPage, $unit !== '' ? $unit : null);

                return response()->json([
                    'ok' => true,
                    'data' => $result['data'],
                    'meta' => [
                        'page' => $page,
                        'per_page' => $perPage,
                        'total' => $result['total'],
                        'last_page' => max(1, (int) ceil($result['total'] / max(1, $perPage))),
                    ],
                ]);
            } catch (\Throwable $e) {
                Log::error('faceReferences missing failed', ['message' => $e->getMessage()]);

                return response()->json([
                    'ok' => false,
                    'error' => 'Gagal memuat foto yang belum punya descriptor.',
                ], 500);
            }
        }

        $page = max(1, (int) $request->query('page', 1));
        $perPage = max(5, min(50, (int) $request->query('per_page', 20)));

        try {
            @ini_set('memory_limit', '512M');
            $total = $faceRepo->countWithFoto();
            $data = $faceRepo->listWithFoto($page, $perPage);

            return response()->json([
                'ok' => true,
                'data' => $data,
                'meta' => [
                    'page' => $page,
                    'per_page' => $perPage,
                    'total' => $total,
                    'last_page' => max(1, (int) ceil($total / $perPage)),
                ],
            ]);
        } catch (\Throwable $e) {
            Log::error('faceReferences failed', ['message' => $e->getMessage()]);

            return response()->json([
                'ok' => false,
                'error' => 'Gagal memuat foto referensi dari server.',
            ], 500);
        }
    }

    public function faceEmbeddings(FaceStudentRepository $faceRepo): JsonResponse
    {
        $faceStatus = $faceRepo->pingStatus();
        if (!$faceStatus['ok']) {
            return response()->json([
                'ok' => false,
                'error' => 'Layanan FacePay sementara tidak tersedia. Hubungi admin ICT.',
            ], 502);
        }

        try {
            return response()->json([
                'ok' => true,
                'data' => $faceRepo->listEmbeddings(),
            ]);
        } catch (\Throwable $e) {
            Log::error('faceEmbeddings failed', ['message' => $e->getMessage()]);

            return response()->json([
                'ok' => false,
                'error' => 'Gagal membaca vektor wajah dari database.',
            ], 500);
        }
    }

    public function faceMatch(Request $request, FaceStudentRepository $faceRepo): JsonResponse
    {
        $faceStatus = $faceRepo->pingStatus();
        if (!$faceStatus['ok']) {
            return response()->json([
                'ok' => false,
                'error' => 'Layanan FacePay sementara tidak tersedia. Hubungi admin ICT.',
            ], 502);
        }

        $descriptor = $request->input('descriptor');
        if (!is_array($descriptor) || count($descriptor) !== 128) {
            return response()->json([
                'ok' => false,
                'error' => 'Descriptor wajah tidak valid.',
            ], 422);
        }

        try {
            $unit = trim((string) $request->input('unit', ''));
            $result = $faceRepo->matchFaceApi($descriptor, 4, 25, $unit !== '' ? $unit : null);

            return response()->json([
                'ok' => true,
                'data' => $result['matches'],
                'ready' => $result['ready'],
            ]);
        } catch (\Throwable $e) {
            Log::error('faceMatch failed', ['message' => $e->getMessage()]);

            return response()->json([
                'ok' => false,
                'error' => 'Gagal membandingkan wajah ke database.',
            ], 500);
        }
    }

    public function faceDescriptorStatus(Request $request, FaceStudentRepository $faceRepo): JsonResponse
    {
        $faceStatus = $faceRepo->pingStatus();
        if (!$faceStatus['ok']) {
            return response()->json([
                'ok' => false,
                'error' => 'Layanan FacePay sementara tidak tersedia. Hubungi admin ICT.',
            ], 502);
        }

        try {
            $unit = trim((string) $request->query('unit', ''));
            $unitFilter = $unit !== '' ? $unit : null;
            $units = $faceRepo->listUnits();

            if ($request->boolean('units_only')) {
                return response()->json([
                    'ok' => true,
                    'units' => $units,
                    'unit' => $unitFilter,
                    'ready' => 0,
                    'missing' => 0,
                    'data' => [],
                ]);
            }

            $rows = $faceRepo->listFaceApiDescriptors($unitFilter);

            return response()->json([
                'ok' => true,
                'ready' => count($rows),
                'missing' => $faceRepo->countMissingFaceApi($unitFilter),
                'units' => $units,
                'unit' => $unitFilter,
                'data' => $rows,
            ]);
        } catch (\Throwable $e) {
            Log::error('faceDescriptorStatus failed', ['message' => $e->getMessage()]);

            return response()->json([
                'ok' => false,
                'error' => 'Gagal membaca data foto_wajah dari database.',
            ], 500);
        }
    }

    public function saveFaceDescriptors(Request $request, FaceStudentRepository $faceRepo): JsonResponse
    {
        $faceStatus = $faceRepo->pingStatus();
        if (!$faceStatus['ok']) {
            return response()->json([
                'ok' => false,
                'error' => 'Layanan FacePay sementara tidak tersedia. Hubungi admin ICT.',
            ], 502);
        }

        $items = $request->input('items');
        if (!is_array($items)) {
            return response()->json([
                'ok' => false,
                'error' => 'Data descriptor tidak valid.',
            ], 422);
        }

        try {
            $saved = $faceRepo->saveFaceApiDescriptors(array_slice($items, 0, 40));

            return response()->json([
                'ok' => true,
                'saved' => $saved,
            ]);
        } catch (\Throwable $e) {
            Log::error('saveFaceDescriptors failed', ['message' => $e->getMessage()]);

            return response()->json([
                'ok' => false,
                'error' => 'Gagal menyimpan descriptor foto_wajah.',
            ], 500);
        }
    }

    public function getSaldoByNis(Request $request): JsonResponse
    {
        $validator = Validator::make(
            $request->all(),
            [
                'nis' => ['required', 'string'],
                'siswaId' => ['nullable', 'string'],
            ],
            ValidationMessage::messages(),
            ValidationMessage::attributes(),
        );

        if ($validator->fails()) {
            return response()->json([
                'ok' => false,
                'message' => $validator->errors()->first(),
                'errors' => $validator->errors(),
            ], 422);
        }

        $nis = preg_replace('/\D/', '', (string) $request->input('nis'));
        if ($nis === '') {
            return response()->json(['ok' => false, 'error' => 'NIS tidak valid'], 422);
        }

        try {
            $snap = $this->snapshotSiswa($nis);
            if (!$snap) {
                return response()->json(['ok' => false, 'error' => 'Siswa / kartu tidak ditemukan di cashless'], 422);
            }

            // Snapshot sudah hitung saldo dari sccttran_cashless — jangan tunggu SP.
            $nama = $snap['nama'];
            $saldo = (int) $snap['saldo'];

            $batasan = $this->cachedBatasan();
            $limitHarian = (int) ($batasan->batas_belanja_hari ?? 0);
            $terpakai = $snap['terpakai'];

            return response()->json([
                'ok' => true,
                'data' => [
                    'nokartu' => $nis,
                    'tap_id' => $snap['tap_id'],
                    'nocust' => $snap['nocust'],
                    'cust_id' => $snap['cust_id'],
                    'nama' => $nama,
                    'saldo' => $saldo,
                    'siswaId' => (string) $request->input('siswaId', ''),
                    'limit_harian' => $limitHarian,
                    'terpakai_hari_ini' => $terpakai,
                    'sisa_limit_harian' => $limitHarian > 0 ? max(0, $limitHarian - $terpakai) : null,
                    'batasan_utang' => (int) ($batasan->batasan_utang ?? 0),
                ],
            ]);
        } catch (\Throwable $e) {
            Log::error('getSaldoByNis', ['nis' => $nis, 'error' => $e->getMessage()]);

            return response()->json([
                'ok' => false,
                'error' => 'Gagal inquiry saldo',
            ], 422);
        }
    }

    public function paymentByNis(Request $request, FaceKantinBelanjaLog $faceLog, FaceStudentRepository $faceRepo): JsonResponse
    {
        $validator = Validator::make(
            $request->all(),
            [
                'nis' => ['required', 'string'],
                'nominal' => ['nullable'],
                'belanja' => ['nullable'],
                'saldoSebelum' => ['nullable', 'numeric'],
                'namaSiswa' => ['nullable', 'string'],
                'siswaId' => ['nullable', 'string'],
                'keterangan' => ['nullable', 'string', 'max:50'],
                'pin' => ['nullable', 'string', 'max:8'],
            ],
            ValidationMessage::messages(),
            ValidationMessage::attributes(),
        );

        if ($validator->fails()) {
            return response()->json([
                'ok' => false,
                'message' => $validator->errors()->first(),
                'errors' => $validator->errors(),
            ], 422);
        }

        $nis = preg_replace('/\D/', '', (string) $request->input('nis'));
        $nominal = $this->parseNominal($request->input('nominal') ?? $request->input('belanja'));
        if ($nis === '' || $nominal <= 0) {
            return response()->json(['ok' => false, 'error' => 'NIS atau nominal tidak valid'], 422);
        }

        $pin = preg_replace('/\D/', '', (string) $request->input('pin', ''));
        if (strlen((string) $pin) !== 3) {
            return response()->json(['ok' => false, 'error' => 'PIN 3 digit wajib diisi'], 422);
        }

        $siswaId = trim((string) $request->input('siswaId', ''));
        $pinOk = $faceRepo->verifyFacePayPin($siswaId !== '' ? $siswaId : $nis, (string) $pin);
        if (!$pinOk) {
            return response()->json(['ok' => false, 'error' => 'PIN salah'], 422);
        }

        // Satu query resolve + cek blokir (hindari lewat payment() yang resolve ulang).
        $resolved = $this->resolveSiswaForFastPay($nis);
        if (!$resolved) {
            return response()->json(['ok' => false, 'error' => 'Siswa / kartu tidak ditemukan'], 422);
        }
        if (!empty($resolved['blocked'])) {
            $config = self::STATUS_MAP['unknown_or_blocked_card'];

            return response()->json([
                'ok' => false,
                'error' => $config['message'],
                'code' => $config['code'],
            ], 422);
        }

        $teller = trim((string) session('cashless_user.username', ''));
        if ($teller === '') {
            return response()->json(['ok' => false, 'error' => 'Sesi kantin tidak valid. Login ulang.'], 422);
        }

        try {
            $rows = DB::connection('DATA_MYSQL')->select(
                'SELECT VPSPaymentBUY2(?,?,?) AS result',
                [$resolved['nocust'], (string) $nominal, $teller]
            );
            $raw = (string) ($rows[0]->result ?? 'error');
            $statusKey = 'error';
            $data = [];

            if (str_contains($raw, '|')) {
                $parts = explode('|', $raw);
                $statusKey = strtolower(trim((string) ($parts[0] ?? 'error')));
                if ($statusKey === 'ok') {
                    $data = [
                        'nama' => $parts[1] ?? $resolved['nama'],
                        'sisa_saldo' => $parts[2] ?? null,
                    ];
                }
            } else {
                $statusKey = strtolower(trim($raw));
            }

            $config = self::STATUS_MAP[$statusKey] ?? [
                'code' => 9999,
                'message' => 'Pembayaran gagal',
            ];

            if (($config['code'] ?? null) !== 1000) {
                return response()->json([
                    'ok' => false,
                    'error' => $config['message'],
                    'code' => $config['code'],
                ], 422);
            }

            $keterangan = (string) $request->input('keterangan', '');
            if (trim($keterangan) !== '') {
                $this->applyKeteranganByCustId($resolved['cust_id'], $keterangan);
            }

            $payload = [
                'status' => $statusKey,
                'code' => $config['code'],
                'message' => $config['message'],
                'data' => $data,
            ];
            $saldoSebelum = $request->has('saldoSebelum') ? (int) $request->input('saldoSebelum') : null;
            $kantinUser = session('cashless_user', []);
            $namaSiswa = (string) ($data['nama'] ?? $request->input('namaSiswa') ?? $resolved['nama']);

            // Log FACE tidak boleh menunda respon sukses ke kasir.
            $logPayload = [
                'siswaId' => (string) $request->input('siswaId', ''),
                'nis' => $nis,
                'namaSiswa' => $namaSiswa,
                'nominal' => $nominal,
                'saldoSebelum' => $saldoSebelum,
                'saldoSesudah' => isset($data['sisa_saldo']) ? (int) $data['sisa_saldo'] : null,
                'namaKantin' => (string) ($kantinUser['username'] ?? ''),
                'displayNameKantin' => (string) ($kantinUser['kantin'] ?? $kantinUser['username'] ?? ''),
                'metode' => 'facepay_cashless',
                'merchantStatus' => (string) ($payload['status'] ?? 'ok'),
                'merchantRaw' => $payload,
            ];
            register_shutdown_function(static function () use ($faceLog, $logPayload): void {
                try {
                    $faceLog->save($logPayload);
                } catch (\Throwable) {
                    // ignore
                }
            });

            return response()->json([
                'ok' => true,
                'data' => $data,
                'message' => $config['message'],
                'code' => $config['code'],
            ]);
        } catch (\Throwable $e) {
            Log::error('paymentByNis failed', ['nis' => $nis, 'error' => $e->getMessage()]);

            return response()->json([
                'ok' => false,
                'error' => 'Gagal memproses transaksi, silahkan coba lagi',
            ], 422);
        }
    }

    public function getSaldo(Request $request)
    {
        $validator = Validator::make(
            $request->all(),
            [
                'tap_id' => ['required', 'string'],
            ],
            ValidationMessage::messages(),
            ValidationMessage::attributes(),
        );

        if ($validator->fails()) {
            $message = $validator->errors()->first();
            if ($validator->errors()->count() > 1) {
                $message = "{$message} Dan beberapa error lainnya";
            }

            return response()->json([
                'message' => $message,
                'errors' => $validator->errors(),
            ], 422);
        }

        $tapId = trim((string) $request->input('tap_id'));

        try {
            $siswa = DB::connection('DATA_MYSQL')
                ->table('scctcust')
                ->join('sm_pin', 'sm_pin.CUSTID', '=', 'scctcust.CUSTID')
                ->select(['scctcust.CUSTID', 'scctcust.nmcust', 'scctcust.nocust'])
                ->where('sm_pin.PID', $tapId)
                ->first();

            if (!$siswa) {
                return response()->json([
                    'message' => 'Data tidak ditemukan, silahkan tap kartu yang valid',
                    'errors' => ['tap_id' => ['Data tidak ditemukan, silahkan tap kartu yang valid']],
                ], 422);
            }

            if ($this->isKartuBlokir($tapId)) {
                return response()->json([
                    'message' => 'Kartu terblokir, tidak bisa digunakan untuk belanja',
                    'errors' => ['tap_id' => ['Kartu terblokir, tidak bisa digunakan untuk belanja']],
                ], 422);
            }

            $nama = (string) ($siswa->nmcust ?? '');
            $saldo = $this->resolveSaldo($tapId, (string) $siswa->CUSTID, $nama);

            // Format yang diharapkan frontend: [tap_id, saldo, nama]
            return response()->json([
                'data' => [$tapId, (string) $saldo, $nama],
            ] + SmBatasan::limitInfoFor((string) $siswa->CUSTID));
        } catch (\Exception $e) {
            Log::error('getSaldo - Error:', [
                'message' => $e->getMessage(),
                'tap_id' => $tapId,
            ]);

            return response()->json([
                'message' => 'Gagal mendapatkan data saldo, silahkan coba lagi',
            ], 422);
        }
    }

    /**
     * Satu perjalanan jaringan: identitas siswa, saldo buku, dan pemakaian limit hari ini.
     *
     * @return array{tap_id: string, cust_id: string, nama: string, nocust: string, saldo: int, terpakai: int}|null
     */
    private function snapshotSiswa(string $nis): ?array
    {
        $nis = trim($nis);
        if ($nis === '') {
            return null;
        }

        $start = now()->startOfDay()->format('Y-m-d H:i:s');
        $end = now()->startOfDay()->addDay()->format('Y-m-d H:i:s');

        $rows = DB::connection('DATA_MYSQL')->select(
            'SELECT c.CUSTID AS cust_id,
                    TRIM(c.NOCUST) AS nocust,
                    TRIM(c.NMCUST) AS nama,
                    (SELECT TRIM(p.PID) FROM sm_pin p WHERE p.CUSTID = c.CUSTID ORDER BY p.PID LIMIT 1) AS pid,
                    (SELECT COALESCE(SUM(t.KREDIT), 0) - COALESCE(SUM(t.DEBET), 0)
                       FROM sccttran_cashless t WHERE t.CUSTID = c.CUSTID) AS saldo,
                    (SELECT COALESCE(SUM(t.DEBET), 0)
                       FROM sccttran_cashless t
                      WHERE t.CUSTID = c.CUSTID
                        AND t.FIDBANK = \'BUY\'
                        AND UPPER(TRIM(COALESCE(t.METODE, \'\'))) <> \'UTANG\'
                        AND t.TRXDATE >= ?
                        AND t.TRXDATE < ?) AS terpakai
               FROM scctcust c
              WHERE TRIM(CAST(c.STCUST AS CHAR)) = \'1\'
                AND (
                    TRIM(c.NOCUST) = ?
                    OR EXISTS (SELECT 1 FROM sm_pin p2 WHERE p2.CUSTID = c.CUSTID AND p2.PID = ?)
                )
              LIMIT 1',
            [$start, $end, $nis, $nis]
        );

        $row = $rows[0] ?? null;
        if (!$row) {
            return null;
        }

        $nocust = trim((string) ($row->nocust ?? ''));
        $pid = trim((string) ($row->pid ?? ''));

        return [
            'tap_id' => $pid !== '' ? $pid : $nocust,
            'nocust' => $nocust,
            'cust_id' => trim((string) ($row->cust_id ?? '')),
            'nama' => trim((string) ($row->nama ?? '')),
            'saldo' => (int) ($row->saldo ?? 0),
            'terpakai' => (int) ($row->terpakai ?? 0),
        ];
    }

    private function cachedBatasan(): object
    {
        $row = Cache::remember('cashless_batasan_aktif', 300, function () {
            $found = DB::connection('DATA_MYSQL')
                ->table('sm_batasan')
                ->where('aktif', 1)
                ->orderByDesc('urut')
                ->first(['batas_belanja_hari', 'batasan_utang']);

            return [
                'batas_belanja_hari' => (int) ($found->batas_belanja_hari ?? 0),
                'batasan_utang' => (int) ($found->batasan_utang ?? 0),
            ];
        });

        return (object) $row;
    }

    private function saldoFunctionAvailable(): bool
    {
        return Cache::remember('cashless_fn_get_saldo_1va', 3600, function () {
            try {
                $row = DB::connection('DATA_MYSQL')->selectOne(
                    'SELECT COUNT(*) AS c
                       FROM information_schema.ROUTINES
                      WHERE ROUTINE_SCHEMA = DATABASE()
                        AND ROUTINE_NAME = ?',
                    ['GetSaldoCard_1VACashless']
                );

                return ((int) ($row->c ?? 0)) > 0;
            } catch (\Throwable) {
                return false;
            }
        });
    }

    private function warmCashlessDb(): void
    {
        try {
            DB::connection('DATA_MYSQL')->select('SELECT 1');
            $this->saldoFunctionAvailable();
            $this->cachedBatasan();
        } catch (\Throwable $e) {
            Log::warning('Tap belanja warmup database gagal', [
                'message' => $e->getMessage(),
            ]);
        }
    }

    /**
     * Ambil saldo dari SP bila format valid; fallback ke sccttran_cashless.
     */
    private function resolveSaldo(string $tapId, string $custId, string &$nama): int
    {
        if (!$this->saldoFunctionAvailable()) {
            $agg = DB::connection('DATA_MYSQL')
                ->table('sccttran_cashless')
                ->where('CUSTID', $custId)
                ->selectRaw('COALESCE(SUM(KREDIT),0) - COALESCE(SUM(DEBET),0) AS saldo')
                ->value('saldo');

            return (int) $agg;
        }

        try {
            $rows = DB::connection('DATA_MYSQL')
                ->select('SELECT GetSaldoCard_1VACashless(?) AS saldo', [$tapId]);
            $raw = (string) ($rows[0]->saldo ?? '');
            $parts = array_values(array_filter(array_map('trim', explode('|', $raw)), static fn ($v) => $v !== ''));

            // Format umum: status|saldo|nama ATAU id|saldo|nama
            if (count($parts) >= 3) {
                $maybeSaldo = $parts[1];
                if (is_numeric($maybeSaldo)) {
                    if (!empty($parts[2])) {
                        $nama = $parts[2];
                    }

                    return (int) $maybeSaldo;
                }
            }

            // Kadang SP hanya mengembalikan angka saldo
            if (count($parts) === 1 && is_numeric($parts[0])) {
                return (int) $parts[0];
            }
        } catch (\Throwable $e) {
            Log::warning('getSaldo - SP failed, fallback to sccttran_cashless', [
                'tap_id' => $tapId,
                'error' => $e->getMessage(),
            ]);
        }

        $agg = DB::connection('DATA_MYSQL')
            ->table('sccttran_cashless')
            ->where('CUSTID', $custId)
            ->selectRaw('COALESCE(SUM(KREDIT),0) - COALESCE(SUM(DEBET),0) AS saldo')
            ->value('saldo');

        return (int) $agg;
    }

    const STATUS_MAP = [
        'ok' => [
            'code' => 1000,
            'message' => 'Transaksi berhasil',
        ],
        'insufficient_balance' => [
            'code' => 2001,
            'message' => 'Saldo tidak cukup',
        ],
        'debt_limit_exceeded' => [
            'code' => 2004,
            'message' => 'Batas utang sudah tercapai',
        ],
        'unknown_or_blocked_card' => [
            'code' => 2002,
            'message' => 'Kartu Terblokir',
        ],
        'daily_transaction_limit_exceeded' => [
            'code' => 2003,
            'message' => 'Limit transaksi sudah tercapai!',
        ],
    ];

    public function payment(Request $request)
    {
        Log::info('payment - Started', [
            'tap_id' => $request->tap_id,
            'belanja_raw' => $request->belanja,
            'session_user' => session('cashless_user.username'),
        ]);

        $validator = Validator::make(
            $request->all(),
            [
                'tap_id' => ['required', 'string'],
                'belanja' => ['required', 'regex:/^[0-9]+(\.[0-9]{3})*$/', 'not_in:0'],
                'keterangan' => ['nullable', 'string', 'max:50'],
            ],
            ValidationMessage::messages(),
            ValidationMessage::attributes(),
        );

        if ($validator->fails()) {
            $message = $validator->errors()->first();
            if ($validator->errors()->count() > 1) {
                $message = "{$message} Dan beberapa error lainnya";
            }

            return response()->json([
                'message' => $message,
                'errors' => $validator->errors(),
            ], 422);
        }

        try {
            $nominal = str_replace('.', '', $request->belanja);
            $resolvedPay = $this->isKartuBlokir((string) $request->tap_id)
                ? null
                : $this->resolveNocustForPayment((string) $request->tap_id);

            if (!$resolvedPay) {
                $config = self::STATUS_MAP['unknown_or_blocked_card'];

                return response()->json([
                    'status' => 'unknown_or_blocked_card',
                    'code' => $config['code'],
                    'message' => $config['message'],
                    'data' => [],
                ], 200);
            }

            $result = DB::connection('DATA_MYSQL')
                ->select(
                    'SELECT VPSPaymentBUY2(?,?,?) AS result',
                    [
                        $resolvedPay['nocust'],
                        $nominal,
                        session('cashless_user.username'),
                    ]
                );

            $result = $result[0]->result ?? 'error';
            $statusKey = null;
            $data = [];

            if (str_contains($result, '|')) {
                $parts = explode('|', $result);
                $statusKey = strtolower($parts[0]);

                if ($statusKey === 'ok') {
                    $data = [
                        'nama' => $parts[1] ?? null,
                        'sisa_saldo' => $parts[2] ?? null,
                    ];
                    $this->applyKeteranganByCustId(
                        $resolvedPay['cust_id'],
                        (string) $request->input('keterangan', '')
                    );
                }
            } else {
                $statusKey = strtolower($result);
                if ($statusKey === 'ok') {
                    $this->applyKeteranganByCustId(
                        $resolvedPay['cust_id'],
                        (string) $request->input('keterangan', '')
                    );
                }
            }

            $config = self::STATUS_MAP[$statusKey] ?? [
                'code' => 9999,
                'message' => 'Unknown error',
            ];

            return response()->json([
                'status' => $statusKey,
                'code' => $config['code'],
                'message' => $config['message'],
                'data' => $data,
            ], 200);
        } catch (\Exception $e) {
            Log::error('payment - Exception occurred', [
                'message' => $e->getMessage(),
            ]);

            return response()->json([
                'message' => 'Gagal memproses transaksi, silahkan coba lagi',
            ], 422);
        }
    }

    /**
     * VPSPaymentBUY2 memakai NOCUST (bukan sm_pin.PID).
     * Input boleh PID kartu atau NOCUST/NIS.
     *
     * @return array{nocust: string, cust_id: string, nama: string}|null
     */
    private function isKartuBlokir(string $pid): bool
    {
        $pid = trim($pid);
        if ($pid === '') {
            return false;
        }

        return DB::connection('DATA_MYSQL')
            ->table('sm_pin')
            ->where('PID', $pid)
            ->whereRaw("TRIM(COALESCE(BLOKIR, '0')) = '1'")
            ->exists();
    }

    private function resolveNocustForPayment(string $raw): ?array
    {
        $raw = trim($raw);
        if ($raw === '') {
            return null;
        }

        $byNocust = DB::connection('DATA_MYSQL')
            ->table('scctcust')
            ->select(['CUSTID', 'NMCUST', 'NOCUST'])
            ->whereRaw('TRIM(NOCUST) = ?', [$raw])
            ->whereRaw("TRIM(CAST(STCUST AS CHAR)) = '1'")
            ->first();

        if ($byNocust) {
            return [
                'nocust' => trim((string) $byNocust->NOCUST),
                'cust_id' => trim((string) $byNocust->CUSTID),
                'nama' => trim((string) ($byNocust->NMCUST ?? '')),
            ];
        }

        $byPid = DB::connection('DATA_MYSQL')
            ->table('scctcust')
            ->join('sm_pin', 'sm_pin.CUSTID', '=', 'scctcust.CUSTID')
            ->select(['scctcust.CUSTID', 'scctcust.NMCUST', 'scctcust.NOCUST'])
            ->where('sm_pin.PID', $raw)
            ->whereRaw("TRIM(CAST(scctcust.STCUST AS CHAR)) = '1'")
            ->first();

        if (!$byPid || blank($byPid->NOCUST ?? null)) {
            return null;
        }

        return [
            'nocust' => trim((string) $byPid->NOCUST),
            'cust_id' => trim((string) $byPid->CUSTID),
            'nama' => trim((string) ($byPid->NMCUST ?? '')),
        ];
    }

    /**
     * @return array{tap_id: string, cust_id: string, nama: string, nocust: string}|null
     */
    private function resolveSiswaByNis(string $nis): ?array
    {
        $fast = $this->resolveSiswaForFastPay($nis);
        if (!$fast) {
            return null;
        }

        return [
            'tap_id' => $fast['tap_id'],
            'nocust' => $fast['nocust'],
            'cust_id' => $fast['cust_id'],
            'nama' => $fast['nama'],
        ];
    }

    /**
     * Resolve siswa + status blokir dalam 1 query untuk jalur FacePay.
     *
     * @return array{tap_id: string, cust_id: string, nama: string, nocust: string, blocked: bool}|null
     */
    private function resolveSiswaForFastPay(string $nis): ?array
    {
        $nis = trim($nis);
        if ($nis === '') {
            return null;
        }

        $rows = DB::connection('DATA_MYSQL')->select(
            'SELECT TRIM(c.NOCUST) AS nocust,
                    TRIM(c.CUSTID) AS cust_id,
                    TRIM(c.NMCUST) AS nama,
                    (SELECT TRIM(p.PID) FROM sm_pin p WHERE p.CUSTID = c.CUSTID ORDER BY p.PID LIMIT 1) AS pid,
                    (SELECT 1 FROM sm_pin p2
                      WHERE p2.CUSTID = c.CUSTID
                        AND TRIM(COALESCE(p2.BLOKIR, \'0\')) = \'1\'
                      LIMIT 1) AS blocked
               FROM scctcust c
              WHERE TRIM(CAST(c.STCUST AS CHAR)) = \'1\'
                AND (
                    TRIM(c.NOCUST) = ?
                    OR EXISTS (SELECT 1 FROM sm_pin p3 WHERE p3.CUSTID = c.CUSTID AND p3.PID = ?)
                )
              LIMIT 1',
            [$nis, $nis]
        );

        $row = $rows[0] ?? null;
        if (!$row) {
            return null;
        }

        $nocust = trim((string) ($row->nocust ?? ''));
        $pid = trim((string) ($row->pid ?? ''));
        if ($nocust === '') {
            return null;
        }

        return [
            'tap_id' => $pid !== '' ? $pid : $nocust,
            'nocust' => $nocust,
            'cust_id' => trim((string) ($row->cust_id ?? '')),
            'nama' => trim((string) ($row->nama ?? '')),
            'blocked' => !empty($row->blocked),
        ];
    }

    private function parseNominal(mixed $raw): int
    {
        if ($raw === null || $raw === '') {
            return 0;
        }

        if (is_numeric($raw)) {
            return max(0, (int) $raw);
        }

        $clean = preg_replace('/[^\d]/', '', (string) $raw);

        return max(0, (int) $clean);
    }

    /**
     * Simpan keterangan ke baris scctcashout terbaru setelah VPSPaymentBUY2 sukses.
     */
    private function applyKeteranganByCustId(string $custId, string $keterangan): void
    {
        $keterangan = mb_substr(trim($keterangan), 0, 50);
        $custId = trim($custId);
        $teller = trim((string) session('cashless_user.username', ''));
        if ($keterangan === '' || $custId === '' || $teller === '') {
            return;
        }

        try {
            $urut = DB::connection('DATA_MYSQL')
                ->table('scctcashout')
                ->where('CUSTID', $custId)
                ->whereRaw('TRIM(Teller) = ?', [$teller])
                ->whereRaw('UPPER(TRIM(FIDBANK)) = ?', ['BUY'])
                ->orderByDesc('urut')
                ->value('urut');

            if (!$urut) {
                return;
            }

            DB::connection('DATA_MYSQL')
                ->table('scctcashout')
                ->where('urut', $urut)
                ->update(['KETERANGAN' => $keterangan]);
        } catch (\Throwable $e) {
            Log::warning('applyKeterangan failed', ['message' => $e->getMessage()]);
        }
    }
}
