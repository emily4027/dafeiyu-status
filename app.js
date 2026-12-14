// 讀 Firebase 或 repo 的公開快照。資料由 AstrBot 插件 astrbot_plugin_status_page 產生。
// 版面跟 AstrBot 儀表板一樣；這裡沒有任何寫入功能。所有資料都用 textContent 放進畫面。
(function () {
  const $ = (id) => document.getElementById(id);
  const configuredDb = (document.querySelector('meta[name="firebase-database-url"]')?.content || "").replace(/\/$/, "");
  const firebaseDb = /^https:\/\/[a-z0-9-]+(?:\.firebaseio\.com|\.[a-z0-9-]+\.firebasedatabase\.app)$/.test(configuredDb)
    ? configuredDb : "";

  async function readJson(url, cache = "no-store") {
    const response = await fetch(url, { cache, signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }

  async function loadCabinImage(img, version) {
    try {
      const picture = await readJson(firebaseDb + "/image/" + version + ".json", "force-cache");
      if (picture?.mime === "image/jpeg" && typeof picture.base64 === "string"
          && picture.base64.length <= 133336 && /^[A-Za-z0-9+/]+={0,2}$/.test(picture.base64)) {
        img.src = "data:image/jpeg;base64," + picture.base64;
        img.hidden = false;
      }
    } catch {
      // 圖片讀取失敗時保留文字近況。
    }
  }

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "class") n.className = v;
      else if (k === "style") n.style.cssText = v;
      else n.setAttribute(k, v);
    }
    for (const c of kids) if (c != null && c !== "") n.append(c instanceof Node ? c : String(c));
    return n;
  }
  const safeUrl = (u, bvid) => /^https:\/\/(www\.)?(bilibili\.com|b23\.tv)\//.test(String(u || "")) ? u
    : /^BV[0-9A-Za-z]{10}$/.test(String(bvid || "")) ? "https://www.bilibili.com/video/" + bvid : null;
  const link = (title, u, bvid) => { const h = safeUrl(u, bvid);
    return h ? el("a", { class: "lnk", href: h, target: "_blank", rel: "noopener noreferrer" }, title) : el("span", {}, title); };

  function ago(ts) {
    const s = Math.max(0, Date.now() / 1000 - ts);
    if (s < 90) return "剛剛";
    if (s < 3600) return Math.round(s / 60) + " 分鐘前";
    if (s < 86400) return Math.round(s / 3600) + " 小時前";
    return Math.round(s / 86400) + " 天前";
  }
  const clock = (ts) => new Date(ts * 1000).toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const hm = (ts) => new Date(ts * 1000).toLocaleTimeString("zh-TW", { hour: "2-digit", minute: "2-digit", hour12: false });
  const scoreCls = (s) => s == null ? "muted" : s >= 7 ? "ok" : s <= 5 ? "bad" : "";
  const scoreCell = (s) => el("td", { class: "num " + scoreCls(s) }, el("b", {}, s == null ? "—" : s));
  const row = (...cells) => el("tr", {}, ...cells);
  const head = (...names) => el("tr", {}, ...names.map((x) => el("th", {}, x)));
  const empty = (text) => el("div", { class: "muted" }, text);

  // ------------------------------------------------------------ 看影片
  let vFilter = "全部", videos = [];
  function renderVideos() {
    const srcs = ["全部", ...new Set(videos.map((v) => v.source))];
    if (!srcs.includes(vFilter)) vFilter = "全部";
    $("v-filters").replaceChildren(...srcs.map((k) => {
      const n = k === "全部" ? videos.length : videos.filter((v) => v.source === k).length;
      const b = el("button", { type: "button", class: k === vFilter ? "on" : "", "aria-pressed": String(k === vFilter) }, `${k}（${n}）`);
      b.onclick = () => { vFilter = k; renderVideos(); $("v-table").parentElement.scrollTop = 0; };
      return b;
    }));
    const rows = videos.filter((v) => vFilter === "全部" || v.source === vFilter);
    $("v-table").replaceChildren(head("分數", "影片", "來源", "時間", "她的感想"), ...rows.map((v) => row(
      scoreCell(v.score),
      el("td", {}, link(v.title, v.url, v.bvid), el("div", { class: "muted" }, v.author || "")),
      el("td", {}, el("span", { class: "pill" }, v.source)),
      el("td", { class: "num" }, ago(v.time)),
      el("td", {}, v.review ? (v.kind === "reply" ? "💬 " + v.review : v.review) : ""))));
    if (!rows.length) $("v-table").append(row(el("td", { class: "muted", colspan: "5" }, "最近還沒看影片")));
  }

  // ------------------------------------------------------------ 興趣
  const POL = { like: ["喜歡", "--c2"], curious: ["好奇", "--c1"], fatigue: ["看膩", "--c7"], dislike: ["不喜歡", "--c5"] };
  function renderInterests(items) {
    $("s-interest").hidden = !items.length;
    const top = Math.max(0.1, ...items.map((x) => x.weight));
    $("interests").replaceChildren(...items.map((x) => {
      const p = POL[x.polarity] || [x.polarity, "--c1"];
      return el("div", { class: "hbar", title: `${x.value}：${p[0]}` }, el("span", { class: "name" }, x.value),
        el("span", { class: "track" }, el("span", { class: "fill", style: `width:${(100 * x.weight / top).toFixed(1)}%;background:var(${p[1]})` })),
        el("span", { class: "n" }, Number(x.weight).toFixed(1)));
    }));
    $("int-legend").replaceChildren(...Object.values(POL).map((p) => el("span", {}, el("i", { style: `background:var(${p[1]})` }), p[0])));
  }

  // ------------------------------------------------------------ 追劇
  const ranges = (nums) => { const a = [...new Set(nums || [])].sort((x, y) => x - y), out = [];
    for (let i = 0; i < a.length; i++) { let j = i; while (a[j + 1] === a[j] + 1) j++; out.push(i === j ? `${a[i]}` : `${a[i]}～${a[j]}`); i = j; }
    return out.join("、"); };
  function epLine(x) {
    const p = x.progress;
    if (!p) return x.total ? `看到第 ${x.watched} 集／共 ${x.total} 集` : "";
    const next = x.state === "active" ? ranges(p.new) : "";
    const gaps = ranges([...(p.missing || []), ...(next ? [] : p.new || [])]);
    return `看到第 ${p.current ?? "?"} 集／共 ${p.total ?? "?"} 集・看過 ${p.watched ?? 0} 集${gaps ? `（缺 ${gaps}）` : ""}${next ? `・接下來 ${next}` : ""}`;
  }
  const biItem = (title, author, line, tag) => el("div", { class: "bi" },
    el("div", { class: "t" }, title, tag ? " " : "", tag ? el("span", { class: "pill " + tag[1] }, tag[0]) : null),
    author ? el("div", { class: "d" }, author) : null, line ? el("div", {}, line) : null);
  function zone(id, nodes, none) {
    $(id + "-n").textContent = nodes.length ? `（${nodes.length}）` : "";
    $(id).replaceChildren(...(nodes.length ? nodes : [empty(none)]));
  }
  function renderBinge(series, queue) {
    const list = series.slice().reverse();
    zone("bz-active", list.filter((x) => x.state === "active").map((x) => biItem(x.title, x.author, epLine(x))), "目前沒有在看的合集");
    zone("bz-wait", list.filter((x) => x.state === "caught_up").map((x) => biItem(x.title, x.author, epLine(x))), "目前沒有等更新的合集");
    zone("bz-queue", queue.map((q) => biItem(`${q.rank}. ${q.title}`, q.author, "", q.has_new ? ["有新集", "ok"] : null)), "目前沒有在排隊的合集");
    const ended = list.filter((x) => !["active", "caught_up", "update_wait"].includes(x.state));
    $("bz-ended").hidden = !ended.length;
    $("bz-ended-sum").textContent = `已結束（${ended.length}）`;
    $("bz-ended-list").replaceChildren(...ended.map((x) => biItem(x.title, x.author, epLine(x), [x.status, x.state === "done" ? "" : "bad"])));
  }

  // ------------------------------------------------------------ 其他區
  function renderCabin(c, fromFirebase) {
    $("s-cabin").hidden = !c;
    if (!c) return;
    // 她在做什麼一律看生活狀態（c.life），跟小屋遊戲開沒開無關；小屋只提供畫面。讀不到生活狀態才用小屋的
    $("cabin-line").textContent = c.life ? (c.asleep ? "💤 在睡覺"
      : "📍 " + (c.place ? "在" + c.place + "・" : "") + (c.doing || "在家發呆"))
      : !c.open ? "🚪 小屋現在沒開" : c.asleep ? "💤 在小屋的床上睡覺"
      : "📍 在" + (c.place || "小屋") + (c.zone ? "（" + c.zone + "）" : "") + "・" + (c.doing || "沒在做什麼");
    const meta = [];
    if (c.open || c.life) {
      if (c.mood) meta.push("心情：" + (c.mood_icon ? c.mood_icon + " " : "") + c.mood);
      if (c.open && c.wallet != null) meta.push("零用錢 " + c.wallet);
      if (c.weather) meta.push(c.weather + (Number.isFinite(c.temp) ? " " + Math.round(c.temp) + "°C" : ""));
    }
    if (c.img) meta.push("畫面拍於 " + clock(c.img));
    $("cabin-meta").textContent = meta.join("・");
    const img = $("cabin-img");
    img.hidden = true;
    if (fromFirebase) {
      if (typeof c.image_version === "string" && /^[0-9a-f]{64}$/.test(c.image_version)) {
        void loadCabinImage(img, c.image_version);
      }
    } else if (Number.isFinite(c.img)) {
      img.src = "data/cabin.jpg?v=" + c.img;
      img.hidden = false;
    }
    const today = c.today || [];
    $("cabin-today").replaceChildren(...(today.length ? today.map((x) => row(el("td", { class: "num" }, hm(x.t)), el("td", {}, x.text + (x.n > 1 ? `（${x.n} 次）` : ""))))
      : [row(el("td", { class: "muted" }, "今天在小屋還沒做什麼"))]));
  }
  function renderPets(p) {
    $("s-pets").hidden = !p;
    if (!p) return;
    const f = p.fish, pl = p.plant;
    // 觀察日記：小魚、花各自放在自己的卡片裡，只列最近 3 天；更早的用右上角日期選一天看（12/15 使用者）
    const observe = (box, list, rows) => {
      const obs = Array.isArray(rows) ? rows.filter((o) => o && DAY_RE.test(o.date) && o.text) : [];
      $(box).hidden = !obs.length;
      const line = (o) => el("div", { class: "obs" }, el("span", { class: "obs-day" }, dLabel(o.date)), el("span", {}, o.text));
      const pick = $(box).querySelector(".obs-date"), back = $(box).querySelector(".obs-back");
      const show = (day) => {
        const hit = day ? obs.filter((o) => o.date === day) : obs.slice(0, RECENT);
        $(list).replaceChildren(...(hit.length ? hit.map(line) : [el("div", { class: "obs muted" }, "這天沒有觀察")]));
        pick.value = day || ""; back.hidden = !day;
      };
      if (obs.length) { pick.min = obs[obs.length - 1].date; pick.max = obs[0].date; }
      pick.hidden = obs.length <= RECENT;  // 只有三天以內就不用翻
      pick.onchange = () => show(DAY_RE.test(pick.value) ? pick.value : "");
      back.onclick = () => show("");
      show(DAY_RE.test(pick.value) && obs.some((o) => o.date === pick.value) ? pick.value : "");  // 每 60 秒重畫時保留正在看的那天
    };
    // 取名經過：「名字由來：12/09 她自己取的・理由」
    const naming = (box, n) => {
      const parts = n ? [n.when ? n.when + " " + (n.how || "取的") : n.how, n.note ? "「" + n.note + "」" : ""].filter(Boolean) : [];
      $(box).hidden = !parts.length;
      $(box).textContent = parts.length ? "名字由來：" + parts.join("・") : "";
    };
    $("pet-fish").hidden = !f;
    if (f) {
      $("fish-line").textContent = "🐟 " + f.name + "・" + f.hunger;
      $("fish-meta").textContent = ["養了 " + f.age_days + " 天", "大約 " + f.size_cm + " 公分", f.fed ? "上次餵：" + f.fed : ""].filter(Boolean).join("・");
      naming("fish-name", f.named);
      observe("fish-obs-box", "fish-obs", f.observe);
    }
    $("pet-plant").hidden = !pl;
    if (pl) {
      $("plant-line").textContent = pl.icon + " " + [pl.name, pl.stage_name, pl.soil].filter(Boolean).join("・");
      $("plant-bar").style.width = Math.max(0, Math.min(100, pl.moisture)) + "%";
      $("plant-meta").textContent = ["土壤水分 " + pl.moisture + "%", pl.planted ? pl.planted + " 種下" : ""].filter(Boolean).join("・");
      naming("plant-name", pl.named);
      observe("plant-obs-box", "plant-obs", pl.observe);
    }
  }
  function renderBrowse(b) {
    $("s-browse").hidden = !b;
    if (!b) return;
    const kws = (b.keywords || []).join("、");
    $("browse-meta").textContent = clock(b.time) + "，看了 " + b.picks.length + " 支" + (kws ? "，搜了：" + kws : "");
    $("picks").replaceChildren(head("分數", "影片", "為什麼點進去"), ...b.picks.map((p) => row(scoreCell(p.score), el("td", {}, link(p.title, null, p.bvid)), el("td", {}, p.why || ""))));
    const words = (b.next_keywords || []).join("、");
    $("next-kw").textContent = (b.next_at ? "下一輪大約 " + clock(b.next_at) : "") + (words ? (b.next_at ? "，" : "") + "想搜：" + words : "");
  }

  // ------------------------------------------------------------ 日記：一次只看一天，日期選擇＋前後一篇＋最近 3 天（12/15 使用者：更早的自己用日期翻）
  let diary = { dates: [], days: {} }, dSel = "";
  const RECENT = 3;  // 日記按鈕列與觀察日記都只列最近幾天
  const WEEK = "日一二三四五六";
  const dLabel = (s) => { const [y, m, d] = s.split("-").map(Number); return `${m}/${d}（${WEEK[new Date(y, m - 1, d).getDay()]}）`; };
  function renderDiary() {
    const dates = diary.dates, raw = Object.prototype.hasOwnProperty.call(diary.days, dSel) ? diary.days[dSel] : null;
    const day = raw && typeof raw === "object" ? raw : null;
    const input = $("d-date");
    input.value = dSel;
    if (dates.length) { input.min = dates[dates.length - 1]; input.max = dates[0]; }
    const older = dates.find((x) => x < dSel), newer = [...dates].reverse().find((x) => x > dSel);
    $("d-prev").disabled = !older; $("d-next").disabled = !newer;
    $("d-prev").onclick = () => { if (older) pickDay(older); };
    $("d-next").onclick = () => { if (newer) pickDay(newer); };
    $("d-recent").replaceChildren(...dates.slice(0, RECENT).map((x) => {
      const b = el("button", { type: "button", class: x === dSel ? "on" : "", "aria-pressed": String(x === dSel) }, dLabel(x));
      b.onclick = () => pickDay(x);
      return b;
    }));
    if (!dSel) { $("d-body").replaceChildren(el("div", { class: "d-empty" }, "還沒有日記")); return; }
    if (!day) { $("d-body").replaceChildren(el("h3", {}, dLabel(dSel)), el("div", { class: "d-empty" }, "這天沒有日記")); return; }
    const hl = Array.isArray(day.highlights) ? day.highlights.filter((h) => typeof h === "string" && h) : [];
    const meta = [typeof day.mood === "string" && day.mood ? "心情：" + day.mood : "", Number.isFinite(day.written_at) ? "寫於 " + clock(day.written_at) : ""].filter(Boolean).join("・");
    $("d-body").replaceChildren(...[el("h3", {}, dLabel(dSel)), meta ? el("div", { class: "note" }, meta) : null,
      el("div", { class: "d-text" }, typeof day.text === "string" ? day.text : ""),
      hl.length ? el("div", { class: "note", style: "margin-top:10px" }, "今天的重點") : null,
      hl.length ? el("ul", {}, ...hl.map((h) => el("li", {}, h))) : null].filter(Boolean));
  }
  $("d-date").addEventListener("change", (e) => { if (DAY_RE.test(e.target.value)) pickDay(e.target.value); });
  // 換一天：網址跟著改成 #diary-日期（可以直接分享），不新增瀏覽紀錄
  function pickDay(x) {
    dSel = x; renderDiary();
    try { history.replaceState(null, "", "#diary-" + x); } catch {}
  }

  // ------------------------------------------------------------ 分頁：#diary 或 #diary-日期 是日記分頁，其他是首頁
  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  function route() {
    const m = /^#diary(?:-(\d{4}-\d{2}-\d{2}))?$/.exec(location.hash);
    const onDiary = !!m;
    $("home").hidden = onDiary; $("s-diary").hidden = !onDiary;
    $("nav-diary").classList.toggle("on", onDiary);
    $("nav-diary").setAttribute("aria-current", onDiary ? "page" : "false");
    if (onDiary) {
      if (m[1] && m[1] !== dSel) { dSel = m[1]; if (dataReady) renderDiary(); }
      window.scrollTo(0, 0);
    } else {
      // 從日記分頁點首頁的區塊：首頁顯示後再捲過去；該區還沒顯示（資料還沒到）就等資料到了再捲
      const target = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
      if (target && !target.hidden) target.scrollIntoView();
      else pendingScroll = target ? target.id : "";
    }
  }
  let dataReady = false, pendingScroll = "";
  window.addEventListener("hashchange", route);
  route();

  // ------------------------------------------------------------ 日記門檻：輸入群友名字才解開（門簾不是門鎖）
  let diaryEnc = null, diaryGen = 0;  // diaryGen：登出後讓還在跑的解密結果作廢
  const KEY_STORE = "diaryKey";
  const keyStore = { get() { try { return localStorage.getItem(KEY_STORE); } catch { return null; } },
                     set(v) { try { localStorage.setItem(KEY_STORE, v); } catch {} },
                     del() { try { localStorage.removeItem(KEY_STORE); } catch {} } };
  function showDiary(plain) {
    const dd = plain && typeof plain === "object" ? plain : {};
    diary = { dates: Array.isArray(dd.dates) ? dd.dates.filter((x) => DAY_RE.test(x)) : [],
              days: dd.days && typeof dd.days === "object" ? dd.days : {} };
    if (!dSel) dSel = diary.dates[0] || "";  // 網址指定的日期一律保留，沒指定才選最新一篇
    $("d-gate").hidden = true; $("d-view").hidden = false;
    $("d-logout").hidden = !diaryEnc;
    try { renderDiary(); } catch { $("d-body").replaceChildren(el("div", { class: "d-empty" }, "日記暫時讀不到")); }
  }
  function showGate(msg) {
    diary = { dates: [], days: {} };
    $("d-body").replaceChildren(); $("d-recent").replaceChildren(); $("d-date").value = "";  // 畫面上不留明文
    $("d-view").hidden = true; $("d-gate").hidden = false;
    $("d-gate-msg").textContent = msg || "";
  }
  async function openDiary() {
    if (!diaryEnc) { showDiary(null); return; }  // 還沒有日記（或沒開放）
    if (!DiaryLock.valid(diaryEnc)) { showGate("日記暫時打不開，晚點再試"); return; }
    const gen = ++diaryGen, saved = keyStore.get();
    const plain = saved ? await DiaryLock.unlockWithKey(diaryEnc, saved) : null;
    if (gen !== diaryGen) return;
    if (plain) { showDiary(plain); return; }
    if (saved) keyStore.del();  // 金鑰換過了，請重新輸入
    showGate(saved ? "日記換過鎖了，請再輸入一次名字" : "");
  }
  $("d-gate-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!diaryEnc) return;
    if (!DiaryLock.valid(diaryEnc)) { $("d-gate-msg").textContent = "日記暫時打不開，晚點再試"; return; }
    const name = $("d-name").value;
    if (!DiaryLock.gateKey(name)) { $("d-gate-msg").textContent = "請先輸入名字"; return; }
    $("d-go").disabled = true; $("d-gate-msg").textContent = "確認中…";
    let res = null;
    const gen = ++diaryGen;
    try { res = await DiaryLock.unlockWithName(diaryEnc, name); } catch { res = null; }
    $("d-go").disabled = false;
    if (gen !== diaryGen) return;
    if (!res) { $("d-gate-msg").textContent = "這個名字不在名單上，換一個試試"; return; }
    keyStore.set(res.key); $("d-name").value = "";
    showDiary(res.diary);
  });
  $("d-logout").onclick = () => { diaryGen++; keyStore.del(); showGate("已登出，這台裝置不會再記住"); };
  // 其他分頁登出（金鑰被刪）：這頁也一起關上
  window.addEventListener("storage", (e) => {
    // 看事件本身（金鑰被刪或整個清空），不看現在存的值：就算這頁剛解完寫回金鑰，晚到的登出也照樣生效
    if ((e.key === KEY_STORE || e.key === null) && e.newValue === null && diaryEnc) {
      diaryGen++;  // 正在解的也作廢
      keyStore.del();
      $("d-go").disabled = false;
      showGate("已在其他分頁登出");
    }
  });

  // ------------------------------------------------------------ 規則說明
  let rules = {};
  const dlg = $("help-dlg");
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("button.help"); if (!b) return;
    const t = rules[b.dataset.help];
    $("help-title").textContent = (t && t.title) || "說明";
    $("help-body").replaceChildren(...(t && t.groups.length ? t.groups.flatMap((g) => [el("h4", {}, g.h), el("ul", {}, ...g.items.map((x) => el("li", {}, x)))])
      : [el("div", { class: "muted", style: "padding-top:10px" }, "目前讀不到這項規則")]));
    $("help-body").scrollTop = 0; dlg.showModal();
  });
  $("help-close").onclick = () => dlg.close();
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });

  // ------------------------------------------------------------ 深淺色：只記在這台瀏覽器
  const store = { get() { try { return localStorage.getItem("theme"); } catch { return null; } }, set(v) { try { localStorage.setItem("theme", v); } catch {} } };
  const saved = store.get();
  if (saved === "light" || saved === "dark") document.documentElement.dataset.theme = saved;
  $("theme").onclick = () => {
    const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next; store.set(next);
  };

  function render(d, fromFirebase = false) {
    const stale = Date.now() / 1000 - d.generated_at > 3 * 3600;
    $("updated").textContent = "更新於 " + clock(d.generated_at) + "（" + ago(d.generated_at) + "）" + (stale ? "・家裡電腦可能關機了" : "");
    $("now-line").textContent = d.now.text;
    const formLine = $("form-line");
    const formName = d.form?.name;
    formLine.hidden = formName !== "大隻" && formName !== "Q 版";
    formLine.textContent = formLine.hidden ? "" : "現在：" + formName;
    $("stats").replaceChildren(...(d.now.chips || []).map((s) => el("span", { class: "pill" }, s)));
    rules = d.rules || {};
    document.querySelectorAll("button.help").forEach((b) => { b.hidden = !rules[b.dataset.help]; });
    videos = d.recent || []; renderVideos();
    renderInterests(d.interests || []);
    renderBinge(d.binge || [], d.queue || []);
    renderBrowse(d.browse);
    $("s-learned").hidden = !(d.learned || []).length;
    $("learned").replaceChildren(...(d.learned || []).map((k) => el("div", { class: "bi" }, k.body)));
    renderCabin(d.cabin, fromFirebase);
    renderPets(d.pets || null);
    diaryEnc = d.diary && typeof d.diary === "object" ? d.diary.enc || null : null;
    dataReady = true;
    void openDiary();
    if (pendingScroll && location.hash === "#" + pendingScroll && !$("home").hidden && !$(pendingScroll).hidden) $(pendingScroll).scrollIntoView();
    pendingScroll = "";
  }

  async function loadStatus() {
    if (firebaseDb) {
      try {
        const data = await readJson(firebaseDb + "/status.json");
        if (Number.isFinite(data?.generated_at) && typeof data?.now?.text === "string") {
          render(data, true);
          return;
        }
      } catch {
        // Firebase 無法讀取時沿用 Pages 快照。
      }
    }
    render(await readJson("data/status.json?t=" + Date.now()));
  }
  loadStatus().catch(() => {
    $("updated").textContent = "還沒有資料，或資料讀不到。";
    $("now-line").textContent = "大肥魚還沒上線";
  });
})();
