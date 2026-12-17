// 小屋房間的縮放、拖曳與程式動畫（疊在 room.js 上，不改靜態畫法：圖層位置、大小、順序都來自 room.js 的 scene()）。
// 關掉動畫（prefers-reduced-motion 或網址 ?anim=0）且在全景時，輸出與 room.js 的 draw() 逐像素相同。
// 測試用網址參數：?anim=0 關動畫、?hour=21 假裝當地時間、?weather=雨 假裝下雨。
(() => {
  "use strict";
  const api = window.dafeiyuRoom;
  const canvas = document.getElementById("room-canvas");
  if (!api || !canvas) return;
  const qs = new URLSearchParams(location.search);
  const mq = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  const animOn = () => !(mq && mq.matches) && qs.get("anim") !== "0";
  const ctx = canvas.getContext("2d");
  const TAU = Math.PI * 2, MAX_ZOOM = 4;
  const ease = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  let m = null, bg = null, items = [], room = null, weather = "", raf = 0, lastPaint = 0;
  let visible = !document.hidden, inView = true;
  let view = { s: 1, tx: 0, ty: 0 }, viewAnim = null, slide = null, prepSeq = 0;
  let rainDrops = null;
  // 場景模式（scenes.js 切到公園、小賣部等）：用同一套縮放與動畫畫別的場景；home 存小屋那份，切回來還原
  let sceneMode = null, home = null;

  // ---------- 資料整理：把 scene() 的圖層標上種類（角色／魚／會晃的花），只用來決定動畫，不改順序 ----------
  async function prepare(r) {
    const mm = await api.getManifest();
    const bgImg = await api.load(mm.background);
    const fishFiles = new Set(Object.values(mm.tank?.fish || {}).map((f) => f.file));
    if (mm.tank?.pet) fishFiles.add(mm.tank.pet.file);
    const swayFiles = new Set(Object.values(mm.garden?.flowers || {}).flat().map((f) => f.file));
    if (mm.garden?.withered) swayFiles.add(mm.garden.withered.file);
    Object.values(mm.vase?.files || {}).forEach((f) => swayFiles.add(f.file));
    const out = [];
    let n = 0;
    for (const [depth, file, x, y, w, h] of api.scene(mm, r)) {
      const im = await api.load(file);
      if (!im) continue;
      let kind = "plain";
      if (file === mm.resident_sleep?.file || file.startsWith("pose_")) kind = "char";
      else if (fishFiles.has(file)) kind = "fish";
      else if (swayFiles.has(file)) kind = "sway";
      out.push({ depth, file, x, y, w: w || im.width, h: h || im.height, im, kind, phase: n++ * 1.9 });
    }
    return { mm, bgImg, out };
  }

  // ---------- 光線：依瀏覽者當地時間 ----------
  function localHour() {
    const q = parseFloat(qs.get("hour"));
    if (Number.isFinite(q)) return ((q % 24) + 24) % 24;
    const d = new Date(); return d.getHours() + d.getMinutes() / 60;
  }
  function lightAt(h) {
    // warm：17→18 漸暖、18→19 全暖、19→19.5 轉夜；night：19→19.5 漸暗、19.5～5.5 全暗、5.5→6 回亮
    let warm = 0, night = 0;
    if (h >= 17 && h < 18) warm = h - 17;
    else if (h >= 18 && h < 19) warm = 1;
    else if (h >= 19 && h < 19.5) { warm = 1 - (h - 19) * 2; night = (h - 19) * 2; }
    else if (h >= 19.5 || h < 5.5) night = 1;
    else if (h >= 5.5 && h < 6) night = 1 - (h - 5.5) * 2;
    return { warm, night };
  }
  function glow(g, shift, k) {
    g.globalCompositeOperation = "lighter";
    for (const s of m.layers) {
      if (!s.glow || !(s.slot in shift)) continue;
      const cx = s.x + shift[s.slot][0] + s.w / 2, cy = s.y + shift[s.slot][1] + s.h / 2;
      const grad = g.createRadialGradient(cx, cy, 4, cx, cy, 90);
      grad.addColorStop(0, `rgba(255,200,120,${0.55 * k})`); grad.addColorStop(1, "rgba(255,200,120,0)");
      g.fillStyle = grad; g.fillRect(cx - 90, cy - 90, 180, 180);
    }
    g.globalCompositeOperation = "source-over";
  }

  // ---------- 晚上：屋外變暗，屋裡開燈（只淡淡暗一點、帶暖光） ----------
  // 小屋的屋內範圍（場景單位，960×640）：上半兩間房、下半客廳；其他室內場景整張都算屋內，公園整張屋外
  const CABIN_INDOOR = [[65, 5, 750, 245], [65, 250, 827, 330]];  // 不可重疊（evenodd 挖洞）
  // 窗外夜景（tools/build_night_windows.py 產生：窗格裡除了窗框都換成夜色）；小屋用 room_night.png，其他場景由 scenes.js 給 nightWin
  const cabinNight = new Image(); cabinNight.src = "room/room_night.png";
  function nightShade(g, W, H, night) {
    const win = sceneMode ? sceneMode.nightWin : cabinNight;
    if (win && win.complete && win.naturalWidth) { g.globalAlpha = night; g.drawImage(win, 0, 0, W, H); g.globalAlpha = 1; }
    const inside = sceneMode ? (sceneMode.outdoor ? [] : [[0, 0, W, H]]) : CABIN_INDOOR;
    g.save();
    g.beginPath(); g.rect(0, 0, W, H);
    for (const [x, y, w, h] of inside) g.rect(x, y, w, h);  // evenodd：屋內變成洞
    g.clip("evenodd");
    g.fillStyle = `rgba(16,26,72,${0.4 * night})`; g.fillRect(0, 0, W, H);
    g.restore();
    if (!inside.length) return;
    g.save(); g.beginPath();
    for (const [x, y, w, h] of inside) g.rect(x, y, w, h);
    g.clip();
    g.fillStyle = `rgba(16,26,72,${0.1 * night})`; g.fillRect(0, 0, W, H);
    g.fillStyle = `rgba(255,190,110,${0.08 * night})`; g.fillRect(0, 0, W, H);  // 燈光的暖色
    g.restore();
  }

  // ---------- 下雨 ----------
  function isRaining() {
    const w = qs.get("weather") || weather || "";
    return /雨|rain|shower|drizzle|storm|雷/i.test(w);
  }
  function rainRects() {
    if (sceneMode) return sceneMode.outdoor ? [[0, 0, m.size[0], m.size[1]]] : [];
    const rects = [];
    const win = m.layers.find((l) => l.id === "xj-window");
    if (win) rects.push([win.x, win.y, win.w, win.h]);
    rects.push([0, 556, m.size[0], m.size[1] - 556]);  // 前院
    return rects;
  }
  function drawRain(g, now) {
    if (!rainDrops) {
      let seed = 12345; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      rainDrops = Array.from({ length: 90 }, () => ({ a: rnd(), b: rnd(), v: 0.28 + rnd() * 0.2, len: 6 + rnd() * 6 }));
    }
    const rects = rainRects();
    g.save();
    g.strokeStyle = "rgba(190,215,255,0.55)"; g.lineWidth = 1; g.lineCap = "round";
    rects.forEach(([rx, ry, rw, rh], ri) => {
      g.save(); g.beginPath(); g.rect(rx, ry, rw, rh); g.clip(); g.beginPath();
      const count = Math.min(rainDrops.length, Math.max(14, Math.round((rw * rh) / 900)));
      for (let i = 0; i < count; i++) {
        const d = rainDrops[(i + ri * 31) % rainDrops.length];
        const y = ry + ((d.b * rh + now * d.v) % (rh + 20)) - 10;
        const x = rx + ((d.a * (rw + 40) - (y - ry) * 0.4) % (rw + 40) + (rw + 40)) % (rw + 40) - 10;
        g.moveTo(x, y); g.lineTo(x - d.len * 0.4, y + d.len);
      }
      g.stroke(); g.restore();
    });
    g.restore();
  }

  // ---------- 畫面 ----------
  function sleepZ(g, now) {
    const r = sceneMode ? sceneMode.asleep : m.resident_sleep; if (!r) return;
    g.save(); g.textAlign = "center"; g.fillStyle = "#fff"; g.font = "bold 12px monospace";
    for (let i = 0; i < 3; i++) {
      const p = ((now / 3600) + i / 3) % 1;
      g.globalAlpha = Math.sin(p * Math.PI) * 0.9;
      g.font = `bold ${Math.round(9 + p * 8)}px monospace`;
      g.fillText("Z", r.x + 44 + p * 22 + Math.sin(p * TAU * 2) * 3, r.y + 16 - p * 46);
    }
    g.restore();
  }
  // 每格毫秒可以是一個數字（每格一樣長）或陣列（例：眨眼＝長、短）；phase 讓每個人錯開
  function frameAt(it, now) {
    const n = it.frames.length;
    const ms = Array.isArray(it.ms) ? it.ms : Array(n).fill(it.ms || 500);
    const total = ms.reduce((a, b) => a + b, 0);
    let t = (now + it.phase * 997) % total;
    for (let i = 0; i < n; i++) { if (t < ms[i]) return i; t -= ms[i]; }
    return 0;
  }
  function nameTag(g, name, cx, topY) {  // 名牌在頭上（坐在桌後時不會壓到桌面）
    g.save(); g.font = "bold 9px sans-serif"; g.textAlign = "center";
    const tw = g.measureText(name).width + 6;
    g.fillStyle = "rgba(0,0,0,.55)"; g.fillRect(cx - tw / 2, topY - 13, tw, 12);
    g.fillStyle = "#fff"; g.fillText(name, cx, topY - 4); g.restore();
  }
  function sceneFx(g, now) {
    // 冒煙：一團團半透明白霧往上飄（湯屋水面、餐廳爐子）
    for (const [rx, ry, rw, rh] of sceneMode.steam || []) {
      for (let i = 0; i < 7; i++) {
        const p = ((now / 4200) + i / 7) % 1;
        const x = rx + ((i * 37) % 100) / 100 * rw + Math.sin(now / 1700 + i) * 4;
        const y = ry + rh - p * rh;
        const r = 5 + p * 10;
        g.fillStyle = `rgba(255,255,255,${0.22 * Math.sin(p * Math.PI)})`;
        g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      }
    }
    // 花瓣：從櫻花樹飄落
    for (const [rx, ry, rw, rh] of sceneMode.petals || []) {
      for (let i = 0; i < 10; i++) {
        const p = ((now / 9000) + i / 10) % 1;
        const x = rx + ((i * 53) % 100) / 100 * rw + p * 40 + Math.sin(now / 1300 + i * 2) * 6;
        const y = ry + p * rh;
        g.fillStyle = `rgba(255,190,210,${0.85 * Math.sin(p * Math.PI)})`;
        g.beginPath(); g.ellipse(x, y, 2.2, 1.4, now / 600 + i, 0, TAU); g.fill();
      }
    }
  }
  function render(now) {
    if (!m) return;
    const anim = animOn();
    const [W, H] = m.size, hi = view.s > 1.0001, k = hi ? 2 : 1;
    if (canvas.width !== W * k || canvas.height !== H * k) { canvas.width = W * k; canvas.height = H * k; }
    const g = ctx;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(k * view.s, 0, 0, k * view.s, k * view.tx, k * view.ty);
    g.imageSmoothingEnabled = !hi;  // 放大時像素風保持銳利；全景維持原本的預設值
    if (bg) g.drawImage(bg, 0, 0, W, H);
    const shift = api.slotShift(m, room);
    const slideP = slide ? clamp((now - slide.t0) / slide.dur, 0, 1) : 1;
    if (slide && slideP >= 1) slide = null;
    for (const it of items) {
      let { x, y, w, h } = it;
      if (it.frames && anim) it.im = it.frames[frameAt(it, now)];  // 多格動畫（吃飯、泡湯、走路、眨眼）
      if (!anim || it.kind === "plain") { g.drawImage(it.im, x, y, w, h); if (it.name) nameTag(g, it.name, x + w / 2, y); continue; }
      if (it.kind === "npc" || (sceneMode && it.kind === "char")) {  // 鄰居在小屋（串門子）也照場景畫法
        // 場景裡的人：腳踩地、不上下動（使用者 12/17：看起來在飄），只靠眨眼等動作格；站著的腳下有影子
        if (it.shadow) {
          g.fillStyle = "rgba(0,0,0,0.18)";
          g.beginPath(); g.ellipse(x + w / 2, it.shadow - 1, Math.min(w * 0.3, 16), 3.2, 0, 0, TAU); g.fill();  // shadow＝腳底 y
        }
        const s = 1;
        if (it.clip) {  // 被畫在地板圖裡的東西（牆、池邊）擋住：只畫到 clip 這條線，像下半身被遮住
          g.save(); g.beginPath(); g.rect(x - 4, y - 40, w + 8, Math.max(0, it.clip - (y - 40))); g.clip();
          g.drawImage(it.im, x, y + h * (1 - s), w, h * s); g.restore();
        } else g.drawImage(it.im, x, y + h * (1 - s), w, h * s);
        continue;
      }
      if (it.kind === "char") {
        if (slide) { const e = ease(slideP); x = slide.fx + (x - slide.fx) * e; y = slide.fy + (y - slide.fy) * e; }
        g.drawImage(it.im, x, y, w, h);
      } else if (it.kind === "fish") {
        const tank = m.layers.find((l) => l.id === "xj-tank") || { x: x - 20, w: 100 };
        const u = now / (7000 + (it.phase % 5) * 900) * TAU + it.phase;
        const nx = clamp(x + Math.sin(u) * 14, tank.x + 6, tank.x + tank.w - 6 - w);
        const dir = Math.cos(u) >= 0 ? 1 : -1;  // 往右游 1、往左 -1（素材預設朝右；不同請改 FISH_FACES_RIGHT）
        g.save(); g.translate(nx + w / 2, y + h / 2 + Math.sin(u * 1.7) * 1.5); g.scale(dir * (FISH_FACES_RIGHT ? 1 : -1), 1);
        g.drawImage(it.im, -w / 2, -h / 2, w, h); g.restore();
      } else {  // sway：以底部中點為軸輕晃
        g.save(); g.translate(x + w / 2, y + h);
        g.rotate(Math.sin(now / 1500 * TAU / 1.6 + it.phase) * 0.035);
        g.drawImage(it.im, -w / 2, -h, w, h); g.restore();
      }
    }
    for (const it of items) {  // 名牌最後畫，不會被別人蓋住
      if (it.name && anim) nameTag(g, it.name, it.x + it.w / 2, it.y);
    }
    if (sceneMode && anim) sceneFx(g, now);
    if (sceneMode ? sceneMode.asleep : room.asleep) {  // 場景：主人在家睡覺也關燈
      const win = sceneMode ? sceneMode.nightWin : cabinNight;
      if (lightAt(localHour()).night > 0 && win?.complete && win.naturalWidth) g.drawImage(win, 0, 0, W, H);  // 關燈時窗外也是夜色
      g.fillStyle = "rgba(14,20,52,0.8)"; g.fillRect(0, 0, W, H);
      glow(g, shift, 1);
      if (anim) sleepZ(g, now);
    } else if (anim) {
      const { warm, night } = lightAt(localHour());
      if (warm > 0) { g.fillStyle = `rgba(255,140,50,${0.14 * warm})`; g.fillRect(0, 0, W, H); }
      if (night > 0) { nightShade(g, W, H, night); glow(g, shift, 0.6 * night); }
    }
    if (anim && isRaining()) drawRain(g, now);
  }
  const FISH_FACES_RIGHT = true;  // 魚圖素材都是頭朝右（已目視確認）

  // ---------- 繪製迴圈：有動畫或互動才畫；分頁看不見或畫面外就停 ----------
  const live = () => animOn() && visible && inView;
  function request() { if (!raf && m) raf = requestAnimationFrame(tick); }
  function tick(now) {
    raf = 0;
    const busy = !!(viewAnim || slide);
    if (viewAnim) {
      const p = clamp((now - viewAnim.t0) / viewAnim.dur, 0, 1), e = ease(p), a = viewAnim;
      view.s = a.s0 + (a.s1 - a.s0) * e; view.tx = a.x0 + (a.x1 - a.x0) * e; view.ty = a.y0 + (a.y1 - a.y0) * e;
      if (p >= 1) viewAnim = null;
      syncTouch();
    }
    // 只有環境動畫時降到約 30fps；互動（縮放、滑動）則每幀畫
    if (busy || now - lastPaint >= 32) { lastPaint = now; render(now); }
    if (live() || viewAnim || slide) request();
  }

  // ---------- 縮放與移動 ----------
  function clampView() {
    const [W, H] = m.size;
    view.s = clamp(view.s, 1, MAX_ZOOM);
    view.tx = clamp(view.tx, W * (1 - view.s), 0); view.ty = clamp(view.ty, H * (1 - view.s), 0);
  }
  function zoomAt(px, py, s1) {
    s1 = clamp(s1, 1, MAX_ZOOM);
    view.tx = px - (px - view.tx) * (s1 / view.s); view.ty = py - (py - view.ty) * (s1 / view.s); view.s = s1;
    clampView(); syncTouch(); request();
  }
  function goTo(s1, cx, cy) {  // 平滑移到「縮放 s1、世界座標 (cx,cy) 在畫面中央」
    const [W, H] = m.size; s1 = clamp(s1, 1, MAX_ZOOM);
    const x1 = clamp(W / 2 - cx * s1, W * (1 - s1), 0), y1 = clamp(H / 2 - cy * s1, H * (1 - s1), 0);
    if (!animOn()) { view = { s: s1, tx: x1, ty: y1 }; viewAnim = null; syncTouch(); request(); return; }
    viewAnim = { t0: performance.now(), dur: 600, s0: view.s, x0: view.tx, y0: view.ty, s1, x1, y1 }; request();
  }
  const reset = () => goTo(1, m.size[0] / 2, m.size[1] / 2);
  function charItem() { return items.find((i) => i.kind === "char"); }
  function findHer() {
    const c = charItem(); if (!c) return;
    goTo(2.6, c.x + c.w / 2, c.y + c.h / 2);
  }
  function syncTouch() { canvas.style.touchAction = view.s > 1.001 ? "none" : "pan-y"; canvas.style.cursor = view.s > 1.001 ? "grab" : "zoom-in"; }
  const logical = (e) => {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width * m.size[0], (e.clientY - r.top) / r.height * m.size[1], m.size[0] / r.width];
  };

  const ptrs = new Map();  // pointerId → {x,y}（client 座標）
  let tapAt = null, lastTap = null, dragMoved = false;
  function bindInput() {
    canvas.addEventListener("wheel", (e) => {
      if (!m) return;
      if (view.s <= 1.001 && e.deltaY > 0) return;  // 全景往下滾＝讓頁面照常捲動
      e.preventDefault(); viewAnim = null;
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, [px, py] = logical(e);
      zoomAt(px, py, view.s * Math.exp(-dy * 0.0018));
    }, { passive: false });
    canvas.addEventListener("pointerdown", (e) => {
      if (!m) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      viewAnim = null; dragMoved = false;
      tapAt = ptrs.size === 1 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
      if (view.s > 1.001 || ptrs.size > 1) { try { canvas.setPointerCapture(e.pointerId); } catch {} }
      if (view.s > 1.001) canvas.style.cursor = "grabbing";
    });
    canvas.addEventListener("pointermove", (e) => {
      const p = ptrs.get(e.pointerId); if (!p || !m) return;
      const r = canvas.getBoundingClientRect(), k = m.size[0] / r.width;
      if (ptrs.size === 1) {
        if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 0) dragMoved = dragMoved || (tapAt && Math.hypot(e.clientX - tapAt.x, e.clientY - tapAt.y) > 8);
        if (view.s > 1.001) { view.tx += (e.clientX - p.x) * k; view.ty += (e.clientY - p.y) * k; clampView(); request(); e.preventDefault(); }
      } else if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const oldD = Math.hypot(a.x - b.x, a.y - b.y), oldMx = (a.x + b.x) / 2, oldMy = (a.y + b.y) / 2;
        const np = { x: e.clientX, y: e.clientY };
        const other = [...ptrs.entries()].find(([id]) => id !== e.pointerId)[1];
        const newD = Math.hypot(np.x - other.x, np.y - other.y), nMx = (np.x + other.x) / 2, nMy = (np.y + other.y) / 2;
        dragMoved = true;
        if (oldD > 0) zoomAt((nMx - r.left) * k, (nMy - r.top) * k, view.s * newD / oldD);
        view.tx += (nMx - oldMx) * k; view.ty += (nMy - oldMy) * k; clampView(); request();
      }
      p.x = e.clientX; p.y = e.clientY;
    });
    const end = (e) => {
      const had = ptrs.delete(e.pointerId);
      if (view.s > 1.001) canvas.style.cursor = "grab";
      if (!had || e.type === "pointercancel" || ptrs.size > 0) { if (ptrs.size === 0) tapAt = null; return; }
      const now = performance.now();
      if (tapAt && !dragMoved && now - tapAt.t < 350) {  // 輕點；連兩下＝雙擊／雙點
        if (lastTap && now - lastTap.t < 380 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
          lastTap = null;
          const [px, py] = logical(e);
          if (view.s < 1.5) { const s1 = 2, cx = (px - view.tx) / view.s, cy = (py - view.ty) / view.s; goTo(s1, cx, cy); }
          else reset();
        } else lastTap = { x: e.clientX, y: e.clientY, t: now };
      }
      tapAt = null;
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("dblclick", (e) => e.preventDefault());
  }

  // ---------- 按鈕 ----------
  let btnFind = null;
  function buildTools() {
    const bar = document.createElement("div"); bar.className = "room-tools";
    const mk = (label, title, fn) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.title = title; b.addEventListener("click", fn); bar.appendChild(b); return b;
    };
    mk("全景", "回到整個房間", () => m && reset());
    btnFind = mk("找她", "放大到大肥魚身上", () => {
      // 她出門時改成捲到下方小鎮地圖
      const town = document.getElementById("s-town");
      if (!sceneMode && room && !room.asleep && room.where !== "home") {
        if (window.dafeiyuScenes?.goHer()) return;  // 切到她所在的場景；沒有場景圖（例：去鄰居家）才捲到地圖
        if (town && !town.hidden) town.scrollIntoView({ behavior: "smooth" });
      }
      else if (m) findHer();
    });
    const hint = document.createElement("span"); hint.className = "room-hint"; hint.textContent = "滾輪／兩指縮放，放大後可拖曳；點兩下放大";
    bar.appendChild(hint);
    canvas.insertAdjacentElement("afterend", bar);
  }
  function syncButtons() {
    if (!btnFind) return;
    if (sceneMode) {
      const has = !!charItem();
      btnFind.disabled = !has; btnFind.textContent = has ? "找她" : "她不在這裡";
      return;
    }
    const away = !room.asleep && room.where !== "home";
    const has = !!charItem();
    const town = document.getElementById("s-town");
    const canTown = away && town && !town.hidden;
    btnFind.disabled = canTown ? false : away || !has;
    btnFind.textContent = canTown ? "看她在哪" : away || !has ? "她不在家" : room.asleep ? "看她睡覺" : "找她";
  }

  // 小鎮地圖（town.js）晚一點才顯示，顯示後重新決定按鈕文字
  const townSec = document.getElementById("s-town");
  if (townSec) new MutationObserver(() => room && syncButtons()).observe(townSec, { attributes: true, attributeFilter: ["hidden"] });

  // ---------- 接上 room.js ----------
  api.hook = async (r, extra) => {
    const seq = ++prepSeq;
    const p = await prepare(r);
    let guests = [];  // 來串門子的鄰居；出錯就不畫客人，小屋照常更新
    try { guests = (await window.dafeiyuScenes?.homeGuests?.(r)) || []; } catch (e) { console.warn("homeGuests", e); }
    if (guests.length) { p.out.push(...guests); p.out.sort((a, b) => a.depth - b.depth); }
    if (seq !== prepSeq) return;  // 有更新的資料先到了
    weather = (extra && extra.weather) || "";
    home = { m: p.mm, bg: p.bgImg, room: r, items: p.out };
    if (sceneMode) { if (!btnFind) { buildTools(); bindInput(); syncTouch(); } return; }  // 正在看別的場景：先存著，切回小屋再用
    const oldChar = charItem();
    m = p.mm; bg = p.bgImg; room = r;
    items = p.out;
    const nc = charItem();
    if (animOn() && visible && oldChar && nc && Math.hypot(nc.x - oldChar.x, nc.y - oldChar.y) > 2) {
      slide = { fx: oldChar.x, fy: oldChar.y, t0: performance.now(), dur: 1000 };  // 換活動：滑過去，不瞬移
    } else slide = null;
    if (!btnFind) { buildTools(); bindInput(); syncTouch(); }
    syncButtons(); clampView();
    render(performance.now()); request();  // 先同步畫一幀，分頁在背景時也不會是空白
  };

  // spec：{ size:[w,h], bg:Image, people:[{im,x,y,w,h,npc,name}], outdoor, steam:[[x,y,w,h]], petals:[[x,y,w,h]], asleep:{x,y}＝主人在家睡覺（關燈、Z 的位置） }（場景單位）
  api.showScene = (spec) => {
    const same = sceneMode && sceneMode.key === spec.key;
    sceneMode = spec;
    m = { size: spec.size, layers: [] }; bg = spec.bg; room = { asleep: false, slots: [] };
    items = spec.people.map((p, i) => ({ ...p, kind: p.plain ? "plain" : p.npc ? "npc" : "char", phase: i * 1.9 }));
    slide = null;
    if (!same) view = { s: 1, tx: 0, ty: 0 };
    if (!btnFind) { buildTools(); bindInput(); }
    syncTouch(); syncButtons(); clampView(); render(performance.now()); request();
  };
  api.showHome = () => {
    if (!sceneMode) return;
    sceneMode = null; view = { s: 1, tx: 0, ty: 0 };
    if (!home) { m = null; bg = null; items = []; ctx.clearRect(0, 0, canvas.width, canvas.height); return; }  // 小屋資料還沒到：先清空，room.js 的資料一到就畫
    m = home.m; bg = home.bg; room = home.room; items = home.items;
    syncTouch(); syncButtons(); clampView(); render(performance.now()); request();
  };

  document.addEventListener("visibilitychange", () => { visible = !document.hidden; if (visible) request(); });
  if (mq) mq.addEventListener?.("change", () => request());
  if ("IntersectionObserver" in window) new IntersectionObserver((es) => { inView = es[es.length - 1].isIntersecting; if (inView) request(); }).observe(canvas);
})();
