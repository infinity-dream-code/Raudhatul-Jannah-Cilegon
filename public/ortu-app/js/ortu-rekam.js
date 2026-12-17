(function () {
  "use strict";

  var MAX_FOTO_BYTES = 750 * 1024;
  var FACE_MODEL_URL = "https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@0.22.2/weights";
  var FACE_SIMILAR_MAX = 0.55;
  var FACE_DETECT_MS = 700;
  var webcamStream = null;
  var faceTestStream = null;
  var faceTestTimer = null;
  var faceTestBusy = false;
  var faceTestModelsReady = false;
  var faceTestRefs = [];
  var faceTestRefsReady = false;
  var faceTestToken = 0;

  function esc(s) {
    return window.OrtuApp ? window.OrtuApp.escapeHtml(s) : String(s || "");
  }

  function fotoSizeApprox(dataUrl) {
    if (!dataUrl || typeof dataUrl !== "string") return 0;
    var base64 = dataUrl.split(",")[1];
    if (!base64) return dataUrl.length;
    return Math.floor((base64.length * 3) / 4);
  }

  function stopFaceTest() {
    if (faceTestTimer) {
      clearInterval(faceTestTimer);
      faceTestTimer = null;
    }
    faceTestBusy = false;
    var vid = document.getElementById("ortu-face-video");
    if (typeof window.presensiStopWebcam === "function" && vid) {
      window.presensiStopWebcam(vid);
    }
    if (faceTestStream && typeof faceTestStream.getTracks === "function") {
      faceTestStream.getTracks().forEach(function (t) {
        try {
          t.stop();
        } catch (e) {}
      });
    }
    faceTestToken += 1;
    faceTestRefsReady = false;
    faceTestStream = null;
    if (vid) {
      try {
        vid.srcObject = null;
        vid.pause();
      } catch (e) {}
    }
    var startBtn = document.getElementById("ortu-face-start");
    var stopBtn = document.getElementById("ortu-face-stop");
    var overlay = document.getElementById("ortu-face-overlay");
    if (startBtn) startBtn.hidden = false;
    if (stopBtn) stopBtn.hidden = true;
    if (overlay) {
      overlay.hidden = false;
      overlay.style.display = "flex";
      overlay.textContent = "Tekan «Mulai tes»";
    }
  }

  function stopWebcam() {
    stopFaceTest();
    if (webcamStream) {
      try {
        var tracks = typeof webcamStream.getTracks === "function" ? webcamStream.getTracks() : [];
        tracks.forEach(function (t) {
          try {
            t.enabled = false;
            t.stop();
          } catch (err) {}
        });
      } catch (e) {}
      webcamStream = null;
    }
    var wVid = document.getElementById("ortu-webcam-video");
    if (typeof window.presensiStopWebcam === "function") {
      window.presensiStopWebcam(wVid);
    } else if (wVid) {
      try {
        if (wVid.srcObject && typeof wVid.srcObject.getTracks === "function") {
          wVid.srcObject.getTracks().forEach(function (t) {
            t.enabled = false;
            t.stop();
          });
        }
        wVid.srcObject = null;
        wVid.pause();
      } catch (e) {}
    }
  }

  function hasFoto(siswa) {
    var f = siswa && siswa.fotoWajah ? String(siswa.fotoWajah) : "";
    return f.length > 30 || Boolean(siswa && siswa.hasFoto);
  }

  function initials(nama) {
    var parts = String(nama || "S")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return "S";
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function renderIdentity(root, siswa, saldoState) {
    if (!root) return;
    var fotoOk = hasFoto(siswa);
    var fotoVal = siswa.fotoWajah && String(siswa.fotoWajah).length > 20 ? siswa.fotoWajah : "";
    var avatarHtml = fotoVal
      ? '<img class="ortu-profile__avatar' + (fotoOk ? " ortu-profile__avatar--ok" : "") + '" src="' + fotoVal + '" alt="Foto siswa" />'
      : '<div class="ortu-profile__avatar ortu-profile__avatar--empty" aria-hidden="true">' +
        esc(initials(siswa.nama)) +
        "</div>";

    var st = saldoState || { loading: false, saldo: null, error: "" };
    var saldoValueHtml;
    if (st.loading) {
      saldoValueHtml = '<span class="ortu-saldo__value ortu-saldo__value--muted">Memuat…</span>';
    } else if (st.error) {
      saldoValueHtml =
        '<span class="ortu-saldo__value ortu-saldo__value--err">—</span>' +
        '<span class="ortu-saldo__err">' +
        esc(st.error) +
        "</span>";
    } else {
      var fmt =
        window.OrtuApp && window.OrtuApp.formatRupiah
          ? window.OrtuApp.formatRupiah(st.saldo)
          : "Rp " + String(st.saldo != null ? st.saldo : 0);
      saldoValueHtml = '<span class="ortu-saldo__value">' + esc(fmt) + "</span>";
    }

    var vano =
      window.OrtuApp && window.OrtuApp.formatVano
        ? window.OrtuApp.formatVano(siswa.nis)
        : "";
    var vanoHtml = vano
      ? '<div class="ortu-saldo__va" id="ortu-saldo-va">' +
        '<div class="ortu-saldo__va-row">' +
        '<span class="ortu-saldo__va-label">VA</span>' +
        '<span class="ortu-saldo__va-num" id="ortu-saldo-va-num">' +
        esc(vano) +
        "</span>" +
        '<button type="button" class="ortu-saldo__va-copy" id="ortu-saldo-va-copy" title="Salin nomor VA">Salin</button>' +
        "</div></div>"
      : "";

    root.innerHTML =
      '<section class="ortu-profile">' +
      '<div class="ortu-profile__avatar-wrap">' +
      avatarHtml +
      '<div class="ortu-profile__status-dot' + (fotoOk ? " ortu-profile__status-dot--ok" : "") + '" title="' + (fotoOk ? "Foto Terdaftar" : "Belum Rekam Foto") + '"></div>' +
      "</div>" +
      '<h2 class="ortu-profile__name">' +
      esc(siswa.nama) +
      "</h2>" +
      '<p class="ortu-profile__sub">NIS ' +
      esc(siswa.nis) +
      (siswa.nisn ? " · NISN " + esc(siswa.nisn) : "") +
      "</p>" +
      '<div class="ortu-saldo" id="ortu-saldo-box">' +
      '<div class="ortu-saldo__head">' +
      '<span class="ortu-saldo__label">Saldo siswa</span>' +
      '<div class="ortu-saldo__actions">' +
      '<button type="button" class="ortu-saldo__refresh" id="ortu-saldo-topup" title="Top-up via QRIS">Top-up</button>' +
      '<button type="button" class="ortu-saldo__refresh" id="ortu-saldo-refresh" title="Perbarui saldo"' +
      (st.loading ? " disabled" : "") +
      ">Perbarui</button>" +
      "</div></div>" +
      '<div class="ortu-saldo__body">' +
      saldoValueHtml +
      vanoHtml +
      "</div></div>" +
      '<div class="ortu-chips">' +
      '<span class="ortu-chip' + (fotoOk ? " ortu-chip--ok" : "") + '">' +
      (fotoOk ? "✓ Foto wajah sudah ada" : "○ Belum ada foto wajah") +
      "</span>" +
      '<button type="button" class="ortu-chip ortu-chip--action" id="ortu-goto-akun">🔑 PIN &amp; Password</button>' +
      '<button type="button" class="ortu-chip ortu-chip--action" id="ortu-goto-rekam">📸 Rekam wajah</button>' +
      "</div></section>";

    var refreshBtn = root.querySelector("#ortu-saldo-refresh");
    if (refreshBtn) {
      refreshBtn.addEventListener("click", function () {
        loadAndShowSaldo(root, siswa, true);
      });
    }
    var topupBtn = root.querySelector("#ortu-saldo-topup");
    if (topupBtn) {
      topupBtn.addEventListener("click", function () {
        openTopupModal(siswa);
      });
    }
    var gotoAkun = root.querySelector("#ortu-goto-akun");
    if (gotoAkun) {
      gotoAkun.addEventListener("click", function () {
        document.getElementById("ortu-btn-tab-beranda") &&
          document.getElementById("ortu-btn-tab-beranda").click();
      });
    }
    var gotoRekam = root.querySelector("#ortu-goto-rekam");
    if (gotoRekam) {
      gotoRekam.addEventListener("click", function () {
        document.getElementById("ortu-btn-tab-rekam") &&
          document.getElementById("ortu-btn-tab-rekam").click();
      });
    }
    var copyVaBtn = root.querySelector("#ortu-saldo-va-copy");
    if (copyVaBtn && vano) {
      copyVaBtn.addEventListener("click", function () {
        var done = function () {
          copyVaBtn.textContent = "Tersalin";
          setTimeout(function () {
            copyVaBtn.textContent = "Salin";
          }, 1500);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(vano).then(done).catch(function () {
            copyVaBtn.textContent = "Gagal";
          });
        } else {
          try {
            var ta = document.createElement("textarea");
            ta.value = vano;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            document.body.removeChild(ta);
            done();
          } catch (e) {
            copyVaBtn.textContent = "Gagal";
          }
        }
      });
    }
  }

  var topupPollTimer = null;
  var topupHistoryPage = 1;
  var TOPUP_PAGE_SIZE = 10;

  function statusLabel(status, paidFlag) {
    if (paidFlag || status === "paid") return "Lunas";
    if (status === "expired") return "Kedaluwarsa";
    if (status === "failed") return "Gagal";
    return "Menunggu bayar";
  }

  function stopTopupPoll() {
    if (topupPollTimer) {
      clearInterval(topupPollTimer);
      topupPollTimer = null;
    }
  }

  function openTopupModal(siswa) {
    var modal = document.getElementById("ortu-topup-modal");
    var stepForm = document.getElementById("ortu-topup-step-form");
    var stepQr = document.getElementById("ortu-topup-step-qr");
    var amountEl = document.getElementById("ortu-topup-amount");
    var formErr = document.getElementById("ortu-topup-form-error");
    var qrErr = document.getElementById("ortu-topup-qr-error");
    var paidEl = document.getElementById("ortu-topup-qr-paid");
    var expireEl = document.getElementById("ortu-topup-qr-expire");
    var checkBtn = document.getElementById("ortu-topup-check-status");
    if (!modal) return;

    stopTopupPoll();
    if (stepForm) stepForm.hidden = false;
    if (stepQr) stepQr.hidden = true;
    if (amountEl) amountEl.value = "";
    if (formErr) {
      formErr.hidden = true;
      formErr.textContent = "";
    }
    if (qrErr) {
      qrErr.hidden = true;
      qrErr.textContent = "";
    }
    if (paidEl) paidEl.hidden = true;
    if (expireEl) {
      expireEl.hidden = true;
      expireEl.textContent = "";
    }
    if (checkBtn) checkBtn.hidden = false;

    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    modal.dataset.siswaId = siswa && siswa.id ? String(siswa.id) : "";
    modal.dataset.nis = siswa && siswa.nis ? String(siswa.nis) : "";
    modal.dataset.paymentId = "";
    modal.dataset.qrisId = "";
    if (amountEl) {
      try {
        amountEl.focus();
      } catch (e) {}
    }
  }

  function closeTopupModal() {
    var modal = document.getElementById("ortu-topup-modal");
    if (!modal) return;
    stopTopupPoll();
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }

  function drawTopupQrCanvas(raw, qrErr) {
    var canvas = document.getElementById("ortu-topup-qr-canvas");
    if (!raw || !canvas) return;
    if (typeof QRious === "undefined") {
      if (qrErr) {
        qrErr.hidden = false;
        qrErr.textContent = "Library QR (qrious) tidak termuat. Hard-refresh halaman.";
      }
      return;
    }
    try {
      new QRious({
        element: canvas,
        value: raw,
        size: 220,
        level: "M",
        background: "#ffffff",
        foreground: "#000000",
      });
    } catch (err) {
      if (qrErr) {
        qrErr.hidden = false;
        qrErr.textContent =
          "Gagal menggambar QR: " + (err && err.message ? err.message : String(err));
      }
    }
  }

  function applyTopupQrUi(data, opts) {
    opts = opts || {};
    var stepForm = document.getElementById("ortu-topup-step-form");
    var stepQr = document.getElementById("ortu-topup-step-qr");
    var amountDd = document.getElementById("ortu-topup-qr-amount");
    var vanoDd = document.getElementById("ortu-topup-qr-vano");
    var statusEl = document.getElementById("ortu-topup-qr-status");
    var qrErr = document.getElementById("ortu-topup-qr-error");
    var paidEl = document.getElementById("ortu-topup-qr-paid");
    var expireEl = document.getElementById("ortu-topup-qr-expire");
    var checkBtn = document.getElementById("ortu-topup-check-status");
    var modal = document.getElementById("ortu-topup-modal");
    var wrap = document.querySelector(".ortu-topup-qr-wrap");

    if (stepForm) stepForm.hidden = true;
    if (stepQr) stepQr.hidden = false;

    var paid = !!(data.paidFlag || data.status === "paid");
    var expired = data.status === "expired" || !!data.expired;
    var st = statusLabel(data.status, data.paidFlag);

    if (amountDd) {
      amountDd.textContent =
        window.OrtuApp && window.OrtuApp.formatRupiah
          ? window.OrtuApp.formatRupiah(data.amount)
          : "Rp " + String(data.amount || 0);
    }
    if (vanoDd) vanoDd.textContent = data.vano || "—";
    if (statusEl) statusEl.textContent = st;
    if (qrErr) {
      qrErr.hidden = true;
      qrErr.textContent = "";
    }
    if (paidEl) paidEl.hidden = !paid;
    if (expireEl) {
      if (data.expiresAt && !paid && !expired) {
        expireEl.hidden = false;
        expireEl.textContent = "Berlaku sampai " + data.expiresAt + " (25 menit).";
      } else if (expired) {
        expireEl.hidden = false;
        expireEl.textContent = "QRIS kedaluwarsa (lebih dari 25 menit). Buat top-up baru.";
      } else {
        expireEl.hidden = true;
        expireEl.textContent = "";
      }
    }
    if (checkBtn) checkBtn.hidden = !!(paid || expired);
    if (wrap) wrap.hidden = !!(paid || expired || !data.rawQrData);

    if (modal) {
      if (data.id != null) modal.dataset.paymentId = String(data.id);
      if (data.qrisId) modal.dataset.qrisId = String(data.qrisId);
    }

    if (!paid && !expired && data.rawQrData) {
      drawTopupQrCanvas(data.rawQrData, qrErr);
    }

    if (opts.onPaid && paid) opts.onPaid(data);
    return { paid: paid, expired: expired };
  }

  function showTopupQr(data, siswa) {
    applyTopupQrUi(data || {});
    startTopupStatusPoll(siswa, data || {});
  }

  function startTopupStatusPoll(siswa, seed) {
    stopTopupPoll();
    var modal = document.getElementById("ortu-topup-modal");
    if (!modal || !siswa || !window.OrtuApp || !window.OrtuApp.getQrisTopupStatus) return;
    var paymentId = (seed && seed.id) || modal.dataset.paymentId;
    var qrisId = (seed && seed.qrisId) || modal.dataset.qrisId;
    if (!paymentId && !qrisId) return;

    function refreshHistoryAndSaldo() {
      var topupRoot = document.getElementById("ortu-topup-root");
      if (topupRoot) renderTopupHistory(topupRoot, siswa, topupHistoryPage);
      var identityRoot = document.getElementById("ortu-identity-root");
      if (identityRoot) loadAndShowSaldo(identityRoot, siswa, true);
    }

    function checkOnce(manual) {
      var checkBtn = document.getElementById("ortu-topup-check-status");
      if (manual && checkBtn) {
        checkBtn.disabled = true;
        checkBtn.textContent = "Mengecek…";
      }
      return window.OrtuApp
        .getQrisTopupStatus(siswa.nis, {
          id: paymentId ? Number(paymentId) : undefined,
          qrisId: qrisId || undefined,
        })
        .then(function (data) {
          var result = applyTopupQrUi(data || {}, {
            onPaid: function () {
              stopTopupPoll();
              refreshHistoryAndSaldo();
            },
          });
          if (result.expired) stopTopupPoll();
          if (data && data.id) paymentId = data.id;
          if (data && data.qrisId) qrisId = data.qrisId;
          return data;
        })
        .catch(function (err) {
          if (manual) {
            var qrErr = document.getElementById("ortu-topup-qr-error");
            if (qrErr) {
              qrErr.hidden = false;
              qrErr.textContent = (err && err.message) || "Gagal cek status";
            }
          }
        })
        .finally(function () {
          if (manual && checkBtn) {
            checkBtn.disabled = false;
            checkBtn.textContent = "Cek status";
          }
        });
    }

    topupPollTimer = setInterval(function () {
      if (modal.hidden) {
        stopTopupPoll();
        return;
      }
      checkOnce(false);
    }, 5000);
  }

  function openExistingTopupQr(siswa, row) {
    var modal = document.getElementById("ortu-topup-modal");
    if (!modal || !siswa || !row) return;
    if (!row.canShowQr) return;

    stopTopupPoll();
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
    modal.dataset.siswaId = siswa.id ? String(siswa.id) : "";
    modal.dataset.nis = siswa.nis ? String(siswa.nis) : "";
    modal.dataset.paymentId = row.id != null ? String(row.id) : "";
    modal.dataset.qrisId = row.qrisId ? String(row.qrisId) : "";

    var stepForm = document.getElementById("ortu-topup-step-form");
    var stepQr = document.getElementById("ortu-topup-step-qr");
    if (stepForm) stepForm.hidden = true;
    if (stepQr) stepQr.hidden = false;

    if (!window.OrtuApp || !window.OrtuApp.getQrisTopupStatus) {
      applyTopupQrUi(row);
      return;
    }

    var statusEl = document.getElementById("ortu-topup-qr-status");
    if (statusEl) statusEl.textContent = "Memuat QR…";

    window.OrtuApp
      .getQrisTopupStatus(siswa.nis, { id: row.id, qrisId: row.qrisId })
      .then(function (data) {
        if (!data || !data.canShowQr) {
          applyTopupQrUi(
            data || {
              status: row.status || "pending",
              amount: row.amount,
              vano: row.vano,
              expired: !!(row.expired || row.status === "expired"),
            }
          );
          var topupRoot = document.getElementById("ortu-topup-root");
          if (topupRoot) renderTopupHistory(topupRoot, siswa, topupHistoryPage);
          return;
        }
        showTopupQr(data, siswa);
      })
      .catch(function (err) {
        var qrErr = document.getElementById("ortu-topup-qr-error");
        applyTopupQrUi({
          amount: row.amount,
          vano: row.vano,
          status: "pending",
        });
        if (qrErr) {
          qrErr.hidden = false;
          qrErr.textContent = (err && err.message) || "Gagal memuat QRIS";
        }
      });
  }

  function bindTopupModal(siswaRef) {
    var modal = document.getElementById("ortu-topup-modal");
    if (!modal || modal.dataset.bound === "1") return;
    modal.dataset.bound = "1";

    modal.querySelectorAll("[data-ortu-topup-close]").forEach(function (el) {
      el.addEventListener("click", closeTopupModal);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal && !modal.hidden) closeTopupModal();
    });

    var checkBtn = document.getElementById("ortu-topup-check-status");
    if (checkBtn) {
      checkBtn.addEventListener("click", function () {
        var siswa =
          siswaRef && siswaRef.current
            ? siswaRef.current
            : { id: modal.dataset.siswaId, nis: modal.dataset.nis };
        if (!siswa || !siswa.nis) return;
        if (!window.OrtuApp || !window.OrtuApp.getQrisTopupStatus) return;
        checkBtn.disabled = true;
        checkBtn.textContent = "Mengecek…";
        window.OrtuApp
          .getQrisTopupStatus(siswa.nis, {
            id: modal.dataset.paymentId ? Number(modal.dataset.paymentId) : undefined,
            qrisId: modal.dataset.qrisId || undefined,
          })
          .then(function (data) {
            var result = applyTopupQrUi(data || {}, {
              onPaid: function () {
                stopTopupPoll();
                var topupRoot = document.getElementById("ortu-topup-root");
                if (topupRoot) renderTopupHistory(topupRoot, siswa, topupHistoryPage);
                var identityRoot = document.getElementById("ortu-identity-root");
                if (identityRoot) loadAndShowSaldo(identityRoot, siswa, true);
              },
            });
            if (result.expired) stopTopupPoll();
          })
          .catch(function (err) {
            var qrErr = document.getElementById("ortu-topup-qr-error");
            if (qrErr) {
              qrErr.hidden = false;
              qrErr.textContent = (err && err.message) || "Gagal cek status";
            }
          })
          .finally(function () {
            checkBtn.disabled = false;
            checkBtn.textContent = "Cek status";
          });
      });
    }

    var submitBtn = document.getElementById("ortu-topup-submit");
    if (submitBtn) {
      submitBtn.addEventListener("click", function () {
        var amountEl = document.getElementById("ortu-topup-amount");
        var formErr = document.getElementById("ortu-topup-form-error");
        var amount = amountEl ? Number(amountEl.value) : 0;
        if (!amount || amount < 1000) {
          if (formErr) {
            formErr.hidden = false;
            formErr.textContent = "Nominal minimal Rp 1.000.";
          }
          return;
        }
        if (!window.OrtuApp || !window.OrtuApp.generateQrisTopup) {
          if (formErr) {
            formErr.hidden = false;
            formErr.textContent = "Layanan top-up tidak tersedia.";
          }
          return;
        }
        if (submitBtn.dataset.loading === "1") return;

        var amountElLock = amountEl;
        var panel = modal.querySelector(".ortu-modal__panel");
        var labelDefault = submitBtn.dataset.labelDefault || submitBtn.textContent || "Buat QRIS";
        submitBtn.dataset.labelDefault = labelDefault;

        function setTopupLoading(on) {
          submitBtn.dataset.loading = on ? "1" : "0";
          submitBtn.disabled = !!on;
          submitBtn.classList.toggle("ortu-btn--loading", !!on);
          submitBtn.setAttribute("aria-busy", on ? "true" : "false");
          if (on) {
            submitBtn.innerHTML =
              '<span class="ortu-btn__spinner" aria-hidden="true"></span>' +
              "<span>Membuat QRIS…</span>";
          } else {
            submitBtn.textContent = labelDefault;
          }
          if (amountElLock) amountElLock.disabled = !!on;
          if (window.PresensiLoading && panel) {
            if (on) window.PresensiLoading.show(panel, "Membuat QRIS…");
            else window.PresensiLoading.hide(panel);
          }
        }

        if (formErr) {
          formErr.hidden = true;
          formErr.textContent = "";
        }
        setTopupLoading(true);

        var siswa =
          siswaRef && siswaRef.current
            ? siswaRef.current
            : {
                id: modal.dataset.siswaId,
                nis: modal.dataset.nis,
              };
        window.OrtuApp
          .generateQrisTopup({
            siswaId: siswa.id,
            nis: siswa.nis,
            amount: amount,
          })
          .then(function (data) {
            topupHistoryPage = 1;
            showTopupQr(data || {}, siswa);
            var topupRoot = document.getElementById("ortu-topup-root");
            if (topupRoot) renderTopupHistory(topupRoot, siswa, 1);
          })
          .catch(function (err) {
            if (formErr) {
              formErr.hidden = false;
              formErr.textContent = (err && err.message) || "Gagal membuat QRIS";
            }
          })
          .finally(function () {
            setTopupLoading(false);
          });
      });
    }
  }

  function renderTopupHistory(root, siswa, page) {
    if (!root || !siswa) return;
    var currentPage = page != null ? Number(page) || 1 : topupHistoryPage || 1;
    topupHistoryPage = currentPage;

    root.innerHTML =
      '<section class="ortu-card ortu-topup-history">' +
      '<div class="ortu-topup-history__head">' +
      '<h3 class="ortu-section-title">Riwayat top-up QRIS</h3>' +
      '<button type="button" class="ortu-btn ortu-btn--ghost ortu-btn--small" id="ortu-topup-history-refresh">Muat ulang</button>' +
      "</div>" +
      '<p class="ortu-section-desc">QRIS menunggu bayar bisa ditampilkan lagi dalam 25 menit. Setelah itu status kedaluwarsa.</p>' +
      '<div id="ortu-topup-history-list" class="ortu-topup-history__list">' +
      '<p class="ortu-topup-history__empty">Memuat…</p>' +
      "</div>" +
      '<div id="ortu-topup-history-pager" class="ortu-topup-pager" hidden></div>' +
      "</section>";

    var listEl = root.querySelector("#ortu-topup-history-list");
    var pagerEl = root.querySelector("#ortu-topup-history-pager");
    var refreshBtn = root.querySelector("#ortu-topup-history-refresh");

    function load(p) {
      if (!listEl) return;
      var pg = p != null ? Number(p) || 1 : topupHistoryPage;
      topupHistoryPage = pg;
      listEl.innerHTML = '<p class="ortu-topup-history__empty">Memuat…</p>';
      if (pagerEl) pagerEl.hidden = true;
      if (!window.OrtuApp || !window.OrtuApp.listQrisTopup) {
        listEl.innerHTML = '<p class="ortu-topup-history__empty">Layanan tidak tersedia.</p>';
        return;
      }
      window.OrtuApp
        .listQrisTopup(siswa.nis, { page: pg, limit: TOPUP_PAGE_SIZE })
        .then(function (res) {
          var items = (res && res.items) || [];
          var totalPages = (res && res.totalPages) || 1;
          var total = (res && res.total) || 0;
          var pageNow = (res && res.page) || pg;
          topupHistoryPage = pageNow;

          if (!items.length) {
            listEl.innerHTML =
              '<p class="ortu-topup-history__empty">Belum ada top-up. Tekan Top-up di kartu saldo.</p>';
            return;
          }

          listEl.innerHTML = items
            .map(function (r) {
              var st = statusLabel(r.status, r.paidFlag);
              var statusClass = r.status || "pending";
              if (r.paidFlag) statusClass = "paid";
              var amt =
                window.OrtuApp && window.OrtuApp.formatRupiah
                  ? window.OrtuApp.formatRupiah(r.amount)
                  : "Rp " + String(r.amount || 0);
              var actions = "";
              if (r.canShowQr) {
                actions =
                  '<button type="button" class="ortu-btn ortu-btn--ghost ortu-btn--small ortu-topup-item__qrbtn" data-topup-show-qr="' +
                  esc(String(r.id)) +
                  '">Tampilkan QRIS</button>';
              }
              return (
                '<article class="ortu-topup-item" data-topup-id="' +
                esc(String(r.id)) +
                '">' +
                '<div class="ortu-topup-item__main">' +
                '<span class="ortu-topup-item__amount">' +
                esc(amt) +
                "</span>" +
                '<span class="ortu-topup-item__status ortu-topup-item__status--' +
                esc(statusClass) +
                '">' +
                esc(st) +
                "</span>" +
                "</div>" +
                '<div class="ortu-topup-item__meta">' +
                esc(r.createdAt || "—") +
                (r.vano ? " · VA " + esc(r.vano) : "") +
                (r.expiresAt && r.canShowQr ? " · s/d " + esc(r.expiresAt) : "") +
                "</div>" +
                (actions ? '<div class="ortu-topup-item__actions">' + actions + "</div>" : "") +
                "</article>"
              );
            })
            .join("");

          listEl.querySelectorAll("[data-topup-show-qr]").forEach(function (btn) {
            btn.addEventListener("click", function () {
              var id = btn.getAttribute("data-topup-show-qr");
              var row = null;
              for (var i = 0; i < items.length; i++) {
                if (String(items[i].id) === String(id)) {
                  row = items[i];
                  break;
                }
              }
              if (row) openExistingTopupQr(siswa, row);
            });
          });

          if (pagerEl && totalPages > 1) {
            pagerEl.hidden = false;
            pagerEl.innerHTML =
              '<button type="button" class="ortu-btn ortu-btn--ghost ortu-btn--small" id="ortu-topup-page-prev"' +
              (pageNow <= 1 ? " disabled" : "") +
              ">Sebelumnya</button>" +
              '<span class="ortu-topup-pager__info">Hal. ' +
              esc(String(pageNow)) +
              " / " +
              esc(String(totalPages)) +
              " · " +
              esc(String(total)) +
              " data</span>" +
              '<button type="button" class="ortu-btn ortu-btn--ghost ortu-btn--small" id="ortu-topup-page-next"' +
              (pageNow >= totalPages ? " disabled" : "") +
              ">Berikutnya</button>";
            var prev = pagerEl.querySelector("#ortu-topup-page-prev");
            var next = pagerEl.querySelector("#ortu-topup-page-next");
            if (prev) {
              prev.addEventListener("click", function () {
                if (pageNow > 1) load(pageNow - 1);
              });
            }
            if (next) {
              next.addEventListener("click", function () {
                if (pageNow < totalPages) load(pageNow + 1);
              });
            }
          }
        })
        .catch(function (err) {
          listEl.innerHTML =
            '<p class="ortu-topup-history__empty">' +
            esc((err && err.message) || "Gagal memuat riwayat") +
            "</p>";
        });
    }

    if (refreshBtn) {
      refreshBtn.addEventListener("click", function () {
        load(topupHistoryPage);
      });
    }
    load(currentPage);
  }

  function loadAndShowSaldo(identityRoot, siswa, forceRender) {
    if (!identityRoot || !siswa) return Promise.resolve();
    if (forceRender) {
      renderIdentity(identityRoot, siswa, { loading: true, saldo: null, error: "" });
    }
    if (!window.OrtuApp || !window.OrtuApp.fetchSaldo) {
      renderIdentity(identityRoot, siswa, {
        loading: false,
        saldo: null,
        error: "Layanan saldo tidak tersedia",
      });
      return Promise.resolve();
    }
    return window.OrtuApp
      .fetchSaldo(siswa)
      .then(function (data) {
        renderIdentity(identityRoot, siswa, {
          loading: false,
          saldo: data && data.saldo,
          error: "",
        });
      })
      .catch(function (err) {
        renderIdentity(identityRoot, siswa, {
          loading: false,
          saldo: null,
          error: (err && err.message) || "Gagal memuat saldo",
        });
      });
  }

  function renderBeranda(root, siswa) {
    if (!root || !siswa) return;
    root.innerHTML =
      '<section class="ortu-beranda">' +
      '<header class="ortu-beranda__head">' +
      "<h3>Keamanan akun</h3>" +
      "<p>Ubah password akun siswa dan PIN potong saldo. Rekam wajah lewat tab Rekam.</p>" +
      "</header>" +
      '<div class="ortu-beranda__stack">' +
      '<article class="ortu-beranda__panel">' +
      '<div class="ortu-beranda__panel-head">' +
      "<h4>Password</h4>" +
      '<span class="ortu-beranda__badge" id="ortu-pass-badge">…</span>' +
      "</div>" +
      '<p class="ortu-beranda__hint" id="ortu-pass-hint">Memuat status…</p>' +
      '<p id="ortu-pass-msg" class="ortu-alert" hidden role="alert"></p>' +
      '<form id="ortu-pass-form" class="ortu-beranda__form" autocomplete="off">' +
      '<div class="ortu-field" id="ortu-pass-current-wrap" hidden>' +
      '<label for="ortu-pass-current">Password saat ini</label>' +
      '<input id="ortu-pass-current" type="password" autocomplete="current-password" />' +
      "</div>" +
      '<div class="ortu-field">' +
      '<label for="ortu-pass-new">Password baru</label>' +
      '<input id="ortu-pass-new" type="password" minlength="6" required autocomplete="new-password" placeholder="Minimal 6 karakter" />' +
      "</div>" +
      '<div class="ortu-field">' +
      '<label for="ortu-pass-confirm">Ulangi password</label>' +
      '<input id="ortu-pass-confirm" type="password" minlength="6" required autocomplete="new-password" placeholder="Ketik ulang" />' +
      "</div>" +
      '<button type="submit" class="ortu-btn ortu-btn--primary ortu-beranda__submit" id="ortu-pass-submit">Simpan password</button>' +
      "</form></article>" +
      '<article class="ortu-beranda__panel">' +
      '<div class="ortu-beranda__panel-head">' +
      "<h4>PIN FacePay</h4>" +
      '<span class="ortu-beranda__badge" id="ortu-pin-badge">…</span>' +
      "</div>" +
      '<p class="ortu-beranda__hint" id="ortu-pin-hint">Memuat status…</p>' +
      '<p id="ortu-pin-msg" class="ortu-alert" hidden role="alert"></p>' +
      '<form id="ortu-pin-form" class="ortu-beranda__form" autocomplete="off">' +
      '<div class="ortu-field" id="ortu-pin-current-wrap" hidden>' +
      '<label for="ortu-pin-current">PIN saat ini</label>' +
      '<input id="ortu-pin-current" class="ortu-beranda__pin" type="password" inputmode="numeric" maxlength="3" pattern="[0-9]*" placeholder="•••" />' +
      "</div>" +
      '<div class="ortu-beranda__pin-row">' +
      '<div class="ortu-field">' +
      '<label for="ortu-pin-new">PIN baru</label>' +
      '<input id="ortu-pin-new" class="ortu-beranda__pin" type="password" inputmode="numeric" maxlength="3" pattern="[0-9]*" required placeholder="•••" />' +
      "</div>" +
      '<div class="ortu-field">' +
      '<label for="ortu-pin-confirm">Ulangi PIN</label>' +
      '<input id="ortu-pin-confirm" class="ortu-beranda__pin" type="password" inputmode="numeric" maxlength="3" pattern="[0-9]*" required placeholder="•••" />' +
      "</div></div>" +
      '<button type="submit" class="ortu-btn ortu-btn--primary ortu-beranda__submit" id="ortu-pin-submit">Simpan PIN</button>' +
      "</form></article></div>" +
      '<nav class="ortu-beranda__links" aria-label="Pintasan">' +
      '<button type="button" class="ortu-beranda__link" id="ortu-beranda-to-rekam"><span>Rekam wajah</span><span aria-hidden="true">→</span></button>' +
      '<button type="button" class="ortu-beranda__link" id="ortu-beranda-to-belanja"><span>Riwayat belanja</span><span aria-hidden="true">→</span></button>' +
      "</nav></section>";

    var toRekam = root.querySelector("#ortu-beranda-to-rekam");
    if (toRekam) {
      toRekam.addEventListener("click", function () {
        document.getElementById("ortu-btn-tab-rekam") &&
          document.getElementById("ortu-btn-tab-rekam").click();
      });
    }
    var toBelanja = root.querySelector("#ortu-beranda-to-belanja");
    if (toBelanja) {
      toBelanja.addEventListener("click", function () {
        document.getElementById("ortu-btn-tab-riwayat") &&
          document.getElementById("ortu-btn-tab-riwayat").click();
      });
    }

    function showMsg(el, text, ok) {
      if (!el) return;
      if (!text) {
        el.hidden = true;
        el.textContent = "";
        return;
      }
      el.hidden = false;
      el.textContent = text;
      el.className = "ortu-alert" + (ok ? " ortu-alert--ok" : "");
    }

    function setBadge(el, text, tone) {
      if (!el) return;
      el.textContent = text;
      el.className = "ortu-beranda__badge" + (tone ? " ortu-beranda__badge--" + tone : "");
    }

    function refreshStatus() {
      if (!window.OrtuApp || !window.OrtuApp.fetchAccountStatus) return;
      window.OrtuApp
        .fetchAccountStatus()
        .then(function (body) {
          var d = (body && body.data) || {};
          var passHint = root.querySelector("#ortu-pass-hint");
          var passWrap = root.querySelector("#ortu-pass-current-wrap");
          var passBadge = root.querySelector("#ortu-pass-badge");
          if (d.passwordSet) {
            setBadge(passBadge, "Aktif", "ok");
            if (passHint) passHint.textContent = "Password akun siswa. Isi password lama, lalu masukkan password baru.";
          } else {
            setBadge(passBadge, "Belum ada", "warn");
            if (passHint) passHint.textContent = "Akun belum punya password. Buat password baru minimal 6 karakter.";
          }
          if (passWrap) passWrap.hidden = !d.passwordSet;
          var pinHint = root.querySelector("#ortu-pin-hint");
          var pinWrap = root.querySelector("#ortu-pin-current-wrap");
          var pinBadge = root.querySelector("#ortu-pin-badge");
          if (d.pinSet) {
            setBadge(pinBadge, "Aktif", "ok");
            if (pinHint) pinHint.textContent = "Isi PIN lama sebelum mengganti.";
          } else {
            setBadge(pinBadge, "Default", "warn");
            if (pinHint) {
              pinHint.textContent =
                "Default: " + (d.defaultPinHint || "3 digit terakhir NIS") + ".";
            }
          }
          if (pinWrap) pinWrap.hidden = !d.pinSet;
        })
        .catch(function (err) {
          var passHint = root.querySelector("#ortu-pass-hint");
          if (passHint) passHint.textContent = (err && err.message) || "Gagal memuat status akun.";
          setBadge(root.querySelector("#ortu-pass-badge"), "Error", "warn");
          setBadge(root.querySelector("#ortu-pin-badge"), "Error", "warn");
        });
    }

    var passForm = root.querySelector("#ortu-pass-form");
    if (passForm) {
      passForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var msg = root.querySelector("#ortu-pass-msg");
        var btn = root.querySelector("#ortu-pass-submit");
        var neu = (root.querySelector("#ortu-pass-new") || {}).value || "";
        var conf = (root.querySelector("#ortu-pass-confirm") || {}).value || "";
        if (neu.length < 6) {
          showMsg(msg, "Password minimal 6 karakter.", false);
          return;
        }
        if (neu !== conf) {
          showMsg(msg, "Konfirmasi password tidak cocok.", false);
          return;
        }
        if (btn) btn.disabled = true;
        window.OrtuApp
          .updatePassword({
            current_password: (root.querySelector("#ortu-pass-current") || {}).value || "",
            password: neu,
            password_confirmation: conf,
          })
          .then(function (body) {
            showMsg(msg, (body && body.message) || "Password tersimpan.", true);
            passForm.reset();
            refreshStatus();
          })
          .catch(function (err) {
            showMsg(msg, (err && err.message) || "Gagal simpan password.", false);
          })
          .finally(function () {
            if (btn) btn.disabled = false;
          });
      });
    }

    var pinForm = root.querySelector("#ortu-pin-form");
    if (pinForm) {
      pinForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var msg = root.querySelector("#ortu-pin-msg");
        var btn = root.querySelector("#ortu-pin-submit");
        var neu = String((root.querySelector("#ortu-pin-new") || {}).value || "").replace(/\D/g, "");
        var conf = String((root.querySelector("#ortu-pin-confirm") || {}).value || "").replace(/\D/g, "");
        if (neu.length !== 3) {
          showMsg(msg, "PIN harus 3 digit.", false);
          return;
        }
        if (neu !== conf) {
          showMsg(msg, "Konfirmasi PIN tidak cocok.", false);
          return;
        }
        if (btn) btn.disabled = true;
        window.OrtuApp
          .updatePin({
            current_pin: String((root.querySelector("#ortu-pin-current") || {}).value || "").replace(/\D/g, ""),
            pin: neu,
            pin_confirmation: conf,
          })
          .then(function (body) {
            showMsg(msg, (body && body.message) || "PIN tersimpan.", true);
            pinForm.reset();
            refreshStatus();
          })
          .catch(function (err) {
            showMsg(msg, (err && err.message) || "Gagal simpan PIN.", false);
          })
          .finally(function () {
            if (btn) btn.disabled = false;
          });
      });
    }

    refreshStatus();
  }

  function renderRekam(root, siswa) {
    if (!root) return;
    stopWebcam();
    var fotoVal = siswa.fotoWajah != null ? siswa.fotoWajah : "";
    var hasFotoSaved = fotoVal && fotoVal.length > 20;

    root.innerHTML =
      '<section class="ortu-card ortu-rekam">' +
      '<h3 class="ortu-section-title">Rekam foto wajah</h3>' +
      '<p class="ortu-section-desc">Rekam dari kamera (depan atau belakang). Wajah menghadap kamera, pencahayaan terang, tanpa masker/topi.</p>' +
      '<div class="rekam-webcam">' +
      '<div class="rekam-webcam__wrap">' +
      '<video id="ortu-webcam-video" class="rekam-webcam__video" playsinline muted></video>' +
      '<div id="ortu-webcam-overlay" class="rekam-webcam__overlay">Tekan «Mulai kamera» untuk merekam</div>' +
      "</div>" +
      '<canvas id="ortu-webcam-canvas" hidden></canvas>' +
      '<div class="rekam-webcam__actions">' +
      '<button type="button" class="ortu-btn ortu-btn--primary" id="ortu-webcam-start">Mulai kamera</button>' +
      '<button type="button" class="ortu-btn ortu-btn--ghost" id="ortu-webcam-stop" hidden>Stop</button>' +
      '<button type="button" class="ortu-btn ortu-btn--ghost" id="ortu-webcam-flip" hidden title="Tukar kamera depan / belakang">Ganti kamera</button>' +
      '<button type="button" class="ortu-btn ortu-btn--primary" id="ortu-webcam-capture" hidden>Rekam foto</button>' +
      "</div>" +
      '<p id="ortu-webcam-status" class="rekam-webcam__status" aria-live="polite"></p>' +
      "</div>" +

      (hasFotoSaved
        ? '<div class="rekam-foto ortu-saved-foto">' +
          '<p class="ortu-section-desc">Foto tersimpan saat ini</p>' +
          '<div class="rekam-foto__preview-wrap"><img class="rekam-foto__preview" src="' +
          fotoVal +
          '" alt="Pratinjau wajah" /></div>' +
          '<button type="button" class="ortu-btn ortu-btn--danger" id="ortu-foto-hapus">Hapus foto</button>' +
          "</div>" +
          '<div class="ortu-face-test" id="ortu-face-test">' +
          '<h3 class="ortu-section-title">Tes wajah</h3>' +
          '<p class="ortu-section-desc">Arahkan wajah ke kamera. Nama yang mirip muncul di daftar.</p>' +
          '<div class="rekam-webcam">' +
          '<div class="rekam-webcam__wrap">' +
          '<video id="ortu-face-video" class="rekam-webcam__video" playsinline muted></video>' +
          '<div id="ortu-face-overlay" class="rekam-webcam__overlay">Tekan «Mulai tes»</div>' +
          "</div>" +
          '<div class="rekam-webcam__actions">' +
          '<button type="button" class="ortu-btn ortu-btn--primary" id="ortu-face-start">Mulai tes</button>' +
          '<button type="button" class="ortu-btn ortu-btn--ghost" id="ortu-face-stop" hidden>Stop</button>' +
          "</div>" +
          '<p id="ortu-face-status" class="rekam-webcam__status" aria-live="polite"></p>' +
          '<ol id="ortu-face-list" class="ortu-face-list" hidden></ol>' +
          "</div></div>"
        : "") +
      '<div id="ortu-save-status" class="ortu-save-status" hidden aria-live="polite"></div>' +
      "</section>";

    bindRekamEvents(root, siswa);
  }

  function setStatus(el, msg, isError) {
    if (!el) return;
    if (!msg) {
      el.hidden = true;
      el.textContent = "";
      el.classList.remove("ortu-save-status--error");
      return;
    }
    el.hidden = false;
    el.textContent = msg;
    el.classList.toggle("ortu-save-status--error", Boolean(isError));
  }

  function bindRekamEvents(root, siswa) {
    bindFaceTest(root, siswa);

    var wVid = root.querySelector("#ortu-webcam-video");
    var wOver = root.querySelector("#ortu-webcam-overlay");
    var wStart = root.querySelector("#ortu-webcam-start");
    var wStop = root.querySelector("#ortu-webcam-stop");
    var wFlip = root.querySelector("#ortu-webcam-flip");
    var wCap = root.querySelector("#ortu-webcam-capture");
    var wCan = root.querySelector("#ortu-webcam-canvas");
    var saveStatus = root.querySelector("#ortu-save-status");

    function setWebcamStatus(msg) {
      var el = root.querySelector("#ortu-webcam-status");
      if (el) el.textContent = msg || "";
    }

    function syncOrtuFlipLabel() {
      if (!wFlip || typeof window.presensiGetFacingMode !== "function") return;
      var back = window.presensiGetFacingMode() === "environment";
      wFlip.textContent = back ? "Pakai kamera depan" : "Pakai kamera belakang";
      wFlip.title = "Saat ini: " + (back ? "kamera belakang" : "kamera depan");
      if (wVid) {
        wVid.classList.toggle("rekam-webcam__video--back", back);
      }
    }

    function hideOverlay() {
      if (!wOver) return;
      wOver.hidden = true;
      wOver.setAttribute("hidden", "");
      wOver.style.display = "none";
    }

    function showOverlay(text) {
      if (!wOver) return;
      wOver.hidden = false;
      wOver.removeAttribute("hidden");
      wOver.style.display = "flex";
      if (text != null) wOver.textContent = text;
    }

    function startWebcam(auto) {
      stopFaceTest();
      if (!wVid) return Promise.resolve();
      if (typeof window.presensiOpenWebcam !== "function") {
        setWebcamStatus("Kamera tidak tersedia di browser ini.");
        if (wStart) {
          wStart.hidden = false;
          wStart.disabled = true;
        }
        showOverlay("Kamera tidak tersedia");
        return Promise.resolve();
      }
      if (auto) {
        setWebcamStatus("Menyalakan kamera…");
        showOverlay("Menyalakan kamera…");
      }
      return window
        .presensiOpenWebcam(wVid)
        .then(function (stream) {
          webcamStream = stream;
          hideOverlay();
          if (wStart) wStart.hidden = true;
          if (wStop) wStop.hidden = false;
          if (wFlip) wFlip.hidden = false;
          if (wCap) wCap.hidden = false;
          syncOrtuFlipLabel();
          setWebcamStatus("Atur posisi wajah, lalu tekan Rekam foto.");
        })
        .catch(function (err) {
          showOverlay("Tekan «Mulai kamera» untuk mencoba lagi");
          if (wStart) wStart.hidden = false;
          if (wFlip) wFlip.hidden = true;
          if (wStop) wStop.hidden = true;
          if (wCap) wCap.hidden = true;
          setWebcamStatus("Kamera gagal: " + (err && err.message ? err.message : err));
        });
    }

    function applySaved(dataUrl) {
      return window.OrtuApp.saveFotoWajah(siswa, dataUrl).then(function (saved) {
        Object.assign(siswa, saved || { fotoWajah: dataUrl, hasFoto: true });
        setStatus(saveStatus, "Foto wajah berhasil disimpan.", false);
        var idRoot = document.getElementById("ortu-identity-root");
        loadAndShowSaldo(idRoot, siswa, true);
        renderRekam(root, siswa);
      });
    }

    function handleSaveError(e) {
      setStatus(saveStatus, "Gagal menyimpan: " + (e && e.message ? e.message : e), true);
    }

    if (wStart && wVid) {
      wStart.addEventListener("click", function () {
        startWebcam(false).then(function () {
          if (webcamStream) hideOverlay();
        });
      });
    }

    if (wFlip && wVid && typeof window.presensiSwitchCamera === "function") {
      wFlip.addEventListener("click", function () {
        if (!webcamStream && !wVid.srcObject) return;
        setWebcamStatus("Mengganti kamera…");
        wFlip.disabled = true;
        window
          .presensiSwitchCamera(wVid)
          .then(function (stream) {
            webcamStream = stream;
            hideOverlay();
            syncOrtuFlipLabel();
            var label =
              typeof window.presensiFacingLabel === "function"
                ? window.presensiFacingLabel()
                : "kamera";
            setWebcamStatus("Kamera aktif (" + label + "). Atur posisi, lalu Rekam foto.");
          })
          .catch(function (err) {
            setWebcamStatus("Gagal ganti kamera: " + (err && err.message ? err.message : err));
          })
          .finally(function () {
            wFlip.disabled = false;
          });
      });
    }

    if (wStop && wVid && wStart && wCap) {
      wStop.addEventListener("click", function () {
        stopWebcam();
        if (typeof window.presensiStopWebcam === "function") {
          window.presensiStopWebcam(wVid);
        } else {
          wVid.srcObject = null;
        }
        showOverlay("Tekan «Mulai kamera» untuk menyalakan kembali");
        wStart.hidden = false;
        wStop.hidden = true;
        if (wFlip) wFlip.hidden = true;
        wCap.hidden = true;
        setWebcamStatus("");
      });
    }

    if (wCap && wVid && wCan) {
      wCap.addEventListener("click", function () {
        var vw = wVid.videoWidth;
        var vh = wVid.videoHeight;
        if (!vw || !vh) {
          alert("Video belum siap. Tunggu sebentar.");
          return;
        }
        wCan.width = vw;
        wCan.height = vh;
        var ctx = wCan.getContext("2d");
        var mirrored =
          typeof window.presensiGetFacingMode === "function" &&
          window.presensiGetFacingMode() === "user";
        if (mirrored) {
          ctx.translate(vw, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(wVid, 0, 0, vw, vh);
        var dataUrl = wCan.toDataURL("image/jpeg", 0.88);
        if (fotoSizeApprox(dataUrl) > MAX_FOTO_BYTES) {
          alert("Foto terlalu besar (maks. ±750 KB).");
          return;
        }
        setStatus(saveStatus, "Menyimpan foto…", false);
        wCap.disabled = true;
        applySaved(dataUrl)
          .then(function () {
            stopWebcam();
            wVid.srcObject = null;
          })
          .catch(handleSaveError)
          .finally(function () {
            wCap.disabled = false;
          });
      });
    }

    var hapus = root.querySelector("#ortu-foto-hapus");
    if (hapus) {
      hapus.addEventListener("click", function () {
        if (!confirm("Hapus foto wajah yang tersimpan?")) return;
        setStatus(saveStatus, "Menghapus foto…", false);
        window.OrtuApp.hapusFotoWajah(siswa)
          .then(function (saved) {
            Object.assign(siswa, saved);
            siswa.fotoWajah = "";
            siswa.hasFoto = false;
            setStatus(saveStatus, "Foto dihapus.", false);
            loadAndShowSaldo(document.getElementById("ortu-identity-root"), siswa, true);
            renderRekam(root, siswa);
          })
          .catch(handleSaveError);
      });
    }
  }

  function bindFaceTest(root, siswa) {
    var vid = root.querySelector("#ortu-face-video");
    var overlay = root.querySelector("#ortu-face-overlay");
    var startBtn = root.querySelector("#ortu-face-start");
    var stopBtn = root.querySelector("#ortu-face-stop");
    var statusEl = root.querySelector("#ortu-face-status");
    var listEl = root.querySelector("#ortu-face-list");
    if (!vid || !startBtn) return;

    function setFaceStatus(msg) {
      if (statusEl) statusEl.textContent = msg || "";
    }

    function showOverlay(text) {
      if (!overlay) return;
      overlay.hidden = false;
      overlay.style.display = "flex";
      if (text != null) overlay.textContent = text;
    }

    function hideOverlay() {
      if (!overlay) return;
      overlay.hidden = true;
      overlay.style.display = "none";
    }

    function renderSimilar(matches) {
      if (!listEl) return;
      if (!matches || !matches.length) {
        listEl.hidden = false;
        listEl.innerHTML = '<li class="ortu-face-list__empty">Tidak ada wajah yang mirip.</li>';
        return;
      }
      var selfNis = String((siswa && siswa.nis) || "").replace(/\D/g, "");
      var selfId = String((siswa && siswa.id) || "");
      listEl.hidden = false;
      listEl.innerHTML = matches
        .map(function (m, i) {
          var row = m.siswa || {};
          var nis = String(row.nis || "").replace(/\D/g, "");
          var mine = (selfNis && nis === selfNis) || (selfId && String(row.id || "") === selfId);
          var pct = Math.round(Math.max(0, Math.min(100, (1 - Number(m.distance || 1)) * 100)));
          return (
            '<li class="ortu-face-list__item' +
            (i === 0 ? " is-best" : "") +
            (mine ? " is-self" : "") +
            '">' +
            '<span class="ortu-face-list__rank">' +
            (i + 1) +
            "</span>" +
            '<span class="ortu-face-list__name">' +
            esc(row.nama || "Siswa") +
            (mine ? " · anak Anda" : "") +
            "</span>" +
            '<span class="ortu-face-list__pct">' +
            pct +
            "%</span>" +
            (nis ? '<span class="ortu-face-list__nis">NIS ' + esc(nis) + "</span>" : "") +
            "</li>"
          );
        })
        .join("");
    }

    function similarMatches(descriptor) {
      var hits = [];
      for (var i = 0; i < faceTestRefs.length; i++) {
        var ref = faceTestRefs[i];
        if (!ref || !ref.descriptor) continue;
        var d = faceapi.euclideanDistance(descriptor, ref.descriptor);
        if (d <= FACE_SIMILAR_MAX) hits.push({ siswa: ref.siswa, distance: d });
      }
      hits.sort(function (a, b) {
        return a.distance - b.distance;
      });
      return hits.slice(0, 8);
    }

    function ensureModels() {
      if (faceTestModelsReady && typeof faceapi !== "undefined") return Promise.resolve();
      if (typeof faceapi === "undefined") {
        return Promise.reject(new Error("Model wajah gagal dimuat. Periksa koneksi internet."));
      }
      setFaceStatus("Memuat model wajah…");
      return Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODEL_URL),
        faceapi.nets.ssdMobilenetv1.loadFromUri(FACE_MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(FACE_MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODEL_URL),
      ]).then(function () {
        faceTestModelsReady = true;
      });
    }

    function loadRefs(token) {
      faceTestRefs = [];
      faceTestRefsReady = false;
      if (!(window.FaceIndexCache && window.FaceIndexCache.syncFast && window.PresensiRekamService && window.PresensiRekamService.listFaceIndex)) {
        faceTestRefsReady = true;
        setFaceStatus("Data pembanding wajah tidak tersedia.");
        return Promise.resolve(0);
      }
      return window.FaceIndexCache.syncFast({
        concurrency: 4,
        shouldContinue: function () {
          return token === faceTestToken;
        },
        onRefs: function (refs) {
          if (token !== faceTestToken) return;
          faceTestRefs = (refs || []).slice();
          faceTestRefsReady = faceTestRefs.length > 0;
          if (faceTestRefsReady && faceTestStream) {
            setFaceStatus("Posisikan wajah. Nama yang mirip muncul di daftar.");
          }
        },
        onRef: function (ref) {
          if (token !== faceTestToken || !ref) return;
          faceTestRefs.push(ref);
          faceTestRefsReady = true;
          if (faceTestStream) {
            setFaceStatus("Posisikan wajah. Nama yang mirip muncul di daftar.");
          }
        },
      }).then(function (res) {
        if (token !== faceTestToken) return 0;
        if (res && res.refs) faceTestRefs = res.refs.slice();
        faceTestRefsReady = true;
        if (!faceTestRefs.length) {
          setFaceStatus("Scan berjalan. Belum ada foto pembanding.");
        } else if (faceTestStream) {
          setFaceStatus("Posisikan wajah. Nama yang mirip muncul di daftar.");
        }
        return faceTestRefs.length;
      });
    }

    function runFaceDetect() {
      if (!faceTestStream || faceTestBusy || !faceTestModelsReady || !faceTestRefsReady || !faceTestRefs.length) return;
      if (!vid || vid.readyState < 2) return;
      faceTestBusy = true;
      faceapi
        .detectSingleFace(vid, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.45 }))
        .withFaceLandmarks()
        .withFaceDescriptor()
        .then(function (res) {
          faceTestBusy = false;
          if (!faceTestStream) return;
          if (!res || !res.descriptor) {
            renderSimilar([]);
            return;
          }
          renderSimilar(similarMatches(res.descriptor));
        })
        .catch(function () {
          faceTestBusy = false;
        });
    }

    function startFaceTest() {
      if (typeof window.presensiOpenWebcam !== "function") {
        setFaceStatus("Kamera tidak tersedia di browser ini.");
        return;
      }
      var rekamVid = document.getElementById("ortu-webcam-video");
      if (webcamStream || (rekamVid && rekamVid.srcObject)) {
        if (typeof window.presensiStopWebcam === "function" && rekamVid) {
          window.presensiStopWebcam(rekamVid);
        }
        webcamStream = null;
      }
      stopFaceTest();
      var token = faceTestToken;
      showOverlay("Menyalakan kamera…");
      startBtn.disabled = true;
      ensureModels()
        .then(function () {
          if (token !== faceTestToken) return null;
          return window.presensiOpenWebcam(vid);
        })
        .then(function (stream) {
          if (!stream || token !== faceTestToken) return;
          faceTestStream = stream;
          hideOverlay();
          startBtn.hidden = true;
          if (stopBtn) stopBtn.hidden = false;
          setFaceStatus("Scan berjalan. Daftar nama yang mirip akan muncul.");
          faceTestTimer = window.setInterval(runFaceDetect, FACE_DETECT_MS);
          loadRefs(token).catch(function (err) {
            if (token !== faceTestToken) return;
            faceTestRefsReady = true;
            setFaceStatus((err && err.message) || "Gagal memuat data pembanding.");
          });
        })
        .catch(function (err) {
          if (token !== faceTestToken) return;
          stopFaceTest();
          showOverlay("Tekan «Mulai tes»");
          startBtn.hidden = false;
          if (stopBtn) stopBtn.hidden = true;
          setFaceStatus((err && err.message) || "Gagal memulai tes wajah.");
        })
        .finally(function () {
          startBtn.disabled = false;
        });
    }

    startBtn.addEventListener("click", startFaceTest);
    if (stopBtn) {
      stopBtn.addEventListener("click", function () {
        stopFaceTest();
        showOverlay("Tekan «Mulai tes»");
        startBtn.hidden = false;
        stopBtn.hidden = true;
        if (listEl) {
          listEl.hidden = true;
          listEl.innerHTML = "";
        }
        setFaceStatus("");
      });
    }
  }

  function renderRiwayatKantin(root, siswa) {
    if (!root || !siswa) return;

    var nisStr = String(siswa.nis || siswa.id || "").trim();
    var namaStr = String(siswa.nama || "Santri").trim();

    root.innerHTML =
      '<section class="ortu-tx-card">' +
      '<header class="ortu-tx-header">' +
        '<div class="ortu-tx-header__info">' +
          '<h3 class="ortu-tx-title">🛍️ Riwayat Belanja</h3>' +
          '<p class="ortu-tx-subtitle">' + esc(namaStr) + ' · NIS ' + esc(nisStr) + '</p>' +
        '</div>' +
        '<button type="button" class="ortu-btn-refresh" id="ortu-riwayat-refresh">' +
          '🔄 Segarkan' +
        '</button>' +
      '</header>' +

      '<div class="ortu-tx-kpi-row">' +
        '<div class="ortu-kpi-pill">' +
          '<div class="ortu-kpi-pill__label">TOTAL BELANJA</div>' +
          '<div class="ortu-kpi-pill__val" id="ortu-stat-count">0</div>' +
        '</div>' +
        '<div class="ortu-kpi-pill">' +
          '<div class="ortu-kpi-pill__label">NOMINAL</div>' +
          '<div class="ortu-kpi-pill__val" id="ortu-stat-total">Rp 0</div>' +
        '</div>' +
        '<div class="ortu-kpi-pill">' +
          '<div class="ortu-kpi-pill__label">TERAKHIR</div>' +
          '<div class="ortu-kpi-pill__val" id="ortu-stat-last">—</div>' +
        '</div>' +
      '</div>' +

      '<div class="ortu-tx-search-box">' +
        '<span class="ortu-tx-search-icon">🔍</span>' +
        '<input type="text" id="ortu-riwayat-search" class="ortu-tx-search-input" placeholder="Cari item / kantin / no. trx..." autocomplete="off" />' +
      '</div>' +

      '<div id="ortu-riwayat-list-state"></div>' +
      '</section>';

    var searchEl = root.querySelector("#ortu-riwayat-search");
    var refreshBtn = root.querySelector("#ortu-riwayat-refresh");
    var stateEl = root.querySelector("#ortu-riwayat-list-state");
    var statCount = root.querySelector("#ortu-stat-count");
    var statTotal = root.querySelector("#ortu-stat-total");
    var statLast = root.querySelector("#ortu-stat-last");

    function formatRupiah(val) {
      var n = parseInt(val, 10);
      return isNaN(n) ? "Rp 0" : "Rp " + n.toLocaleString("id-ID");
    }

    function formatDate(str) {
      if (!str) return "—";
      try {
        var d = new Date(str.replace(/-/g, "/"));
        if (isNaN(d.getTime())) return str;
        var months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
        var day = d.getDate();
        var month = months[d.getMonth()];
        var hour = String(d.getHours()).padStart(2, "0");
        var min = String(d.getMinutes()).padStart(2, "0");
        return day + " " + month + " " + d.getFullYear() + ", " + hour + "." + min;
      } catch (e) {
        return str;
      }
    }

    function formatDateShort(str) {
      if (!str) return "—";
      try {
        var d = new Date(str.replace(/-/g, "/"));
        if (isNaN(d.getTime())) return str;
        var months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
        var day = d.getDate();
        var month = months[d.getMonth()];
        var hour = String(d.getHours()).padStart(2, "0");
        var min = String(d.getMinutes()).padStart(2, "0");
        return day + " " + month + " " + hour + "." + min;
      } catch (e) {
        return str;
      }
    }

    function loadData(query) {
      if (!stateEl) return;
      stateEl.innerHTML =
        '<div style="padding: 1.5rem; text-align: center; color: var(--ink-muted);">' +
          '<div class="portal-riwayat__spinner" style="margin: 0 auto 0.5rem;"></div>' +
          '<p style="font-size: 0.82rem; margin: 0;">Memuat riwayat belanja kantin…</p>' +
        '</div>';

      var q = (query || "").trim();
      var base =
        window.OrtuApp && typeof window.OrtuApp.adminApi === "function"
          ? window.OrtuApp.adminApi("riwayat-belanja.php")
          : "https://face-raudhatuljannah.smartpayment.co.id/admin/api/riwayat-belanja.php";
      var url =
        base +
        "?nis=" +
        encodeURIComponent(nisStr) +
        "&custid=" +
        encodeURIComponent(siswa.id || "") +
        "&search=" +
        encodeURIComponent(q);

      fetch(url, { method: "GET", headers: { Accept: "application/json" } })
        .then(function (res) {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.json();
        })
        .then(function (res) {
          var datas = (res && res.datas) || [];
          if (!Array.isArray(datas) || datas.length === 0) {
            stateEl.innerHTML =
              '<div style="padding: 1.75rem 1rem; text-align: center; color: var(--ink-muted);">' +
                '<div style="font-size: 2rem; margin-bottom: 0.3rem;">🛍️</div>' +
                '<p style="font-weight:700; color:var(--ink); font-size: 0.88rem; margin: 0 0 0.25rem;">Belum Ada Riwayat Belanja</p>' +
                '<p style="font-size:0.78rem; margin:0;">Belum ada catatan transaksi kantin untuk santri ini.</p>' +
              '</div>';
            if (statCount) statCount.textContent = "0";
            if (statTotal) statTotal.textContent = "Rp 0";
            if (statLast) statLast.textContent = "—";
            return;
          }

          var totalNom = 0;
          var html = '<div class="ortu-tx-list">';

          for (var i = 0; i < datas.length; i++) {
            var row = datas[i];
            var nom = parseInt(row.BILLAM || row.Nominal || 0, 10);
            if (!isNaN(nom)) totalNom += nom;

            var itemName = row.KETERANGAN && row.KETERANGAN.trim() ? row.KETERANGAN.trim() : "Pembelian Kantin";
            var tellerName = row.Teller || row.KANTIN || "Kantin";
            var dateStr = formatDate(row.TanggalKeluar || row.TRXDATE);
            var trxNo = row.TRANSNO || "";

            html += '<div class="ortu-tx-item">' +
              '<div class="ortu-tx-item__left">' +
                '<div class="ortu-tx-item__icon">🍱</div>' +
                '<div class="ortu-tx-item__info">' +
                  '<div class="ortu-tx-item__name">' + esc(itemName) + '</div>' +
                  '<div class="ortu-tx-item__meta">🏫 ' + esc(tellerName) + ' · ' + esc(dateStr) + '</div>' +
                  (trxNo ? '<div class="ortu-tx-item__trxno">' + esc(trxNo) + '</div>' : '') +
                '</div>' +
              '</div>' +
              '<div class="ortu-tx-item__amount">- ' + formatRupiah(nom) + '</div>' +
            '</div>';
          }

          html += '</div>';
          stateEl.innerHTML = html;

          if (statCount) statCount.textContent = datas.length + "x";
          if (statTotal) statTotal.textContent = formatRupiah(totalNom);
          if (statLast) statLast.textContent = formatDateShort(datas[0].TanggalKeluar || datas[0].TRXDATE);
        })
        .catch(function (err) {
          stateEl.innerHTML =
            '<div style="padding: 1.25rem 1rem; text-align: center; color: var(--danger);">' +
              '<p style="font-weight:600; font-size: 0.82rem; margin: 0 0 0.5rem;">⚠️ Gagal memuat data: ' + esc(err.message) + '</p>' +
              '<button type="button" class="ortu-btn ortu-btn--ghost" id="ortu-riwayat-retry" style="font-size: 0.78rem; min-height:30px; padding:0 0.6rem;">Coba Lagi</button>' +
            '</div>';
          var retry = stateEl.querySelector("#ortu-riwayat-retry");
          if (retry) {
            retry.onclick = function () { loadData(searchEl ? searchEl.value : ""); };
          }
        });
    }

    var searchTimer = null;
    if (searchEl) {
      searchEl.addEventListener("input", function () {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(function () {
          loadData(searchEl.value);
        }, 300);
      });
    }

    if (refreshBtn) {
      refreshBtn.addEventListener("click", function () {
        loadData(searchEl ? searchEl.value : "");
      });
    }

    loadData("");
  }

  function initDashboard() {
    var siswa = window.OrtuApp.requireSession();
    if (!siswa) return;

    var identityRoot = document.getElementById("ortu-identity-root");
    var berandaRoot = document.getElementById("ortu-beranda-root");
    var rekamRoot = document.getElementById("ortu-rekam-root");
    var riwayatRoot = document.getElementById("ortu-riwayat-root");
    var topupRoot = document.getElementById("ortu-topup-root");
    var frame = document.getElementById("ortu-dashboard-frame");
    if (!identityRoot || !rekamRoot) return;

    var siswaRef = { current: siswa };
    bindTopupModal(siswaRef);

    if (frame && window.PresensiLoading) {
      window.PresensiLoading.show(frame, "Memuat data siswa…");
    }

    renderIdentity(identityRoot, siswa, { loading: true, saldo: null, error: "" });
    if (berandaRoot) renderBeranda(berandaRoot, siswa);
    renderRekam(rekamRoot, siswa);
    if (riwayatRoot) {
      renderRiwayatKantin(riwayatRoot, siswa);
    }
    if (topupRoot) {
      renderTopupHistory(topupRoot, siswa);
    }
    loadAndShowSaldo(identityRoot, siswa, false);

    function setActiveTab(target) {
      var tabs = ["beranda", "rekam", "riwayat", "topup"];
      tabs.forEach(function (name) {
        var btn = document.getElementById("ortu-btn-tab-" + name);
        var pane = document.getElementById("ortu-tab-content-" + name);
        var on = name === target;
        if (btn) btn.classList.toggle("ortu-nav-btn--active", on);
        if (pane) pane.classList.toggle("ortu-tab-pane--active", on);
      });
      if (target !== "rekam") stopWebcam();
      if (target === "topup" && topupRoot && siswaRef.current) {
        renderTopupHistory(topupRoot, siswaRef.current);
      }
      if (target === "beranda" && berandaRoot && siswaRef.current) {
        renderBeranda(berandaRoot, siswaRef.current);
      }
    }

    function initTabNavigation() {
      document.querySelectorAll(".ortu-nav-btn[data-target]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          setActiveTab(btn.getAttribute("data-target") || "beranda");
        });
      });
    }

    initTabNavigation();
    setActiveTab("beranda");

    var logoutBtn = document.getElementById("ortu-logout");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", function () {
        stopWebcam();
        window.OrtuApp.clearSession();
        if (window.OrtuApp.goPortal) {
          window.OrtuApp.goPortal();
        } else {
          location.replace("https://raudhatuljannah.smartpayment.co.id/portal");
        }
      });
    }

    window.OrtuApp.refreshSiswa()
      .then(function (fresh) {
        siswaRef.current = fresh;
        renderIdentity(identityRoot, fresh, { loading: true, saldo: null, error: "" });
        if (berandaRoot) renderBeranda(berandaRoot, fresh);
        renderRekam(rekamRoot, fresh);
        if (riwayatRoot) {
          renderRiwayatKantin(riwayatRoot, fresh);
        }
        if (topupRoot) {
          renderTopupHistory(topupRoot, fresh);
        }
        return loadAndShowSaldo(identityRoot, fresh, false);
      })
      .catch(function () {})
      .finally(function () {
        if (frame && window.PresensiLoading) {
          window.PresensiLoading.hide(frame);
        }
      });
  }

  function initLogin() {
    var form = document.getElementById("ortu-login-form");
    if (!form) return;

    if (window.OrtuApp.loadSession()) {
      location.replace("dashboard.html");
      return;
    }

    var errEl = document.getElementById("ortu-login-error");
    var submitBtn = document.getElementById("ortu-login-submit");
    var loginCard = document.getElementById("ortu-login-card");
    var nisInput = document.getElementById("ortu-nis");
    var passInput = document.getElementById("ortu-password");
    var toggleBtn = document.getElementById("ortu-password-toggle");
    var typedPassword = "";

    // Buang "titik palsu" autofill Chrome agar user ketik password sungguhan.
    if (passInput) {
      passInput.value = "";
      passInput.setAttribute("readonly", "readonly");
      var unlockPass = function () {
        passInput.removeAttribute("readonly");
      };
      passInput.addEventListener("focus", unlockPass);
      passInput.addEventListener("pointerdown", unlockPass);
      ["input", "change", "keyup", "paste"].forEach(function (evt) {
        passInput.addEventListener(evt, function () {
          typedPassword = String(passInput.value || "");
        });
      });
    }

    if (toggleBtn && passInput) {
      toggleBtn.addEventListener("click", function () {
        var show = passInput.type === "password";
        passInput.type = show ? "text" : "password";
        toggleBtn.textContent = show ? "Sembunyi" : "Lihat";
        passInput.focus();
      });
    }

    function readLoginFields() {
      var nis = nisInput ? String(nisInput.value || "") : "";
      var password = passInput ? String(passInput.value || "") : "";
      if (!password && typedPassword) password = typedPassword;
      try {
        var fd = new FormData(form);
        if (!nis) nis = String(fd.get("nis") || "");
        if (!password) password = String(fd.get("password") || "");
      } catch (e) {}
      return {
        nis: nis.trim().replace(/\s+/g, ""),
        password: password,
      };
    }

    function showLoginError(msg) {
      if (!errEl) return;
      errEl.hidden = false;
      errEl.textContent = msg;
    }

    function doLogin(fields) {
      if (errEl) {
        errEl.hidden = true;
        errEl.textContent = "";
      }
      if (!fields.nis) {
        showLoginError("NIS wajib diisi.");
        if (nisInput) nisInput.focus();
        return;
      }
      if (!fields.password) {
        showLoginError("Password masih kosong. Klik kolom Password, ketik manual, lalu tekan Masuk.");
        if (passInput) {
          passInput.removeAttribute("readonly");
          passInput.value = "";
          typedPassword = "";
          passInput.focus();
        }
        return;
      }
      if (submitBtn) submitBtn.disabled = true;
      if (loginCard && window.PresensiLoading) {
        window.PresensiLoading.show(loginCard, "Memverifikasi akun…");
      }
      window.OrtuApp.loginByNis(fields.nis, fields.password)
        .then(function () {
          location.replace("dashboard.html");
        })
        .catch(function (err) {
          showLoginError(err && err.message ? err.message : "Login gagal");
        })
        .finally(function () {
          if (submitBtn) submitBtn.disabled = false;
          if (loginCard && window.PresensiLoading) {
            window.PresensiLoading.hide(loginCard);
          }
        });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (passInput) passInput.removeAttribute("readonly");
      doLogin(readLoginFields());
    });
  }

  window.addEventListener("pagehide", stopWebcam);

  if (document.body && document.body.dataset.ortuPage === "login") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initLogin);
    } else {
      initLogin();
    }
  }

  if (document.body && document.body.dataset.ortuPage === "dashboard") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initDashboard);
    } else {
      initDashboard();
    }
  }
})();
