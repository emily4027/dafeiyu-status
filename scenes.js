// 房間頁的場景切換：她在哪個場景就切到哪（小屋、公園、小賣部、電玩城、湯屋、餐廳），也可以自己點按鈕看其他場景。
// 小屋沿用 room.js／room-anim.js 的畫布；其他場景是原版 Cabin World 圖層合成的靜態圖（tools/build_scenes.py）。
// 資料來自 town.js 送出的 dafeiyu-room 事件（只有地點代碼），不讀自由文字。
(() => {
  "use strict";
  const roomCanvas = document.getElementById("room-canvas");
  const bar = document.getElementById("scene-tabs");
  if (!roomCanvas || !bar) return;
  // 地點代碼 → [按鈕文字, 她的站位（場景單位，腳底）, 姿勢]
  const SCENES = {
    home: ["🏠 小屋"],
    park: ["🌳 公園", [224, 128], "stand_front"],
    shop: ["🏪 小賣部", [335, 405], "stand_front"],
    arcade: ["🕹️ 電玩城", [144, 392], "stand_back"],
    onsen: ["♨️ 湯屋", [420, 335], "stand_front"],
    restaurant: ["🍽️ 餐廳", [480, 560], "stand_front"],
  };
  const NPCS = { gpt: "GPT", gemini: "Gemini", claude: "Claude" };
  const ACTS = {
    buy_drink: "買飲料", chores: "做家事", dinner: "聚餐", eat: "吃東西", leave_note: "留了便條", play: "玩",
    read: "看書", rest: "休息", sleep: "睡覺", soak: "泡湯", visit: "串門子", walk: "散步", work: "打工",
  };
  const view = document.createElement("canvas");
  view.id = "scene-canvas"; view.hidden = true; view.width = 960; view.height = 640;
  roomCanvas.insertAdjacentElement("beforebegin", view);
  const note = document.createElement("div"); note.className = "note"; note.id = "scene-note"; note.hidden = true;
  view.insertAdjacentElement("afterend", note);
  const imgs = {};
  const load = (src) => imgs[src] ||= new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  let meta = null, room = null, current = "home", picked = false;
  const buttons = {};
  // 網址 ?scene=park 可以直接開某個場景（分享連結、測試用）
  const asked = new URLSearchParams(location.search).get("scene");
  if (asked && SCENES[asked]) { current = asked; picked = true; }

  function herPlace(r) {
    if (!r || r.asleep || r.where === "home") return "home";
    const p = r.town?.her;
    if (p === "xjhome") return "home";
    return SCENES[p] ? p : "";  // 去鄰居家等沒有場景圖的地方：不標示
  }
  function syncTabs() {
    const here = herPlace(room);
    for (const [code, b] of Object.entries(buttons)) {
      b.textContent = SCENES[code][0] + (code === here ? " 📍" : "");
      b.classList.toggle("on", code === current);
      b.setAttribute("aria-pressed", code === current ? "true" : "false");
    }
  }
  async function paint() {
    const home = current === "home";
    roomCanvas.hidden = !home;
    roomCanvas.closest(".card")?.classList.toggle("scene-out", !home);  // 小屋的縮放按鈕只在小屋顯示
    view.hidden = home; note.hidden = home;
    syncTabs();
    if (home) return;
    meta ||= await fetch("room/scenes/scenes.json").then((r) => r.json()).catch(() => ({}));
    const info = meta[current]; if (!info) return;
    const [w, h] = info.size;
    view.width = w * 1.5; view.height = h * 1.5;  // 跟合成圖同解析度
    const g = view.getContext("2d"); g.imageSmoothingEnabled = false;
    const bg = await load("room/scenes/" + info.file);
    if (current !== info.file.split(".")[0]) return;  // 載圖時又切走了
    if (bg) g.drawImage(bg, 0, 0, view.width, view.height);
    const hour = parseInt(String(room?.town?.time || "12").slice(0, 2), 10);
    view.classList.toggle("night", hour >= 20 || hour < 6);
    const hereHer = herPlace(room) === current;
    const [, spot, pose] = SCENES[current];
    if (hereHer && spot) {
      const im = await load("room/pose_" + pose + ".png");
      if (im) g.drawImage(im, (spot[0] - 41) * 1.5, (spot[1] - 75) * 1.5, im.width * 1.5, im.height * 1.5);
    }
    const others = (room?.town?.npcs || []).filter((n) => n.place === current && NPCS[n.id])
      .map((n) => NPCS[n.id] + (ACTS[n.act] ? "（" + ACTS[n.act] + "）" : ""));
    const who = [hereHer ? "大肥魚在這裡" : "大肥魚不在這裡"];
    if (others.length) who.push("鄰居：" + others.join("、"));
    note.textContent = who.join("；");
  }
  function show(code, byUser) {
    if (!SCENES[code]) return;
    if (byUser) picked = true;
    current = code; paint();
  }
  for (const code of Object.keys(SCENES)) {
    const b = document.createElement("button"); b.type = "button";
    b.addEventListener("click", () => show(code, true));
    buttons[code] = b; bar.appendChild(b);
  }
  document.addEventListener("dafeiyu-room", (e) => {
    room = e.detail;
    // 自己沒點過就跟著她走；點過就停在你選的場景
    const here = herPlace(room);
    if (!picked && here) current = here;
    paint();
  });
  syncTabs();
})();
