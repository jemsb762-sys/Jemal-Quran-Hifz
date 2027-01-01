/* Jemal Quran: Auto Scroll Khatam */
(function () {
  "use strict";
  const KEY = "jemal_autoscroll_speed";
  let speed = Number(localStorage.getItem(KEY)) || 20; // px በሰከንድ
  let on = false, raf = 0, last = 0, carry = 0, touching = false, turning = null, wake = null;

  const bar = document.createElement("div");
  bar.style.cssText = "position:fixed;left:12px;bottom:calc(150px + env(safe-area-inset-bottom));z-index:39;display:flex;gap:6px;align-items:center;background:#0f5c4a;color:#fff;border:2px solid #e6b84a;border-radius:999px;padding:6px 10px;font-weight:700;font-size:14px";
  const btn = (label, fn) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = "padding:6px 9px;font-weight:700";
    b.onclick = fn;
    return b;
  };
  const main = btn("▶ Auto Khatam", () => (on ? stop() : start()));
  const slow = btn("−", () => setSpeed(-5));
  const fast = btn("+", () => setSpeed(5));
  const info = document.createElement("span");
  bar.append(main, slow, info, fast);

  function paint() {
    main.textContent = on ? "⏸ አቁም" : "▶ Auto Khatam";
    slow.hidden = fast.hidden = info.hidden = !on;
    info.textContent = `ፍጥነት ${speed / 5} · ${state.mushafPage}/604`;
  }
  function setSpeed(d) {
    speed = Math.min(100, Math.max(5, speed + d));
    localStorage.setItem(KEY, speed);
    paint();
  }
  function keepAwake() {
    navigator.wakeLock?.request("screen").then((l) => { wake = l; if (!on) l.release(); }).catch(() => {});
  }
  function start() {
    on = true; last = 0; carry = 0; turning = null;
    if (state.view !== "read" || state.readMode !== "mushaf") {
      state.view = "read";
      state.readMode = "mushaf";
      turn(state.mushafPage);
    }
    keepAwake(); paint();
    raf = requestAnimationFrame(tick);
  }
  function stop(msg) {
    on = false; cancelAnimationFrame(raf);
    wake?.release().catch(() => {}); wake = null;
    paint();
    if (msg) showToast(msg);
  }
  function turn(page) {
    turning = { old: document.getElementById("mushafPaperSheet"), at: performance.now(), ready: 0 };
    goToMushafPage(page);
  }
  function tick(t) {
    if (!on) return;
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
    last = t;
    if (state.view !== "read" || state.readMode !== "mushaf") return stop();
    const sheet = document.getElementById("mushafPaperSheet");
    if (turning) {
      if (sheet && sheet !== turning.old) {
        turning.ready = turning.ready || t;
        if (t - turning.ready > 2000) { turning = null; paint(); }
      } else if (t - turning.at > 20000) {
        return stop("ገጹ አልተከፈተም። ኢንተርኔት ያረጋግጡ።");
      }
    } else if (sheet && !touching) {
      if (sheet.getBoundingClientRect().bottom <= window.innerHeight - 90) {
        if (state.mushafPage >= 604) return stop("ማሻአላህ! ኸትሙን ጨርሰዋል።");
        turn(state.mushafPage + 1);
      } else {
        carry += speed * dt;
        const px = Math.floor(carry);
        if (px) { window.scrollBy(0, px); carry -= px; }
      }
    }
    raf = requestAnimationFrame(tick);
  }

  addEventListener("touchstart", (e) => { if (!bar.contains(e.target)) touching = true; }, { passive: true });
  addEventListener("touchend", () => (touching = false), { passive: true });
  addEventListener("touchcancel", () => (touching = false), { passive: true });
  document.addEventListener("visibilitychange", () => { if (document.hidden && on) stop(); });
  document.body.appendChild(bar);
  paint();
})();
