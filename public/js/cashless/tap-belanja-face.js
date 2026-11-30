/**
 * Kantin FacePay — deteksi wajah → modal → InquirySALDO → PaymentBELANJAKantin
 */
(function () {
  "use strict";

  var MODEL_URL =
    (window.TAP_BELANJA_FACE && window.TAP_BELANJA_FACE.modelUrl) ||
    "/vendor/face-api/weights";
  // Jarak Euclidean face-api. Sama orang di webcam biasanya 0.40–0.55.
  // Di bawah SURE langsung buka modal. Sampai THRESHOLD butuh 2 frame orang yang sama.
  var MATCH_SURE = 0.46;
  var MATCH_THRESHOLD = 0.55;
  // Hanya ditolak kalau dua siswa hampir seri, supaya tidak salah anak.
  var MARGIN_BLOCK = 0.015;
  var MIN_FACE_RATIO = 0.08;
  var COOLDOWN_MS = 5000;
  var NOMINAL_MIN = 100;

  var stream = null;
  var detectTimer = null;
  var modelsReady = false;
  var refs = [];
  var busyDetect = false;
  var lastAnnounceById = {};
  var modalOpen = false;
  var payInFlight = false;
  var pendingPay = null; // { siswa, nokartu, nama, saldo, nominal }
  var confirmId = "";
  var confirmHits = 0;
  var confirmMiss = 0;
  var lastLooseStatus = 0;
  var detectLoopOn = false;
  var detectCanvas = null;
  var detectCtx = null;
  var liveDetectOptions = null;
  var uiBound = false;
  var initPromise = null;
  var buildRefsPromise = null;
  var buildRefsToken = 0;

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(s) {
    if (s == null) return "";
    var d = document.createElement("div");
    d.textContent = s;
    return d.innerHTML;
  }

  function formatRupiah(n) {
    if (window.KantinLog && window.KantinLog.formatRupiah) {
      return window.KantinLog.formatRupiah(n);
    }
    var v = Number(n) || 0;
    try {
      return v.toLocaleString("id-ID");
    } catch (e) {
      return String(v);
    }
  }

  function cashlessFaceCfg() {
    return window.TAP_BELANJA_FACE || {};
  }

  function cashlessFaceJson(method, url, body) {
    var cfg = cashlessFaceCfg();
    return fetch(url, {
      method: method,
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-CSRF-TOKEN": cfg.csrf || "",
        "X-Requested-With": "XMLHttpRequest",
      },
      body: body ? JSON.stringify(body) : undefined,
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

  function setStatus(html, kind) {
    var el = $("kantin-status");
    if (!el) return;
    el.className = "k-status" + (kind ? " k-status--" + kind : "");
    el.innerHTML = html;
  }

  function toast(msg, kind) {
    var text = String(msg || "").trim();
    if (!text) return;
    var type = kind === "danger" || kind === "warn" || kind === "ok" ? kind : "ok";
    var titles = {
      ok: "Berhasil",
      warn: "Perhatian",
      danger: "Transaksi gagal",
    };
    var icons = {
      ok: "✓",
      warn: "!",
      danger: "!",
    };

    if (typeof Toastify === "function") {
      var html =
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
        "</div></div>";

      Toastify({
        text: html,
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

    var el = $("kantin-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "kantin-toast";
      document.body.appendChild(el);
    }
    el.hidden = false;
    el.className = "k-toast k-toast--" + type;
    el.innerHTML =
      '<strong class="k-toast__title">' +
      titles[type] +
      "</strong><span class=\"k-toast__msg\">" +
      escapeHtml(text) +
      "</span>";
    window.clearTimeout(toast._t);
    toast._t = window.setTimeout(function () {
      el.hidden = true;
    }, 3800);
  }

  function getNominal() {
    var inp = $("kantin-pay-nominal-input");
    var v = inp ? Number(inp.value) : 0;
    if (isNaN(v)) v = 0;
    return Math.floor(v);
  }

  function setNominal(v) {
    var n = Math.max(0, Math.floor(Number(v) || 0));
    var inp = $("kantin-pay-nominal-input");
    if (inp) inp.value = String(n);
    if (pendingPay) pendingPay.nominal = n;
    refreshPayValidation();
  }

  function refreshPayValidation() {
    if (!pendingPay) return;
    var conf = $("kantin-pay-confirm");
    var err = $("kantin-pay-error");
    var sisaEl = $("kantin-pay-sisa");
    var nominal = getNominal();
    pendingPay.nominal = nominal;

    if (pendingPay.saldo == null) {
      if (conf) conf.disabled = true;
      if (sisaEl) sisaEl.textContent = "—";
      return;
    }

    var sisa = pendingPay.saldo - nominal;
    var batasUtang = Number(pendingPay.batasanUtang) || 0;
    var melebihiUtang = sisa < -batasUtang;
    if (sisaEl) {
      if (nominal < NOMINAL_MIN) {
        sisaEl.textContent = "—";
      } else if (melebihiUtang) {
        sisaEl.textContent = batasUtang > 0 ? "Melebihi batas utang" : "Tidak cukup";
        sisaEl.classList.add("k-modal__sisa--bad");
      } else if (sisa < 0) {
        sisaEl.textContent = "-Rp " + formatRupiah(Math.abs(sisa)) + " (utang)";
        sisaEl.classList.remove("k-modal__sisa--bad");
      } else {
        sisaEl.textContent = "Rp " + formatRupiah(sisa);
        sisaEl.classList.remove("k-modal__sisa--bad");
      }
    }

    if (nominal < NOMINAL_MIN) {
      if (conf) conf.disabled = true;
      if (err) {
        err.hidden = false;
        err.textContent = "Nominal minimal Rp " + formatRupiah(NOMINAL_MIN) + ".";
      }
      return;
    }

    if (melebihiUtang) {
      if (conf) conf.disabled = true;
      if (err) {
        err.hidden = false;
        err.textContent =
          batasUtang > 0
            ? "Nominal melebihi saldo + batas utang (Rp " + formatRupiah(batasUtang) + ")."
            : "Saldo tidak cukup untuk pengurangan ini.";
      }
      return;
    }

    var bagianSaldo = Math.min(nominal, Math.max(pendingPay.saldo, 0));
    if (pendingPay.sisaLimit != null && bagianSaldo > pendingPay.sisaLimit) {
      if (conf) conf.disabled = true;
      if (err) {
        err.hidden = false;
        err.textContent =
          "Melebihi sisa limit harian (Rp " + formatRupiah(pendingPay.sisaLimit) + ").";
      }
      return;
    }

    if (err) {
      err.hidden = true;
      err.textContent = "";
    }
    if (conf && !payInFlight) conf.disabled = false;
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

  function fetchReferensiPage(baseUrl, page, perPage) {
    var sep = baseUrl.indexOf("?") >= 0 ? "&" : "?";
    var url = baseUrl + sep + "page=" + page + "&per_page=" + perPage;
    return fetch(url, {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    }).then(function (res) {
      return res.text().then(function (text) {
        var trimmed = String(text || "").trim();
        if (!trimmed) {
          throw new Error("Respons foto referensi kosong (HTTP " + res.status + ")");
        }
        if (trimmed.charAt(0) === "<") {
          throw new Error(
            res.status === 401 || res.status === 419
              ? "Sesi login habis. Muat ulang halaman lalu login lagi."
              : "Server mengembalikan HTML, bukan JSON (HTTP " + res.status + "). Coba lagi."
          );
        }
        var parsed = null;
        try {
          parsed = JSON.parse(trimmed);
        } catch (e) {
          throw new Error(
            "Respons foto referensi tidak valid / kepotong (HTTP " +
              res.status +
              ", " +
              trimmed.length +
              " byte). Coba muat ulang."
          );
        }
        if (!res.ok || (parsed && parsed.ok === false)) {
          throw new Error((parsed && parsed.error) || "HTTP " + res.status);
        }
        return parsed;
      });
    });
  }

  function fetchMeta() {
    var baseUrl = cashlessFaceCfg().referencesUrl || "";
    var sep = baseUrl.indexOf("?") >= 0 ? "&" : "?";
    return fetch(baseUrl + sep + "meta=1", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    }).then(function (res) {
      return res.json().then(function (body) {
        if (!res.ok || !body || body.ok === false) {
          throw new Error((body && body.error) || "Gagal memeriksa data wajah");
        }
        return body.data || [];
      });
    });
  }

  function metaSignature(rows) {
    return (rows || [])
      .map(function (row) {
        return String(row.id || "") + ":" + String(row.fotoLen || 0);
      })
      .sort()
      .join("|");
  }

  function payloadToRefs(payload) {
    if (!payload || !payload.items || !payload.items.length) return [];
    if (Date.now() - (payload.savedAt || 0) > CACHE_MAX_AGE_MS) return [];
    return payload.items
      .map(function (item) {
        if (!item || !item.descriptor || !item.siswa) return null;
        return {
          siswa: item.siswa,
          descriptor: new Float32Array(item.descriptor),
        };
      })
      .filter(Boolean);
  }

  var CACHE_DB = "cashless_face_refs_v1";
  var CACHE_STORE = "descriptors";
  var CACHE_KEY = "tap_belanja_refs";
  var CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari

  function openCacheDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error("no idb"));
        return;
      }
      var req = indexedDB.open(CACHE_DB, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(CACHE_STORE)) {
          db.createObjectStore(CACHE_STORE);
        }
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        reject(req.error || new Error("idb open fail"));
      };
    });
  }

  function idbGet(key) {
    return openCacheDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(CACHE_STORE, "readonly");
        var store = tx.objectStore(CACHE_STORE);
        var req = store.get(key);
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function idbSet(key, value) {
    return openCacheDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(CACHE_STORE, "readwrite");
        var store = tx.objectStore(CACHE_STORE);
        var req = store.put(value, key);
        req.onsuccess = function () {
          resolve(true);
        };
        req.onerror = function () {
          reject(req.error);
        };
      });
    });
  }

  function idbDel(key) {
    return openCacheDb()
      .then(function (db) {
        return new Promise(function (resolve) {
          var tx = db.transaction(CACHE_STORE, "readwrite");
          tx.objectStore(CACHE_STORE).delete(key);
          tx.oncomplete = function () {
            resolve(true);
          };
          tx.onerror = function () {
            resolve(false);
          };
        });
      })
      .catch(function () {
        return false;
      });
  }

  function slimSiswa(s) {
    return {
      id: String(s.id || ""),
      nis: String(s.nis || ""),
      nisn: String(s.nisn || ""),
      nama: String(s.nama || ""),
      kelasId: String(s.kelasId || ""),
      aktif: s.aktif !== false,
    };
  }

  function descriptorValues(descriptor) {
    if (!descriptor || descriptor.length < 128) return null;
    var values = [];
    for (var i = 0; i < 128; i++) values.push(Number(descriptor[i]));
    return values;
  }

  function pushDescriptors(list) {
    var url = cashlessFaceCfg().descriptorsUrl;
    if (!url || !list || !list.length) return Promise.resolve(0);
    var items = [];
    for (var i = 0; i < list.length; i++) {
      var row = list[i];
      var siswa = (row && row.siswa) || {};
      var values = descriptorValues(row && row.descriptor);
      if (!siswa.id || !values) continue;
      items.push({ id: String(siswa.id), descriptor: values });
    }
    function postSlice(start, saved) {
      if (start >= items.length) return Promise.resolve(saved);
      return cashlessFaceJson("POST", url, { items: items.slice(start, start + 40) })
        .then(function (data) {
          return postSlice(start + 40, saved + (Number(data.saved) || 0));
        })
        .catch(function () {
          return saved;
        });
    }
    return postSlice(0, 0);
  }

  function saveRefsCache(metaSig, builtRefs) {
    var payload = {
      metaSignature: metaSig,
      signature: metaSig,
      savedAt: Date.now(),
      items: (builtRefs || []).map(function (r) {
        return {
          siswa: slimSiswa(r.siswa),
          descriptor: Array.from(r.descriptor),
        };
      }),
    };
    return idbSet(CACHE_KEY, payload).catch(function () {
      return false;
    });
  }

  function readCachedRefs() {
    return idbGet(CACHE_KEY)
      .then(function (payload) {
        if (!payload || !payload.items || !payload.items.length) return [];
        if (Date.now() - (payload.savedAt || 0) > CACHE_MAX_AGE_MS) return [];
        return payload.items
          .map(function (item) {
            if (!item || !item.descriptor || !item.siswa) return null;
            return {
              siswa: item.siswa,
              descriptor: new Float32Array(item.descriptor),
            };
          })
          .filter(Boolean);
      })
      .catch(function () {
        return [];
      });
  }

  function publishRefProgress(list, seen, total) {
    var hook = window.CashlessFaceRefProgress;
    if (typeof hook !== "function" || !list || !list.length) return;
    hook(list.slice(), seen || list.length, total || 0);
  }

  function embedOne(siswa) {
    return faceapi
      .fetchImage(siswa.fotoWajah)
      .then(function (img) {
        return faceapi
          .detectSingleFace(img, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.35 }))
          .withFaceLandmarks()
          .withFaceDescriptor();
      })
      .then(function (det) {
        if (!det || !det.descriptor) return null;
        return { siswa: slimSiswa(siswa), descriptor: det.descriptor };
      })
      .catch(function () {
        return null;
      });
  }

  /**
   * Unduh foto per halaman sambil menghitung descriptor halaman sebelumnya.
   * Hasil lama di refs tidak dihapus sampai hitungan baru selesai.
   */
  function rebuildFromPhotos(token, metaSig) {
    var perPage = 8;
    var baseUrl = cashlessFaceCfg().referencesUrl || "";
    var localRefs = [];
    var ok = 0;
    var fail = 0;
    var seen = 0;
    var totalHint = 0;

    function embedRows(rows) {
      var chain = Promise.resolve();
      rows.forEach(function (siswa) {
        chain = chain.then(function () {
          if (token !== buildRefsToken) return;
          seen++;
          if (!refs.length && (seen % 4 === 1 || seen === totalHint)) {
            setStatus(
              "<strong>Memproses foto…</strong> " +
                seen +
                (totalHint ? " / " + totalHint : ""),
              ""
            );
          }
          var normalized = Object.assign({}, siswa, {
            fotoWajah: normalizeFotoSrc(siswa.fotoWajah),
          });
          if (!normalized.fotoWajah || normalized.fotoWajah.length < 80 || normalized.aktif === false) {
            fail++;
            return;
          }
          return embedOne(normalized).then(function (item) {
            if (token !== buildRefsToken) return;
            if (item) {
              localRefs.push(item);
              ok++;
              publishRefProgress(localRefs, seen, totalHint);
            } else {
              fail++;
            }
          });
        });
      });
      return chain;
    }

    function pageLoop(page, prefetch) {
      var req = prefetch || fetchReferensiPage(baseUrl, page, perPage);
      return req.then(function (parsed) {
        if (token !== buildRefsToken) return 0;
        var rows = (parsed && parsed.data) || [];
        var meta = (parsed && parsed.meta) || {};
        var last = Number(meta.last_page) || 1;
        totalHint = Number(meta.total) || totalHint;
        var nextReq = page < last ? fetchReferensiPage(baseUrl, page + 1, perPage) : null;
        if (!refs.length) {
          setStatus(
            "<strong>Memuat foto referensi…</strong> halaman " + page + " / " + last,
            ""
          );
        }
        return embedRows(rows).then(function () {
          if (token !== buildRefsToken) return 0;
          publishRefProgress(localRefs, seen, totalHint);
          if (page < last) return pageLoop(page + 1, nextReq);
          if (!ok) {
            if (!refs.length) {
              setStatus(
                fail
                  ? "<strong>Foto referensi gagal dibaca.</strong> Coba muat ulang wajah."
                  : "<strong>Belum ada foto referensi.</strong> Rekam wajah siswa di panel Admin terlebih dahulu.",
                "warn"
              );
            }
            return refs.length;
          }
          refs = localRefs;
          var parts = ["<strong>Referensi siap:</strong> " + ok + " wajah."];
          if (fail) parts.push(" " + fail + " foto gagal dibaca.");
          setStatus(parts.join(""), "ok");
          return Promise.resolve(metaSig).then(function (value) {
            if (token !== buildRefsToken) return ok;
            var sig = typeof value === "string" ? value : metaSignature(value || []);
            if (!sig) sig = "pending:" + ok;
            return saveRefsCache(sig, refs).then(function () {
              pushDescriptors(refs);
              return ok;
            });
          });
        });
      });
    }

    return pageLoop(1, null);
  }

  function buildRefs(forceReload) {
    // Kalau sudah jalan, jangan mulai lagi (ini penyebab "300 wajah").
    if (buildRefsPromise) {
      if (!forceReload) return buildRefsPromise;
      buildRefsToken++; // batalkan tulis hasil proses yang sedang jalan
      return buildRefsPromise.then(function () {
        return buildRefs(true);
      });
    }

    var token = ++buildRefsToken;
    if (forceReload) refs = [];

    var cacheRead = forceReload
      ? idbDel(CACHE_KEY).then(function () {
          return null;
        })
      : idbGet(CACHE_KEY).catch(function () {
          return null;
        });

    var running = cacheRead.then(function (payload) {
      if (token !== buildRefsToken) return 0;
      var cached = forceReload ? [] : payloadToRefs(payload);
      if (cached.length) {
        refs = cached;
        pushDescriptors(cached);
        setStatus(
          "<strong>Referensi siap:</strong> " +
            cached.length +
            " wajah. Hadapkan siswa ke kamera.",
          "ok"
        );
      } else if (!refs.length) {
        setStatus("<strong>Memuat foto referensi…</strong>", "");
      }

      if (!cached.length) {
        return rebuildFromPhotos(token, fetchMeta().catch(function () { return []; }));
      }

      return fetchMeta()
        .then(function (metaRows) {
          if (token !== buildRefsToken) return cached.length;
          if (!metaRows.length) return cached.length;
          var sig = metaSignature(metaRows);
          if (cached.length && payload && payload.metaSignature === sig) {
            return cached.length;
          }
          if (cached.length && payload && !payload.metaSignature && cached.length === metaRows.length) {
            payload.metaSignature = sig;
            payload.signature = sig;
            return idbSet(CACHE_KEY, payload)
              .catch(function () {
                return false;
              })
              .then(function () {
                return cached.length;
              });
          }
          var job = rebuildFromPhotos(token, sig);
          if (cached.length) {
            job.catch(function () {});
            return cached.length;
          }
          return job;
        })
        .catch(function (err) {
          if (cached.length) return cached.length;
          throw err;
        });
    });

    buildRefsPromise = running;
    running.finally(function () {
      if (buildRefsPromise === running) {
        buildRefsPromise = null;
      }
    });

    return running;
  }

  function loadModels() {
    if (typeof faceapi === "undefined") {
      setStatus("<strong>face-api.js gagal dimuat.</strong> Periksa koneksi internet.", "warn");
      return Promise.reject(new Error("no faceapi"));
    }
    setStatus("<strong>Memuat model wajah…</strong>", "");
    return Promise.all([
      faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
    ])
      .then(function () {
        modelsReady = true;
      })
      .catch(function (err) {
        console.error("FacePay model load failed", err);
        setStatus(
          "<strong>Gagal memuat model wajah.</strong> Coba muat ulang. Detail: " +
            escapeHtml((err && err.message) || String(err)),
          "warn"
        );
        throw err;
      });
  }

  function bestMatch(descriptor) {
    var best = null;
    var bestD = Infinity;
    var secondD = Infinity;
    for (var i = 0; i < refs.length; i++) {
      var d = faceapi.euclideanDistance(descriptor, refs[i].descriptor);
      if (d < bestD) {
        secondD = bestD;
        bestD = d;
        best = refs[i];
      } else if (d < secondD) {
        secondD = d;
      }
    }
    if (!best) return null;
    return { ref: best, distance: bestD, secondDistance: secondD };
  }

  function resetConfirm() {
    confirmId = "";
    confirmHits = 0;
    confirmMiss = 0;
  }

  function noteFaceMiss() {
    confirmMiss += 1;
    if (confirmMiss >= 3) resetConfirm();
  }

  function studentMatchId(siswa) {
    var id = String((siswa && siswa.id) || "");
    if (id) return id;
    return String((siswa && siswa.nis) || "");
  }

  /**
   * Cocok jelas: buka modal di frame ini.
   * Cocok sedang: orang yang sama harus menang 2 frame berturut-turut.
   * Dua siswa yang hampir seri tidak dibuka, supaya tidak salah anak.
   */
  function acceptMatch(match) {
    var siswa = (match.ref && match.ref.siswa) || {};
    var id = studentMatchId(siswa);
    if (!id || match.distance > MATCH_THRESHOLD) {
      resetConfirm();
      return false;
    }
    var margin = match.secondDistance === Infinity ? 1 : match.secondDistance - match.distance;
    if (margin < MARGIN_BLOCK) {
      resetConfirm();
      return false;
    }
    confirmMiss = 0;
    if (match.distance <= MATCH_SURE) {
      resetConfirm();
      return true;
    }
    if (confirmId === id) confirmHits += 1;
    else {
      confirmId = id;
      confirmHits = 1;
    }
    return confirmHits >= 2;
  }

  function canAnnounce(siswaId) {
    if (modalOpen || payInFlight) return false;
    var t = Date.now();
    var prev = lastAnnounceById[siswaId] || 0;
    if (t - prev < COOLDOWN_MS) return false;
    lastAnnounceById[siswaId] = t;
    return true;
  }

  function mapFaceBoxToOverlayPixels(vid, box) {
    if (!vid || !box) return null;
    var vw = vid.videoWidth;
    var vh = vid.videoHeight;
    if (!vw || !vh) return null;
    var cw = vid.clientWidth;
    var ch = vid.clientHeight;
    if (!cw || !ch) return null;
    var scale = Math.max(cw / vw, ch / vh);
    var dw = vw * scale;
    var dh = vh * scale;
    var offX = (cw - dw) / 2;
    var offY = (ch - dh) / 2;
    var left = offX + box.x * scale;
    var top = offY + box.y * scale;
    var w = box.width * scale;
    var h = box.height * scale;
    left = cw - left - w;
    return { left: left, top: top, width: w, height: h };
  }

  function hideFaceTarget() {
    var boxEl = $("kantin-target-box");
    var labelEl = $("kantin-target-label");
    if (boxEl) {
      boxEl.hidden = true;
      boxEl.classList.remove("k-target--matched");
    }
    if (labelEl) {
      labelEl.hidden = true;
      labelEl.textContent = "";
    }
  }

  function updateFaceTarget(vid, box, matchedNama) {
    var boxEl = $("kantin-target-box");
    var labelEl = $("kantin-target-label");
    if (!boxEl || !vid || !box) {
      hideFaceTarget();
      return;
    }
    var r = mapFaceBoxToOverlayPixels(vid, box);
    if (!r) {
      hideFaceTarget();
      return;
    }
    boxEl.hidden = false;
    boxEl.style.left = r.left + "px";
    boxEl.style.top = r.top + "px";
    boxEl.style.width = r.width + "px";
    boxEl.style.height = r.height + "px";
    if (matchedNama) {
      boxEl.classList.add("k-target--matched");
      if (labelEl) {
        labelEl.textContent = matchedNama;
        labelEl.hidden = false;
      }
    } else {
      boxEl.classList.remove("k-target--matched");
      if (labelEl) {
        labelEl.hidden = true;
        labelEl.textContent = "";
      }
    }
  }

  function closePayModal() {
    var modal = $("kantin-pay-modal");
    if (modal) modal.hidden = true;
    modalOpen = false;
    pendingPay = null;
    var err = $("kantin-pay-error");
    if (err) {
      err.hidden = true;
      err.textContent = "";
    }
    var hint = $("kantin-hint");
    if (hint) {
      hint.textContent =
        "Aktifkan kamera dan dekatkan wajah siswa. Kalau cocok, modal bayar terbuka sendiri.";
    }
    // Lanjut deteksi siswa berikutnya
    if (modelsReady && refs.length) {
      startCamera().catch(function () {});
    }
  }

  function openPayModal(siswa) {
    var nokartu = String(siswa.nis || "").replace(/\D/g, "");
    if (!nokartu) {
      toast("NIS siswa tidak valid untuk pembayaran", "danger");
      return;
    }

    modalOpen = true;
    var modal = $("kantin-pay-modal");
    if (modal) modal.hidden = false;
    // Matikan kamera agar tidak deteksi ulang saat modal terbuka
    stopCamera();
    setStatus("<strong>Kamera dijeda.</strong> Selesaikan atau batalkan pembayaran di modal.", "");

    pendingPay = {
      siswa: siswa,
      nokartu: nokartu,
      nama: siswa.nama || "Siswa",
      saldo: null,
      nominal: getNominal() || 1000,
    };

    var namaEl = $("kantin-pay-nama");
    var saldoEl = $("kantin-pay-saldo");
    var conf = $("kantin-pay-confirm");
    var err = $("kantin-pay-error");
    var nomInp = $("kantin-pay-nominal-input");

    if (namaEl) namaEl.textContent = pendingPay.nama;
    if (saldoEl) saldoEl.textContent = "Memuat…";
    if (nomInp) {
      nomInp.value = String(pendingPay.nominal);
      window.setTimeout(function () {
        nomInp.focus();
        nomInp.select();
      }, 80);
    }
    var ketInp = $("kantin-pay-keterangan");
    if (ketInp) ketInp.value = "";
    var limitElInit = $("kantin-pay-limit");
    var sisaLimitElInit = $("kantin-pay-sisa-limit");
    if (limitElInit) limitElInit.textContent = "Memuat…";
    if (sisaLimitElInit) sisaLimitElInit.textContent = "Memuat…";
    var sisaElInit = $("kantin-pay-sisa");
    if (sisaElInit) {
      sisaElInit.textContent = "—";
      sisaElInit.classList.remove("k-modal__sisa--bad");
    }
    if (conf) conf.disabled = true;
    if (err) {
      err.hidden = true;
      err.textContent = "";
    }
    if (modal) modal.hidden = false;

    cashlessFaceJson("POST", cashlessFaceCfg().saldoUrl, {
      nis: nokartu,
      siswaId: siswa.id,
    })
      .then(function (body) {
        if (!pendingPay || pendingPay.nokartu !== nokartu) return;
        var data = (body && body.data) || {};
        pendingPay.saldo = Number(data.saldo) || 0;
        pendingPay.batasanUtang = Number(data.batasan_utang) || 0;
        pendingPay.limitHarian = Number(data.limit_harian) || 0;
        pendingPay.sisaLimit =
          data.sisa_limit_harian === null || data.sisa_limit_harian === undefined
            ? null
            : Number(data.sisa_limit_harian) || 0;
        var limitEl = $("kantin-pay-limit");
        var sisaLimitEl = $("kantin-pay-sisa-limit");
        if (limitEl) {
          limitEl.textContent =
            pendingPay.limitHarian > 0 ? "Rp " + formatRupiah(pendingPay.limitHarian) : "Tanpa limit";
        }
        if (sisaLimitEl) {
          sisaLimitEl.textContent =
            pendingPay.sisaLimit === null ? "Tanpa limit" : "Rp " + formatRupiah(pendingPay.sisaLimit);
        }
        if (data.nama) {
          pendingPay.nama = data.nama;
          if (namaEl) namaEl.textContent = data.nama;
        }
        if (saldoEl) saldoEl.textContent = "Rp " + formatRupiah(pendingPay.saldo);
        refreshPayValidation();
      })
      .catch(function (e) {
        if (!pendingPay || pendingPay.nokartu !== nokartu) return;
        if (saldoEl) saldoEl.textContent = "Gagal";
        var limitElFail = $("kantin-pay-limit");
        var sisaLimitElFail = $("kantin-pay-sisa-limit");
        if (limitElFail) limitElFail.textContent = "—";
        if (sisaLimitElFail) sisaLimitElFail.textContent = "—";
        if (err) {
          err.hidden = false;
          err.textContent =
            (e && e.message) ||
            "Gagal cek saldo. Pastikan NIS siswa ada di data cashless.";
        }
        if (conf) conf.disabled = true;
      });
  }

  function confirmPay() {
    if (!pendingPay || payInFlight) return;
    var nominal = getNominal();
    pendingPay.nominal = nominal;
    refreshPayValidation();
    if (nominal < NOMINAL_MIN) {
      toast("Nominal minimal Rp " + formatRupiah(NOMINAL_MIN), "warn");
      return;
    }
    if (
      pendingPay.saldo != null &&
      pendingPay.saldo - nominal < -(Number(pendingPay.batasanUtang) || 0)
    ) {
      toast("Saldo + batas utang tidak cukup", "warn");
      return;
    }

    var conf = $("kantin-pay-confirm");
    var err = $("kantin-pay-error");
    payInFlight = true;
    if (conf) {
      conf.disabled = true;
      conf.textContent = "Memotong…";
    }
    cashlessFaceJson("POST", cashlessFaceCfg().paymentUrl, {
      nis: pendingPay.nokartu,
      nominal: pendingPay.nominal,
      namaSiswa: pendingPay.nama || "",
      saldoSebelum: pendingPay.saldo != null ? Number(pendingPay.saldo) : null,
      siswaId: pendingPay.siswa && pendingPay.siswa.id ? pendingPay.siswa.id : "",
      keterangan: ($("kantin-pay-keterangan") || {}).value || "",
    })
      .then(function () {
        var wrap = $("kantin-video-wrap");
        if (wrap) {
          wrap.classList.add("k-stage--pulse");
          window.setTimeout(function () {
            wrap.classList.remove("k-stage--pulse");
          }, 900);
        }
        toast(
          "Dipotong Rp " +
            formatRupiah(pendingPay.nominal) +
            " · " +
            (pendingPay.nama || "Siswa"),
          "ok"
        );
        try {
          sessionStorage.setItem("kantin_last_nominal", String(pendingPay.nominal));
        } catch (eSave) {}
        closePayModal();
        if (window.CashlessFaceLog && window.CashlessFaceLog.load) window.CashlessFaceLog.load();
      })
      .catch(function (e) {
        var msg = (e && e.message) || "Pengurangan gagal";
        var code = "";
        try {
          if (e && e.body && e.body.code) code = String(e.body.code);
        } catch (eCode) {}
        if (/TRANSAKSI_LIMIT/i.test(code) || /limit/i.test(msg)) {
          msg = "Transaksi melebihi limit. Kurangi nominal lalu coba lagi.";
        } else if (/SALDO/i.test(code) && /CUKUP|INSUFFICIENT/i.test(code + msg)) {
          msg = "Saldo tidak cukup untuk transaksi ini.";
        }
        if (err) {
          err.hidden = false;
          err.textContent = msg;
        }
        toast(msg, "danger");
        // Modal tetap terbuka agar petugas bisa ubah nominal
        if (conf) conf.disabled = false;
      })
      .finally(function () {
        payInFlight = false;
        if (conf) {
          conf.textContent = "Potong saldo";
        }
        refreshPayValidation();
      });
  }

  function onMatch(siswa) {
    var customOnMatch = cashlessFaceCfg().onMatch;
    if (typeof customOnMatch === "function") {
      if (!canAnnounce(siswa.id)) return;
      stopCamera();
      setStatus("<strong>Wajah cocok:</strong> " + escapeHtml(siswa.nama || "Siswa"), "ok");
      customOnMatch(siswa);
      return;
    }
    var hint = $("kantin-hint");
    if (hint) {
      hint.textContent = "Wajah cocok: " + (siswa.nama || "Siswa") + ". Menyiapkan konfirmasi…";
    }
    if (canAnnounce(siswa.id)) {
      openPayModal(siswa);
    }
  }

  function liveOptions() {
    if (!liveDetectOptions && typeof faceapi !== "undefined") {
      liveDetectOptions = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.42 });
    }
    return liveDetectOptions;
  }

  function grabFrame(vid) {
    var vw = vid.videoWidth || 0;
    var vh = vid.videoHeight || 0;
    if (!vw || !vh) return null;
    var maxW = 640;
    var scale = vw > maxW ? maxW / vw : 1;
    var w = Math.max(1, Math.round(vw * scale));
    var h = Math.max(1, Math.round(vh * scale));
    if (!detectCanvas) {
      detectCanvas = document.createElement("canvas");
      detectCtx = detectCanvas.getContext("2d", { willReadFrequently: true });
    }
    if (detectCanvas.width !== w) detectCanvas.width = w;
    if (detectCanvas.height !== h) detectCanvas.height = h;
    detectCtx.drawImage(vid, 0, 0, w, h);
    return { canvas: detectCanvas, scale: scale };
  }

  function videoBox(box, scale) {
    var s = scale || 1;
    if (!box || s === 1) return box;
    return {
      x: box.x / s,
      y: box.y / s,
      width: box.width / s,
      height: box.height / s,
    };
  }

  function scheduleDetect(delay) {
    if (!detectLoopOn || modalOpen || !stream) return;
    if (detectTimer) clearTimeout(detectTimer);
    detectTimer = window.setTimeout(runDetect, delay);
  }

  function runDetect() {
    if (!detectLoopOn || !stream || modalOpen) return;
    if (busyDetect || !modelsReady || !refs.length) {
      scheduleDetect(80);
      return;
    }
    var vid = $("kantin-video");
    if (!vid || vid.readyState < 2) {
      scheduleDetect(80);
      return;
    }
    var frame = grabFrame(vid);
    if (!frame) {
      scheduleDetect(80);
      return;
    }
    busyDetect = true;
    faceapi
      .detectSingleFace(frame.canvas, liveOptions())
      .withFaceLandmarks()
      .withFaceDescriptor()
      .then(function (res) {
        busyDetect = false;
        if (!detectLoopOn || modalOpen) return;
        if (!res || !res.detection || !res.detection.box) {
          noteFaceMiss();
          hideFaceTarget();
          scheduleDetect(40);
          return;
        }
        var box = videoBox(res.detection.box, frame.scale);
        var matchedNama = null;
        var faceRatio = vid.videoWidth ? box.width / vid.videoWidth : 0;
        if (res.descriptor && faceRatio >= MIN_FACE_RATIO) {
          var m = bestMatch(res.descriptor);
          if (m && m.distance <= MATCH_THRESHOLD) {
            matchedNama = (m.ref.siswa && m.ref.siswa.nama) || "Siswa";
            if (acceptMatch(m)) onMatch(m.ref.siswa);
          } else {
            noteFaceMiss();
            var now = Date.now();
            if (m && now - lastLooseStatus > 700) {
              lastLooseStatus = now;
              var pct = Math.max(0, Math.round((1 - m.distance) * 100));
              setStatus(
                "<strong>Wajah terlihat.</strong> Kemiripan terbaik " +
                  pct +
                  "%. Dekatkan wajah dan hadapkan lurus ke kamera.",
                ""
              );
            }
          }
        } else {
          noteFaceMiss();
        }
        if (!modalOpen) updateFaceTarget(vid, box, matchedNama);
        if (detectLoopOn && !modalOpen) scheduleDetect(30);
      })
      .catch(function () {
        busyDetect = false;
        resetConfirm();
        hideFaceTarget();
        if (detectLoopOn && !modalOpen) scheduleDetect(120);
      });
  }

  function stopCamera() {
    detectLoopOn = false;
    resetConfirm();
    if (detectTimer) {
      clearTimeout(detectTimer);
      detectTimer = null;
    }
    var vid = $("kantin-video");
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
    hideFaceTarget();
    var btnStart = $("kantin-cam-start");
    var btnStop = $("kantin-cam-stop");
    var btnFlip = $("kantin-cam-flip");
    if (btnStart) btnStart.hidden = false;
    if (btnStop) btnStop.hidden = true;
    if (btnFlip) btnFlip.hidden = true;
  }

  function syncFlipLabel() {
    var flip = $("kantin-cam-flip");
    if (!flip || typeof window.presensiGetFacingMode !== "function") return;
    var back = window.presensiGetFacingMode() === "environment";
    flip.textContent = back ? "Pakai kamera depan" : "Pakai kamera belakang";
    flip.title = "Saat ini: " + (back ? "kamera belakang" : "kamera depan");
  }

  function flipCamera() {
    var vid = $("kantin-video");
    if (!vid || !stream || typeof window.presensiSwitchCamera !== "function") return;
    detectLoopOn = false;
    if (detectTimer) {
      clearTimeout(detectTimer);
      detectTimer = null;
    }
    setStatus("<strong>Mengganti kamera…</strong>", "");
    window
      .presensiSwitchCamera(vid)
      .then(function (s) {
        stream = s;
        detectLoopOn = true;
        runDetect();
        syncFlipLabel();
        var label =
          typeof window.presensiFacingLabel === "function"
            ? window.presensiFacingLabel()
            : "kamera";
        setStatus(
          "<strong>Kamera aktif (" + escapeHtml(label) + ").</strong> Hadapkan wajah siswa.",
          "ok"
        );
      })
      .catch(function (err) {
        setStatus("<strong>Gagal ganti kamera.</strong> Coba lagi.", "warn");
      });
  }

  function startCamera() {
    stopCamera();
    var vid = $("kantin-video");
    if (!vid) return Promise.reject(new Error("no video"));
    if (typeof window.presensiOpenWebcam !== "function") {
      setStatus("<strong>Skrip kamera tidak dimuat.</strong>", "warn");
      return Promise.reject(new Error("no camera helper"));
    }
    return window
      .presensiOpenWebcam(vid)
      .then(function (s) {
        stream = s;
        detectLoopOn = true;
        runDetect();
        setStatus(
          typeof cashlessFaceCfg().onMatch === "function"
            ? "<strong>Kamera aktif.</strong> Hadapkan wajah siswa."
            : "<strong>Kamera aktif.</strong> Hadapkan wajah siswa — nominal diisi di modal.",
          "ok"
        );
        var btnStart = $("kantin-cam-start");
        var btnStop = $("kantin-cam-stop");
        var btnFlip = $("kantin-cam-flip");
        if (btnStart) btnStart.hidden = true;
        if (btnStop) btnStop.hidden = false;
        if (btnFlip) btnFlip.hidden = false;
        syncFlipLabel();
      })
      .catch(function (err) {
        setStatus("<strong>Kamera gagal.</strong> Izinkan akses kamera lalu coba lagi.", "warn");
        throw err;
      });
  }

  function bindUi() {
    if (uiBound) return;
    uiBound = true;

    var lastNominal = 1000;
    try {
      var saved = Number(sessionStorage.getItem("kantin_last_nominal"));
      if (!isNaN(saved) && saved >= NOMINAL_MIN) lastNominal = saved;
    } catch (e) {}
    setNominal(lastNominal);

    var nom = $("kantin-pay-nominal-input");
    if (nom) {
      nom.addEventListener("input", function () {
        if (pendingPay) {
          pendingPay.nominal = getNominal();
          refreshPayValidation();
        }
      });
      nom.addEventListener("change", function () {
        var n = getNominal();
        if (n < NOMINAL_MIN && n !== 0) setNominal(NOMINAL_MIN);
        else if (pendingPay) refreshPayValidation();
        try {
          sessionStorage.setItem("kantin_last_nominal", String(getNominal() || lastNominal));
        } catch (e2) {}
      });
      nom.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          confirmPay();
        }
      });
    }

    var start = $("kantin-cam-start");
    if (start) {
      start.addEventListener("click", function () {
        if (!modelsReady) {
          setStatus("Model belum siap. Tunggu sebentar.", "warn");
          return;
        }
        if (!refs.length) {
          buildRefs().then(function (n) {
            if (n) startCamera().catch(function () {});
          });
          return;
        }
        startCamera().catch(function () {});
      });
    }

    var stop = $("kantin-cam-stop");
    if (stop) {
      stop.addEventListener("click", function () {
        stopCamera();
        setStatus("<strong>Kamera dihentikan.</strong>", "");
      });
    }

    var flip = $("kantin-cam-flip");
    if (flip) flip.addEventListener("click", flipCamera);

    var reload = $("kantin-reload-faces");
    if (reload) {
      reload.addEventListener("click", function () {
        stopCamera();
        buildRefs(true).catch(function () {
          setStatus("<strong>Gagal memuat referensi wajah.</strong> Coba lagi.", "warn");
        });
      });
    }

    var cancel = $("kantin-pay-cancel");
    if (cancel) cancel.addEventListener("click", closePayModal);

    var backdrop = document.querySelector("#kantin-pay-modal .k-modal__backdrop");
    if (backdrop) {
      backdrop.addEventListener("click", closePayModal);
    }

    var confirmBtn = $("kantin-pay-confirm");
    if (confirmBtn) confirmBtn.addEventListener("click", confirmPay);

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modalOpen) closePayModal();
    });

    window.addEventListener("beforeunload", stopCamera);
  }

  function init() {
    if (initPromise) return initPromise;
    if (!cashlessFaceCfg().referencesUrl) {
      setStatus("<strong>FacePay belum dikonfigurasi.</strong>", "warn");
      return Promise.reject(new Error("not configured"));
    }
    bindUi();
    initPromise = loadModels()
      .then(function () {
        return buildRefs().catch(function (err) {
          console.error("FacePay references failed", err);
          setStatus(
            "<strong>Gagal memuat foto referensi.</strong> " +
              escapeHtml((err && err.message) || "Cek database FacePay / koneksi server."),
            "warn"
          );
        });
      })
      .catch(function (err) {
        // Pesan sudah di-set di loadModels().
        initPromise = null;
        throw err;
      });
    return initPromise;
  }

  window.CashlessTapBelanjaFace = {
    init: init,
    ensureRefs: function () {
      if (refs.length) return Promise.resolve(refs.length);
      var ready = modelsReady ? Promise.resolve() : init();
      return Promise.resolve(ready).then(function () {
        if (refs.length) return refs.length;
        return buildRefs();
      });
    },
    reloadReferences: function () {
      return buildRefs(true);
    },
    startCamera: function () {
      if (!modelsReady) return Promise.reject(new Error("models not ready"));
      if (!refs.length) {
        return buildRefs().then(function (n) {
          if (n) return startCamera();
        });
      }
      return startCamera();
    },
    stopCamera: stopCamera,
    getRefs: function () {
      return refs;
    },
    readCachedRefs: readCachedRefs,
    pushDescriptors: pushDescriptors,
    ensureModels: function () {
      if (typeof faceapi === "undefined") {
        return Promise.reject(new Error("face-api belum dimuat"));
      }
      if (modelsReady) return Promise.resolve();
      return Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
      ]).then(function () {
        modelsReady = true;
      });
    },
  };

  // Auto-init untuk halaman yang memang butuh (Cek Saldo).
  // Tap Belanja memanggil init() sendiri saat tab Wajah dibuka.
  if (!document.getElementById("tab-face-btn")) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})();
