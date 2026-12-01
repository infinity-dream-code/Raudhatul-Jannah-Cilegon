/**
 * Scan wajah opsi 2.
 * Data pembanding sudah tersimpan di database. Foto siswa tidak diunduh.
 * Kamera hanya mengubah beberapa frame menjadi angka, lalu dibandingkan ke data itu.
 */
(function () {
  "use strict";

  var MAX_LIST = 4;
  var DETECT_GAP_MS = 40;
  var CONFIRM_FRAMES = 3;
  var MIN_PERCENT = 50;
  var RAW_KEEP = 0.6;
  var STREAK_MISSES = 2;
  var HOLD_MISSES = 4;
  var NOMINAL_MIN = 100;

  var modelsReady = false;
  var started = false;
  var bound = false;
  var stream = null;
  var detectTimer = null;
  var busyDetect = false;
  var payOpen = false;
  var payInFlight = false;
  var pending = null;
  var listLocked = false;
  var missStreak = 0;
  var detectLoopOn = false;
  var snapCanvas = null;
  var liveOptions = null;
  var dbRefs = [];
  var compareMode = "pending";
  var humanFrame = null;
  var humanReady = null;
  var humanQueue = Object.create(null);
  var humanSeq = 0;
  var streakKey = "";
  var streakHits = 0;
  var streakMisses = 0;
  var streakScore = null;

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

  function facePay() {
    return window.CashlessTapBelanjaFace;
  }

  function ensureModels() {
    if (modelsReady) return Promise.resolve();
    if (modelsJob) return modelsJob;
    var api = facePay();
    if (!api || !api.ensureModels) {
      return Promise.reject(new Error("Model wajah belum dimuat"));
    }
    modelsJob = api.ensureModels().then(function () {
      modelsReady = true;
    }).catch(function (err) {
      modelsJob = null;
      throw err;
    });
    return modelsJob;
  }

  function adoptLocal(list) {
    localRefs = list || [];
    compareMode = localRefs.length ? "local" : compareMode;
    return localRefs.length;
  }

  function rankLocal(descriptor) {
    var best = Object.create(null);
    for (var i = 0; i < localRefs.length; i++) {
      var siswa = localRefs[i].siswa || {};
      var nis = String(siswa.nis || "").replace(/\D/g, "");
      var key = nis ? "nis:" + nis : siswa.id ? "id:" + siswa.id : "";
      if (!key || !localRefs[i].descriptor) continue;
      var percent = Math.round((1 - faceapi.euclideanDistance(descriptor, localRefs[i].descriptor)) * 100);
      if (percent < 0) percent = 0;
      if (percent > 99) percent = 99;
      if (!best[key] || percent > best[key].percent) {
        best[key] = { siswa: siswa, percent: percent };
      }
    }
    var scored = [];
    for (var name in best) {
      if (Object.prototype.hasOwnProperty.call(best, name)) scored.push(best[name]);
    }
    scored.sort(function (a, b) {
      return b.percent - a.percent;
    });
    var items = [];
    for (var n = 0; n < scored.length && items.length < MAX_LIST; n++) {
      if (scored[n].percent >= 25) items.push(scored[n]);
    }
    return { items: items, best: scored.length ? scored[0].percent : 0 };
  }

  function paintStatus() {
    if (payOpen || listLocked) return;
    if (compareMode !== "human") {
      setStatus("<strong>Kamera aktif.</strong> Membaca data wajah dari database.", "");
      return;
    }
    setStatus(
      "<strong>Kamera aktif.</strong> " + dbRefs.length + " wajah dari database siap dibandingkan.",
      "ok"
    );
  }

  function cosine(a, b) {
    var n = a.length < b.length ? a.length : b.length;
    if (n < 32) return 0;
    var dot = 0;
    var na = 0;
    var nb = 0;
    for (var i = 0; i < n; i++) {
      var x = +a[i];
      var y = +b[i];
      dot += x * y;
      na += x * x;
      nb += y * y;
    }
    if (na <= 0 || nb <= 0) return 0;
    return dot / Math.sqrt(na * nb);
  }

  function narrowScreen() {
    return window.matchMedia && window.matchMedia("(max-width: 767.98px)").matches;
  }

  function framesNeeded() {
    return narrowScreen() ? 2 : CONFIRM_FRAMES;
  }

  function percentFromRaw(raw) {
    var score = 1 / (1 + Math.exp(-40 * (raw - 0.66)));
    var percent = Math.round(score * 100);
    if (percent < 0) percent = 0;
    if (percent > 99) percent = 99;
    return percent;
  }

  function rankDb(embedding) {
    var best = Object.create(null);
    for (var i = 0; i < dbRefs.length; i++) {
      var siswa = dbRefs[i].siswa || {};
      var key = personKey(siswa);
      if (!key) continue;
      var raw = cosine(embedding, dbRefs[i].descriptor);
      if (raw < RAW_KEEP) continue;
      if (!best[key] || raw > best[key].raw) {
        best[key] = { siswa: siswa, percent: percentFromRaw(raw), raw: raw };
      }
    }
    var scored = [];
    for (var name in best) {
      if (Object.prototype.hasOwnProperty.call(best, name)) scored.push(best[name]);
    }
    scored.sort(function (a, b) {
      return b.percent - a.percent;
    });
    return scored.slice(0, MAX_LIST);
  }

  function loadEmbeddings() {
    var url = cfg().embeddingsUrl || "";
    if (!url) return Promise.reject(new Error("Alamat data wajah belum ada"));
    return fetch(url, {
      credentials: "same-origin",
      headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
    })
      .then(function (res) {
        return res.json();
      })
      .then(function (body) {
        if (!body || body.ok === false) throw new Error((body && (body.error || body.message)) || "Gagal membaca database");
        dbRefs = (body.data || [])
          .map(function (row) {
            if (!row || !row.embedding || row.embedding.length < 32) return null;
            return {
              siswa: { id: String(row.id || ""), nis: String(row.nis || ""), nama: String(row.nama || "") },
              descriptor: row.embedding,
            };
          })
          .filter(Boolean);
        return dbRefs.length;
      });
  }

  function ensureHuman() {
    if (humanFrame) return Promise.resolve(humanFrame);
    if (humanReady) return humanReady;
    var c = cfg();
    if (!c.humanFrameUrl) return Promise.reject(new Error("Model kamera belum ada"));
    humanReady = new Promise(function (resolve, reject) {
      var frame = document.createElement("iframe");
      frame.setAttribute("aria-hidden", "true");
      frame.style.cssText = "position:fixed;left:0;top:0;width:320px;height:240px;border:0;opacity:0;pointer-events:none;z-index:-1;";
      var sep = String(c.humanFrameUrl).indexOf("?") >= 0 ? "&" : "?";
      frame.src = c.humanFrameUrl + sep + "script=" + encodeURIComponent(c.humanUrl || "") + "&model=" + encodeURIComponent(c.humanModelUrl || "") + "&v=20261201a";
      function onMsg(event) {
        if (event.origin !== location.origin || !event.data || event.source !== frame.contentWindow) return;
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
        job.resolve(event.data.error || !event.data.embedding ? null : event.data.embedding);
      }
      window.addEventListener("message", onMsg);
      document.body.appendChild(frame);
    });
    return humanReady;
  }

  function embedCamera(vid) {
    var frame = grabFrame(vid);
    if (!frame || !humanFrame) return Promise.resolve(null);
    var id = ++humanSeq;
    return new Promise(function (resolve) {
      humanQueue[id] = { resolve: resolve };
      humanFrame.contentWindow.postMessage(
        { type: "human-detect", id: id, image: frame.toDataURL("image/jpeg", 0.72) },
        location.origin
      );
      window.setTimeout(function () {
        if (!humanQueue[id]) return;
        delete humanQueue[id];
        resolve(null);
      }, narrowScreen() ? 12000 : 8000);
    });
  }

  function onRefProgress(list, seen, total) {
    refSeen = seen || (list ? list.length : 0);
    refTotal = total || refTotal;
    paintStatus();
  }

  function personKey(siswa) {
    var nis = String((siswa && siswa.nis) || "").replace(/\D/g, "");
    if (nis) return "nis:" + nis;
    var id = String((siswa && siswa.id) || "");
    return id ? "id:" + id : "";
  }

  function resetStreak() {
    streakKey = "";
    streakHits = 0;
    streakMisses = 0;
    streakScore = Object.create(null);
  }

  function holdStreak() {
    if (!streakHits) return null;
    streakMisses++;
    if (streakMisses <= STREAK_MISSES) return { pending: streakHits };
    resetStreak();
    return null;
  }

  function confirmFrames(items) {
    var needed = framesNeeded();
    if (!items || !items.length) return holdStreak();
    var topKey = personKey(items[0].siswa);
    if (!topKey) return null;
    var stillThere = false;
    if (streakKey) {
      for (var s = 0; s < items.length; s++) {
        if (personKey(items[s].siswa) === streakKey) stillThere = true;
      }
    }
    if (!streakKey || topKey === streakKey) {
      streakKey = topKey;
      streakHits++;
      streakMisses = 0;
    } else if (stillThere) {
      streakMisses = 0;
    } else {
      streakKey = topKey;
      streakHits = 1;
      streakMisses = 0;
      streakScore = Object.create(null);
    }
    for (var i = 0; i < items.length; i++) {
      var key = personKey(items[i].siswa);
      if (!key) continue;
      if (!streakScore[key]) streakScore[key] = { siswa: items[i].siswa, sum: 0, n: 0 };
      streakScore[key].sum += items[i].raw;
      streakScore[key].n += 1;
    }
    if (streakHits < needed) return { pending: streakHits };
    var averaged = [];
    for (var name in streakScore) {
      if (!Object.prototype.hasOwnProperty.call(streakScore, name)) continue;
      var row = streakScore[name];
      var percent = percentFromRaw(row.sum / row.n);
      if (percent < MIN_PERCENT) continue;
      averaged.push({ siswa: row.siswa, percent: percent });
    }
    if (!averaged.length) {
      resetStreak();
      return null;
    }
    averaged.sort(function (a, b) {
      return b.percent - a.percent;
    });
    return { items: averaged.slice(0, MAX_LIST) };
  }

  function seedFromCache() {
    var api = facePay();
    if (!api || !api.readCachedRefs) return Promise.resolve(0);
    return api.readCachedRefs().then(function (cached) {
      if (!cached || !cached.length) return 0;
      adoptLocal(cached);
      if (api.pushDescriptors) api.pushDescriptors(cached);
      paintStatus();
      return cached.length;
    });
  }

  function probeDb() {
    var url = cfg().descriptorsUrl;
    if (!url) return Promise.resolve(0);
    var request = fetch(url, {
      credentials: "same-origin",
      headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
    })
      .then(function (res) {
        return res.json();
      })
      .then(function (data) {
        return data && data.ok ? Number(data.ready) || 0 : 0;
      })
      .catch(function () {
        return 0;
      });
    var timeout = new Promise(function (resolve) {
      window.setTimeout(function () {
        resolve(0);
      }, 4000);
    });
    return Promise.race([request, timeout]);
  }

  function loadFacePayRefs() {
    if (localRefs.length) return Promise.resolve(localRefs.length);
    if (refsJob) return refsJob;
    var api = facePay();
    if (!api || !api.ensureRefs) return Promise.resolve(0);
    refsLoading = true;
    compareMode = "pending";
    window.CashlessFaceRefProgress = onRefProgress;
    paintStatus();
    refsJob = api
      .ensureRefs()
      .then(function () {
        var list = api.getRefs ? api.getRefs() : [];
        refsLoading = false;
        var count = adoptLocal(list);
        if (!count) compareMode = "server";
        paintStatus();
        if (!count) {
          setStatus("<strong>Kamera aktif.</strong> Foto wajah belum ditemukan di database.", "warn");
        }
        return count;
      })
      .catch(function (err) {
        refsLoading = false;
        refsJob = null;
        compareMode = "server";
        throw err;
      });
    return refsJob;
  }

  function matchOnServer(descriptor) {
    var url = cfg().matchUrl;
    if (!url) return Promise.reject(new Error("Endpoint perbandingan belum ada"));
    var values = [];
    for (var i = 0; i < descriptor.length; i++) values.push(Number(descriptor[i]));
    return jsonPost(url, { descriptor: values }).then(function (data) {
      return {
        ready: Number(data.ready) || 0,
        items: (data.data || []).map(function (row) {
          return {
            siswa: {
              id: row.id || "",
              nis: row.nis || "",
              nama: row.nama || "",
            },
            percent: Number(row.percent) || 0,
          };
        }),
      };
    });
  }

  function resetList() {
    listLocked = false;
    missStreak = 0;
    resetStreak();
  }

  function renderList(items, emptyNote) {
    var box = $("opsi2-list");
    if (!box || payOpen) return;
    if (!items || !items.length) {
      box._items = [];
      box.innerHTML =
        '<div class="list-group-item text-muted">' +
        escapeHtml(emptyNote || "Belum ada wajah yang cukup mirip.") +
        "</div>";
      return;
    }
    box.innerHTML = items
      .map(function (item, idx) {
        var badgeStyle =
          item.percent >= 80
            ? "background:#dcfce7;color:#166534;font-size:0.95rem;"
            : "background:#f1f5f9;color:#475569;font-size:0.95rem;";
        return (
          '<button type="button" class="list-group-item list-group-item-action d-flex justify-content-between align-items-center" data-idx="' +
          idx +
          '">' +
          "<span><strong>" +
          escapeHtml(item.siswa.nama || "Siswa") +
          '</strong><br><small class="text-muted">NIS ' +
          escapeHtml(item.siswa.nis || "-") +
          "</small></span>" +
          '<span class="badge rounded-pill" style="' +
          badgeStyle +
          '">' +
          item.percent +
          "%</span></button>"
        );
      })
      .join("");
    box._items = items;
  }

  function stopCamera() {
    detectLoopOn = false;
    if (detectTimer) {
      clearTimeout(detectTimer);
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
      detectLoopOn = true;
      runDetect();
      paintStatus();
      $("opsi2-cam-start").hidden = true;
      $("opsi2-cam-stop").hidden = false;
      $("opsi2-cam-flip").hidden = false;
    });
  }

  function scheduleDetect(delay) {
    if (!detectLoopOn || payOpen || !stream) return;
    if (detectTimer) clearTimeout(detectTimer);
    detectTimer = window.setTimeout(runDetect, delay);
  }

  function grabFrame(vid) {
    var vw = vid.videoWidth || 0;
    var vh = vid.videoHeight || 0;
    if (!vw || !vh) return null;
    var sx = 0;
    var sy = 0;
    var sw = vw;
    var sh = vh;
    if (narrowScreen() && vh > vw * 1.05) {
      var side = vw;
      sy = Math.max(0, Math.round(vh * 0.08));
      if (sy + side > vh) sy = Math.max(0, vh - side);
      sw = side;
      sh = side;
    }
    var maxW = narrowScreen() ? 480 : 640;
    var scale = sw > maxW ? maxW / sw : 1;
    var w = Math.max(1, Math.round(sw * scale));
    var h = Math.max(1, Math.round(sh * scale));
    if (!snapCanvas) snapCanvas = document.createElement("canvas");
    if (snapCanvas.width !== w) snapCanvas.width = w;
    if (snapCanvas.height !== h) snapCanvas.height = h;
    snapCanvas.getContext("2d", { willReadFrequently: true }).drawImage(vid, sx, sy, sw, sh, 0, 0, w, h);
    return snapCanvas;
  }

  function runDetect() {
    if (!detectLoopOn || !stream || payOpen) return;
    if (busyDetect || compareMode !== "human" || !humanFrame) {
      scheduleDetect(200);
      return;
    }
    var vid = $("opsi2-video");
    if (!vid || vid.readyState < 2) {
      scheduleDetect(80);
      return;
    }
    busyDetect = true;
    embedCamera(vid)
      .then(function (embedding) {
        busyDetect = false;
        if (!detectLoopOn || payOpen) return;
        if (!embedding || embedding.length < 32) {
          if (listLocked) {
            missStreak++;
            if (missStreak >= HOLD_MISSES) {
              resetList();
              renderList([], "Arahkan wajah ke kamera.");
            }
          } else {
            var held = holdStreak();
            renderList(
              [],
              held && held.pending
                ? "Membaca beberapa frame (" + held.pending + "/" + framesNeeded() + ")."
                : "Arahkan wajah ke kamera."
            );
          }
          scheduleDetect(narrowScreen() ? 160 : DETECT_GAP_MS);
          return;
        }
        missStreak = 0;
        if (listLocked) {
          scheduleDetect(DETECT_GAP_MS);
          return;
        }
        var confirmed = confirmFrames(rankDb(embedding));
        if (!confirmed) {
          renderList([], "Belum ada wajah yang cukup mirip.");
          scheduleDetect(120);
          return;
        }
        if (confirmed.pending) {
          renderList([], "Membaca beberapa frame (" + confirmed.pending + "/" + framesNeeded() + ").");
          scheduleDetect(120);
          return;
        }
        listLocked = true;
        renderList(confirmed.items);
        setStatus(
          "<strong>Pilih salah satu.</strong> Daftar tidak berubah supaya mudah diklik. Tekan Cari kemiripan lagi untuk menghitung ulang.",
          "ok"
        );
        scheduleDetect(DETECT_GAP_MS);
      })
      .catch(function () {
        busyDetect = false;
        if (detectLoopOn && !payOpen) scheduleDetect(200);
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
    if (compareMode === "human" && stream) {
      detectLoopOn = true;
      scheduleDetect(DETECT_GAP_MS);
    }
  }

  function openPay(siswa) {
    var nis = String(siswa.nis || "").replace(/\D/g, "");
    if (!nis) return;
    payOpen = true;
    detectLoopOn = false;
    if (detectTimer) {
      clearTimeout(detectTimer);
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
    compareMode = "pending";
    paintStatus();
    return Promise.all([loadEmbeddings(), ensureHuman()]).then(function (result) {
      if (!result[0]) {
        setStatus("<strong>Kamera aktif.</strong> Database belum punya data wajah.", "warn");
        return 0;
      }
      compareMode = "human";
      paintStatus();
      return result[0];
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
        startCamera().catch(function () {
          setStatus("<strong>Kamera gagal.</strong> Izinkan akses kamera.", "warn");
        });
        prepare().catch(function (err) {
          setStatus("<strong>Gagal menyiapkan scan.</strong> " + escapeHtml(err && err.message), "warn");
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
        detectLoopOn = false;
        if (detectTimer) {
          clearTimeout(detectTimer);
          detectTimer = null;
        }
        window.presensiSwitchCamera(vid).then(function (s) {
          stream = s;
          detectLoopOn = true;
          runDetect();
        });
      });
    }
    var rescanBtn = $("opsi2-rescan");
    if (rescanBtn) rescanBtn.addEventListener("click", rescan);
    var reload = $("opsi2-reload");
    if (reload) {
      reload.addEventListener("click", function () {
        closePay();
        resetList();
        renderList([], "Arahkan wajah ke kamera.");
        if (!stream) {
          startCamera().catch(function () {
            setStatus("<strong>Kamera gagal.</strong> Izinkan akses kamera.", "warn");
          });
        }
        prepare(true).catch(function () {
          setStatus("<strong>Gagal membaca data wajah dari database.</strong>", "warn");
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
      if (!stream) startCamera().catch(function () {});
      return;
    }
    started = true;
    startCamera().catch(function () {
      setStatus("<strong>Kamera gagal.</strong> Izinkan akses kamera.", "warn");
    });
    prepare().catch(function (err) {
      setStatus("<strong>Gagal menyiapkan Opsi 2.</strong> " + escapeHtml(err && err.message), "warn");
    });
  }

  window.CashlessTapBelanjaFaceOpsi2 = {
    init: init,
    stop: function () {
      if (window.CashlessFaceRefProgress === onRefProgress) window.CashlessFaceRefProgress = null;
      stopCamera();
      closePay();
    },
  };
})();
