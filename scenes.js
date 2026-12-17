// 房間頁的場景切換：她在哪個場景就切到哪（小屋、公園、小賣部、電玩城、湯屋、餐廳、三位鄰居的家），也可以自己點按鈕看其他場景。
// 鄰居的家是另外生的整張室內圖（家具畫在圖裡，沒有前景圖層）。
// 小屋沿用 room.js／room-anim.js；其他場景是原版 Cabin World 圖層合成的底圖（tools/build_scenes.py），
// 交給 room-anim.js 的 showScene 用同一套縮放、拖曳與動畫來畫。
// 人物照「正在做的事」擺：吃飯坐在餐桌後、泡湯泡在池裡、玩遊戲站在機台前……
// 資料來自 town.js 送出的 dafeiyu-room 事件（只有地點與活動的固定代碼），不讀自由文字。
(() => {
  "use strict";
  const roomCanvas = document.getElementById("room-canvas");
  const bar = document.getElementById("scene-tabs");
  if (!roomCanvas || !bar) return;
  const TABS = { home: "🏠 小屋", park: "🌳 公園", shop: "🏪 小賣部", arcade: "🕹️ 電玩城", onsen: "♨️ 湯屋", restaurant: "🍽️ 餐廳",
    home_gpt: "🍀 GPT 家", home_gemini: "⭐ Gemini 家", home_claude: "📚 Claude 家" };
  const HOST = { home_gpt: "gpt", home_gemini: "gemini", home_claude: "claude" };  // 誰的家
  const NPCS = { gpt: "GPT", gemini: "Gemini", claude: "Claude" };
  const ACTS = {
    buy_drink: "買飲料", chores: "做家事", dinner: "聚餐", eat: "吃東西", leave_note: "留了便條", play: "玩",
    read: "看書", rest: "休息", sleep: "睡覺", soak: "泡湯", visit: "串門子", walk: "散步", work: "打工",
  };

  // ---------- 各場景的位置（場景單位）----------
  // 站：[x, 腳底 y]；坐：[x, 坐點 y, 深度]（深度要比椅子大、比前面的桌子小，桌子才會蓋住腿）
  // 第 4 個數字＝裁切線 y：被地板圖裡的牆或池邊擋住時，只畫這條線以上（家具都是獨立圖層，會自己照深度擋）
  const SPOTS = {
    park: {
      bench: [[224, 96, 110]], swing: [[277, 196, 225]], rider: [[311, 488, 515]], shade: [[118, 214]],
      walk: [[300, 350], [700, 350], [462, 520], [140, 350]],  // 步道上
      play: [[452, 240], [649, 245], [277, 245]],
      bank: [[770, 330], [760, 560]], flowers: [[470, 330]],
      read: [[118, 214], [385, 445], [640, 500]], stand: [[277, 245], [452, 240], [649, 245], [200, 520]],
    },
    shop: {
      work: [[548, 336], [488, 336]], fridge: [[433, 192], [488, 192]],  // 收銀台後（腳在台後，台子蓋住下半身；避開右牆長椅）；冰箱前的窄走道（腳在走道、身體擋在冰箱前）
      stand: [[190, 292], [300, 292], [335, 405], [100, 292]],
    },
    arcade: {
      play: [[144, 374], [304, 374], [400, 374], [816, 662]],  // 方塊、踩地雷、方塊二號、貪食蛇大機台
      stand: [[600, 640], [660, 600], [480, 640], [400, 625]],
    },
    onsen: {
      soak: [[400, 262], [250, 210], [520, 232], [330, 150]], shower: [[870, 130]],  // 淋浴間裡
      stand: [[240, 565], [480, 560], [700, 565], [600, 565]],
    },
    restaurant: {
      eat: [[176, 392, 400], [464, 392, 400], [784, 424, 430], [176, 488, 495]],
      work: [[300, 205], [816, 205]],  // 廚房爐子前、點餐台前
      stand: [[330, 470], [620, 470], [690, 520], [600, 540]],
    },
    // 鄰居的家（家具畫在圖裡）：guest＝待客桌兩側的椅子（她和主人各坐一邊），read＝閱讀扶手椅，chores＝廚房流理台前
    home_gpt: {
      guest: [[81, 412, 420], [256, 412, 420]], read: [[741, 431, 440]], chores: [[294, 269]],
      stand: [[437, 500], [562, 487], [375, 350], [650, 380]],
    },
    home_gemini: {
      guest: [[134, 375, 385], [262, 375, 385]], read: [[790, 450, 460], [612, 287, 295]], chores: [[156, 281]],
      stand: [[475, 487], [350, 512], [625, 437], [450, 330]],
    },
    home_claude: {
      guest: [[98, 394, 400], [282, 394, 400], [190, 462, 470]], read: [[800, 406, 415]], chores: [[181, 269]],
      stand: [[475, 487], [594, 437], [387, 350], [640, 330]],
    },
  };
  // 她的活動代碼（行程 use）→ [位置組, 姿勢]；沒列到的用 stand、站姿
  const HER = Object.assign(Object.create(null), {
    meal: ["eat", "eat_s"], soak: ["soak", "soak"], shower: ["shower", "yukata_s"],
    watch_clouds: ["bench", "sit_s"], shade: ["shade", "sit_s"], swing: ["swing", "sit_s"], rock: ["rider", "sit_s"],
    fish: ["bank", "stand"], skip_stones: ["bank", "stand"], watch_butterfly: ["flowers", "stand"], walk: ["walk", "walk_s"],
    visit: ["guest", "sit_s"],  // 去鄰居家串門子：坐待客桌
  });
  const STANDING = new Set(["stand", "walk", "walk_s", "back", "play_back", "yukata_s", "yukata_stand"]);  // 站著的腳下畫影子
  const own = (obj, key) => (obj && Object.hasOwn(obj, key) ? obj[key] : undefined);  // 代碼像 "constructor" 也不會取到內建函式
  // 鄰居的活動 → 各場景 [位置組, 姿勢]
  const NPC_ACT = {
    restaurant: { eat: ["eat", "sit_eat"], dinner: ["eat", "sit_eat"], work: ["work", "stand"] },
    onsen: { soak: ["soak", "soak"], rest: ["stand", "yukata_stand"] },
    arcade: { play: ["play", "play_back"] },
    shop: { work: ["work", "stand"], buy_drink: ["fridge", "play_back"] },
    park: { walk: ["walk", "walk"], read: ["read", "sit_read"], rest: ["bench", "sit_read"], play: ["play", "stand"] },
  };
  // 在誰家裡：串門子或招待客人坐待客桌、看書休息坐閱讀椅、做家事站廚房；睡覺不畫人（只在說明寫）
  const HOME_ACT = { visit: ["guest", "sit_eat"], dinner: ["guest", "sit_eat"], read: ["read", "sit_read"],
    rest: ["read", "sit_read"], chores: ["chores", "stand"] };
  for (const code of Object.keys(HOST)) NPC_ACT[code] = HOME_ACT;
  const FX = {
    park: { outdoor: true, petals: [[0, 0, 190, 230], [880, 0, 80, 140]] },
    onsen: { steam: [[60, 40, 640, 200]] },
    restaurant: { steam: [[248, 70, 176, 50]] },
  };

  const api = window.dafeiyuRoom;
  const note = document.createElement("div"); note.className = "note"; note.id = "scene-note"; note.hidden = true;
  roomCanvas.insertAdjacentElement("afterend", note);
  const imgs = {};
  const load = (src) => imgs[src] ||= new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  const getJson = (url) => fetch(url).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  let meta = null, actors = null, npcPoses = null, room = null, current = "home", picked = false, seq = 0;
  const buttons = {};
  const asked = new URLSearchParams(location.search).get("scene");  // ?scene=park 直接開某個場景
  if (asked && TABS[asked]) { current = asked; picked = true; }

  function herPlace(r) {
    if (!r || r.asleep || r.where === "home") return "home";
    const p = r.town?.her;
    if (p === "xjhome") return "home";
    return TABS[p] ? p : "";  // 去鄰居家等沒有場景圖的地方：不標示
  }
  function syncTabs() {
    const here = herPlace(room);
    for (const [code, b] of Object.entries(buttons)) {
      b.textContent = TABS[code] + (code === here ? " 📍" : "");
      b.classList.toggle("on", code === current);
      b.setAttribute("aria-pressed", code === current ? "true" : "false");
    }
  }

  // 從位置組拿一個還沒人用的位置；組用完就退回 stand
  function take(code, group, used) {
    for (const g of [group, "stand"]) {
      for (const s of SPOTS[code][g] || []) {
        const key = s[0] + "," + s[1];
        if (!used.has(key)) { used.add(key); return { spot: s, group: g }; }
      }
    }
    return null;
  }
  // 她的圖：actors.json 的動作（2 倍圖、錨點），或房間的站姿
  async function herSprite(pose, spot) {
    const a = actors[pose];
    if (a) {
      const frames = (await Promise.all(a.frames.map((f) => load("room/actors/" + f)))).filter(Boolean);
      if (!frames.length) return null;
      return { im: frames[0], frames: frames.length > 1 ? frames : null, ms: a.ms,
        x: spot[0] - a.ax, y: spot[1] - a.ay, w: a.w, h: a.h, depth: spot[2] ?? spot[1],
        shadow: STANDING.has(pose) && !spot[3] ? spot[1] : 0, clip: spot[3] || 0 };
    }
    const im = await load("room/pose_stand_front.png"); if (!im) return null;
    return { im, x: spot[0] - 41, y: spot[1] - 75, w: im.width, h: im.height, depth: spot[1], shadow: spot[1] };
  }
  // 鄰居的圖：有那個姿勢的圖就用（room/npc/<id>_<姿勢>.png，2 倍、npc_poses.json 記錨點），沒有就站著
  async function npcSprite(id, pose, spot) {
    const p = own(npcPoses, id + "_" + pose);
    const frames = p ? (await Promise.all((p.frames || [p.file]).map((f) => load("room/npc/" + f)))).filter(Boolean) : [];
    const im = frames[0];
    if (im) return { im, frames: frames.length > 1 ? frames : null, ms: p.ms, x: spot[0] - p.ax, y: spot[1] - p.ay,
      w: p.w, h: p.h, depth: spot[2] ?? spot[1], shadow: STANDING.has(pose) && !spot[3] ? spot[1] : 0, clip: spot[3] || 0 };
    const st = await load("room/npc/" + id + ".png"); if (!st) return null;
    const w = st.width / 2, h = st.height / 2;
    return { im: st, x: spot[0] - w / 2, y: spot[1] - h, w, h, depth: spot[1], shadow: spot[1] };
  }

  async function paint() {
    const my = ++seq, code = current;
    syncTabs();
    if (!api?.showScene) return;  // room-anim.js 沒載入：只能看小屋
    if (code === "home") { note.hidden = true; api.showHome(); return; }
    [meta, actors, npcPoses] = await Promise.all([meta || getJson("room/scenes/scenes.json"),
      actors || getJson("room/actors/actors.json"), npcPoses || getJson("room/npc/npc_poses.json")]);
    const info = meta[code]; if (!info) return;
    const used = new Set(), people = [];
    const hereHer = herPlace(room) === code;
    if (hereHer) {
      const act = room?.town?.her_act || "";
      let [group, pose] = HER[act] || (code === "arcade" ? ["play", "back"] : code === "onsen" ? ["soak", "soak"] : ["stand", "stand"]);
      if ((act === "work" || /^job_/.test(act)) && SPOTS[code].work) [group, pose] = ["work", "stand"];  // 打工：站在櫃台後（插件傳 work）
      const got = take(code, group, used);
      const sp = got && await herSprite(got.group === group ? pose : "stand", got.spot);
      if (sp) people.push(sp);
    }
    const npcs = (room?.town?.npcs || []).filter((n) => n.place === code && NPCS[n.id]);
    for (const n of npcs) {
      if (n.act === "sleep") continue;  // 在家睡覺：不畫人
      const fallback = code === "onsen" ? "yukata_stand" : "stand";
      const [group, pose] = own(NPC_ACT[code], n.act) || ["stand", fallback];
      const got = take(code, group, used);
      const sp = got && await npcSprite(n.id, got.group === group ? pose : fallback, got.spot);
      if (sp) people.push({ ...sp, npc: true, name: NPCS[n.id] });
    }
    const fronts = await Promise.all((info.front || []).map(async (f) => {
      const im = await load("room/scenes/" + f.file);
      return im && { im, x: f.x, y: f.y, w: f.w, h: f.h, depth: f.depth, plain: true };
    }));
    const bgImg = await load("room/scenes/" + info.file);
    if (my !== seq) return;  // 載圖時又切走了
    const all = [...people, ...fronts.filter(Boolean)].sort((a, b) => a.depth - b.depth);  // 近的蓋住遠的
    api.showScene({ key: code, size: info.size, bg: bgImg, people: all, ...(FX[code] || {}) });
    const others = npcs.map((n) => NPCS[n.id] + (n.act === "visit" && HOST[code] === n.id ? (hereHer ? "（招待大肥魚）" : "（招待客人）")
      : ACTS[n.act] ? "（" + ACTS[n.act] + "）" : ""));
    const who = [hereHer ? "大肥魚在這裡" : "大肥魚不在這裡"];
    if (others.length) who.push("鄰居：" + others.join("、"));
    note.textContent = who.join("；"); note.hidden = false;
  }
  function show(code, byUser) {
    if (!TABS[code]) return;
    if (byUser) picked = true;
    current = code; paint();
  }
  for (const code of Object.keys(TABS)) {
    const b = document.createElement("button"); b.type = "button";
    b.addEventListener("click", () => show(code, true));
    buttons[code] = b; bar.appendChild(b);
  }
  window.dafeiyuScenes = {
    goHer() { const here = herPlace(room); if (!here || here === "home") return false; show(here, true); return true; },
    spots: SPOTS,  // 檢查位置用（開發者工具）
  };
  document.addEventListener("dafeiyu-room", (e) => {
    room = e.detail;
    // 自己沒點過就跟著她走；點過就停在你選的場景
    const here = herPlace(room);
    if (!picked && here) current = here;
    paint();
  });
  syncTabs();
})();
