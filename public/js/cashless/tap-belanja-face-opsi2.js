/**
 * Scan wajah opsi 2 — model yang sama dengan FacePay (face-api).
 * Tidak memproses foto. Memakai deskriptor yang sudah tersimpan, lalu menampilkan daftar wajah mirip.
 */
(function () {
  "use strict";

  var MIN_PERCENT = 45;
  var MAX_LIST = 4;
  var DETECT_MS = 500;
  var HOLD_MISSES = 4;
  var NOMINAL_MIN = 100;

  var modelsReady = false;
  var started = false;
  var bound = false;
  var refs = [];
  var stream = null;
  var detectTimer = null;
  var busyDetect = false;
  var payOpen = false;
  var payInFlight = false;
  var pending = null;
  var listLocked = false;
  var missStreak = 0;

  function $(id) {
    return document.getElementById(id);
  }

  function cfg() {
    return window.TAP_BELANJA_FACE || {};
  }

  function faceApi() {
    return window.CashlessTapBelanjaFace;
  }

  function escapeHtml(s) {
    var d = document.createElement("div");
    d.textContent = s == null ? "" : String(s);
    return d.innerHTML;
  }

  function formatRupiah(n) {
    var v = Number(n) || 0;
    try {
      return v.toLocaleString("id-ID");
    } catch (e) {
      return String(v);
    }
  }

  function setStatus(html, kind) {
    var el = $("opsi2-status");
    if (!el) return;
    el.className = "k-status mb-2" + (kind ? " k-status--" + kind : "");
    el.innerHTML = html;
  }

  function jsonPost(url, body) {
    return fetch(url, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-CSRF-TOKEN": cfg().csrf || "",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: JSON.stringify(body || {}),
    }).then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok || data.ok === false) {
          var err = new Error(data.error || data.message || "Request gagal");
          err.body = data;
          throw err;
        }
        return data;
      });
    });
  }

  function distanceToPercent(distance) {
    var percent = Math.round((1 - Number(distance)) * 100);
    if (percent < 0) percent = 0;
    if (percent > 99) percent = 99;
    return percent;
  }

  function useSharedRefs(list) {
    var live = faceApi() && faceApi().getRefs ? faceApi().getRefs() : [];
    refs = (list && list.length ? list : live) || [];
    modelsReady = refs.length > 0 && typeof faceapi !== "undefined";
    return refs.length;
  }

  function studentKey(siswa) {
    var nis = String((siswa && siswa.nis) || "").replace(/\D/g, "");
    if (nis) return "nis:" + nis;
    var id = String((siswa && siswa.id) || "");
    return id ? "id:" + id : "";
  }

  function resetList() {
    listLocked = false;
    missStreak = 0;
  }

  function rank(descriptor) {
    var best = Object.create(null);
    for (var i = 0; i < refs.length; i++) {
      var siswa = refs[i].siswa || {};
      var key = studentKey(siswa);
      if (!key) continue;
      var percent = distanceToPercent(faceapi.euclideanDistance(descriptor, refs[i].descriptor));
      if (percent < MIN_PERCENT) continue;
      if (!best[key] || percent > best[key].percent) {
        best[key] = { siswa: siswa, percent: percent, key: key };
      }
    }
    var scored = [];
    for (var k in best) {
      if (Object.prototype.hasOwnProperty.call(best, k)) scored.push(best[k]);
    }
    scored.sort(function (a, b) {
      return b.percent - a.percent;
    });
    return scored.slice(0, MAX_LIST);
  }

  function renderList(items, emptyNote) {
    var box = $("opsi2-list");
    if (!box || payOpen) return;
    if (!items || !items.length) {
      box.innerHTML =
        '<div class="list-group-item text-muted">' +
        escapeHtml(emptyNote || "Belum ada wajah yang cukup mirip.") +
        "</div>";
      return;
    }
    box.innerHTML = items
      .map(function (item, idx) {
        var strong = item.percent >= 60 ? " text-success" : "";
        return (
          '<button type="button" class="list-group-item list-group-item-action d-flex justify-content-between align-items-center" data-idx="' +
          idx +
          '">' +
          "<span><strong>" +
          escapeHtml(item.siswa.nama || "Siswa") +
          '</strong><br><small class="text-muted">NIS ' +
          escapeHtml(item.siswa.nis || "-") +
          "</small></span>" +
          '<span class="badge rounded-pill' +
          strong +
          '" style="background:#eef2ff;color:#3730a3;font-size:0.95rem;">' +
          item.percent +
          "%</span></button>"
        );
      })
      .join("");
    box._items = items;
  }

  function stopCamera() {
    if (detectTimer) {
      clearInterval(detectTimer);
      detectTimer = null;
    }
    var vid = $("opsi2-video");
    if (typeof window.presensiStopWebcam === "function") {
      window.presensiStopWebcam(vid);
    } else if (stream) {
      stream.getTracks().forEach(function (t) {
        t.stop();
      });
      if (vid) vid.srcObject = null;
    }
    stream = null;
    busyDetect = false;
    resetList();
    renderList([], "Arahkan wajah ke kamera.");
    var start = $("opsi2-cam-start");
    var stop = $("opsi2-cam-stop");
    var flip = $("opsi2-cam-flip");
    if (start) start.hidden = false;
    if (stop) stop.hidden = true;
    if (flip) flip.hidden = true;
  }

  function startCamera() {
    stopCamera();
    var vid = $("opsi2-video");
    if (!vid || typeof window.presensiOpenWebcam !== "function") {
      setStatus("<strong>Kamera tidak siap.</strong>", "warn");
      return Promise.reject(new Error("camera"));
    }
    return window.presensiOpenWebcam(vid).then(function (s) {
      stream = s;
      detectTimer = window.setInterval(runDetect, DETECT_MS);
      setStatus(
        "<strong>Kamera aktif.</strong> Beberapa anak yang paling mirip ditampilkan sekali, lalu daftarnya tetap sampai wajah berikutnya.",
        "ok"
      );
      $("opsi2-cam-start").hidden = true;
      $("opsi2-cam-stop").hidden = false;
      $("opsi2-cam-flip").hidden = false;
    });
  }

  function runDetect() {
    if (!stream || busyDetect || !refs.length || payOpen || typeof faceapi === "undefined") return;
    var vid = $("opsi2-video");
    if (!vid || vid.readyState < 2) return;
    busyDetect = true;
    faceapi
      .detectSingleFace(vid, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.45 }))
      .withFaceLandmarks()
      .withFaceDescriptor()
      .then(function (res) {
        busyDetect = false;
        if (!res || !res.descriptor) {
          if (!listLocked) return;
          missStreak++;
          if (missStreak >= HOLD_MISSES) {
            resetList();
            renderList([], "Arahkan wajah ke kamera.");
          }
          return;
        }
        missStreak = 0;
        if (listLocked) return;
        var items = rank(res.descriptor);
        if (!items.length) return;
        listLocked = true;
        renderList(items);
        setStatus(
          "<strong>Pilih salah satu.</strong> Daftar tidak berubah supaya mudah diklik. Tekan Cari kemiripan lagi untuk menghitung ulang.",
          "ok"
        );
      })
      .catch(function () {
        busyDetect = false;
      });
  }

  function refreshPay() {
    if (!pending) return;
    var nominal = Math.floor(Number(($("opsi2-nominal") || {}).value) || 0);
    var confirmBtn = $("opsi2-confirm");
    var err = $("opsi2-error");
    var sisaEl = $("opsi2-sisa");
    if (pending.saldo == null) {
      if (confirmBtn) confirmBtn.disabled = true;
      if (sisaEl) sisaEl.textContent = "—";
      return;
    }
    var sisa = pending.saldo - nominal;
    var utang = Number(pending.batasanUtang) || 0;
    var bad = sisa < -utang;
    if (sisaEl) {
      sisaEl.textContent =
        nominal < NOMINAL_MIN ? "—" : bad ? "Tidak cukup" : "Rp " + formatRupiah(sisa);
    }
    var overLimit =
      pending.sisaLimit != null && Math.min(nominal, Math.max(pending.saldo, 0)) > pending.sisaLimit;
    if (nominal < NOMINAL_MIN || bad || overLimit) {
      if (confirmBtn) confirmBtn.disabled = true;
      if (err) {
        err.hidden = false;
        err.textContent =
          nominal < NOMINAL_MIN
            ? "Nominal minimal Rp " + formatRupiah(NOMINAL_MIN) + "."
            : overLimit
              ? "Melebihi sisa limit harian."
              : "Saldo tidak cukup.";
      }
      return;
    }
    if (err) err.hidden = true;
    if (confirmBtn && !payInFlight) confirmBtn.disabled = false;
  }

  function closePay() {
    payOpen = false;
    pending = null;
    var card = $("opsi2-pay");
    if (card) card.hidden = true;
    if (refs.length && stream && !detectTimer) {
      detectTimer = window.setInterval(runDetect, DETECT_MS);
    }
  }

  function openPay(siswa) {
    var nis = String(siswa.nis || "").replace(/\D/g, "");
    if (!nis) return;
    payOpen = true;
    if (detectTimer) {
      clearInterval(detectTimer);
      detectTimer = null;
    }
    pending = {
      siswa: siswa,
      nis: nis,
      nama: siswa.nama || "Siswa",
      saldo: null,
    };
    $("opsi2-pay").hidden = false;
    $("opsi2-nama").textContent = pending.nama;
    $("opsi2-saldo").textContent = "Memuat…";
    $("opsi2-limit").textContent = "Memuat…";
    $("opsi2-sisa-limit").textContent = "Memuat…";
    $("opsi2-sisa").textContent = "—";
    $("opsi2-error").hidden = true;
    $("opsi2-confirm").disabled = true;
    var ket = $("opsi2-keterangan");
    if (ket) ket.value = "";
    var nom = $("opsi2-nominal");
    if (nom) {
      nom.focus();
      nom.select();
    }

    jsonPost(cfg().saldoUrl, { nis: nis, siswaId: siswa.id })
      .then(function (body) {
        if (!pending || pending.nis !== nis) return;
        var data = body.data || {};
        pending.saldo = Number(data.saldo) || 0;
        pending.batasanUtang = Number(data.batasan_utang) || 0;
        pending.limitHarian = Number(data.limit_harian) || 0;
        pending.sisaLimit =
          data.sisa_limit_harian === null || data.sisa_limit_harian === undefined
            ? null
            : Number(data.sisa_limit_harian) || 0;
        if (data.nama) {
          pending.nama = data.nama;
          $("opsi2-nama").textContent = data.nama;
        }
        $("opsi2-saldo").textContent = "Rp " + formatRupiah(pending.saldo);
        $("opsi2-limit").textContent =
          pending.limitHarian > 0 ? "Rp " + formatRupiah(pending.limitHarian) : "Tanpa limit";
        $("opsi2-sisa-limit").textContent =
          pending.sisaLimit === null ? "Tanpa limit" : "Rp " + formatRupiah(pending.sisaLimit);
        refreshPay();
      })
      .catch(function () {
        if (!pending || pending.nis !== nis) return;
        $("opsi2-saldo").textContent = "Gagal";
        $("opsi2-error").hidden = false;
        $("opsi2-error").textContent = "Gagal memuat saldo.";
      });
  }

  function confirmPay() {
    if (!pending || payInFlight || pending.saldo == null) return;
    refreshPay();
    if ($("opsi2-confirm").disabled) return;
    payInFlight = true;
    $("opsi2-confirm").disabled = true;
    $("opsi2-confirm").textContent = "Memotong…";
    jsonPost(cfg().paymentUrl, {
      nis: pending.nis,
      nominal: Math.floor(Number($("opsi2-nominal").value) || 0),
      namaSiswa: pending.nama,
      saldoSebelum: pending.saldo,
      siswaId: pending.siswa.id || "",
      keterangan: ($("opsi2-keterangan") || {}).value || "",
    })
      .then(function () {
        setStatus("<strong>Pembayaran berhasil</strong> untuk " + escapeHtml(pending.nama) + ".", "ok");
        closePay();
        resetList();
        renderList([], "Arahkan wajah berikutnya.");
      })
      .catch(function (e) {
        $("opsi2-error").hidden = false;
        $("opsi2-error").textContent = (e && e.message) || "Pembayaran gagal";
      })
      .finally(function () {
        payInFlight = false;
        var btn = $("opsi2-confirm");
        if (btn) btn.textContent = "Potong saldo";
        refreshPay();
      });
  }

  function prepare() {
    var api = faceApi();
    if (!api || !api.ensureModels || !api.readCachedRefs) {
      return Promise.reject(new Error("Model wajah belum dimuat"));
    }
    setStatus("<strong>Menyiapkan scan…</strong> Foto tidak diproses ulang.", "");
    return api.ensureModels().then(function () {
      return api.readCachedRefs();
    }).then(function (cached) {
      var count = useSharedRefs(cached);
      if (!count) {
        setStatus(
          "<strong>Data wajah belum ada di browser.</strong> Buka tab Wajah (FacePay) sampai referensi siap, lalu kembali ke sini. Tab ini tidak memproses foto.",
          "warn"
        );
        return 0;
      }
      setStatus("<strong>Siap.</strong> " + count + " wajah dari data yang sudah ada. Kamera langsung memindai.", "ok");
      return count;
    });
  }

  function rescan() {
    if (!stream) {
      setStatus("<strong>Kamera belum aktif.</strong> Aktifkan kamera dulu.", "warn");
      return;
    }
    if (payOpen) closePay();
    resetList();
    setStatus("<strong>Mencari kemiripan lagi…</strong>", "");
    renderList([], "Mengukur ulang kemiripan…");
    runDetect();
  }

  function bindUi() {
    var list = $("opsi2-list");
    if (list) {
      list.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-idx]");
        if (!btn || !list._items) return;
        var item = list._items[Number(btn.getAttribute("data-idx"))];
        if (item) openPay(item.siswa);
      });
    }
    var start = $("opsi2-cam-start");
    if (start) {
      start.addEventListener("click", function () {
        if (!refs.length) {
          prepare()
            .then(function (count) {
              if (count) return startCamera();
            })
            .catch(function (err) {
              setStatus("<strong>Gagal menyiapkan scan.</strong> " + escapeHtml(err && err.message), "warn");
            });
          return;
        }
        startCamera().catch(function () {
          setStatus("<strong>Kamera gagal.</strong> Izinkan akses kamera.", "warn");
        });
      });
    }
    var stop = $("opsi2-cam-stop");
    if (stop) {
      stop.addEventListener("click", function () {
        stopCamera();
        setStatus("<strong>Kamera dihentikan.</strong>", "");
      });
    }
    var flip = $("opsi2-cam-flip");
    if (flip) {
      flip.addEventListener("click", function () {
        var vid = $("opsi2-video");
        if (!vid || typeof window.presensiSwitchCamera !== "function") return;
        if (detectTimer) {
          clearInterval(detectTimer);
          detectTimer = null;
        }
        window.presensiSwitchCamera(vid).then(function (s) {
          stream = s;
          detectTimer = window.setInterval(runDetect, DETECT_MS);
        });
      });
    }
    var rescanBtn = $("opsi2-rescan");
    if (rescanBtn) rescanBtn.addEventListener("click", rescan);
    var reload = $("opsi2-reload");
    if (reload) {
      reload.addEventListener("click", function () {
        stopCamera();
        closePay();
        prepare()
          .then(function (count) {
            if (count) return startCamera();
          })
          .catch(function () {
            setStatus("<strong>Gagal membaca data wajah.</strong>", "warn");
          });
      });
    }
    var cancel = $("opsi2-cancel");
    if (cancel) cancel.addEventListener("click", closePay);
    var confirmBtn = $("opsi2-confirm");
    if (confirmBtn) confirmBtn.addEventListener("click", confirmPay);
    var nom = $("opsi2-nominal");
    if (nom) nom.addEventListener("input", refreshPay);
  }

  function init() {
    if (!bound) {
      bound = true;
      bindUi();
    }
    if (started) {
      if (refs.length && !stream) startCamera().catch(function () {});
      return;
    }
    started = true;
    prepare()
      .then(function (count) {
        if (count) return startCamera();
      })
      .catch(function (err) {
        started = false;
        setStatus("<strong>Gagal menyiapkan Opsi 2.</strong> " + escapeHtml(err && err.message), "warn");
      });
  }

  window.CashlessTapBelanjaFaceOpsi2 = {
    init: init,
    stop: function () {
      stopCamera();
      closePay();
    },
  };
})();
