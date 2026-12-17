(function (global) {
  "use strict";

  var SESSION_KEY = "ortu_siswa_session";
  var PORTAL_HOME = "https://raudhatuljannah.smartpayment.co.id/portal";
  var FACEPAY_ORIGIN =
    (global.FACEPAY_ORIGIN || "https://face-raudhatuljannah.smartpayment.co.id").replace(/\/$/, "");
  var LOCAL_API = (global.ORTU_LOCAL_API || "/api/ortu").replace(/\/$/, "");

  function goPortal() {
    location.replace(PORTAL_HOME);
  }

  function getProjectBase() {
    return FACEPAY_ORIGIN;
  }

  function adminApi(file) {
    var name = String(file || "").replace(/^\/+/, "");
    if (!/\.php$/i.test(name)) name += ".php";
    return FACEPAY_ORIGIN + "/admin/api/" + name.replace(/^admin\/api\//, "");
  }

  function localApi(path) {
    return LOCAL_API + "/" + String(path || "").replace(/^\/+/, "");
  }

  function normalizeNis(value) {
    return String(value || "")
      .trim()
      .replace(/\s+/g, "");
  }

  function requestJson(method, url, body) {
    var init = {
      method: method,
      headers: { Accept: "application/json" },
      credentials: "same-origin",
    };
    if (body != null && method !== "GET" && method !== "HEAD") {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    return fetch(url, init).then(function (res) {
      return res.text().then(function (text) {
        var parsed = null;
        if (text) {
          try {
            parsed = JSON.parse(text);
          } catch (e) {
            if (text.indexOf("<") === 0) {
              throw new Error("Server mengembalikan HTML (cek URL API atau upload ortu-siswa.php)");
            }
            parsed = { ok: false, error: text.slice(0, 200) };
          }
        }
        if (!res.ok || (parsed && parsed.ok === false)) {
          var msg =
            (parsed && parsed.error) ||
            (parsed && parsed.message) ||
            "HTTP " + res.status + " " + res.statusText;
          throw new Error(String(msg));
        }
        return parsed;
      });
    });
  }

  function escapeHtml(s) {
    if (s == null) return "";
    var d = document.createElement("div");
    d.textContent = s;
    return d.innerHTML;
  }

  function saveSession(siswa) {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(siswa || {}));
    } catch (e) {}
  }

  function loadSession() {
    try {
      var raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      return data && data.id ? data : null;
    } catch (e) {
      return null;
    }
  }

  function clearSession() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }

  function loginByNis(nis, password) {
    var n = normalizeNis(nis);
    var pass = String(password == null ? "" : password);
    if (!n) {
      return Promise.reject(new Error("NIS wajib diisi"));
    }
    if (pass === "") {
      return Promise.reject(new Error("Password wajib diisi. Ketik ulang password di kolom Password."));
    }
    return requestJson("POST", localApi("login"), { nis: n, password: pass }).then(function () {
      // ortu-siswa.php di FacePay juga wajib password — jangan kirim NIS saja.
      return requestJson("POST", adminApi("ortu-siswa.php"), {
        nis: n,
        nim: n,
        password: pass,
      });
    }).then(function (body) {
      var data = body && body.data;
      if (!data || !data.id) {
        throw new Error("Data siswa tidak valid");
      }
      saveSession(data);
      return data;
    });
  }

  function refreshSiswa() {
    var cur = loadSession();
    if (!cur || !cur.nis) {
      return Promise.reject(new Error("Sesi tidak ditemukan"));
    }
    if (global.PresensiRekamService && global.PresensiRekamService.getDetail && cur.id) {
      return global.PresensiRekamService.getDetail(cur.id).then(function (data) {
        if (!data || !data.id) throw new Error("Data siswa tidak valid");
        saveSession(data);
        return data;
      });
    }
    return requestJson("POST", adminApi("ortu-siswa.php"), {
      nis: normalizeNis(cur.nis),
      nim: normalizeNis(cur.nis),
    }).then(function (body) {
      var data = body && body.data;
      if (!data || !data.id) {
        throw new Error("Data siswa tidak valid");
      }
      saveSession(data);
      return data;
    });
  }

  /** InquirySALDO via admin/api/saldo-inquiry.php (NOKARTU = NIS). */
  function fetchSaldo(siswaOrNis) {
    var nis = "";
    var siswaId = "";
    if (typeof siswaOrNis === "string" || typeof siswaOrNis === "number") {
      nis = normalizeNis(siswaOrNis).replace(/\D/g, "");
    } else if (siswaOrNis && typeof siswaOrNis === "object") {
      nis = normalizeNis(siswaOrNis.nis || "").replace(/\D/g, "");
      siswaId = String(siswaOrNis.id || "");
    }
    if (!nis && !siswaId) {
      return Promise.reject(new Error("NIS siswa tidak valid"));
    }
    var body = nis ? { nokartu: nis } : { siswaId: siswaId };
    return requestJson("POST", adminApi("saldo-inquiry.php"), body).then(function (res) {
      var data = (res && res.data) || res || {};
      var saldoRaw = data.saldo != null ? data.saldo : data.SALDO;
      // Jangan .replace(/\D/g): "1111.00" jadi 111100. Number/parseFloat cukup.
      var saldo = Math.round(Number(saldoRaw != null && saldoRaw !== "" ? saldoRaw : 0)) || 0;
      if (!isFinite(saldo) || saldo < 0) saldo = 0;
      return {
        saldo: saldo,
        nama: data.nama || data.NAMA || "",
        status: data.status || data.STATUS || "",
        nokartu: data.nokartu || nis,
      };
    });
  }

  function formatRupiah(n) {
    var v = Math.floor(Number(n) || 0);
    try {
      return "Rp " + v.toLocaleString("id-ID");
    } catch (e) {
      return "Rp " + String(v);
    }
  }

  /** VA top-up: prefix 797792 + NIS (pad kiri 0 hingga 10 digit). */
  function formatVano(nis, prefix) {
    var pref = String(prefix || "797792").replace(/\D/g, "") || "797792";
    var digits = normalizeNis(nis).replace(/\D/g, "");
    if (!digits) return "";
    var pad = digits.length >= 10 ? digits.slice(-10) : ("0000000000" + digits).slice(-10);
    return pref + pad;
  }

  /** Generate QRIS top-up (simpan log di DB 39). */
  function generateQrisTopup(siswaOrOpts, amount, description) {
    var opts = {};
    if (siswaOrOpts && typeof siswaOrOpts === "object" && !Array.isArray(siswaOrOpts)) {
      if (siswaOrOpts.amount != null || siswaOrOpts.nis || siswaOrOpts.siswaId) {
        opts = siswaOrOpts;
      } else {
        opts = {
          nis: siswaOrOpts.nis,
          siswaId: siswaOrOpts.id,
          amount: amount,
          description: description,
        };
      }
    } else {
      opts = { nis: siswaOrOpts, amount: amount, description: description };
    }
    var body = {
      amount: Number(opts.amount) || 0,
    };
    if (opts.siswaId) body.siswaId = opts.siswaId;
    if (opts.nis) body.nis = normalizeNis(opts.nis);
    if (opts.description) body.description = String(opts.description);
    return requestJson("POST", adminApi("qris-generate.php"), body).then(function (res) {
      return (res && res.data) || res;
    });
  }

  function listQrisTopup(nis, pageOrOpts, limit) {
    var n = normalizeNis(nis).replace(/\D/g, "");
    if (!n) return Promise.reject(new Error("NIS wajib"));
    var page = 1;
    var lim = 10;
    if (pageOrOpts && typeof pageOrOpts === "object") {
      page = Number(pageOrOpts.page) || 1;
      lim = Number(pageOrOpts.limit) || 10;
    } else {
      page = Number(pageOrOpts) || 1;
      lim = Number(limit) || 10;
    }
    return requestJson("POST", adminApi("qris-topup-log.php"), {
      nis: n,
      page: page,
      limit: lim,
    }).then(function (res) {
      return {
        items: (res && res.data) || [],
        page: (res && res.page) || page,
        limit: (res && res.limit) || lim,
        total: (res && res.total) || 0,
        totalPages: (res && res.totalPages) || 1,
        expireMinutes: (res && res.expireMinutes) || 25,
      };
    });
  }

  function getQrisTopupStatus(nis, idOrOpts) {
    var n = normalizeNis(nis).replace(/\D/g, "");
    if (!n) return Promise.reject(new Error("NIS wajib"));
    var body = { nis: n };
    if (idOrOpts && typeof idOrOpts === "object") {
      if (idOrOpts.id) body.id = idOrOpts.id;
      if (idOrOpts.qrisId) body.qrisId = idOrOpts.qrisId;
    } else if (idOrOpts != null) {
      body.id = idOrOpts;
    }
    return requestJson("POST", adminApi("qris-topup-status.php"), body).then(function (res) {
      return (res && res.data) || res;
    });
  }

  function saveFotoWajah(siswa, dataUrl) {
    if (!siswa || !siswa.id) {
      return Promise.reject(new Error("Siswa tidak valid"));
    }
    var savePromise =
      global.PresensiRekamService && global.PresensiRekamService.save
        ? global.PresensiRekamService.save({ siswaId: siswa.id, fotoWajah: dataUrl })
        : requestJson("POST", adminApi("rekam-data.php"), {
            siswaId: siswa.id,
            fotoWajah: dataUrl,
          }).then(function (body) {
            return (body && body.data) || null;
          });
    return savePromise.then(function (saved) {
      if (saved) {
        saveSession(saved);
      } else {
        saveSession(Object.assign({}, siswa, { fotoWajah: dataUrl, hasFoto: true }));
      }
      return saved || siswa;
    });
  }

  function hapusFotoWajah(siswa) {
    var nis = normalizeNis(siswa && siswa.nis);
    if (!nis) {
      return Promise.reject(new Error("NIS tidak ditemukan"));
    }
    var delPromise =
      global.PresensiRekamService && global.PresensiRekamService.hapusFoto
        ? global.PresensiRekamService.hapusFoto(nis)
        : requestJson("POST", adminApi("rekam-hapus-foto.php"), { nis: nis }).then(function (body) {
            return (body && body.data) || null;
          });
    return delPromise.then(function (saved) {
      var row = saved || { id: siswa.id, nis: nis, fotoWajah: "", hasFoto: false };
      saveSession(row);
      return row;
    });
  }

  function requireSession() {
    var s = loadSession();
    if (!s) {
      location.replace("index.html");
      return null;
    }
    return s;
  }

  function accountPayload(extra) {
    var s = loadSession() || {};
    var body = Object.assign(
      {
        siswaId: String(s.id || ""),
        nis: normalizeNis(s.nis || ""),
      },
      extra || {}
    );
    return body;
  }

  function fetchAccountStatus() {
    return requestJson("POST", localApi("status"), accountPayload());
  }

  function updatePassword(payload) {
    return requestJson("POST", localApi("password"), accountPayload(payload || {}));
  }

  function updatePin(payload) {
    return requestJson("POST", localApi("pin"), accountPayload(payload || {}));
  }

  global.OrtuApp = {
    SESSION_KEY: SESSION_KEY,
    PORTAL_HOME: PORTAL_HOME,
    FACEPAY_ORIGIN: FACEPAY_ORIGIN,
    escapeHtml: escapeHtml,
    adminApi: adminApi,
    localApi: localApi,
    normalizeNis: normalizeNis,
    saveSession: saveSession,
    loadSession: loadSession,
    clearSession: clearSession,
    loginByNis: loginByNis,
    loginByNim: loginByNis,
    refreshSiswa: refreshSiswa,
    fetchSaldo: fetchSaldo,
    formatRupiah: formatRupiah,
    formatVano: formatVano,
    generateQrisTopup: generateQrisTopup,
    listQrisTopup: listQrisTopup,
    getQrisTopupStatus: getQrisTopupStatus,
    saveFotoWajah: saveFotoWajah,
    hapusFotoWajah: hapusFotoWajah,
    requireSession: requireSession,
    goPortal: goPortal,
    fetchAccountStatus: fetchAccountStatus,
    updatePassword: updatePassword,
    updatePin: updatePin,
  };
})(typeof window !== "undefined" ? window : globalThis);
