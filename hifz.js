/* Jemal Quran — ሒፍዝ: በድምፅ እየተከታተለ ስህተት ሲኖር የሚያስቆም (v33 — የድምፅና የምላስ አነጣጠቅ ማጣሪያ የተሻሻለ) */
(function () {
  "use strict";
  const SR = typeof window !== "undefined" && (window.SpeechRecognition || window.webkitSpeechRecognition);

  /* ---------- የዐረብኛ ቃላት ማመሳሰል (ሐረካት አይታዩም) ---------- */
  function norm(w) {
    return String(w)
      .replace(/\u0648\u0670/g, "\u0627")                  // وٰ (الصلوة)
      .replace(/\u0649\u0670(?=[\u064B-\u065F\u06D6-\u06ED]*[\u0621-\u064A])/g, "\u0627") // التورىة
      .replace(/\u06E7/g, "\u064A")                        // ۧ
      .replace(/[^\u0621-\u064A\u0671]/g, "")              // ምልክቶች በሙሉ
      .replace(/\u0640/g, "")
      .replace(/[\u0624]/g, "\u0648")
      .replace(/[\u0626\u0649]/g, "\u064A")
      .replace(/\u0629/g, "\u0647")
      .replace(/[\u0621\u0622\u0623\u0625\u0627\u0671]/g, ""); // አሊፍ/ሐምዛ
  }

  /* ለተለያዩ ሰዎች ድምፅና ምላስ አነጣጠቅ (Phonetic / Makharij normalization) */
  function phonetic(s) {
    return String(s || "")
      .replace(/ذ/g, "ز")
      .replace(/ظ/g, "ض")
      .replace(/ث/g, "س")
      .replace(/ص/g, "س")
      .replace(/ط/g, "ت")
      .replace(/ق/g, "ك")
      .replace(/ض/g, "د")
      .replace(/ح/g, "ه");
  }

  /* Levenshtein ተመሳሳይነት (0..1) */
  function sim(a, b) {
    if (!a && !b) return 1;
    if (!a || !b) return 0;
    if (a === b) return 1;
    const m = a.length, n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return 1 - dp[m][n] / Math.max(m, n);
  }

  // ሱራ የሚከፍቱ ፊደላት በስማቸው ይነበባሉ
  const NAMES = { "الم": "الف لام ميم", "المص": "الف لام ميم صاد", "الر": "الف لام را", "المر": "الف لام ميم را",
    "كهيعص": "كاف ها يا عين صاد", "طه": "طا ها", "طسم": "طا سين ميم", "طس": "طا سين", "يس": "يا سين",
    "ص": "صاد", "حم": "حا ميم", "عسق": "عين سين قاف", "ق": "قاف", "ن": "نون" };

  function makeWords(verses) {
    const out = [];
    verses.forEach((v) => {
      v.ar.split(/\s+/).forEach((t) => {
        const n = norm(t);
        if (!n && !/[\u0621-\u064A]/.test(t)) return;       // የማቆሚያ ምልክቶች
        const bare = t.replace(/[^\u0621-\u064A\u0671]/g, "").replace(/\u0671/g, "\u0627");
        const alts = [n];
        if (/\u0653/.test(t) || bare === "طه" || bare === "يس") {
          if (NAMES[bare]) alts.push(NAMES[bare].split(" ").map(norm).join(""));
        }
        out.push({ t, ayah: v.ayah, alts, ph: alts.map(phonetic) });
      });
    });
    return out;
  }

  /* h: [{w, raw, final}] — ከ start ጀምሮ የተሰማውን ከትክክለኛው ጋር ያነፃፅራል */
  function align(words, start, h, strict = false) {
    let i = start, j = 0;
    const thr = strict ? 0.85 : 0.65;
    const exactMatch = (k, s) => k < words.length && words[k].alts.includes(s);
    const fuzzyMatch = (k, s) => {
      if (k >= words.length || !s) return false;
      if (words[k].alts.includes(s)) return true;
      const ps = phonetic(s);
      for (let x = 0; x < words[k].alts.length; x++) {
        const exp = words[k].alts[x];
        const pexp = words[k].ph ? words[k].ph[x] : phonetic(exp);
        if (exp.length <= 2) {
          if (!strict && pexp === ps) return true;
          continue;
        }
        if (sim(exp, s) >= thr) return true;
        if (!strict && sim(pexp, ps) >= 0.72) return true;
      }
      return false;
    };

    const is = (k, s) => (strict ? exactMatch(k, s) : fuzzyMatch(k, s));

    while (j < h.length && i < words.length) {
      const a = h[j].w;
      if (!a) { j++; continue; }
      if (is(i, a)) { i++; j++; continue; }
      // ፊደላት በስም (አሊፍ ላም ሚም) ወይም "يا أيها" ተከፍሎ ሲሰማ
      let joined = a, used = 0;
      for (let k = 1; k < 5 && j + k < h.length; k++) {
        joined += h[j + k].w;
        if (is(i, joined)) { used = k + 1; break; }
      }
      if (used) { i++; j += used; continue; }
      if (i + 1 < words.length && is(i, a.slice(0, words[i].alts[0].length)) && words[i].alts[0] + words[i + 1].alts[0] === a) { i += 2; j++; continue; }
      if (i + 1 < words.length && !strict && sim(phonetic(words[i].alts[0] + words[i + 1].alts[0]), phonetic(a)) >= 0.78) { i += 2; j++; continue; }
      // ወደ ኋላ ተመልሶ መድገም ስህተት አይደለም
      let back = false;
      for (let k = Math.max(0, i - 6); k < i; k++) if (is(k, a)) { back = true; break; }
      if (back) { j++; continue; }
      // ገና ተናግሮ ያልጨረሰ ቃል ከሆነ እንጠብቅ
      if (!h[j].final && h.length - j < 3) break;
      const skipped = is(i + 1, a) || is(i + 2, a);
      return { pos: i, error: { heard: h[j].raw || a, skipped } };
    }
    return { pos: i, error: null };
  }

  if (typeof module !== "undefined") { module.exports = { norm, phonetic, sim, makeWords, align }; return; }

  /* ---------- ገጹ ---------- */
  let words = [], pos = 0, base = 0, rec = null, listening = false, stopped = null, mistakes = 0, surah = 1, peek = -1, actx = null, loadId = 0, wake = null;
  const HZ_PREF_KEY = "jemal_hifz_alert_prefs_v1";
  let alertPrefs = { sound: true, vibrate: true, strict: false, lang: "ar-SA" };
  let matchedWords = 0, totalWords = 0, lastConfidence = null;
  const PROGRESS_KEY = "jemal_hifz_progress_v2";
  let progressLog = {};
  try { progressLog = JSON.parse(localStorage.getItem(PROGRESS_KEY) || "{}"); } catch (e) { progressLog = {}; }
  function saveProgress() {
    try {
      progressLog[surah] = { ayah: words[Math.min(pos, words.length - 1)]?.ayah || 1, matchedWords, totalWords, mistakes, updatedAt: Date.now() };
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(progressLog));
    } catch (e) {}
  }
  function updateStats() {
    const el = $("hzStats");
    if (!el) return;
    const pct = totalWords ? Math.min(100, Math.round(matchedWords / totalWords * 100)) : 0;
    el.innerHTML = `<div class="hz-statline"><b>የተከታተሉ ቃላት</b><span>${matchedWords} / ${totalWords}</span></div>
      <div class="hz-track"><i style="width:${pct}%"></i></div>
      <small>እድገት ${pct}% · ስህተቶች ${mistakes} · ${lastConfidence === null ? "የድምፅ እርግጠኝነት አልተገኘም" : "ASR confidence " + Math.round(lastConfidence * 100) + "%"}</small>`;
  }
  try { const saved = localStorage.getItem(HZ_PREF_KEY); if (saved) alertPrefs = { ...alertPrefs, ...JSON.parse(saved) }; } catch (e) {}
  function saveAlertPrefs() { try { localStorage.setItem(HZ_PREF_KEY, JSON.stringify(alertPrefs)); } catch (e) {} }
  const $ = (id) => document.getElementById(id);

  const css = `
  #hzFab{position:fixed;right:14px;bottom:calc(150px + env(safe-area-inset-bottom));z-index:39;background:#0f5c4a;color:#fff6dc;border:2px solid #e6b84a;border-radius:999px;padding:12px 18px;font-weight:700;box-shadow:0 6px 18px rgba(0,0,0,.3)}
  #hz{position:fixed;inset:0;z-index:60;background:var(--bg);color:var(--tx);display:none;flex-direction:column;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
  #hz.on{display:flex}
  #hz header,#hz footer{display:flex;gap:8px;align-items:center;padding:10px 12px;background:var(--sf);flex-wrap:wrap}
  #hz select,#hz input{background:var(--bg);color:var(--tx);border:1px solid var(--ln);border-radius:10px;padding:8px;font-size:15px}
  #hz select{flex:1;min-width:0} #hz input{width:64px}
  #hz button{border:1px solid var(--ln);background:var(--sf);color:var(--tx);border-radius:12px;padding:10px 12px;font-weight:600}
  #hzText{flex:1;overflow:auto;padding:18px 14px;direction:rtl;text-align:right;font-family:'Amiri Quran','Amiri',serif;font-size:30px;line-height:2.3}
  .hzw{display:inline-block;margin:0 3px;border-radius:8px}
  .hzw.hide{color:transparent;border-bottom:2px dashed var(--ln)}
  .hzw.now{border-bottom:3px solid var(--gd)}
  .hzw.bad{background:rgba(220,38,38,.2);border-bottom:3px solid #dc2626}
  .hzn{color:var(--gd);font-size:.7em;margin:0 4px}
  #hzMsg{padding:10px 14px;text-align:center;font-size:15px}
  #hzStats{padding:8px 14px;background:var(--sf);font-size:13px}
  .hz-statline{display:flex;justify-content:space-between;gap:8px}
  .hz-track{height:7px;background:var(--ln);border-radius:9px;overflow:hidden;margin:6px 0}
  .hz-track i{display:block;height:100%;background:#0f9b72;border-radius:9px}
  #hzStats small{opacity:.8}
  #hzLang{max-width:140px;font-size:13px!important}
  #hzMsg.bad{background:#b91c1c;color:#fff}
  #hzMsg .hzrow{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:8px}
  #hz footer{justify-content:center}
  #hzMic{background:#0f5c4a!important;color:#fff!important;min-width:150px}
  #hzMic.live{background:#b91c1c!important}
  #hzNabr{background:#6b4b12!important;color:#fff!important;border-color:#d7ad45!important}
  #hzNabr.live{background:#b91c1c!important}
  #hzNabrStatus{font-size:12px;opacity:.85;text-align:center;padding:4px 10px}
  @keyframes hzShake{0%,100%{transform:translateX(0)}20%{transform:translateX(-6px)}40%{transform:translateX(6px)}60%{transform:translateX(-4px)}80%{transform:translateX(4px)}}
  .hzw.bad{animation:hzShake .32s ease-in-out;outline:2px solid #dc2626}
  #hzMsg.bad{animation:hzShake .28s ease-in-out}
  .hz-toggle{font-size:13px;padding:6px 10px!important}
  .hz-toggle.off{opacity:.5;text-decoration:line-through}`;


  /* ---------- Nabr AI live recitation (server-side API-key proxy) ---------- */
  let nabrSocket = null, nabrRecording = false, nabrStream = null, nabrContext = null, nabrProcessor = null, nabrSource = null;
  let nabrPending = [], nabrSessionReady = false, nabrConfirmed = 0, nabrMistakes = 0;
  function nabrStatus(t, bad) { const e = $("hzNabrStatus"); if (e) { e.textContent = "Nabr AI: " + t; e.style.color = bad ? "#dc2626" : "inherit"; } }
  function pcmWav(samples) {
    const b = new ArrayBuffer(44 + samples.length * 2), v = new DataView(b);
    const put = (o, t) => { for (let i=0;i<t.length;i++) v.setUint8(o+i,t.charCodeAt(i)); };
    put(0,"RIFF"); v.setUint32(4,36+samples.length*2,true); put(8,"WAVE"); put(12,"fmt ");
    v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,1,true); v.setUint32(24,16000,true);
    v.setUint32(28,32000,true); v.setUint16(32,2,true); v.setUint16(34,16,true); put(36,"data");
    v.setUint32(40,samples.length*2,true); new Int16Array(b,44).set(samples); return new Uint8Array(b);
  }
  function nabrWordIndex(chapter, verse, word) {
    if (chapter !== surah) return -1;
    let n = 0;
    for (let i=0;i<words.length;i++) {
      if (words[i].ayah < verse) continue;
      if (words[i].ayah > verse) break;
      n++;
      if (n === word) return i;
    }
    return -1;
  }
  function nabrShowResult(m) {
    const confirmed = m.confirmed_words || [], skipped = m.skipped_words || [], subs = m.substituted_words || [];
    const taj = m.tajweed_mistakes || [], letters = m.letter_mistakes || [];
    nabrConfirmed += confirmed.length;
    nabrMistakes += skipped.length + subs.length + taj.length + letters.length;
    const ix = nabrWordIndex(m.chapter_index || surah, m.verse_index, m.word_index);
    if (ix >= 0) { pos = Math.max(pos, Math.min(words.length, ix)); matchedWords = Math.max(matchedWords, nabrConfirmed); totalWords = Math.max(totalWords, words.length); saveProgress(); paint(); updateStats(); }
    const messages = [];
    skipped.forEach(x => messages.push(`የተዘለለ ቃል · ሱራ ${x.chapter}, አያ ${x.verse}, ቃል ${x.word}`));
    subs.forEach(x => messages.push(x.message || `የተተካ ቃል · አያ ${x.verse}`));
    taj.forEach(x => messages.push("ተጅዊድ: " + (x.message || x.error_code || "ስህተት")));
    letters.forEach(x => messages.push("አነጋገር: " + (x.message || x.error_code || "ስህተት")));
    if (messages.length) { mistakes += messages.length; say(messages.slice(0,5).join(" · "), true); buzz(); }
    else if (m.searching) say("በቁርአን ውስጥ የሚያነቡትን ቦታ እየፈለግሁ ነው…");
    else say(`AI እየተከታተለ ነው · የተረጋገጡ ቃላት ${nabrConfirmed} · ስህተቶች ${nabrMistakes}`);
    updateStats();
  }
  async function startNabr() {
    if (!window.MessagePack || !window.MessagePack.encode || !window.MessagePack.decode) { nabrStatus("MessagePack ሊጫን አልቻለም፤ ኢንተርኔት ያረጋግጡ።", true); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.WebSocket) { nabrStatus("ይህ ብሮውዘር ማይክሮፎን/WebSocket አይደግፍም።", true); return; }
    try {
      nabrStatus("ከNabr AI ጋር በመገናኘት ላይ…");
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(`${proto}//${location.host}/api/nabr?lang=en&audio_format=wav`);
      socket.binaryType = "arraybuffer"; nabrSocket = socket;
      socket.onmessage = async (ev) => {
        try {
          const m = window.MessagePack.decode(new Uint8Array(ev.data));
          if (m.event === "QRC_CLIENT_CONNECTED") {
            socket.send(window.MessagePack.encode({method:"START_TILAWA_SESSION", chapter_index:surah, verse_index:(words[pos]?.ayah || 1), word_index:1, hafz_level:1, tajweed_level:1}));
          } else if (m.event === "TILAWA_SESSION_STARTED") {
            if (m.exit_code !== 6) { nabrStatus("جلسة التلاوة لم تبدأ (code " + m.exit_code + ")", true); stopNabr(); return; }
            nabrSessionReady = true; await beginNabrMic();
          } else if (m.event === "TILAWA_RESULT") nabrShowResult(m);
          else if (m.event === "QRC_ERROR") nabrStatus(m.message || m.code || "Nabr error", true);
          else if (m.event === "TILAWA_SESSION_ENDED") nabrStatus("የንባብ ክፍለ ጊዜ ተጠናቋል።");
        } catch (e) { console.warn("Nabr message error", e); }
      };
      socket.onopen = () => nabrStatus("የVercel Proxy ግንኙነት ተመስርቷል፤ Qurani.ai እየተገናኘ ነው…");
      socket.onerror = () => nabrStatus("WebSocket ግንኙነት አልተሳካም፤ Vercel Function/Access Code ያረጋግጡ።", true);
      socket.onclose = (ev) => {
        if (nabrSocket !== socket) return;
        if (nabrRecording) stopNabr(false);
        nabrStatus("ግንኙነቱ ተዘግቷል (code " + ev.code + ")" + (ev.reason ? ": " + ev.reason : ""), true);
      };
    } catch (e) { nabrStatus("Nabr ማገናኘት አልተቻለም: " + e.message, true); stopNabr(); }
  }
  async function beginNabrMic() {
    nabrStream = await navigator.mediaDevices.getUserMedia({audio:{channelCount:1, sampleRate:16000, echoCancellation:true, noiseSuppression:true, autoGainControl:true}});
    nabrContext = new (window.AudioContext || window.webkitAudioContext)({sampleRate:16000});
    if (nabrContext.sampleRate !== 16000) throw new Error("Audio sample rate 16 kHz አልተደገፈም");
    nabrSource = nabrContext.createMediaStreamSource(nabrStream);
    nabrProcessor = nabrContext.createScriptProcessor(4096,1,1); nabrPending=[];
    const mute=nabrContext.createGain(); mute.gain.value=0;
    nabrProcessor.onaudioprocess=(ev)=>{
      if (!nabrRecording || !nabrSessionReady || nabrSocket?.readyState!==WebSocket.OPEN) return;
      const a=ev.inputBuffer.getChannelData(0);
      for(let i=0;i<a.length;i++){const x=Math.max(-1,Math.min(1,a[i]));nabrPending.push(x<0?x*32768:x*32767);}
      while(nabrPending.length>=3200){const frame=Int16Array.from(nabrPending.splice(0,3200));nabrSocket.send(window.MessagePack.encode({method:"CHECK_TILAWA_AUDIO",audio:pcmWav(frame),client_sent_at_ms:Date.now()}));}
    };
    nabrSource.connect(nabrProcessor); nabrProcessor.connect(mute); mute.connect(nabrContext.destination);
    nabrRecording=true; $("hzNabr").classList.add("live"); $("hzNabr").textContent="⏹ Nabr አቁም"; nabrStatus("በቀጥታ እየሰማ ነው…");
  }
  function stopNabr(sendReset=true) {
    nabrRecording=false; nabrSessionReady=false;
    try { if(sendReset && nabrSocket?.readyState===WebSocket.OPEN) nabrSocket.send(window.MessagePack.encode({method:"RESET_TILAWA_SESSION"})); } catch(e){}
    try { nabrProcessor?.disconnect(); nabrSource?.disconnect(); } catch(e){}
    try { nabrStream?.getTracks().forEach(t=>t.stop()); } catch(e){}
    try { nabrContext?.close(); } catch(e){}
    nabrProcessor=null; nabrSource=null; nabrStream=null; nabrContext=null; nabrPending=[];
    if (nabrSocket) { const s=nabrSocket; nabrSocket=null; try{s.close();}catch(e){} }
    const b=$("hzNabr"); if(b){b.classList.remove("live");b.textContent="✨ Nabr AI Live";}
    if ($("hzNabrStatus")) nabrStatus("ቆሟል");
  }

  function build() {
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    const fab = document.createElement("button"); fab.id = "hzFab"; fab.textContent = "🎙 ሒፍዝ"; fab.onclick = open;
    const el = document.createElement("div"); el.id = "hz";
    el.innerHTML = `<header><button id="hzX" aria-label="ዝጋ">✕</button><select id="hzSurah"></select><select id="hzLang" aria-label="የድምፅ ቋንቋ"><option value="ar-SA">Arabic</option><option value="ar-EG">Arabic (Egypt)</option><option value="en-US">English</option></select>
      <span>ከአያ</span><input id="hzFrom" type="number" min="1" value="1" inputmode="numeric"></header>
      <div id="hzMsg"></div><div id="hzText"></div>
      <div id="hzNabrStatus">Nabr AI: የተዘጋጀ የAI ድምፅ ክትትል</div><footer><button id="hzHint">💡 ፍንጭ</button><button id="hzMic">🎙 ጀምር</button><button id="hzNabr">✨ Nabr AI Live</button><button id="hzReset">↺ ከመጀመሪያ</button><button id="hzMode" class="hz-toggle" title="የድምፅ ማጣሪያ ሁነታ">🎯 ተለዋዋጭ</button><button id="hzSnd" class="hz-toggle" title="የስህተት ድምፅ">🔔 ድምፅ</button><button id="hzVib" class="hz-toggle" title="Vibration">📳 ንዝረት</button></footer>`;
    document.body.append(fab, el);
    $("hzX").onclick = close;
    $("hzSurah").onchange = (e) => { $("hzFrom").value = 1; load(Number(e.target.value), 1); };
    $("hzLang").value = alertPrefs.lang;
    $("hzLang").onchange = (e) => { alertPrefs.lang = e.target.value; saveAlertPrefs(); if (listening) { pause(); listen(); } };
    $("hzFrom").onchange = () => load(surah, Number($("hzFrom").value) || 1);
    $("hzMic").onclick = () => (listening ? pause() : listen());
    $("hzNabr").onclick = () => (nabrRecording ? stopNabr() : startNabr());
    $("hzHint").onclick = () => { peek = pos; paint(); };
    $("hzReset").onclick = () => load(surah, Number($("hzFrom").value) || 1);
    const syncToggles = () => {
      $("hzMode").textContent = alertPrefs.strict ? "🎯 ጥብቅ" : "🎯 ተለዋዋጭ";
      $("hzMode").classList.toggle("off", !alertPrefs.strict);
      $("hzSnd").classList.toggle("off", !alertPrefs.sound);
      $("hzSnd").textContent = alertPrefs.sound ? "🔔 ድምፅ" : "🔕 ድምፅ";
      $("hzVib").classList.toggle("off", !alertPrefs.vibrate);
    };
    $("hzMode").onclick = () => { alertPrefs.strict = !alertPrefs.strict; saveAlertPrefs(); syncToggles(); };
    $("hzSnd").onclick = () => { alertPrefs.sound = !alertPrefs.sound; saveAlertPrefs(); syncToggles(); if (alertPrefs.sound) buzz(true); };
    $("hzVib").onclick = () => { alertPrefs.vibrate = !alertPrefs.vibrate; saveAlertPrefs(); syncToggles(); if (alertPrefs.vibrate && navigator.vibrate) try { navigator.vibrate(100); } catch (e) {} };
    syncToggles();
    document.addEventListener("visibilitychange", () => { if (document.hidden && listening) pause(); });
  }

  function open() {
    $("hzSurah").innerHTML = state.chapters.map((c) => `<option value="${c.id}">${c.id}. ${c.name_simple} — ${c.name_arabic}</option>`).join("");
    if (typeof audioEl !== "undefined") audioEl.pause();
    $("hz").classList.add("on");
    const s = state.view === "read" ? state.currentSurah : surah;
    $("hzSurah").value = s;
    load(s, Number($("hzFrom").value) || 1);
  }
  function close() { pause(); stopNabr(); audioEl.pause(); $("hz").classList.remove("on"); }

  async function load(s, from) {
    pause(); stopNabr(); surah = s; words = []; pos = 0; stopped = null; mistakes = 0; peek = -1;
    const id = ++loadId;
    $("hzText").textContent = ""; say("በመጫን ላይ…");
    try {
      const data = await loadSurahVerses(s);
      if (id !== loadId) return;
      from = Math.min(Math.max(1, from), data.verses.length);
      $("hzFrom").value = from;
      words = makeWords(data.verses.filter((v) => v.ayah >= from));
      paint();
      say(SR ? "«ጀምር» ይንኩና በቃልዎ ይቅሩ። የቋንቋ አማራጩን ከላይ ይቀይሩ።" : "ይህ ብሮውዘር ድምፅ መለየት አይችልም። በ Chrome (Android) ወይም Safari (iPhone) ይክፈቱ።");
    } catch (e) { say("ሱራውን መጫን አልተቻለም። ኢንተርኔት ያብሩ።"); }
  }

  function say(text, bad) { const m = $("hzMsg"); m.className = bad ? "bad" : ""; m.textContent = text; }

  function paint() {
    let html = "";
    words.forEach((w, k) => {
      const cls = k < pos || k === peek ? "" : "hide";
      const extra = stopped && k === pos ? " bad" : k === pos ? " now" : "";
      html += `<span class="hzw ${cls}${extra}">${w.t}</span> `;
      if (!words[k + 1] || words[k + 1].ayah !== w.ayah) html += `<span class="hzn">﴿${toArabicIndicDigits(w.ayah)}﴾</span> `;
    });
    $("hzText").innerHTML = html;
    const cur = $("hzText").querySelectorAll(".hzw")[Math.min(pos, words.length - 1)];
    if (cur) cur.scrollIntoView({ block: "center" });
  }

  function micLabel() {
    $("hzMic").textContent = listening ? "⏸ አቁም" : pos ? "🎙 ቀጥል" : "🎙 ጀምር";
    $("hzMic").classList.toggle("live", listening);
  }

  function listen() {
    if (!SR || !words.length || pos >= words.length) return;
    audioEl.pause();
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e) {}
    stopped = null; listening = true; paint(); micLabel();
    say("እየሰማሁ ነው…");
    if (navigator.wakeLock) navigator.wakeLock.request("screen").then((l) => { wake = l; if (!listening) l.release(); }).catch(() => {});
    session();
  }

  function session() {
    const r = new SR(); rec = r; base = pos;
    r.lang = alertPrefs.lang || "ar-SA"; r.interimResults = true; r.maxAlternatives = 5;
    r.continuous = !/Android/i.test(navigator.userAgent);   // Android ላይ ቃላት እንዳይደገሙ
    r.onresult = (ev) => {
      if (r !== rec) return;
      let best = null;
      // ከሚቀርቡት 5 አማራጮች ውስጥ የሚስማማውን እንመርጣለን
      for (let alt = 0; alt < 5; alt++) {
        const h = [];
        for (const res of ev.results) {
          const a = res[alt] || res[0];
          a.transcript.trim().split(/\s+/).forEach((raw) => h.push({ w: norm(raw), raw, final: res.isFinal }));
        }
        const out = align(words, base, h, alertPrefs.strict);
        if (!best || (best.error && !out.error) || (!best.error === !out.error && out.pos > best.pos)) best = out;
      }
      if (best.pos !== pos) peek = -1;
      pos = best.pos;
      if (best.error) return fail(best.error);
      paint();
      if (pos >= words.length) done();
    };
    r.onerror = (e) => {
      if (r !== rec || e.error === "no-speech" || e.error === "aborted") return;
      pause();
      say(e.error === "not-allowed" || e.error === "service-not-allowed" ? "ማይክሮፎን አልተፈቀደም። በብሮውዘሩ ቅንብር ይፍቀዱ።"
        : e.error === "network" ? "ድምፅ ለመለየት ኢንተርኔት ያስፈልጋል።" : "የማይክሮፎን ችግር፦ " + e.error);
    };
    r.onend = () => { if (r === rec && listening) setTimeout(() => { if (r === rec && listening) session(); }, 150); };
    try { r.start(); } catch (e) { pause(); say("ማይክሮፎኑን መክፈት አልተቻለም። እንደገና ይሞክሩ።"); }
  }

  function pause() {
    listening = false;
    const r = rec; rec = null;
    if (r) try { r.abort(); } catch (e) {}
    if (wake) { wake.release().catch(() => {}); wake = null; }
    if ($("hzMic")) micLabel();
  }

  function ensureAudioCtx() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!actx) actx = new AC();
    if (actx.state === "suspended") actx.resume().catch(() => {});
    return actx;
  }

  function buzz(forceSound) {
    if (!forceSound && alertPrefs.vibrate && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try { navigator.vibrate([180, 70, 220]); } catch (e) {}
    }
    if (!alertPrefs.sound && !forceSound) return;
    try {
      const ctx = ensureAudioCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const tones = [
        { freq: 310, start: 0, dur: 0.14 },
        { freq: 215, start: 0.16, dur: 0.24 }
      ];
      tones.forEach(({ freq, start, dur }) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = "triangle";
        o.frequency.setValueAtTime(freq, now + start);
        g.gain.setValueAtTime(0.0001, now + start);
        g.gain.exponentialRampToValueAtTime(0.28, now + start + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
        o.connect(g);
        g.connect(ctx.destination);
        o.start(now + start);
        o.stop(now + start + dur + 0.02);
      });
    } catch (e) {}
  }

  function fail(err) {
    pause(); stopped = err; mistakes++; peek = -1; paint(); buzz();
    const m = $("hzMsg"); m.className = "bad";
    m.innerHTML = `<b>ቁም! ${err.skipped ? "ቃል ዘለሉ" : "ተሳስተዋል"}</b> — የተሰማው፦ «<span id="hzHeard"></span>»
      <div class="hzrow"><button id="hzShow">ትክክሉን አሳይ</button><button id="hzPlay">🔊 አያውን አዳምጥ</button>
      <button id="hzWord">ከዚህ ቃል ቀጥል</button><button id="hzAyah">ከአያው መጀመሪያ</button></div>`;
    $("hzHeard").textContent = err.heard;
    const ayah = words[pos].ayah;
    $("hzShow").onclick = () => { peek = pos; paint(); };
    $("hzPlay").onclick = () => playAyahAudio(surah, ayah, true);
    $("hzWord").onclick = listen;
    $("hzAyah").onclick = () => { pos = words.findIndex((w) => w.ayah === ayah); listen(); };
  }

  function done() {
    pause();
    say(mistakes ? `ጨርሰዋል። ያስቆምኩዎት ${mistakes} ጊዜ ነው።` : "ማሻአላህ! ያለ ስህተት ጨርሰዋል።");
  }

  window.addEventListener("DOMContentLoaded", build);
})();

/* Jemal Quran: Auto Scroll Khatam */
(function () {
  "use strict";
  const KEY = "jemal_autoscroll_speed";
  let speed = Number(localStorage.getItem(KEY)) || 20; // px በሰከንድ
  let on = false, raf = 0, last = 0, carry = 0, touching = false, turning = null, wake = null;

  const bar = document.createElement("div"); bar.id = "akBar";
  bar.style.cssText = "position:fixed;left:12px;bottom:calc(150px + env(safe-area-inset-bottom));z-index:39;display:flex;gap:6px;align-items:center;background:#0f5c4a;color:#fff;border:2px solid #e6b84a;border-radius:999px;padding:6px 10px;font-weight:700;font-size:14px;transform:scale(.5);transform-origin:left bottom";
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

/* ⚙️ AssistiveTouch: የሚጎተትና መጠኑ የሚስተካከል */
window.addEventListener("DOMContentLoaded", function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const fab = $("hzFab"), bar = $("akBar");
  const KEY = "jemal_assist_v1";
  let p = { x: 9999, y: 9999, size: 48 };
  try { p = Object.assign(p, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {} };

  const st = document.createElement("style");
  st.textContent =
    "#atBtn{position:fixed;z-index:41;border-radius:50%;background:#0f5c4a;border:2px solid #e6b84a;opacity:.8;touch-action:none;user-select:none;-webkit-user-select:none;padding:0}" +
    "#atPanel{position:fixed;z-index:40;display:none;flex-direction:column;gap:8px;padding:10px;border-radius:18px;background:var(--sf);color:var(--tx);border:1px solid var(--ln);box-shadow:0 8px 24px rgba(0,0,0,.3);width:230px}" +
    "#atPanel.on{display:flex}" +
    "#atPanel #hzFab,#atPanel #akBar{position:static!important;transform:none!important;display:flex!important;justify-content:center;box-shadow:none!important}" +
    "#atPanel.run #hzFab,#atPanel.run label{display:none!important}";
  document.head.appendChild(st);

  const gear = document.createElement("button");
  gear.id = "atBtn"; gear.textContent = "⚙️"; gear.setAttribute("aria-label", "ሒፍዝ እና Auto Khatam");
  const panel = document.createElement("div"); panel.id = "atPanel";
  const label = document.createElement("label");
  label.style.cssText = "font-size:12px;display:flex;flex-direction:column;gap:4px";
  label.innerHTML = '<span>መጠን</span><input type="range" min="36" max="72" step="2">';
  const range = label.querySelector("input");
  panel.append(fab, bar, label);
  document.body.append(panel, gear);

  let open = false;
  const running = () => bar.textContent.includes("⏸");
  function place() {
    const s = p.size, W = window.innerWidth, H = window.innerHeight;
    p.x = Math.min(Math.max(6, p.x), W - s - 6);
    p.y = Math.min(Math.max(70, p.y), H - s - 20);
    Object.assign(gear.style, { left: p.x + "px", top: p.y + "px", width: s + "px", height: s + "px", fontSize: s * 0.45 + "px" });
    const show = open || running();
    panel.classList.toggle("on", show);
    panel.classList.toggle("run", !open && running());
    if (!show) return;
    const ph = panel.offsetHeight, pw = panel.offsetWidth;
    panel.style.left = Math.min(Math.max(6, p.x + s / 2 > W / 2 ? p.x + s - pw : p.x), W - pw - 6) + "px";
    panel.style.top = (p.y > H / 2 ? p.y - ph - 8 : p.y + s + 8) + "px";
  }

  let drag = null;
  gear.addEventListener("pointerdown", (e) => {
    gear.setPointerCapture(e.pointerId);
    drag = { sx: e.clientX, sy: e.clientY, x: p.x, y: p.y, moved: false };
  });
  gear.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (Math.hypot(dx, dy) > 6) drag.moved = true;
    if (drag.moved) { p.x = drag.x + dx; p.y = drag.y + dy; place(); }
  });
  gear.addEventListener("pointerup", () => {
    if (!drag) return;
    if (drag.moved) { p.x = p.x + p.size / 2 > window.innerWidth / 2 ? 9999 : 6; place(); save(); }
    else { open = !open; place(); }
    drag = null;
  });
  gear.addEventListener("pointercancel", () => (drag = null));

  range.value = p.size;
  range.oninput = () => { p.size = Number(range.value); place(); save(); };
  fab.addEventListener("click", () => { open = false; place(); });
  bar.addEventListener("click", (e) => { if (e.target.closest("button")) { if (e.target.textContent.includes("Khatam") || e.target.textContent.includes("⏸")) open = false; place(); } });
  new MutationObserver(place).observe(bar, { childList: true, subtree: true });
  window.addEventListener("resize", place);
  place();
});
