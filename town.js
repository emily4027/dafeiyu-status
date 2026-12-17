// 小鎮地圖：讀 status.json 的 room.town（Firebase 優先，讀不到用 Pages 快照），在地圖上疊頭像。
// 資料只有固定代碼（角色 id、地點、活動、時間），這裡照白名單換成中文，不顯示任何自由文字。
(() => {
  "use strict";
  // 地點：[名稱, 頭像 x%, 頭像 y%, 名牌 x%, 名牌 y%]（map.webp 1536×1024；頭像站在門口空地，名牌在屋頂上）
  // 以後蓋新建築：地圖預留的空地畫上新建築後，在這裡加一行即可
  const PLACES = {
    onsen: ["湯屋", 20.8, 27.8, 20.8, 6], home_gpt: ["GPT 的家", 48.5, 27.8, 48.5, 6],
    home_gemini: ["Gemini 的家", 78.5, 27.8, 78.5, 6], shop: ["小賣部", 16.3, 60.5, 16.3, 34],
    park: ["公園", 36.5, 53.2, 42, 31], xjhome: ["大肥魚的家", 81.7, 60.5, 81.7, 34],
    arcade: ["電玩城", 17.9, 90.5, 17.9, 66], restaurant: ["餐廳", 46.9, 90.5, 46.9, 66],
    home_claude: ["Claude 的家", 76.5, 90.5, 76.5, 66],
  };
  const NPCS = { gpt: "GPT", gemini: "Gemini", claude: "Claude" };
  const ACTS = {
    buy_drink: "買飲料", chores: "做家事", dinner: "聚餐", eat: "吃東西", leave_note: "留了便條", play: "玩",
    read: "看書", rest: "休息", sleep: "睡覺", soak: "泡湯", visit: "串門子", walk: "散步", work: "打工",
  };
  const $ = (id) => document.getElementById(id);
  async function readJson(url) {
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(r.status); return r.json();
  }
  async function getData() {
    const db = (document.querySelector('meta[name="firebase-database-url"]')?.content || "").replace(/\/$/, "");
    if (/^https:\/\/[a-z0-9-]+(?:\.firebaseio\.com|\.[a-z0-9-]+\.firebasedatabase\.app)$/.test(db)) {
      try { return await readJson(db + "/status.json"); } catch { /* 改讀 Pages 快照 */ }
    }
    try { return await readJson("data/status.json?t=" + Date.now()); } catch { return null; }
  }
  function marker(src, name, title) {
    const el = document.createElement("div");
    el.className = "town-pin"; el.title = title;
    const img = document.createElement("img"); img.src = src; img.alt = name;
    const tag = document.createElement("span"); tag.textContent = name;
    el.append(img, tag); return el;
  }
  function render(town) {
    const box = $("town-pins"), list = $("town-list"), meta = $("town-meta");
    box.replaceChildren(); list.replaceChildren();
    for (const [label, , , lx, ly] of Object.values(PLACES)) {
      const tag = document.createElement("div");
      tag.className = "town-label"; tag.textContent = label;
      tag.style.left = lx + "%"; tag.style.top = ly + "%";
      box.append(tag);
    }
    const people = [];
    if (town.her && PLACES[town.her]) people.push({ id: "fish", place: town.her, name: "大肥魚", act: "" });
    for (const n of town.npcs || []) {
      if (NPCS[n.id] && PLACES[n.place]) people.push({ id: n.id, place: n.place, name: NPCS[n.id], act: ACTS[n.act] || "" });
    }
    const byPlace = {};
    for (const p of people) (byPlace[p.place] ||= []).push(p);
    for (const [place, group] of Object.entries(byPlace)) {
      const [label, x, y] = PLACES[place];
      group.forEach((p, i) => {
        const title = p.name + "：在" + label + (p.act ? "，" + p.act : "");
        const el = marker("town/" + p.id + ".png", p.name, title);
        // 同一個地點多人：左右排開
        el.style.left = `calc(${x}% + ${(i - (group.length - 1) / 2) * 1.05} * var(--pin))`;
        el.style.top = y + "%";
        box.append(el);
        const li = document.createElement("li");
        li.textContent = title; list.append(li);
      });
    }
    const hour = parseInt(String(town.time || "12").slice(0, 2), 10);
    $("town-map").classList.toggle("night", hour >= 20 || hour < 6);
    meta.textContent = "鎮上時間 " + (town.time || "--:--") + "（位置約每 15 分鐘更新）";
  }
  async function refresh() {
    const sec = $("s-town"); if (!sec) return;
    const room = (await getData())?.room;
    const town = room?.town;
    // 房間頁的場景切換（scenes.js）也用這份資料，免得再抓一次
    document.dispatchEvent(new CustomEvent("dafeiyu-room", { detail: room || null }));
    sec.hidden = !town;
    if (town) render(town);
  }
  refresh(); setInterval(refresh, 60000);
})();
