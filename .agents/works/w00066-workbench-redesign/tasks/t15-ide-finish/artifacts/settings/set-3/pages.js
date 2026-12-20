"use strict";
/* 每一页的内容。键先登记（出厂值、旧名字），搜索、还原、改过几项都从登记里来 */

const onoff = (v) => (v ? "开" : "关");
const FONT = {宋体: "var(--song)", 楷体: "var(--kai)", 仿宋: "var(--fang)", 黑体: "var(--hei)"};
const unit = (u) => ({fmt: (v) => `${v} ${u}`});

define("look", "palette", "配色", "beige", {old: ["主题", "皮肤"], fmt: (v) => PALETTES[v].name});
define("look", "mode", "明暗", "浅色", {old: ["深色模式", "夜间模式"]});
define("look", "font", "字体", "宋体", {old: ["正文字体", "Markdown 字体"]});
define("look", "size", "字号", 17, {old: ["正文字号"], ...unit("px")});
define("look", "lead", "行距", 1.9, {old: ["正文行距", "行高"], fmt: (v) => v.toFixed(2)});
define("look", "measure", "每行字数", 34, {old: ["版心宽度"], ...unit("字")});
define("look", "indent", "段首空两格", true, {old: ["首行缩进"], fmt: onoff});
define("look", "gap", "段与段之间空一行", false, {old: ["段间距"], fmt: onoff});
define("look", "uisize", "界面字号", "标准");
define("look", "lang", "界面语言", "简体中文", {old: ["Language"]});

/* ================= 外观 ================= */
const PROSE = [
  "雨是七点差五分停的。星瑾把伞收起来，抖了抖，水珠落在石阶上，很快看不见了。她站在钟楼底下，数着街对面的窗户，一扇一扇亮起来。",
  "“再等五分钟。”她说。",
  "星瑕没有接话。看门的老人搭着抹布从里面出来，抬头看了一眼钟面，又看了一眼，像是忘了自己要做什么。",
  "七点整，钟楼没有响。卖栗子的先停了手，接着是修鞋的，整条街的人都慢了半拍，谁也没说为什么。",
  "她把账本往怀里按了按。封皮是湿的，里面那一页还干着，那个名字也还在。",
];
BUILD.look = () => {
  const thumbs = h("div.pals", {role: "radiogroup", "aria-label": "配色", "data-k": "palette"});
  const ids = Object.keys(PALETTES);
  const btns = ids.map((id) => {
    const face = h("span.pal-f", {}, h("span.pal-i", {}, h("i"), h("i"), h("i")), h("span.pal-p", {}, h("b", {}, "瑕"), h("u")));
    const b = h("button.pal", {role: "radio", onclick: () => set("palette", id)}, face, h("span.pal-n", {}, PALETTES[id].name));
    bind(() => {
      const on = get("palette") === id, p = PALETTES[id][isDark() ? "dark" : "light"];
      b.setAttribute("aria-checked", on); b.tabIndex = on ? 0 : -1;
      face.style.cssText = `--m:${p.main};--s:${p.side};--p:${p.panel};--i:${p.ink};--a:${p.acc}`;
    });
    return b;
  });
  thumbs.append(...btns);
  thumbs.addEventListener("keydown", (e) => {
    const d = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key]; if (!d) return;
    e.preventDefault(); const n = (ids.indexOf(get("palette")) + d + ids.length) % ids.length; set("palette", ids[n]); btns[n].focus();
  });

  /* 稿纸：所有排字的设置都落在这一张纸上；右边那根把手直接拖每行字数 */
  const body = h("div.paper-t", {}, PROSE.map((t) => h("p", {}, t)));
  const ruler = h("div.ruler", {"aria-hidden": "true"}, h("span"));
  const grip = h("span.grip", {"data-drag": "", title: "拖动改每行字数"});
  const paper = h("div.paper", {}, ruler, body, grip);
  const stage = h("div.desk", {}, paper, h("div.melt", {"aria-hidden": "true"}, h("b"), h("b"), h("b"), h("b")));
  let quiet;
  const busy = () => { stage.classList.add("measuring"); clearTimeout(quiet); quiet = setTimeout(() => stage.classList.remove("measuring"), 900); };
  const fit = () => {
    const room = stage.clientWidth - 48, want = get("size") * get("measure") + 96;
    paper.style.zoom = room > 0 ? Math.min(1, room / want) : 1;
  };
  bind(() => {
    paper.style.setProperty("--fs", get("size") + "px"); paper.style.setProperty("--ld", get("lead")); paper.style.setProperty("--ms", get("measure"));
    body.style.fontFamily = FONT[get("font")];
    body.classList.toggle("indent", get("indent")); body.classList.toggle("gap", get("gap"));
    ruler.firstChild.textContent = `${get("measure")} 字`;
    fit();
  });
  new ResizeObserver(fit).observe(stage);
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const x0 = e.clientX, m0 = get("measure"), z = +paper.style.zoom || 1; stage.classList.add("pulling");
    grip.onpointermove = (m) => { busy(); set("measure", clamp(Math.round(m0 + ((m.clientX - x0) * 2) / (get("size") * z)), 22, 40)); };
    grip.onpointerup = grip.onpointercancel = () => { grip.onpointermove = null; stage.classList.remove("pulling"); };
  });

  const knob = (key, o) => {
    const s = slider(key, o), val = h("output");
    if (key === "measure") s.input.addEventListener("input", busy);
    bind(() => { val.textContent = META[key].fmt(get(key)); });
    return h("div.knob", {"data-k": key}, h("div.knob-h", {}, label(key), val), s);
  };
  return [
    h("section.sec", {}, h("div.sec-h", {}, h("h3", {}, "配色"), h("div", {"data-k": "mode"}, seg("mode", ["浅色", "深色", "跟随系统"]))), thumbs),
    h("section.sec", {}, h("div.card.sheetcard", {}, stage,
      h("div.row.plain", {"data-k": "font"}, label("font"), h("div.ctl", {}, seg("font", Object.keys(FONT).map((f) => [f, f, `font-family:${FONT[f]};font-size:15px`])))),
      h("div.knobs", {}, knob("size", {min: 14, max: 22, step: 1}), knob("lead", {min: 1.5, max: 2.4, step: 0.05}), knob("measure", {min: 22, max: 40, step: 1})),
      h("div.pair", {}, row("indent", toggle("indent")), row("gap", toggle("gap"))))),
    h("section.sec", {}, h("div.sec-h", {}, h("h3", {}, "界面")), h("div.card", {}, row("uisize", seg("uisize", ["小", "标准", "大"])), row("lang", select("lang", ["简体中文", "繁體中文", "English", "日本語"])))),
  ];
};

/* ================= 写作与编辑 ================= */
const AT = {full: "路径下面", merged: "跟路径一行", bottom: "浮在底下"};
const SAVE = {delay: "停手以后", leave: "离开这一章时", window: "切到别的窗口时", off: "我自己来"};
const IMG = {folder: "作品里的一个文件夹", root: "作品最外层", same: "和这一章放一起", sibling: "这一章旁边的文件夹"};
define("write", "preview", "单击文件只是先看看", true, {old: ["预览标签页"], fmt: onoff});
define("write", "wrap", "标签放不下就换行", false, {old: ["多行标签"], fmt: onoff});
define("write", "crumbs", "标签下面显示路径", true, {old: ["面包屑"], fmt: onoff});
define("write", "tools", "显示工具栏", true, {old: ["编辑器工具栏"], fmt: onoff});
define("write", "toolsAt", "工具栏放在", "full", {old: ["工具栏位置"], fmt: (v) => AT[v]});
define("write", "save", "什么时候自动保存", "delay", {old: ["自动保存"], fmt: (v) => SAVE[v]});
define("write", "delay", "停手多久", 1, {old: ["自动保存延迟"], fmt: (v) => `${v} 秒`});
define("write", "imgAt", "插图存到", "folder", {old: ["图片存放位置"], fmt: (v) => IMG[v]});
define("write", "imgDir", "文件夹名字", "插图", {old: ["图片目录名"]});

BUILD.write = () => {
  /* 缩小的编辑器：开关改的是哪一块，这里就动哪一块；指着任意一边，另一边跟着亮 */
  const TABS = ["家长会与旧账", "雨夜来客", "钟楼没有响", "旧账本里的名字", "暗流初动", "她站在天桥下面", "第三份合同"];
  const tabs = h("div.m-tabs", {"data-part": "tabs"}, TABS.map((t, i) => h("span" + (i === 1 ? ".on" : "") + (i === 2 ? ".peek" : ""), {}, t)));
  const crumbs = h("div.m-crumbs", {"data-part": "crumbs"}, "星瑕", ic("chevron-right"), "第二卷 穹顶之下", ic("chevron-right"), "雨夜来客");
  const tools = h("div.m-tools", {"data-part": "tools", "data-drag": "", title: "拖到别处"}, ["heading", "bold", "quote", "list", "image", "link"].map(ic));
  const slots = {full: h("div.m-slot.full"), merged: h("div.m-slot.merged"), bottom: h("div.m-slot.bottom")};
  const bar = h("div.m-bar", {}, crumbs, slots.merged);
  const text = h("div.m-text", {}, h("h4", {}, "雨夜来客"), h("p", {}, "门是被风推开的。星瑕先看见一把伞，黑的，骨架断了一根，水顺着断口往下淌，在门槛上积了一小片。"), h("p", {}, "“借个地方躲雨。”那人说，没有看她，看的是桌上那本账。"), h("p", {}, "她把账本合上，动作不快。雨声一下子大了起来，灶上的水也开了，她两样都没有去管。"), h("p", {}, "那人把伞靠在门边，伞尖朝下，自己找了条凳子坐下，像是来过。"));
  const mini = h("div.mini", {}, tabs, h("div.m-page", {}, bar, slots.full, text, slots.bottom), h("div.melt", {"aria-hidden": "true"}, h("b"), h("b"), h("b"), h("b")));
  bind(() => {
    mini.classList.toggle("wrap", get("wrap")); mini.classList.toggle("peeks", get("preview"));
    mini.classList.toggle("nocrumbs", !get("crumbs")); mini.classList.toggle("notools", !get("tools"));
    const at = get("toolsAt");
    if (tools.parentNode !== slots[at]) {
      const a = tools.isConnected && tools.getBoundingClientRect();
      slots[at].append(tools);
      if (a && a.width) { const b = tools.getBoundingClientRect(); tools.animate([{translate: `${a.left - b.left}px ${a.top - b.top}px`}, {translate: "0 0"}], {duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 280, easing: "cubic-bezier(.25,.8,.3,1)"}); }
    }
    for (const k in slots) slots[k].classList.toggle("has", k === at && get("tools"));
  });
  tools.addEventListener("pointerdown", (e) => {
    e.preventDefault(); tools.setPointerCapture(e.pointerId); mini.classList.add("moving");
    const x0 = e.clientX, y0 = e.clientY; let to = get("toolsAt");
    tools.onpointermove = (m) => {
      tools.style.translate = `${m.clientX - x0}px ${m.clientY - y0}px`;
      let best = 1e9;
      for (const k in slots) { const r = slots[k].getBoundingClientRect(), d = Math.hypot((m.clientX - r.left - r.width / 2) / 2, m.clientY - r.top - r.height / 2); if (d < best) { best = d; to = k; } }
      for (const k in slots) slots[k].classList.toggle("aim", k === to);
    };
    tools.onpointerup = tools.onpointercancel = () => {
      tools.onpointermove = null; mini.classList.remove("moving"); for (const k in slots) slots[k].classList.remove("aim");
      if (to === get("toolsAt")) tools.style.translate = ""; else { const a = tools.getBoundingClientRect(); tools.style.translate = ""; void a; set("toolsAt", to); }
    };
  });
  const PART = {preview: "tabs", wrap: "tabs", crumbs: "crumbs", tools: "tools", toolsAt: "tools"};
  const lit = (part) => { $$("[data-part]", mini).forEach((x) => x.classList.toggle("lit", x.dataset.part === part)); };
  const card = h("div.card", {}, mini,
    h("div.pair", {}, row("preview", toggle("preview")), row("wrap", toggle("wrap"))),
    h("div.pair", {}, row("crumbs", toggle("crumbs")), row("tools", toggle("tools"))),
    row("toolsAt", seg("toolsAt", Object.entries(AT))));
  bind(() => { const r = card.lastChild; r.classList.toggle("dim", !get("tools")); $$("button", r).forEach((b) => { if (!b.classList.contains("undo")) b.disabled = !get("tools"); }); });
  $$("[data-k]", card).forEach((r) => { r.addEventListener("pointerenter", () => lit(PART[r.dataset.k])); r.addEventListener("pointerleave", () => lit()); });
  $$("[data-part]", mini).forEach((x) => { x.addEventListener("pointerenter", () => $$("[data-k]", card).forEach((r) => r.classList.toggle("linked", PART[r.dataset.k] === x.dataset.part))); x.addEventListener("pointerleave", () => $$(".linked", card).forEach((r) => r.classList.remove("linked"))); });

  /* 自动保存画成一条时间：左边在打字，停下来，勾出现的地方就是保存 */
  const keys = h("div.t-keys", {"aria-hidden": "true"}, Array.from({length: 26}, (_, i) => h("i", {style: `height:${8 + ((i * 7 + (i % 3) * 5) % 15)}px;opacity:${0.35 + i / 40}`})));
  const tick = h("button.t-tick", {role: "slider", "aria-label": "停手多久后保存", "aria-valuemin": 0.5, "aria-valuemax": 8, "data-drag": ""}, ic("check"));
  const gap = h("div.t-gap", {}, h("span"));
  const what = h("div.t-what");
  const lane = h("div.t-lane", {"data-k": "delay"}, keys, h("div.t-rest", {}, gap, what, tick));
  const px = (s) => 46 + s * 46;
  bind(() => {
    const m = get("save"), d = get("delay");
    lane.dataset.m = m;
    const x = m === "delay" ? px(d) : 178;
    lane.style.setProperty("--x", x + "px");
    gap.firstChild.textContent = m === "delay" ? `停手 ${d} 秒` : "";
    what.replaceChildren(...(m === "leave" ? [ic("file-text"), "打开《钟楼没有响》"] : m === "window" ? ["切到浏览器"] : m === "off" ? [h("kbd", {}, "Ctrl"), h("kbd", {}, "S")] : []));
    tick.tabIndex = m === "delay" ? 0 : -1; tick.setAttribute("aria-valuenow", d); tick.setAttribute("aria-valuetext", `${d} 秒`);
  });
  const setD = (v) => set("delay", +clamp(Math.round(v * 2) / 2, 0.5, 8).toFixed(1));
  tick.addEventListener("keydown", (e) => { const d = {ArrowRight: 0.5, ArrowUp: 0.5, ArrowLeft: -0.5, ArrowDown: -0.5}[e.key]; if (d && get("save") === "delay") { e.preventDefault(); setD(get("delay") + d); } });
  tick.addEventListener("pointerdown", (e) => {
    if (get("save") !== "delay") return;
    tick.setPointerCapture(e.pointerId); lane.classList.add("pulling"); const x0 = e.clientX, d0 = get("delay");
    tick.onpointermove = (m) => setD(d0 + (m.clientX - x0) / 46);
    tick.onpointerup = tick.onpointercancel = () => { tick.onpointermove = null; lane.classList.remove("pulling"); };
  });
  const delayUndo = h("span", {}, undo("delay"));
  bind(() => { delayUndo.hidden = get("save") !== "delay"; });

  const where = h("div.where", {"aria-hidden": "true"});
  bind(() => {
    const at = get("imgAt"), dir = get("imgDir").trim() || "插图";
    const path = {folder: ["星瑕", dir], root: ["星瑕"], same: ["星瑕", "第二卷 穹顶之下"], sibling: ["星瑕", "第二卷 穹顶之下", dir]}[at];
    where.replaceChildren(...path.flatMap((p, i) => [i > 0 && ic("chevron-right"), h("span", {}, ic("folder"), p)]).filter(Boolean), ic("chevron-right"), h("span.pic", {}, h("em"), "雨夜来客 1.png"));
  });
  const dirRow = row("imgDir", field("imgDir"));
  bind(() => { const no = get("imgAt") === "root" || get("imgAt") === "same"; dirRow.classList.toggle("dim", no); $("input", dirRow).disabled = no; });

  return [
    h("section.sec", {}, card),
    h("section.sec", {}, h("div.sec-h", {}, h("h3", {}, "自动保存"), delayUndo, undo("save"), h("div", {"data-k": "save"}, seg("save", Object.entries(SAVE)))), h("div.card", {}, lane)),
    h("section.sec", {}, h("div.sec-h", {}, h("h3", {}, "插图")), h("div.card", {}, where, row("imgAt", select("imgAt", Object.entries(IMG))), dirRow)),
  ];
};

/* ================= 动手前先问 ================= */
const STOPS = {2: "步步都问", 5: "改稿放手", 8: "全都放手"};
define("ask", "line", "从哪里开始问", 2, {old: ["审批模式", "权限", "每次询问", "放行写入", "全部放行"], fmt: (v) => STOPS[v] || ACTS[v]?.t + "起"});
define("ask", "pins", "单独说好的", {}, {old: ["权限规则"], fmt: (v) => (Object.keys(v).length ? `${Object.keys(v).length} 件` : "没有")});
define("ask", "peer", "命令先让另一个模型看，拿不准再问我", false, {old: ["自动判断", "审批模型"], fmt: onoff});
define("ask", "talk", "只是讨论、列计划的时候", "deny", {old: ["讨论与计划模式下的写入"], fmt: (v) => ({deny: "不动手", ask: "想动手就问我"})[v]});
define("ask", "rules", "说死的规矩", [{act: "运行", what: "git push", to: "deny"}, {act: "改", what: "终章.md", to: "ask"}], {old: ["我的规则", "权限规则"], fmt: (v) => `${v.length} 条`});

const ACTS = [
  {id: "read", i: "eye", t: "看稿子、设定和网页", lock: "go", ask: null, go: ["我翻了第六章和旧账本那一节。", "第六章写过修钟的梯子，钟没响这件事前面有铺垫。"]},
  {id: "own", i: "feather", t: "在自己的草稿本里写", lock: "go", go: ["先在我自己的草稿里试了三种收法。", "三种都没动你的稿子，挑好了我再往里放。"]},
  {id: "new", i: "file-plus", t: "新建章节和便签", ask: ["新建一章", "第二卷 / 清晨六点.md"], yes: "新建", go: ["建好了《清晨六点》，放在第二卷最后。"], undo: "删掉它"},
  {id: "lore", i: "users", t: "改设定和人物", ask: ["改星瑾的人物卡", "怕什么：打雷", "怕什么：钟声停下来"], yes: "改上", go: ["星瑾的人物卡改好了，怕的是钟声停下来。"], undo: "改回去"},
  {id: "text", i: "file-pen", t: "改正文", ask: ["改《钟楼没有响》第 12 段", "老人站在那里，等着钟声。", "老人把抹布搭在桶沿上，抬头。"], yes: "改上", go: ["第 12 段改好了，没写他等。"], undo: "改回去"},
  {id: "del", i: "trash-2", t: "删掉文件", ask: ["删掉《清晨六点》", "第二卷 / 清晨六点.md，860 字"], yes: "删掉", go: ["《清晨六点》删掉了。"], undo: "拿回来"},
  {id: "cmd", i: "terminal", t: "在电脑上运行命令", ask: ["运行一条命令", "pandoc 星瑕 -o 星瑕.epub"], yes: "运行", go: ["导出来了，星瑕.epub，1.2 MB。"]},
  {id: "ext", i: "puzzle", t: "用插件带来的工具", ask: ["用“封面图”画一张", "雨夜，钟楼，一把断了骨的伞"], yes: "画", go: ["画好了，放进插图里了。"]},
  {id: "conf", i: "settings", t: "改你的设置", lock: "ask", ask: ["改你的设置", "正文字号 18，改成 20"], yes: "改上"},
];
const WORD = {go: "直接做", ask: "先问我", deny: "不许做"};
const RH = 42, LH = 44;

BUILD.ask = () => {
  const N = ACTS.length;
  let pick = "text", drag = null;
  const state = (i) => { const a = ACTS[i]; return a.lock || get("pins")[a.id] || (i < get("line") ? "go" : "ask"); };
  const board = h("div.board", {style: `height:${N * RH + LH + 16}px`});
  const under = h("div.under", {"aria-hidden": "true"});
  const handle = h("button.line", {role: "slider", "aria-label": "从哪里开始先问我", "aria-orientation": "vertical", "aria-valuemin": 2, "aria-valuemax": 8, "data-drag": ""}, h("span", {}, ic("grip-vertical"), "从这里开始，先问我"));
  const rows = ACTS.map((a, i) => {
    const st = a.lock ? h("span.st.lock", {}, a.lock === "go" ? "不用问" : "总要问") : null;
    const b = st || h("button.pop.flat.st", {"aria-haspopup": "listbox", "aria-expanded": "false", onclick: (e) => { e.stopPropagation(); see(a.id);
      const pin = get("pins")[a.id], own = S.scope === "work";
      menu(b, [{v: null, text: "跟着线走", on: !pin}, "-", {v: "go", text: "总是直接做", on: pin === "go", off: own, note: own && "只能更严"}, {v: "ask", text: "总是先问我", on: pin === "ask"}, {v: "deny", text: "不许做", on: pin === "deny"}],
        (v) => { const p = {...get("pins")}; if (v) p[a.id] = v; else delete p[a.id]; set("pins", p); }); }});
    const r = h("div.act-r", {"data-a": a.id, onclick: () => see(a.id)}, h("button.act-n", {onclick: () => see(a.id)}, ic(a.i), a.t), b);
    bind(() => {
      const s = state(i), pin = get("pins")[a.id];
      r.dataset.s = s;
      r.style.translate = `0 ${8 + i * RH + (i >= get("line") ? LH : 0)}px`;
      if (!a.lock) { b.replaceChildren(...(pin ? [ic("pin")] : []), WORD[s], ic("chevrons-up-down")); b.classList.toggle("pinned", !!pin); b.setAttribute("aria-label", `${a.t}：${WORD[s]}`); }
    });
    return r;
  });
  board.append(under, ...rows, handle);
  const floor = () => (S.scope === "work" ? Math.max(2, base("line")) : 8); // 单本书只能比所有作品更严
  const putLine = (y) => { handle.style.translate = under.style.translate = `0 ${y}px`; };
  bind(() => { const n = get("line"); if (drag == null) putLine(8 + n * RH); handle.setAttribute("aria-valuenow", n); handle.setAttribute("aria-valuetext", STOPS[n] || `${ACTS[n].t}起先问`); });
  const moveTo = (n) => {
    n = clamp(n, 2, floor()); const old = get("line"); if (n === old) return;
    set("line", n); see(ACTS[n > old ? n - 1 : n].id);
  };
  handle.addEventListener("keydown", (e) => { const d = {ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1}[e.key]; if (d) { e.preventDefault(); moveTo(get("line") + d); } });
  handle.addEventListener("pointerdown", (e) => {
    e.preventDefault(); handle.focus({preventScroll: true}); handle.setPointerCapture(e.pointerId); board.classList.add("pulling");
    const y0 = e.clientY - (8 + get("line") * RH);
    handle.onpointermove = (m) => { drag = clamp(m.clientY - y0, 8 + 2 * RH - 10, 8 + floor() * RH + 10); putLine(drag); moveTo(Math.round((drag - 8) / RH)); };
    handle.onpointerup = handle.onpointercancel = () => { handle.onpointermove = null; drag = null; board.classList.remove("pulling"); putLine(8 + get("line") * RH); };
  });

  /* 右边是聊天里真会出现的样子，跟着选中的那件事换 */
  const talk = h("div.talk-in", {"aria-live": "polite"});
  const chat = h("div.talk", {}, h("div.talk-fade", {"aria-hidden": "true"}, h("p.u", {}, "帮我把第二卷顺一遍，看看有没有前后对不上的。"), h("p", {}, "在看了，一共九章。"), h("p", {}, "第二卷我从头顺了一遍，账本出现了四次，每次都在下雨。"), h("p.u", {}, "这个是故意的，别动。"), h("p", {}, "好，记下了。钟楼那场我有个地方拿不准，七点整只写了一句钟没有响。"), h("p.u", {}, "钟没响那一段，读者会不会以为我忘了？"), h("p", {}, "不会，第六章有铺垫，只是太轻了。")), talk);
  let shown = "";
  function see(id) { pick = id; show(); }
  function show() {
    const i = ACTS.findIndex((a) => a.id === pick), a = ACTS[i], s = state(i), sig = pick + s;
    rows.forEach((r) => r.classList.toggle("see", r.dataset.a === pick));
    if (sig === shown) return; shown = sig;
    const bot = (...k) => h("div.b", {}, h("span.ava", {}, "墨"), h("div", {}, k));
    let body;
    if (s === "go") body = bot(a.go.map((t) => h("p", {}, t)), a.undo && h("button.btn.sm", {tabindex: -1}, a.undo));
    else if (s === "deny") body = bot(h("p", {}, `你说过不许我${a.t}，这一步我没动。`));
    else body = bot(h("div.q", {}, h("b", {}, a.ask[0]), a.ask.length > 2 ? [h("p.del", {}, a.ask[1]), h("p.add", {}, a.ask[2])] : h("p.what" + (a.id === "cmd" ? ".mono" : ""), {}, a.ask[1]), h("div.q-b", {}, h("button.btn.sm", {tabindex: -1}, "先不"), h("button.btn.sm.pri", {tabindex: -1}, a.yes))));
    talk.replaceChildren(body); talk.classList.remove("in"); void talk.offsetWidth; talk.classList.add("in");
  }
  bind(show);

  const preset = segment("从哪里开始问", Object.entries(STOPS).map(([n, t]) => [+n, t]), () => get("line"), (n) => moveTo(n));
  bind(() => { $$("button", preset).forEach((b, i) => { b.disabled = [2, 5, 8][i] > floor(); }); });

  /* 说死的规矩：一条就是一句话 */
  const list = h("div.rules");
  bind(() => list.replaceChildren(...get("rules").map((r, n) => h("div.row.rule", {}, h("span.say", {}, r.act, h("b", {}, r.what), r.act === "运行" ? "时，" : "之前，", h("em", {"data-s": r.to}, r.to === "deny" ? "不许" : "先问我")),
    h("div.ctl", {}, h("button.x", {"aria-label": `去掉这条：${r.act} ${r.what}`, onclick: () => set("rules", get("rules").filter((_, i) => i !== n))}, ic("x")))))));
  const draft = {act: "改", to: "ask"};
  const paintDraft = [];
  const word = (name, opts, k) => { const t = h("span"); const b = h("button.pop.flat.word", {"aria-haspopup": "listbox", "aria-expanded": "false", onclick: () => menu(b, opts.map(([v, x]) => ({v, text: x, on: draft[k] === v})), (v) => { draft[k] = v; paintDraft.forEach((f) => f()); }, {align: "start"})}, t, ic("chevrons-up-down")); paintDraft.push(() => { t.textContent = opts.find(([v]) => v === draft[k])[1]; b.setAttribute("aria-label", `${name}：${t.textContent}`); }); return b; };
  const what = h("input.inp", {type: "text", "aria-label": "哪个文件或哪条命令", placeholder: "终章.md", spellcheck: "false"});
  const add = h("button.btn", {type: "submit", disabled: true}, "加上");
  paintDraft.push(() => { what.placeholder = draft.act === "运行" ? "命令，比如 rm" : "文件，比如 终章.md"; });
  what.addEventListener("input", () => { add.disabled = !what.value.trim(); });
  const form = h("form.row.compose", {onsubmit: (e) => { e.preventDefault(); if (!what.value.trim()) return; set("rules", [...get("rules"), {act: draft.act, what: what.value.trim(), to: draft.to}]); what.value = ""; add.disabled = true; what.focus(); say("加上了"); }},
    word("做什么", [["改", "改"], ["删", "删"], ["运行", "运行"]], "act"), what, h("span", {}, "时，"), word("怎么办", [["ask", "先问我"], ["deny", "不许"]], "to"), h("div.ctl", {}, add));
  paintDraft.forEach((f) => f());

  const peer = row("peer", toggle("peer"));
  $(".lab > span", peer).after(h("small", {}, "它也会看漏"));
  return [
    h("section.sec", {"data-k": "line"}, h("div.sec-h", {}, h("h3", {}, "Bot 能放手做到哪一步"), undo("line"), preset), h("div.askgrid", {"data-k": "pins"}, h("div.card", {}, board), chat)),
    h("section.sec", {}, h("div.card", {}, peer, row("talk", seg("talk", [["deny", "不动手"], ["ask", "想动手就问我"]])))),
    h("section.sec", {"data-k": "rules"}, h("div.sec-h", {}, h("h3", {}, "说死的规矩"), undo("rules")), h("div.card", {}, list, form)),
  ];
};

/* ================= 其余八页 =================
 * 这一轮没有细画，只把真实的设置项用同一套控件摆出来，让目录和搜索都有地方可去。
 * 每项：[键, 名字, 出厂值, 控件, 旧名字]
 */
const sw = (k) => toggle(k);
const pickOne = (...o) => (k) => (o.length <= 3 && o.join("").length < 14 ? seg(k, o) : select(k, o));
const LIGHT = {
  models: [["分工", ["m_write", "聊天和写作", "DeepSeek V4 Pro", pickOne("DeepSeek V4 Pro", "DeepSeek V4 Flash", "本机的 Ollama", "没接上"), ["模型角色", "default"]], ["m_fast", "跑腿的小活", "DeepSeek V4 Flash", pickOne("DeepSeek V4 Pro", "DeepSeek V4 Flash", "本机的 Ollama", "没接上"), ["fast", "模型角色"]], ["m_eye", "看图", "没接上", pickOne("DeepSeek V4 Pro", "DeepSeek V4 Flash", "本机的 Ollama", "没接上"), ["vision"]]],
    ["等多久", ["m_first", "多久没开口算断了", "60 秒", pickOne("30 秒", "60 秒", "2 分钟", "5 分钟"), ["等第一个事件的时限"]], ["m_idle", "说到一半停多久算断了", "60 秒", pickOne("30 秒", "60 秒", "2 分钟", "5 分钟"), ["流中途的时限"]]]],
  bot: [["聊天", ["b_status", "输入框上面显示用量和花费", true, sw, ["状态栏", "对话状态栏"]], ["b_profile", "新对话由谁来", "写作搭档", pickOne("写作搭档", "设定管理员", "审稿人"), ["Profile", "Profile 设置"]], ["b_sticker", "可以发表情", true, sw, ["表情包"]]],
    ["卡住的时候", ["b_retry", "断线后再试几次", "3 次", pickOne("1 次", "3 次", "5 次"), ["模型请求重试次数", "运行可靠性"]], ["b_warn", "一次对话花到多少提醒我", "1 美元", pickOne("不提醒", "1 美元", "5 美元", "10 美元"), ["费用告警线"]], ["b_max", "花到多少就停下", "5 美元", pickOne("不停", "5 美元", "20 美元"), ["费用上限"]]]],
  skills: [["联网", ["s_by", "用谁来搜", "DeepSeek", pickOne("DeepSeek", "Tavily"), ["搜索与网页"]], ["s_n", "一次看几条", "8 条", pickOne("5 条", "8 条", "15 条"), ["默认结果条数"]], ["s_block", "不看这些网站", "", (k) => field(k, {width: 260, hint: "example.com"}), ["屏蔽网站"]]],
    ["本领", ["s_polish", "润色", true, sw, ["Skill"]], ["s_check", "前后对不对得上", true, sw, ["Skill", "一致性体检"]], ["s_outline", "列细纲", true, sw, ["Skill"]]]],
  plugins: [["更新", ["p_auto", "有新版本时告诉我", true, sw, ["自动检查插件更新"]], ["p_mirror", "从哪里下载", "官方", pickOne("官方", "国内镜像"), ["插件下载镜像"]]]],
  net: [["代理", ["n_mode", "怎么连出去", "跟随系统", pickOne("跟随系统", "自己填", "直连"), ["代理方式"]], ["n_url", "代理地址", "", (k) => field(k, {width: 260, hint: "http://127.0.0.1:7890"}), ["代理地址", "proxy"]]]],
  stats: [["告诉开发者", ["t_basic", "用的版本和系统", true, sw, ["基础统计"]], ["t_beat", "今天有没有打开", true, sw, ["在线心跳"]], ["t_use", "用了哪些功能", false, sw, ["使用统计"]]], ["留在这台电脑上", ["t_keep", "写作记录留多久", "一直留着", pickOne("30 天", "一年", "一直留着"), ["统计"]]]],
  adv: [["排查问题", ["a_trace", "记下和模型的每次往来", false, sw, ["模型请求记录", "记录模型请求"]], ["a_days", "记录留几天", "7 天", pickOne("3 天", "7 天", "30 天"), ["保留天数"]]], ["同时干活", ["a_sub", "最多几个帮手一起干", "3 个", pickOne("1 个", "3 个", "6 个"), ["每个会话同时的子代理"]], ["a_ext", "让别的程序来调用", false, sw, ["允许外部 Agent 调用"]]]],
  work: [["", ["w_name", "书名", "星瑕", (k) => field(k), ["作品名"]], ["w_intro", "一句话简介", "", (k) => field(k, {width: 320, hint: "一口不响的钟，和账本里的一个名字"}), ["简介"]], ["w_open", "打开这本书时", "接着上次的地方", pickOne("接着上次的地方", "第一章", "空白页"), ["启动时打开"]]]],
};
for (const [pg, groups] of Object.entries(LIGHT)) {
  for (const [, ...rows] of groups) for (const [k, name, d, , old] of rows) define(pg, k, name, d, {old, fmt: (v) => (typeof v === "boolean" ? onoff(v) : v || "空着")});
  BUILD[pg] = () => groups.map(([t, ...rows]) => h("section.sec", {}, t && h("div.sec-h", {}, h("h3", {}, t)), h("div.card", {}, rows.map(([k, , , make]) => row(k, make(k))))));
}
const workRows = BUILD.work;
BUILD.work = () => {
  const apart = h("section.sec");
  bind(() => {
    const ks = Object.keys(S.work);
    apart.replaceChildren(...(ks.length ? [h("div.sec-h", {}, h("h3", {}, "和别的书不一样的地方")), h("div.card", {}, ks.map((k) => h("div.row", {}, h("div.lab", {}, h("span", {}, META[k].label)), h("div.ctl", {}, h("span", {}, META[k].fmt(S.work[k])), h("button.btn.sm", {onclick: () => { S.scope = "work"; go(META[k].page, k); }}, "去看看")))))] : []));
  });
  return [h("div.bookhead", {}, h("span.cover.big", {html: COVER}), h("div", {}, h("b", {}, "1.3 万字"), h("span", {}, "18 篇，两卷"))), ...workRows(), apart];
};

/* ================= 控件那一屏 ================= */
function buildKit() {
  const keep = binds; binds = []; // 这里的控件不跟设置走，别混进当前页的刷新表
  const cols = [["", "常态"], ["is-h", "悬停"], ["is-f", "聚焦"], ["is-a", "按下"], ["is-d", "停用"]];
  const line = (name, make) => [h("div.k-n", {}, name), ...cols.map(([c]) => h("div.k-c", {}, make(c)))];
  const cls = (el, c) => { if (c) el.classList.add(c); if (c === "is-d") $$("button,input", el).concat(el).forEach((x) => { if ("disabled" in x) x.disabled = true; }); return el; };
  const mkSeg = (c) => { const s = segment("示例", [["a", "宋体"], ["b", "楷体"]], () => "a", () => {}); s.classList.add("still"); if (c === "is-d") cls(s, c); else if (c) $$("button", s)[1].classList.add(c); return s; };
  const mkSld = (c) => { const i = h("input", {type: "range", min: 0, max: 100, value: 62, "aria-label": "示例"}); const s = h("span.sld", {style: "--f:calc(13px + (100% - 26px)*.62);--home:calc(13px + (100% - 26px)*.4)"}, i); i.addEventListener("input", () => s.style.setProperty("--f", `calc(13px + (100% - 26px)*${i.value / 100})`)); return cls(s, c); };
  const mkSw = (c) => [true, false].map((on) => { const b = h("button.sw", {role: "switch", "aria-checked": on, "aria-label": "示例", onclick: () => b.setAttribute("aria-checked", b.getAttribute("aria-checked") !== "true")}); return cls(b, c); });
  const mi = (c) => h("div.menu.static.k-menu", {}, h("div.mi" + (c === "is-h" || c === "is-f" ? ".hi" : c === "is-a" ? ".hi.prs" : c === "is-d" ? ".is-d" : ""), {}, ic("check"), "先问我"));
  $("#kit").replaceChildren(h("div.k-in", {},
    h("h2", {}, "控件"),
    h("div.k-grid", {}, h("div"), ...cols.map(([, t]) => h("div.k-h", {}, t)),
      ...line("主按钮", (c) => cls(h("button.btn.pri", {}, "加上"), c)),
      ...line("按钮", (c) => cls(h("button.btn", {}, "先不"), c)),
      ...line("小按钮", (c) => cls(h("button.btn.sm", {}, "全部还原"), c)),
      ...line("输入框", (c) => cls(h("input.inp", {type: "text", value: c === "" ? "" : "插图", placeholder: "文件夹名字", "aria-label": "示例", style: "width:132px"}), c)),
      ...line("下拉", (c) => cls(h("button.pop", {style: "width:132px"}, "简体中文", ic("chevrons-up-down")), c)),
      ...line("分段", mkSeg), ...line("开关", mkSw), ...line("滑块", mkSld), ...line("菜单里的一行", mi))),
    h("aside.k-side", {},
      h("div.k-corner", {"aria-hidden": "true"}, h("i"), h("i"), h("i"), h("span", {}, "26"), h("span", {}, "18"), h("span", {}, "10")),
      h("div.menu.static.k-open", {}, h("div.mi", {}, h("i"), "跟着线走"), h("hr"), h("div.mi", {}, h("i"), "总是直接做"), h("div.mi.hi", {}, ic("check"), "总是先问我"), h("div.mi", {}, h("i"), "不许做")),
      h("dl.k-num", {}, [["控件高", "34，小 28"], ["控件圆角", "10，小 9"], ["分段里的滑块", "7"], ["菜单", "15，行 10"], ["卡片、左栏", "18"], ["窗口", "26"], ["开关", "42 × 24"], ["色块图标", "22，圆角 6.5"]].map(([a, b]) => [h("dt", {}, a), h("dd", {}, b)]))),
    h("button.close", {"aria-label": "回到设置", onclick: () => go(page || "look")}, ic("x")));
  binds = keep;
}

/* ================= 开场 =================
 * 先放几处改过的，好看见“改过”长什么样。地址里可以带 #页 与 ?dark、?work、?q=字
 */
Object.assign(S.all, {size: 18, measure: 32, toolsAt: "merged", line: 5, pins: {text: "ask"}});
Object.assign(S.work, {save: "leave"});
const url = new URLSearchParams(location.search);
if (url.has("dark")) S.all.mode = "深色";
if (url.has("work")) S.scope = "work";
paint();const first =location.hash.slice(1);
if (first === "controls") { go("look"); demo("controls"); } else go(PAGE[first] ? first : "look");
if (url.has("q")) { q.value = url.get("q"); renderHits(); }
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", sync);
