/**
 * Scan wajah opsi 2.
 * Kamera memakai model face-api yang sama dengan tab Wajah.
 * Angka pembanding dibaca dari database. Foto hanya diunduh untuk siswa yang angkanya belum ada.
 */
(function () {
  "use strict";

  var MAX_LIST = 4;
  var DETECT_GAP_MS = 40;
  var CONFIRM_FRAMES = 2;
  var MIN_PERCENT = 30;
  var MATCH_DISTANCE = 0.55;
  var SURE_DISTANCE = 0.46;
  var MATCH_MARGIN = 0.02;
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
  var pinCandidate = null;
  var listLocked = false;
  var missStreak = 0;
  var detectLoopOn = false;
  var snapCanvas = null;
  var liveOptions = null;
  var dbRefs = [];
  var compareMode = "pending";
  var filling = false;
  var selectedUnit = "";
  var unitOptions = [];
  var UNIT_STORAGE_KEY = "cashless_opsi2_unit";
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

  function terbilangRupiah(n) {
    var x = Math.floor(Math.abs(Number(n) || 0));
    if (x === 0) return "nol";
    var satuan = [
      "",
      "satu",
      "dua",
      "tiga",
      "empat",
      "lima",
      "enam",
      "tujuh",
      "delapan",
      "sembilan",
      "sepuluh",
      "sebelas",
    ];
    function words(v) {
      if (v < 12) return satuan[v];
      if (v < 20) return satuan[v - 10] + " belas";
      if (v < 100) {
        return (
          satuan[Math.floor(v / 10)] +
          " puluh" +
          (v % 10 ? " " + satuan[v % 10] : "")
        );
      }
      if (v < 200) return "seratus" + (v % 100 ? " " + words(v % 100) : "");
      if (v < 1000) {
        return (
          satuan[Math.floor(v / 100)] +
          " ratus" +
          (v % 100 ? " " + words(v % 100) : "")
        );
      }
      if (v < 2000) return "seribu" + (v % 1000 ? " " + words(v % 1000) : "");
      if (v < 1000000) {
        return (
          words(Math.floor(v / 1000)) +
          " ribu" +
          (v % 1000 ? " " + words(v % 1000) : "")
        );
      }
      if (v < 1000000000) {
        return (
          words(Math.floor(v / 1000000)) +
          " juta" +
          (v % 1000000 ? " " + words(v % 1000000) : "")
        );
      }
      return String(v);
    }
    return words(x);
  }

  function speakPaySuccess(nominal) {
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance !== "function") {
      return;
    }
    var amount = Math.floor(Number(nominal) || 0);
    var text = "Transaksi " + terbilangRupiah(amount) + " rupiah berhasil";
    try {
      window.speechSynthesis.cancel();
      var utter = new SpeechSynthesisUtterance(text);
      utter.lang = "id-ID";
      utter.rate = 1.05;
      utter.pitch = 1;
      utter.volume = 1;
      var pickVoice = function () {
        try {
          var voices = window.speechSynthesis.getVoices() || [];
          var idVoice =
            voices.find(function (v) {
              return String(v.lang || "")
                .toLowerCase()
                .startsWith("id");
            }) ||
            voices.find(function (v) {
              return /indonesia/i.test(String(v.name || ""));
            });
          if (idVoice) utter.voice = idVoice;
        } catch (e) {}
      };
      pickVoice();
      if (!utter.voice && typeof window.speechSynthesis.onvoiceschanged !== "undefined") {
        window.speechSynthesis.onvoiceschanged = function () {
          pickVoice();
        };
      }
      window.speechSynthesis.speak(utter);
    } catch (e) {}
  }

  function setStatus(html, kind) {
    var el = $("opsi2-status");
    if (!el) return;
    el.className = "opsi2-status" + (kind === "warn" ? " is-warn" : "");
    el.innerHTML = html;
  }

  function toast(msg, kind) {
    var text = String(msg || "").trim();
    if (!text) return;
    var type = kind === "danger" || kind === "warn" || kind === "ok" ? kind : "ok";
    var titles = { ok: "Berhasil", warn: "Perhatian", danger: "Transaksi gagal" };
    var icons = { ok: "✓", warn: "!", danger: "!" };
    if (typeof Toastify === "function") {
      Toastify({
        text:
          '<div class="k-toastify__inner">' +
          '<span class="k-toastify__icon" aria-hidden="true">' +
          icons[type] +
          "</span>" +
          '<div class="k-toastify__body">' +
          '<p class="k-toastify__title">' +
          titles[type] +
          "</p>" +
          '<p class="k-toastify__msg">' +
          escapeHtml(text) +
          "</p>" +
          "</div></div>",
        duration: 4200,
        gravity: "top",
        position: "right",
        close: true,
        stopOnFocus: true,
        escapeMarkup: false,
        className: "k-toastify k-toastify--" + type,
        offset: { x: 16, y: 72 },
      }).showToast();
      return;
    }
    setStatus("<strong>" + titles[type] + ".</strong> " + escapeHtml(text), type === "ok" ? "ok" : "warn");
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

  function currentUnitLabel() {
    for (var i = 0; i < unitOptions.length; i++) {
      if (String(unitOptions[i].code) === String(selectedUnit)) {
        return unitOptions[i].name || selectedUnit;
      }
    }
    return selectedUnit || "unit terpilih";
  }

  function paintStatus() {
    if (payOpen || listLocked) return;
    if (!selectedUnit) {
      setStatus("<strong>Pilih unit dulu.</strong> Daftar kemiripan hanya menampilkan anak dari unit itu.", "warn");
      return;
    }
    if (compareMode !== "face") {
      setStatus("<strong>Kamera aktif.</strong> Menyiapkan wajah unit " + escapeHtml(currentUnitLabel()) + ".", "");
      return;
    }
    setStatus(
      "<strong>Kamera aktif.</strong> " +
        dbRefs.length +
        " wajah unit " +
        escapeHtml(currentUnitLabel()) +
        " siap dibandingkan." +
        (filling ? " Wajah baru unit ini sedang ditambahkan." : ""),
      "ok"
    );
  }

  function readSavedUnit() {
    try {
      return String(localStorage.getItem(UNIT_STORAGE_KEY) || "");
    } catch (e) {
      return "";
    }
  }

  function saveSelectedUnit(code) {
    selectedUnit = String(code || "");
    try {
      if (selectedUnit) localStorage.setItem(UNIT_STORAGE_KEY, selectedUnit);
    } catch (e) {}
  }

  function fillUnitSelect(units, preferred) {
    var sel = $("opsi2-unit");
    unitOptions = units || [];
    if (!sel) return;
    if (!unitOptions.length) {
      sel.innerHTML = '<option value="">Unit belum tersedia</option>';
      selectedUnit = "";
      return;
    }
    var pick = preferred || selectedUnit || readSavedUnit() || String(unitOptions[0].code || "");
    var found = false;
    sel.innerHTML = unitOptions
      .map(function (unit) {
        var code = String(unit.code || "");
        if (code === pick) found = true;
        return (
          '<option value="' +
          escapeHtml(code) +
          '">' +
          escapeHtml(unit.name || code) +
          " (" +
          (Number(unit.count) || 0) +
          " siswa)</option>"
        );
      })
      .join("");
    if (!found) pick = String(unitOptions[0].code || "");
    sel.value = pick;
    saveSelectedUnit(pick);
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

  function euclidean(a, b) {
    var n = 128;
    if (!a || !b || a.length < n || b.length < n) return 99;
    var sum = 0;
    for (var i = 0; i < n; i++) {
      var delta = +a[i] - +b[i];
      sum += delta * delta;
    }
    return Math.sqrt(sum);
  }

  function percentFromDistance(distance) {
    var score = 1 / (1 + Math.exp(28 * (distance - 0.52)));
    var percent = Math.round(score * 100);
    if (percent < 0) percent = 0;
    if (percent > 99) percent = 99;
    return percent;
  }

  function rankDb(descriptor) {
    var best = Object.create(null);
    for (var i = 0; i < dbRefs.length; i++) {
      var siswa = dbRefs[i].siswa || {};
      var key = personKey(siswa);
      if (!key) continue;
      var distance = euclidean(descriptor, dbRefs[i].descriptor);
      if (distance > MATCH_DISTANCE) continue;
      if (!best[key] || distance < best[key].distance) {
        best[key] = {
          siswa: siswa,
          distance: distance,
          percent: percentFromDistance(distance),
          raw: distance,
        };
      }
    }
    var scored = [];
    for (var name in best) {
      if (Object.prototype.hasOwnProperty.call(best, name)) scored.push(best[name]);
    }
    scored.sort(function (a, b) {
      return a.distance - b.distance;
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
    var topMargin = items.length > 1 ? items[1].distance - items[0].distance : 1;
    if (items[0].distance <= SURE_DISTANCE && topMargin >= MATCH_MARGIN) {
      var sure = [];
      for (var u = 0; u < items.length; u++) {
        if (items[u].percent >= MIN_PERCENT) sure.push(items[u]);
      }
      if (sure.length) return { items: sure };
    }
    if (streakHits < needed) return { pending: streakHits };
    var averaged = [];
    for (var name in streakScore) {
      if (!Object.prototype.hasOwnProperty.call(streakScore, name)) continue;
      var row = streakScore[name];
      var distance = row.sum / row.n;
      var percent = percentFromDistance(distance);
      if (distance > MATCH_DISTANCE || percent < MIN_PERCENT) continue;
      averaged.push({ siswa: row.siswa, distance: distance, percent: percent });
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
        '<div class="opsi2-list-empty">' +
        escapeHtml(emptyNote || "Belum ada wajah yang cukup mirip.") +
        "</div>";
      return;
    }
    box.innerHTML = items
      .map(function (item, idx) {
        var tone = item.percent >= 80 ? " is-strong" : "";
        return (
          '<button type="button" class="opsi2-match" data-idx="' +
          idx +
          '"><span class="opsi2-match__meta"><strong>' +
          escapeHtml(item.siswa.nama || "Siswa") +
          "</strong><small>NIS " +
          escapeHtml(item.siswa.nis || "-") +
          '</small></span><span class="opsi2-match__pct' +
          tone +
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
    var maxW = 640;
    var scale = vw > maxW ? maxW / vw : 1;
    var w = Math.max(1, Math.round(vw * scale));
    var h = Math.max(1, Math.round(vh * scale));
    if (!snapCanvas) snapCanvas = document.createElement("canvas");
    if (snapCanvas.width !== w) snapCanvas.width = w;
    if (snapCanvas.height !== h) snapCanvas.height = h;
    snapCanvas.getContext("2d", { willReadFrequently: true }).drawImage(vid, 0, 0, w, h);
    return snapCanvas;
  }

  function detectDescriptor(vid) {
    if (typeof faceapi === "undefined" || !modelsReady) return Promise.resolve(null);
    var frame = grabFrame(vid);
    if (!frame) return Promise.resolve(null);
    if (!liveOptions) liveOptions = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.42 });
    return faceapi
      .detectSingleFace(frame, liveOptions)
      .withFaceLandmarks()
      .withFaceDescriptor()
      .then(function (res) {
        if (!res || !res.descriptor || res.descriptor.length < 128) return null;
        var box = res.detection && res.detection.box;
        if (box && frame.width && box.width / frame.width < 0.08) return null;
        return res.descriptor;
      });
  }

  function runDetect() {
    if (!detectLoopOn || !stream || payOpen) return;
    if (busyDetect || compareMode !== "face" || !modelsReady || !selectedUnit) {
      scheduleDetect(200);
      return;
    }
    var vid = $("opsi2-video");
    if (!vid || vid.readyState < 2) {
      scheduleDetect(80);
      return;
    }
    busyDetect = true;
    detectDescriptor(vid)
      .then(function (embedding) {
        busyDetect = false;
        if (!detectLoopOn || payOpen) return;
        if (!embedding || embedding.length < 128) {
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

  function digitsOnly(value) {
    return String(value == null ? "" : value).replace(/\D/g, "");
  }

  function expectedPin(siswa) {
    var nis = digitsOnly(siswa && siswa.nis);
    var cust = digitsOnly(siswa && siswa.id);
    var source = nis.length >= 3 ? nis : cust;
    if (source.length < 3) return "";
    return source.slice(-3);
  }

  function closePin() {
    pinCandidate = null;
    var card = $("opsi2-pin");
    if (card) card.hidden = true;
    var input = $("opsi2-pin-input");
    if (input) input.value = "";
    var err = $("opsi2-pin-error");
    if (err) {
      err.hidden = true;
      err.textContent = "";
    }
  }

  function closePay() {
    payOpen = false;
    pending = null;
    closePin();
    var card = $("opsi2-pay");
    if (card) card.hidden = true;
    if (compareMode === "face" && stream) {
      detectLoopOn = true;
      scheduleDetect(DETECT_GAP_MS);
    }
  }

  function askPin(siswa) {
    var nis = digitsOnly(siswa && siswa.nis);
    if (!nis) {
      setStatus("<strong>NIS siswa kosong.</strong> Tidak bisa lanjut bayar.", "warn");
      return;
    }
    payOpen = true;
    detectLoopOn = false;
    if (detectTimer) {
      clearTimeout(detectTimer);
      detectTimer = null;
    }
    pinCandidate = { siswa: siswa };
    var pay = $("opsi2-pay");
    if (pay) pay.hidden = true;
    var card = $("opsi2-pin");
    if (card) card.hidden = false;
    var nameEl = $("opsi2-pin-siswa");
    if (nameEl) nameEl.textContent = siswa.nama || "Siswa";
    var err = $("opsi2-pin-error");
    if (err) {
      err.hidden = true;
      err.textContent = "";
    }
    var input = $("opsi2-pin-input");
    if (input) {
      input.value = "";
      input.focus();
    }
    setStatus(
      "<strong>Masukkan PIN.</strong> PIN yang diset orang tua, atau 3 digit terakhir NIS bila belum diubah.",
      ""
    );
  }

  function submitPin() {
    if (!pinCandidate) return;
    var input = $("opsi2-pin-input");
    var typed = digitsOnly(input && input.value).slice(0, 3);
    var err = $("opsi2-pin-error");
    if (typed.length !== 3) {
      if (err) {
        err.hidden = false;
        err.textContent = "PIN harus 3 digit.";
      }
      return;
    }
    var siswa = pinCandidate.siswa;
    closePin();
    openPay(siswa, typed);
  }

  function openPay(siswa, typedPin) {
    var nis = digitsOnly(siswa.nis);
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
      pin: digitsOnly(typedPin).slice(0, 3) || expectedPin(siswa),
      nama: siswa.nama || "Siswa",
      saldo: null,
    };
    var pinCard = $("opsi2-pin");
    if (pinCard) pinCard.hidden = true;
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
    if (!pending.pin || digitsOnly(pending.pin).length !== 3) {
      $("opsi2-error").hidden = false;
      $("opsi2-error").textContent = "PIN tidak valid. Pilih wajah dan masukkan PIN lagi.";
      return;
    }
    refreshPay();
    if ($("opsi2-confirm").disabled) return;
    var nominal = Math.floor(Number($("opsi2-nominal").value) || 0);
    var siswaNama = pending.nama || "Siswa";
    payInFlight = true;
    $("opsi2-confirm").disabled = true;
    $("opsi2-confirm").textContent = "Memotong…";
    $("opsi2-error").hidden = true;
    jsonPost(cfg().paymentUrl, {
      nis: pending.nis,
      nominal: nominal,
      namaSiswa: siswaNama,
      saldoSebelum: pending.saldo,
      siswaId: pending.siswa.id || "",
      pin: digitsOnly(pending.pin).slice(0, 3),
      keterangan: ($("opsi2-keterangan") || {}).value || "",
    })
      .then(function (body) {
        var sisa =
          body && body.data && body.data.sisa_saldo != null
            ? Number(body.data.sisa_saldo)
            : Math.max(0, Number(pending.saldo) - nominal);
        toast(
          "Sukses potong Rp " +
            formatRupiah(nominal) +
            " · " +
            siswaNama +
            (isFinite(sisa) ? " · sisa Rp " + formatRupiah(sisa) : ""),
          "ok"
        );
        speakPaySuccess(nominal);
        setStatus(
          "<strong>Pembayaran berhasil.</strong> " +
            escapeHtml(siswaNama) +
            " dipotong Rp " +
            formatRupiah(nominal) +
            ".",
          "ok"
        );
        var wrap = $("opsi2-video-wrap");
        if (wrap) {
          wrap.classList.add("k-stage--pulse");
          window.setTimeout(function () {
            wrap.classList.remove("k-stage--pulse");
          }, 900);
        }
        closePay();
        resetList();
        renderList([], "Arahkan wajah berikutnya.");
      })
      .catch(function (e) {
        var msg = (e && e.message) || "Pembayaran gagal";
        $("opsi2-error").hidden = false;
        $("opsi2-error").textContent = msg;
        toast(msg, "danger");
      })
      .finally(function () {
        payInFlight = false;
        var btn = $("opsi2-confirm");
        if (btn) btn.textContent = "Potong saldo";
        refreshPay();
      });
  }

  function normalizeFotoSrc(foto) {
    if (foto == null) return "";
    var s = String(foto).trim();
    if (!s) return "";
    if (s.indexOf("data:") === 0) return s;
    if (s.indexOf("/9j/") === 0) return "data:image/jpeg;base64," + s;
    if (s.indexOf("iVBOR") === 0) return "data:image/png;base64," + s;
    return s;
  }

  function ensureFaceModels() {
    if (modelsReady && typeof faceapi !== "undefined") return Promise.resolve();
    var api = facePay();
    if (!api || !api.ensureModels) return Promise.reject(new Error("Model wajah belum dimuat"));
    return api.ensureModels().then(function () {
      modelsReady = true;
    });
  }

  function bootUnitsFromPage() {
    var preset = (cfg().units || []).slice();
    var sel = $("opsi2-unit");
    if (!preset.length && sel && sel.options && sel.options.length) {
      for (var i = 0; i < sel.options.length; i++) {
        var opt = sel.options[i];
        var code = String(opt.value || "");
        if (!code) continue;
        var label = String(opt.textContent || code).replace(/\s*\(\d+\s*siswa\)\s*$/i, "").trim();
        preset.push({ code: code, name: label || code, count: 0 });
      }
    }
    if (!preset.length) return 0;
    fillUnitSelect(preset, selectedUnit || readSavedUnit() || (sel && sel.value) || "");
    paintStatus();
    return unitOptions.length;
  }

  function loadUnits() {
    if (bootUnitsFromPage() > 0) {
      return Promise.resolve(unitOptions.length);
    }
    var url = cfg().descriptorsUrl || "";
    if (!url) return Promise.reject(new Error("Alamat data wajah belum ada"));
    var sep = url.indexOf("?") >= 0 ? "&" : "?";
    var request = fetch(url + sep + "units_only=1", {
      credentials: "same-origin",
      headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
    })
      .then(function (res) {
        return res.json();
      })
      .then(function (body) {
        if (!body || body.ok === false) {
          throw new Error((body && (body.error || body.message)) || "Gagal membaca unit");
        }
        fillUnitSelect(body.units || [], selectedUnit || readSavedUnit() || body.unit || "");
        paintStatus();
        return unitOptions.length;
      });
    var timeout = new Promise(function (_, reject) {
      window.setTimeout(function () {
        reject(new Error("Unit terlalu lama dimuat"));
      }, 4000);
    });
    return Promise.race([request, timeout]);
  }

  function loadDescriptors(forceUnit) {
    var url = cfg().descriptorsUrl || "";
    if (!url) return Promise.reject(new Error("Alamat data wajah belum ada"));
    if (!selectedUnit) selectedUnit = readSavedUnit();
    if (forceUnit) selectedUnit = String(forceUnit);
    if (!selectedUnit) {
      return loadUnits().then(function () {
        if (!selectedUnit) return 0;
        return loadDescriptors(selectedUnit);
      });
    }
    var sep = url.indexOf("?") >= 0 ? "&" : "?";
    var req = url + sep + "unit=" + encodeURIComponent(selectedUnit);
    return fetch(req, {
      credentials: "same-origin",
      headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
    })
      .then(function (res) {
        return res.json();
      })
      .then(function (body) {
        if (!body || body.ok === false) {
          throw new Error((body && (body.error || body.message)) || "Gagal membaca database");
        }
        if (body.units && body.units.length) {
          fillUnitSelect(body.units, body.unit || selectedUnit);
        }
        dbRefs = (body.data || [])
          .map(function (row) {
            if (!row || !row.descriptor || row.descriptor.length < 128) return null;
            if (selectedUnit && String(row.unit || "") && String(row.unit) !== String(selectedUnit)) {
              return null;
            }
            return {
              siswa: {
                id: String(row.id || ""),
                nis: String(row.nis || ""),
                nama: String(row.nama || ""),
                unit: String(row.unit || selectedUnit || ""),
              },
              descriptor: row.descriptor,
            };
          })
          .filter(Boolean);
        return dbRefs.length;
      });
  }

  function rememberDescriptor(item) {
    var values = [];
    for (var i = 0; i < 128; i++) values.push(Number(item.descriptor[i]));
    var row = { siswa: item.siswa, descriptor: values };
    var id = item.siswa.id;
    for (var n = 0; n < dbRefs.length; n++) {
      if (dbRefs[n].siswa.id === id) {
        dbRefs[n] = row;
        compareMode = "face";
        return;
      }
    }
    dbRefs.push(row);
    compareMode = "face";
    paintStatus();
  }

  function saveOneDescriptor(item) {
    var values = [];
    for (var i = 0; i < 128; i++) values.push(Number(item.descriptor[i]));
    return jsonPost(cfg().descriptorsUrl, {
      items: [{ id: String(item.siswa.id || ""), descriptor: values }],
    }).catch(function () {
      return null;
    });
  }

  function embedPhoto(siswa) {
    var src = normalizeFotoSrc(siswa.fotoWajah);
    if (!src || typeof faceapi === "undefined") return Promise.resolve(null);
    return faceapi
      .fetchImage(src)
      .then(function (img) {
        return faceapi
          .detectSingleFace(img, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.35 }))
          .withFaceLandmarks()
          .withFaceDescriptor();
      })
      .then(function (det) {
        if (!det || !det.descriptor) return null;
        return {
          siswa: { id: String(siswa.id || ""), nis: String(siswa.nis || ""), nama: String(siswa.nama || "") },
          descriptor: det.descriptor,
        };
      })
      .catch(function () {
        return null;
      });
  }

  function embedQueue(rows) {
    var index = 0;
    function step() {
      if (index >= rows.length || payOpen) return Promise.resolve();
      if (busyDetect) {
        return new Promise(function (resolve) {
          window.setTimeout(function () {
            resolve(step());
          }, 150);
        });
      }
      var siswa = rows[index++];
      busyDetect = true;
      return embedPhoto(siswa).then(function (item) {
        busyDetect = false;
        if (!item) return step();
        rememberDescriptor(item);
        return saveOneDescriptor(item).then(step);
      });
    }
    return step();
  }

  function fillMissing(page) {
    var base = cfg().referencesUrl || "";
    if (!base || payOpen || !selectedUnit) return Promise.resolve();
    filling = true;
    var sep = base.indexOf("?") >= 0 ? "&" : "?";
    return fetch(
      base +
        sep +
        "missing=1&page=" +
        page +
        "&per_page=2&unit=" +
        encodeURIComponent(selectedUnit),
      {
      credentials: "same-origin",
      headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" },
    })
      .then(function (res) {
        return res.json();
      })
      .then(function (body) {
        var rows = (body && body.data) || [];
        var last = body && body.meta ? Number(body.meta.last_page) || 1 : 1;
        return embedQueue(rows).then(function () {
          if (page < last && rows.length && !payOpen) return fillMissing(page + 1);
          filling = false;
          if (dbRefs.length) compareMode = "face";
          paintStatus();
        });
      })
      .catch(function () {
        filling = false;
        return null;
      });
  }

  function prepare() {
    compareMode = "pending";
    if (!selectedUnit) selectedUnit = readSavedUnit();
    paintStatus();
    return loadUnits()
      .catch(function (err) {
        var sel = $("opsi2-unit");
        if (sel && !unitOptions.length) {
          sel.innerHTML = '<option value="">Gagal memuat unit</option>';
        }
        throw err;
      })
      .then(function () {
        return ensureFaceModels();
      })
      .then(function () {
        return loadDescriptors(selectedUnit);
      })
      .then(function (count) {
        if (!selectedUnit) {
          compareMode = "pending";
          paintStatus();
          return 0;
        }
        if (count) compareMode = "face";
        else {
          compareMode = "face";
          setStatus(
            "<strong>Unit " +
              escapeHtml(currentUnitLabel()) +
              " siap.</strong> Belum ada wajah tersimpan. Foto unit ini sedang diproses bila ada.",
            "warn"
          );
        }
        paintStatus();
        fillMissing(1);
        return count;
      });
  }

  function changeUnit(code) {
    saveSelectedUnit(code);
    closePay();
    resetList();
    dbRefs = [];
    compareMode = "pending";
    renderList([], "Menyiapkan unit " + currentUnitLabel() + "…");
    paintStatus();
    return prepare().then(function () {
      if (stream && selectedUnit) {
        detectLoopOn = true;
        scheduleDetect(DETECT_GAP_MS);
      }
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
    var unitSel = $("opsi2-unit");
    if (unitSel) {
      unitSel.addEventListener("change", function () {
        changeUnit(unitSel.value).catch(function (err) {
          setStatus("<strong>Gagal ganti unit.</strong> " + escapeHtml(err && err.message), "warn");
        });
      });
    }
    var list = $("opsi2-list");
    if (list) {
      list.addEventListener("click", function (e) {
        var btn = e.target.closest("[data-idx]");
        if (!btn || !list._items) return;
        var item = list._items[Number(btn.getAttribute("data-idx"))];
        if (item) askPin(item.siswa);
      });
    }
    var pinOk = $("opsi2-pin-ok");
    if (pinOk) pinOk.addEventListener("click", submitPin);
    var pinCancel = $("opsi2-pin-cancel");
    if (pinCancel) {
      pinCancel.addEventListener("click", function () {
        closePay();
        setStatus("<strong>PIN dibatalkan.</strong> Pilih wajah lagi bila perlu.", "");
      });
    }
    var pinInput = $("opsi2-pin-input");
    if (pinInput) {
      pinInput.addEventListener("input", function () {
        pinInput.value = digitsOnly(pinInput.value).slice(0, 3);
        var err = $("opsi2-pin-error");
        if (err) {
          err.hidden = true;
          err.textContent = "";
        }
      });
      pinInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          submitPin();
        }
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
    bootUnitsFromPage();
    if (started) {
      if (!stream) startCamera().catch(function () {});
      return;
    }
    started = true;
    startCamera().catch(function () {
      setStatus("<strong>Kamera gagal.</strong> Izinkan akses kamera.", "warn");
    });
    prepare().catch(function (err) {
      if (!unitOptions.length) {
        var sel = $("opsi2-unit");
        if (sel) sel.innerHTML = '<option value="">Gagal memuat unit</option>';
      }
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
