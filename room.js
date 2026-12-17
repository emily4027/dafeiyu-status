// 小屋世界房間頁：讀 status.json 的 room（Firebase 優先，讀不到用 Pages 快照），照 room/manifest.json 疊圖。
// 美術：Cabin World by VADS（CC BY 4.0，已縮放、裁切、重新組合）。
(() => {
  "use strict";
  const cache = {};
  const load = (n) => cache[n] || (cache[n] = new Promise((ok) => {
    const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = "room/" + n;
  }));
  let manifest = null;
  async function getManifest() {
    if (!manifest) manifest = await (await fetch("room/manifest.json", { cache: "no-cache" })).json();
    return manifest;
  }
  // 與 render.py 的 slot_shift／scene 同一套規則（改一邊要改另一邊）
  function slotShift(m, room) {
    const shift = {};
    for (const row of room.slots || []) {
      const opts = (m.slot_positions || {})[row.slot] || [[0, 0]];
      const i = row.pos ?? 0;
      shift[row.slot] = Number.isInteger(i) && i >= 0 && i < opts.length ? opts[i] : opts[0];
    }
    return shift;
  }
  function yard(m, room) {
    const draws = [], gd = m.garden;
    if (gd && Array.isArray(room.garden)) {
      const bed = gd.bed;
      for (const row of room.garden) {
        const at = Number.isInteger(row.plot) && row.plot >= 0 ? gd.plots[row.plot] : null;
        if (!at) continue;
        draws.push([gd.depth, bed.file, at.x, at.y, bed.w, bed.h]);
        const stages = gd.flowers[row.flower || ""];
        let sp = null;
        if (row.withered && row.flower) sp = gd.withered;
        else if (stages && Number.isInteger(row.stage) && row.stage >= 0 && row.stage < stages.length) sp = stages[row.stage];
        if (!sp) continue;
        const cx = at.x + Math.floor(bed.w / 2), base = at.y + Math.floor(bed.h * 3 / 5);
        draws.push([gd.depth + 1, sp.file, cx - Math.floor(sp.w / 2), base - sp.h, sp.w, sp.h]);
      }
    }
    const tk = m.tank;
    if (tk && Array.isArray(room.tank_mates)) {
      room.tank_mates.slice(0, tk.spots.length).forEach((name, i) => {
        const f = tk.fish[name]; if (f) draws.push([tk.depth, f.file, tk.spots[i][0], tk.spots[i][1], f.w, f.h]);
      });
    }
    // 生活插件養的寵物魚（例：藍飯飯）：近況頁 pets.fish 有名字就畫在缸中間
    if (tk && tk.pet && room.pet_fish === true) draws.push([tk.depth, tk.pet.file, tk.pet.x, tk.pet.y, tk.pet.w, tk.pet.h]);
    const vs = m.vase;
    if (vs && room.vase && vs.files[room.vase]) {
      const sp = vs.files[room.vase];
      draws.push([vs.depth, sp.file, vs.x - Math.floor(sp.w / 2), vs.bottom - sp.h, sp.w, sp.h]);
    }
    return draws;
  }
  function scene(m, room) {
    const shift = slotShift(m, room);
    const sleeping = room.asleep || room.use === "nap";
    let spot = null;
    if (!sleeping && room.where === "home") {
      spot = m.spots[room.use] || m.spots.default;
      if (spot.slot && !(spot.slot in shift)) spot = m.spots.default;
    }
    const hidden = new Set(spot?.hide || []);
    const draws = [];
    for (const s of m.layers) {
      if ((s.slot && !(s.slot in shift)) || hidden.has(s.id)) continue;
      const [dx, dy] = shift[s.slot] || [0, 0];
      let y = s.y;
      if (sleeping && s.id === "quilt" && m.resident_sleep) y = m.resident_sleep.quilt_y;  // 被子拉高蓋住身體
      draws.push([s.depth + dy, s.file, s.x + dx, y + dy, s.w, s.h]);
    }
    draws.push(...yard(m, room));
    if (sleeping && m.resident_sleep) {
      const r = m.resident_sleep; draws.push([r.depth, r.file, r.x, r.y, null, null]);
    } else if (spot) {
      let [dx, dy] = shift[spot.slot] || [0, 0];
      let x = spot.x + dx, y = spot.y + dy, name = spot.pose;
      const row = (room.slots || []).find((r) => r.slot === spot.slot);
      const i = row ? row.pos ?? 0 : 0;
      if (spot.alts) {
        const blocks = m.layers.filter((l) => l.slot in shift && l.slot !== "floor").map((l) => {
          const [sx, sy] = shift[l.slot]; return [l.x + sx, l.y + sy, l.x + l.w + sx, l.y + l.h + sy];
        });
        for (const [ax, ay] of spot.alts) {
          if (!blocks.some((b) => ax - 15 < b[2] - 2 && b[0] < ax + 15 - 2 && ay - 15 < b[3] - 2 && b[1] < ay - 2)) { x = ax; y = ay; break; }
        }
      } else if (spot.xy && Number.isInteger(i) && i >= 0 && i < spot.xy.length) {
        [x, y] = spot.xy[i]; if (spot.xy[i][2]) name = spot.xy[i][2]; dy = 0;
      }
      const pose = m.poses[name];
      if (pose) {
        draws.push([(spot.depth ?? y) + ("depth" in spot ? dy : 0), pose.file, x - pose.anchor[0], y - pose.anchor[1], null, null]);
        const prop = spot.prop && m.garden ? m.garden[spot.prop] : null;
        if (prop) draws.push([y + 1, prop.file, x + 14, y - prop.h, prop.w, prop.h]);  // 手邊道具（澆水壺）
      } else draws.push([spot.depth ?? y, name, x, y, spot.w, spot.h]);
    }
    return draws.sort((a, b) => a[0] - b[0]);
  }
  async function draw(canvas, room) {
    const m = await getManifest();
    const [W, H] = m.size;
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext("2d");
    const bg = await load(m.background); if (bg) g.drawImage(bg, 0, 0, W, H);
    const shift = slotShift(m, room);
    for (const [, file, x, y, w, h] of scene(m, room)) {
      const im = await load(file); if (!im) continue;
      g.drawImage(im, x, y, w || im.width, h || im.height);
    }
    if (room.asleep) {
      g.fillStyle = "rgba(14,20,52,0.8)"; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = "lighter";
      for (const s of m.layers) {
        if (!s.glow || !(s.slot in shift)) continue;
        const cx = s.x + shift[s.slot][0] + s.w / 2, cy = s.y + shift[s.slot][1] + s.h / 2;
        const grad = g.createRadialGradient(cx, cy, 4, cx, cy, 90);
        grad.addColorStop(0, "rgba(255,200,120,0.55)"); grad.addColorStop(1, "rgba(255,200,120,0)");
        g.fillStyle = grad; g.fillRect(cx - 90, cy - 90, 180, 180);
      }
      g.globalCompositeOperation = "source-over";
    }
  }
  const $ = (id) => document.getElementById(id);
  function text(room, t) {
    const line = $("room-line"), meta = $("room-meta"), goal = $("room-goal");
    if (line) line.textContent = room.asleep ? "她在睡覺，房間關燈了 💤"
      : room.where === "home" ? "她在家：" + (room.doing || "發呆")
      : "她出門了：" + (room.doing || "在外面") + "（房間空著）";
    if (meta) meta.textContent = "更新於 " + new Date((t || room.t) * 1000).toLocaleString("zh-TW", { hour12: false });
    if (goal) {
      const gl = room.goal;
      goal.hidden = !gl || !gl.name;
      if (gl && gl.name) {
        goal.querySelector(".goal-name").textContent = "存錢目標：" + gl.name;
        goal.querySelector(".goal-bar i").style.width = Math.max(0, Math.min(100, gl.progress)) + "%";
        goal.querySelector(".goal-pct").textContent = gl.progress >= 100 ? "存到了！" : "約 " + gl.progress + "%";
      }
    }
    const list = $("room-items");
    if (list) list.textContent = (room.slots || []).map((x) => x.name).join("、") || "還沒有買新家具";
    const dex = $("room-dex"), d = room.dex;
    if (dex) {
      const fish = (d?.fish || []).join("、"), flowers = (d?.flowers || []).join("、");
      dex.hidden = !fish && !flowers;
      dex.querySelector("span").textContent = [fish && "養過 " + fish, flowers && "種開過 " + flowers].filter(Boolean).join("；");
    }
  }
  async function readJson(url) {
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(r.status); return r.json();
  }
  async function refresh() {
    const canvas = $("room-canvas"); if (!canvas) return;
    const db = (document.querySelector('meta[name="firebase-database-url"]')?.content || "").replace(/\/$/, "");
    let data = null;
    if (/^https:\/\/[a-z0-9-]+(?:\.firebaseio\.com|\.[a-z0-9-]+\.firebasedatabase\.app)$/.test(db)) {
      try { data = await readJson(db + "/status.json"); } catch { data = null; }
    }
    // Firebase 讀成功就以它為準（沒有 room＝已撤下，不再拿 Pages 舊快照補）；只有讀不到時才用 Pages 快照
    if (!data) { try { data = await readJson("data/status.json?t=" + Date.now()); } catch { data = null; } }
    const room = data?.room;
    const box = $("room-box"); if (box) box.hidden = !room;
    if (!room) return;
    const view = { ...room, pet_fish: !!data?.pets?.fish?.name };
    // room-anim.js（縮放與動畫）有載入就交給它畫；沒載入或出錯就用靜態畫法
    let handled = false;
    if (typeof api.hook === "function") {
      try { await api.hook(view, { weather: room.weather || data?.cabin?.weather || "", temp: data?.cabin?.temp }); handled = true; } catch (e) { console.warn("room-anim", e); }
    }
    if (!handled) await draw(canvas, view);
    text(room, data.generated_at);
  }
  const api = { draw, refresh, scene, slotShift, load, getManifest, hook: null };
  window.dafeiyuRoom = api;
  refresh(); setInterval(refresh, 60000);
})();
