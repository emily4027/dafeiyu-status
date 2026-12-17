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
      bench: [[224, 96, 110]], swing: [[277, 204, 225]], rider: [[320, 462, 515]], shade: [[118, 214]],
      walk: [[300, 350], [700, 375], [462, 520], [140, 350]],  // 步道上
      play: [[452, 240], [649, 245], [277, 245]],
      bank: [[770, 330], [760, 560]], flowers: [[470, 330]],
      read: [[118, 214], [385, 445], [640, 500]], stand: [[277, 245], [452, 240], [649, 245], [200, 520]],
    },
    shop: {
      work: [[548, 314], [488, 330]], fridge: [[433, 192], [488, 192]],  // 收銀台後（腳在台後，台子蓋住下半身；避開右牆長椅）；冰箱前的窄走道（腳在走道、身體擋在冰箱前）
      restock: [[298, 290], [170, 192]], fridge_stock: [[488, 192]],  // 補貨：麵包架前、食品架前；補冰箱
      sweep: [[215, 296], [470, 296]],  // 掃地：中間兩排貨架之間的走道（別站門口）
      stand: [[120, 292], [365, 292], [320, 345], [100, 380]],  // 跟打工點錯開；別站門上（Fable 12/17）
    },
    arcade: {
      play: [[144, 374], [304, 374], [400, 374], [816, 662]],  // 方塊、踩地雷、方塊二號、貪食蛇大機台
      work: [[205, 541], [250, 541]],  // 獎品櫃台後、貼著櫃台內側（腳被櫃台擋住、上半身露出來）
      prizes: [[496, 368]], vending: [[376, 628]],  // 整理獎盃櫃、補販賣機（站左邊一點，機台才露得出來）
      sweep: [[330, 455], [470, 455]],  // 掃地：機台排和櫃台排中間的空地
      stand: [[600, 640], [690, 690], [480, 640], [400, 625]],
    },
    onsen: {
      soak: [[400, 262], [250, 210], [520, 232], [330, 150]], shower: [[870, 130]],  // 淋浴間裡
      work: [[490, 522]],  // 接待櫃台後（櫃台擋住下半身）
      towels: [[436, 512], [528, 512]],  // 櫃台後背對毛巾架整理毛巾
      sweep: [[300, 590], [660, 590]],  // 掃地：大廳榻榻米前
      stand: [[215, 572], [745, 572], [385, 590], [575, 590]],  // 避開櫃台（站櫃台位置會被整個擋住）
    },
    restaurant: {
      eat: [[176, 392, 400], [464, 392, 400], [784, 424, 430], [176, 488, 495]],
      work: [[300, 205]], counter: [[790, 150]],  // 廚房爐子前（背對鏡頭做菜）、點餐台後（櫃台蓋住下半身）
      stand: [[330, 470], [620, 470], [690, 520], [450, 575]],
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
    watch_clouds: ["bench", "sit_s"], shade: ["shade", "sit_s"], swing: ["swing", "sit_s"], rock: ["rider", "ride"],  // 跨坐（使用者 12/17：側坐不合邏輯）
    fish: ["bank", "stand"], skip_stones: ["bank", "stand"], watch_butterfly: ["flowers", "stand"], walk: ["walk", "walk_s"],
    visit: ["guest", "sit_s"],  // 去鄰居家串門子：坐待客桌
  });
  const STANDING = new Set(["stand", "walk", "walk_s", "back", "play_back", "yukata_s", "yukata_stand", "sweep"]);  // 站著的腳下畫影子
  // 場景裡人的放大倍數：電玩城原版家具比例偏大（機台約人的 2.2 倍高），人放大才不會像小玩偶（使用者 12/17）
  const PEOPLE_SCALE = { arcade: 1.35 };
  function grow(sp, spot, k) {  // 以腳底／坐點為中心放大
    if (!sp || k === 1) return sp;
    return { ...sp, x: spot[0] + (sp.x - spot[0]) * k, y: spot[1] + (sp.y - spot[1]) * k, w: sp.w * k, h: sp.h * k };
  }
  const own = (obj, key) => (obj && Object.hasOwn(obj, key) ? obj[key] : undefined);  // 代碼像 "constructor" 也不會取到內建函式
  // 鄰居的活動 → 各場景 [位置組, 姿勢]
  const NPC_ACT = {
    restaurant: { eat: ["eat", "sit_eat"], dinner: ["eat", "sit_eat"] },  // 打工走 TASKS.restaurant
    onsen: { soak: ["soak", "soak"], rest: ["stand", "yukata_stand"] },
    arcade: { play: ["play", "play_back"] },
    shop: { buy_drink: ["fridge", "play_back"] },
    park: { walk: ["walk", "walk"], read: ["read", "sit_read"], rest: ["bench", "sit_read"], play: ["play", "stand"] },
  };
  // 打工分工作（使用者 12/17：不要兩個人都顧櫃台）：[位置組, 她的姿勢, 鄰居的姿勢]；
  // 她每 30 分鐘換一種，一起打工的鄰居先補櫃台、再做剩下的
  const TASKS = {
    shop: [["work", "stand", "stand"], ["restock", "back", "play_back"], ["sweep", "sweep", "sweep"],
      ["fridge_stock", "back", "play_back"]],
    arcade: [["work", "stand", "stand"], ["prizes", "back", "play_back"], ["sweep", "sweep", "sweep"],
      ["vending", "back", "play_back"]],
    onsen: [["work", "stand", "yukata_stand"], ["towels", "back", "play_back"], ["sweep", "sweep", "sweep"]],
    restaurant: [["counter", "stand", "stand"], ["work", "back", "play_back"]],  // 店員：點餐台、爐子
  };
  const isWork = (act) => act === "work" || /^job_/.test(act || "");
  function slotNow() {
    const [h, m] = String(room?.town?.time || "00:00").split(":").map(Number);
    return Math.floor(((h || 0) * 60 + (m || 0)) / 30);
  }
  const herTask = (code) => TASKS[code][slotNow() % TASKS[code].length];
  function coworkerTask(code, herBusy, k) {  // 第 k 位一起打工的鄰居：櫃台沒人就先顧櫃台；她在顧櫃台就照時段輪流做其他工作
    const mine = herBusy ? herTask(code) : null;
    const rest = TASKS[code].filter((t) => t !== mine);
    const shift = mine === TASKS[code][0] ? slotNow() : 0;
    return rest[(shift + k) % rest.length];
  }
  // 在誰家裡：串門子或招待客人坐待客桌、看書休息坐閱讀椅、做家事站廚房；睡覺不畫人（只在說明寫）
  const HOME_ACT = { visit: ["guest", "sit_eat"], dinner: ["guest", "sit_eat"], read: ["read", "sit_read"],
    rest: ["read", "sit_read"], chores: ["chores", "stand"] };
  for (const code of Object.keys(HOST)) NPC_ACT[code] = HOME_ACT;
  // 主人在家睡覺（使用者 12/18：睡覺卻沒人、燈還開著）：閉眼格的頭放枕頭上、被子以下不畫，屋裡關燈冒 Z
  // [枕頭中心 x, 枕頭中心 y, 被子上緣 y]（場景單位，對照 home_*.webp 的床）
  const BED = { home_gpt: [843, 157, 177], home_gemini: [843, 127, 143], home_claude: [807, 152, 177] };
  async function sleeper(id, bed) {
    const p = own(npcPoses, id + "_stand"); if (!p) return null;
    const files = p.frames || [p.file];
    const im = await load("room/npc/" + files[files.length > 1 ? 1 : 0]);  // 第 2 格是閉眼
    if (!im) return null;
    return { im, x: bed[0] - p.ax, y: bed[1] - 20, w: p.w, h: p.h, depth: bed[2], clip: bed[2] + 2 };
  }
  const NIGHT_WIN = new Set(["shop", "home_gpt", "home_gemini", "home_claude"]);  // 有看得到外面的窗：晚上疊 <代碼>_night.png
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
    let rider = null;
    const hereHer = herPlace(room) === code;
    if (hereHer) {
      const act = room?.town?.her_act || "";
      let [group, pose] = HER[act] || (code === "arcade" ? ["play", "back"] : code === "onsen" ? ["soak", "soak"] : ["stand", "stand"]);
      if (isWork(act) && TASKS[code]) [group, pose] = herTask(code);  // 打工：照時段做櫃台、補貨、整理
      else if (isWork(act) && SPOTS[code].work) [group, pose] = ["work", "stand"];
      const got = take(code, group, used);
      const sp = got && grow(await herSprite(got.group === group ? pose : "stand", got.spot), got.spot, PEOPLE_SCALE[code] || 1);
      if (sp) people.push(sp);
      if (code === "park" && got?.group === "rider") rider = sp;
    }
    const npcs = (room?.town?.npcs || []).filter((n) => n.place === code && NPCS[n.id]);
    const herBusy = hereHer && isWork(room?.town?.her_act) && !!TASKS[code];
    let workers = 0, asleep = null;
    for (const n of npcs) {
      if (n.act === "sleep") {  // 在自己家睡覺：躺床上、關燈；不在自己家（不該發生）就不畫
        const bed = HOST[code] === n.id && BED[code];
        const sp = bed && await sleeper(n.id, bed);
        if (sp) { people.push({ ...sp, npc: true }); asleep = { x: bed[0] - 30, y: bed[1] - 12 }; }
        continue;
      }
      if (n.act === "work" && TASKS[code]) {  // 一起打工：做她沒在做的那種工作
        const [g, , pose] = coworkerTask(code, herBusy, workers++);
        const got = take(code, g, used);
        const sp = got && grow(await npcSprite(n.id, got.group === g ? pose : "stand", got.spot), got.spot, PEOPLE_SCALE[code] || 1);
        if (sp) people.push({ ...sp, npc: true, name: NPCS[n.id] });
        continue;
      }
      const fallback = code === "onsen" ? "yukata_stand" : "stand";
      const [group, pose] = own(NPC_ACT[code], n.act) || ["stand", fallback];
      const got = take(code, group, used);
      const sp = got && grow(await npcSprite(n.id, got.group === group ? pose : fallback, got.spot), got.spot, PEOPLE_SCALE[code] || 1);
      if (sp) people.push({ ...sp, npc: true, name: NPCS[n.id] });
    }
    const fronts = await Promise.all((info.front || []).map(async (f) => {
      const im = await load("room/scenes/" + f.file);
      return im && { im, x: f.x, y: f.y, w: f.w, h: f.h, depth: f.depth, plain: true };
    }));
    // 鯨魚圖左上角（x 15～53、頂端 13 列）是握把。只把握把疊回手前，鯨魚本體與座墊仍在近側腿後面。
    if (rider) {
      const whale = fronts[info.front.findIndex(f => f.file === "park_rider.png")];
      if (whale) {
        const grip = document.createElement("canvas");
        grip.width = whale.im.width;
        grip.height = 13;
        grip.getContext("2d").drawImage(whale.im, 15, 0, 39, 13, 15, 0, 39, 13);
        fronts.push({ ...whale, im: grip, h: whale.h * grip.height / whale.im.height, depth: rider.depth + 1 });
      }
    }
    const bgImg = await load("room/scenes/" + info.file);
    const nightWin = NIGHT_WIN.has(code) ? await load(`room/scenes/${code}_night.png`) : null;  // 窗外夜景
    if (my !== seq) return;  // 載圖時又切走了
    const all = [...people, ...fronts.filter(Boolean)].sort((a, b) => a.depth - b.depth);  // 近的蓋住遠的
    api.showScene({ key: code, size: info.size, bg: bgImg, nightWin, people: all, asleep, ...(FX[code] || {}) });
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
  // 來大肥魚家串門子的鄰居（town 地點 xjhome）：畫在小屋客廳空地，站著、有名牌（小屋單位跟場景一樣，人物同高）
  const HOME_GUEST_SPOTS = [[490, 505], [580, 478], [290, 525]];
  async function homeGuests(r) {
    if (!r || r.asleep) return [];
    const raw = Array.isArray(r.town?.npcs) ? r.town.npcs : [];
    const seen = new Set();  // 同一位只畫一次
    const list = raw.filter((n) => n && n.place === "xjhome" && own(NPCS, n.id) && n.act !== "sleep" && !seen.has(n.id) && seen.add(n.id));
    if (!list.length) return [];
    npcPoses ||= await getJson("room/npc/npc_poses.json");
    const out = [];
    for (const [i, n] of list.slice(0, HOME_GUEST_SPOTS.length).entries()) {
      const sp = await npcSprite(n.id, "stand", HOME_GUEST_SPOTS[i]);
      if (sp) out.push({ ...sp, kind: "npc", npc: true, name: NPCS[n.id], phase: 3 + i * 1.9 });
    }
    return out;
  }

  window.dafeiyuScenes = {
    homeGuests,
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
