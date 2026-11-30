/**
 * Scan wajah opsi 2.
 * Vektor referensi dibaca dari database. Foto siswa tidak diunduh dan tidak diproses.
 * Kamera hanya mengubah satu frame menjadi vektor, lalu dibandingkan dengan data itu.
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
  var humanFrame = null;
  var humanReady = null;
  var humanQueue = Object.create(null);
  var humanSeq = 0;
  var snapCanvas = null;

  function $(id) {
    return document.getElementById(id);
  }

  function cfg() {
    return window.TAP_BELANJA_FACE || {};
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

  function similarityPercent(a, b) {
    var n = a.length < b.length ? a.length : b.length;
    if (n < 32) return 0;
    var dot = 0;
    var na = 0;
    var nb = 0;
    for (var i = 0; i < n; i++) {
      var x = a[i];
      var y = b[i];
      dot += x * y;
      na += x * x;
      nb += y * y;
    }
    if (na <= 0 || nb <= 0) return 0;
    var percent = Math.round((dot / Math.sqrt(na * nb)) * 100);
    if (percent < 0) percent = 0;
    if (percent > 99) percent = 99;
    return percent;
  }

  function loadEmbeddings() {
    var url = cfg().embeddingsUrl || "";
    if (!url) return Promise.reject(new Error("Alamat data wajah belum ada"));
    return fetch(url, {
      credentials: "same-origin",
      headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
    }).then(function (res) {
      return res.text().then(function (text) {
        var body = null;
        try {
          body = JSON.parse(text);
        } catch (e) {
          throw new Error("Database tidak mengembalikan data wajah");
        }
        if (!res.ok || !body || body.ok === false) {
          throw new Error((body && (body.error || body.message)) || "Gagal membaca database");
        }
        refs = (body.data || [])
          .map(function (row) {
            if (!row || !row.embedding || row.embedding.length < 32) return null;
            return {
              siswa: {
                id: String(row.id || ""),
                nis: String(row.nis || ""),
                nama: String(row.nama || ""),
              },
              descriptor: new Float32Array(row.embedding),
            };
          })
          .filter(Boolean);
        modelsReady = refs.length > 0;
        return refs.length;
      });
    });
  }

  function ensureHuman() {
    if (humanFrame) return Promise.resolve(humanFrame);
    if (humanReady) return humanReady;
    var c = cfg();
    if (!c.humanFrameUrl) return Promise.reject(new Error("Model pembanding kamera belum ada"));
    humanReady = new Promise(function (resolve, reject) {
      var frame = document.createElement("iframe");
      frame.setAttribute("aria-hidden", "true");
      frame.style.cssText =
        "position:fixed;left:-9999px;top:0;width:320px;height:240px;border:0;opacity:0;pointer-events:none;";
      var sep = String(c.humanFrameUrl).indexOf("?") >= 0 ? "&" : "?";
      frame.src =
        c.humanFrameUrl +
        sep +
        "script=" +
        encodeURIComponent(c.humanUrl || "") +
        "&model=" +
        encodeURIComponent(c.humanModelUrl || "");
      function onMsg(event) {
        if (event.origin !== location.origin || !event.data) return;
        if (event.source !== frame.contentWindow) return;
        if (event.data.type === "human-ready") {
          humanFrame = frame;
          resolve(frame);
          return;
        }
        if (event.data.type === "human-fail") {
          humanReady = null;
          if (frame.parentNode) frame.parentNode.removeChild(frame);
          reject(new Error(event.data.error || "Model kamera gagal dimuat"));
          return;
        }
        if (event.data.type !== "human-result") return;
        var job = humanQueue[event.data.id];
        if (!job) return;
        delete humanQueue[event.data.id];
        if (event.data.error || !event.data.embedding) job.resolve(null);
        else job.resolve(event.data.embedding);
      }
      window.addEventListener("message", onMsg);
      frame.addEventListener("error", function () {
        humanReady = null;
        reject(new Error("Bingkai model kamera gagal dibuka"));
      });
      document.body.appendChild(frame);
    });
    return humanReady;
  }

  function embedCamera(vid) {
    return ensureHuman().then(function (frame) {
      var vw = vid.videoWidth || 0;
      var vh = vid.videoHeight || 0;
      if (!vw || !vh) return null;
      var maxW = 480;
      var scale = vw > maxW ? maxW / vw : 1;
      var w = Math.max(1, Math.round(vw * scale));
      var h = Math.max(1, Math.round(vh * scale));
      if (!snapCanvas) snapCanvas = document.createElement("canvas");
      if (snapCanvas.width !== w) snapCanvas.width = w;
      if (snapCanvas.height !== h) snapCanvas.height = h;
      snapCanvas.getContext("2d").drawImage(vid, 0, 0, w, h);
      var id = ++humanSeq;
      return new Promise(function (resolve) {
        humanQueue[id] = { resolve: resolve };
        frame.contentWindow.postMessage(
          { type: "human-detect", id: id, image: snapCanvas.toDataURL("image/jpeg", 0.72) },
          location.origin
        );
        window.setTimeout(function () {
          if (!humanQueue[id]) return;
          delete humanQueue[id];
          resolve(null);
        }, 8000);
      });
    });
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
      var percent = similarityPercent(descriptor, refs[i].descriptor);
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
    if (!stream || busyDetect || !refs.length || payOpen || !humanFrame) return;
    var vid = $("opsi2-video");
    if (!vid || vid.readyState < 2) return;
    busyDetect = true;
    embedCamera(vid)
      .then(function (embedding) {
        busyDetect = false;
        if (!embedding || embedding.length < 32) {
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
        var items = rank(embedding);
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
    setStatus("<strong>Mengambil vektor wajah dari database…</strong>", "");
    return Promise.all([loadEmbeddings(), ensureHuman()]).then(function (result) {
      var count = result[0];
      if (!count) {
        setStatus(
          "<strong>Database belum punya vektor wajah.</strong> Foto tidak diproses di tab ini.",
          "warn"
        );
        return 0;
      }
      setStatus(
        "<strong>Siap.</strong> " + count + " vektor dari database. Kamera langsung memindai.",
        "ok"
      );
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
