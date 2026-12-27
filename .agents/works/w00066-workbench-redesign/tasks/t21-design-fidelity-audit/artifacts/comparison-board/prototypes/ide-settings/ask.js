/* 动手前先问。只画现有能力做得到的：
   松紧就是四档审批模式（每次询问、放行写入、自动判断、全部放行），线只停在这四处；
   单独定一件事就是按工具写一条规则；作品那一层只能写询问与拒绝（docs/specs/agent/permissions.md） */
const MODES = ["ask", "writes", "auto", "yolo"];
// need：松紧到第几档就不用问；fix：谁也改不了的；key：同一个工具共用一条规则
const DEEDS = [
    {id: "read", key: "read", ic: "eye", t: "看稿子和设定", need: 0, ask: "想把前七章再看一遍，核对星瑾哪天见到的账本。", obj: "第一章 到 第七章", done: "前七章看完了。星瑾第三章就见过账本。", deny: "我看不了稿子。把要核对的几段贴给我吧。"},
    {id: "web", key: "web", ic: "globe", t: "上网查资料", need: 0, ask: "老钟楼几点敲第一下？我想上网查查。", obj: "塔钟 报时 清晨", done: "查到了，多半从清晨六点敲起。", deny: "没上网。钟点先按六点写，你核对一下。"},
    {id: "draft", ic: "notebook-pen", t: "写自己的草稿本", fix: 0, done: "第八章的三种收法，先记在草稿本里了。"},
    {id: "edit", key: "edit", ic: "pen-line", t: "改正文、建新章节", need: 1, ask: "这一句想改得冷一点。", del: "他站在那里，等着钟声。", add: "他把抹布搭在桶沿上，抬头。", done: "第八章改了一句，原来的还能找回。", deny: "正文我没动。想改的这句给你看看。"},
    {id: "canon", key: "canon", ic: "book", t: "改设定", need: 1, ask: "守钟人耳背，这条记进设定吗？", add: "左耳听不清，说话时把头往右偏。", done: "记进设定了：守钟人左耳听不清。", deny: "没改设定。守钟人左耳听不清，你自己记一下。"},
    {id: "cmd", key: "shell", ic: "square-terminal", t: "跑看着没事的命令", need: 2, ask: "数一下全书有几处“钟楼”。", cmd: "rg -c 钟楼 manuscripts", done: "数完了，全书 41 处。", deny: "没跑命令。你在搜索里查“钟楼”也行。"},
    {id: "cmd2", key: "shell", ic: "circle-alert", t: "跑拿不准的命令", need: 3, ask: "把图片批量改个名，行吗？", cmd: "mv 插图/*.jpeg 插图/旧/", done: "图片都挪进“旧”文件夹了。", deny: "没跑命令。图片还在原处。"},
    {id: "set", ic: "settings", t: "改你的设置", fix: 1, ask: "字号调到 18，读着松一点？", obj: "正文字号 17 改成 18"},
];
const STOPS = [3, 5, 6, 7]; // 四档对应的线，停在第几行上面
const Z = [["check", "--ok", "直接做"], ["message-circle-question", "--accent", "先问我"], ["ban", "--stop", "不许做"]];
let chosen = "edit";

function pageAsk() {
    const n = el(`<div></div>`), lv = () => MODES.indexOf(S.all.appr), only = () => S.scope === "book";
    // 先算所有作品那一层，再让这本书往严里收
    const top = (d) => { if ("fix" in d) return d.fix; const r = S.all[`r.${d.key}`]; if (r === 2) return 2; if (r === 1) return lv() === 3 ? 0 : 1; if (r === 0) return 0; return lv() >= d.need ? 0 : 1; };
    const now = (d) => { const a = top(d), b = only() ? S.book[`r.${d.key}`] : undefined; return b === 2 ? 2 : b === 1 && lv() < 3 ? Math.max(a, 1) : a; };
    const can = (d, k) => !("fix" in d) && !(k === 1 && lv() === 3) && (!only() || k >= top(d));
    const put = (d, k) => { chosen = d.id; const id = `r.${d.key}`; set(id, only() ? (k === top(d) ? S.all[id] : k) : k === (lv() >= d.need ? 0 : 1) ? null : k); };

    const box = el(`<div class="card grid3"><div class="cols"><span></span>${Z.map((z) => `<span>${z[2]}</span>`).join("")}</div></div>`);
    const bar = el(`<button class="bar" data-item="appr" aria-label="从这里起先问我，上下键挪动"><span>${ic("grip-vertical")}从这里起，先问我</span></button>`);
    const rows = DEEDS.map((d) => {
        const r = el(`<div class="do" data-d="${d.id}" ${d.key && d.id !== "cmd2" ? `data-item="r.${d.key}"` : ""}><div class="nm">${ic(d.ic)}</div><div class="wrap" role="radiogroup" aria-label="${d.t}">${Z.map((z, k) => `<button role="radio" data-k="${k}" aria-label="${z[2]}" title="${z[2]}"></button>`).join("")}<span class="tok ${"fix" in d ? "fix" : ""}"></span></div></div>`);
        $(".nm", r).append(d.key && d.id !== "cmd2" ? lab(`r.${d.key}`, d.t) : el(`<div class="lab"><span>${d.t}</span></div>`));
        $(".nm", r).onclick = () => choose(d.id); r.addEventListener("focusin", () => { if (chosen !== d.id) choose(d.id); });
        $(".wrap", r).onclick = (e) => { const b = e.target.closest("button"); if (b && !b.disabled) put(d, +b.dataset.k); else choose(d.id); };
        $(".wrap", r).onkeydown = (e) => { const s = {ArrowRight: 1, ArrowLeft: -1}[e.key]; if (!s) return; e.preventDefault(); for (let k = now(d) + s; k >= 0 && k <= 2; k += s) if (can(d, k)) { put(d, k); $$("button", r)[k]?.focus?.(); break; } };
        box.append(r); return r;
    });
    const foot = el(`<div class="foot" hidden></div>`); box.append(foot);
    const talk = el(`<div class="talk" aria-live="polite"><div class="past"><div class="u">这一段再冷一点，别写他等。</div><p>好。他听了三十年，不用回头也知道时辰。</p></div><div class="here"></div></div>`);
    const choose = (id) => { chosen = id; draw(); };
    let spoke = "";
    function speak() {
        const d = DEEDS.find((x) => x.id === chosen), v = now(d), key = d.id + v + S.scope + lv(); if (key === spoke) return; spoke = key;
        const txt = d.add ? `<div class="obj k">${d.del ? `<del>${d.del}</del>` : ""}<ins>${d.add}</ins></div>` : d.cmd ? `<div class="obj mono">${d.cmd}</div>` : d.obj ? `<div class="obj">${d.obj}</div>` : "";
        const w = el(`<div class="swap"><div class="who"><span class="face sm"><img src="assets/lyra-tea.webp" alt=""></span>星璃</div><p style="margin-top:6px">${[d.done, d.ask, d.deny][v]}</p>${v === 1 || (v === 2 && d.add) ? `<div class="ask1">${txt}</div>` : ""}</div>`);
        if (v === 1) { const a = el(`<div class="acts"><button class="btn sm">先不</button><button class="btn sm pri">可以</button></div>`); $$("button", a).forEach((b) => { b.onclick = () => nudge(b); }); $(".ask1", w).append(a);
            if (can(d, 0)) { const al = el(`<button class="btn sm txt always">以后都不用问</button>`); al.onclick = () => put(d, 0); w.append(al); } }
        else if (v === 2 && d.add) $(".obj", w).style.margin = 0;
        $(".here", talk).replaceChildren(w);
    }
    function draw() {
        const els = [...rows, bar], old = bar.isConnected && els.map((x) => x.getBoundingClientRect().top), at = rows[STOPS[lv()]];
        if (bar.nextElementSibling !== at) at.before(bar);
        bar.classList.toggle("still", only()); bar.disabled = only(); $("span", bar).lastChild.data = only() ? "所有作品的线停在这里" : "从这里起，先问我";
        DEEDS.forEach((d, i) => { const v = now(d), r = rows[i], t = $(".tok", r); r.classList.toggle("on", d.id === chosen); t.style.setProperty("--z", v); t.style.setProperty("--k", `var(${Z[v][1]})`); if (t.dataset.v !== String(v)) { t.dataset.v = v; t.innerHTML = ic("fix" in d ? "lock-keyhole" : Z[v][0]); }
            $$(".wrap button", r).forEach((b, k) => { b.disabled = !can(d, k); b.tabIndex = k === v ? 0 : -1; b.setAttribute("aria-checked", k === v); }); });
        const word = only() ? "《星瑕》只能比所有作品管得更严。" : ["", "", "命令先让另一个模型看，它也会看漏。", "不许做的仍然不做，改你的设置也还会问。"][lv()]; foot.hidden = !word; foot.textContent = word;
        if (old && !calm.matches) els.forEach((x, i) => { const m = old[i] - x.getBoundingClientRect().top; if (Math.abs(m) > 1) x.animate([{transform: `translateY(${m}px)`}, {transform: "none"}], {duration: 240, easing: "cubic-bezier(.22,1,.36,1)"}); });
        speak();
    }
    const go4 = (k) => set("appr", MODES[clamp(k, 0, 3)]);
    bar.onpointerdown = (e) => { if (only() || e.button) return; e.preventDefault(); bar.focus({focusVisible: false}); bar.classList.add("hold"); // 线换位置时元素会重新插入，指针捕获会丢，所以听窗口的
        // 每一档的落点按“线在最上面”时各行的位置算，不受正在滑动的动画影响
        const y0 = box.getBoundingClientRect().top + 38, stops = STOPS.map((s) => y0 + s * 41 + 15);
        const move = (v) => { const k = stops.map((s) => Math.abs(s - v.clientY)).reduce((m, x, i, a) => (x < a[m] ? i : m), 0); if (k !== lv()) go4(k); };
        const end = () => { ["pointermove", "pointerup", "pointercancel"].forEach((t, i) => removeEventListener(t, i ? end : move)); bar.classList.remove("hold"); };
        addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end); };
    bar.onkeydown = (e) => { const d = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (d && !only()) { e.preventDefault(); go4(lv() + d); bar.focus(); } };
    bind((id) => { if (!id || id === "appr" || id.startsWith("r.")) draw(); });
    const pair = el(`<div class="askgrid"></div>`); pair.append(box, talk);
    const h = sec("新对话的松紧"), hl = lab("appr", ""); $("span", hl).remove(); hl.style.marginRight = "auto"; $("h2", h).style.marginRight = "8px"; h.append(hl, fence("appr", C.seg("appr")));

    // 说死的规矩：对应现有的按命令、路径、关键词写的规则
    const kinds = ["跑这条命令", "动这里的稿子", "写到这些词"], acts = () => (only() ? ["不许", "先问我"] : ["不许", "先问我", "不用问"]);
    const deals = only() ? [["动这里的稿子", "manuscripts.binder/第一卷 伪装日常/**", "不许"]] : [["跑这条命令", "git push *", "不许"], ["动这里的稿子", "lorebook.content/**", "先问我"], ["写到这些词", "血腥、暴力", "先问我"]];
    const list = card(), line = (d) => { const r = el(`<div class="row"><div class="deal"></div><button class="x2" aria-label="去掉这一条" style="margin-left:auto">${ic("x")}</button></div>`), w = $(".deal", r);
        const s = (i, opts) => { const b = el(`<button class="sel" aria-haspopup="listbox" aria-expanded="false"><span>${d[i]}</span>${ic("chevron-down")}</button>`); b.onclick = () => popup(b, opts.map((x) => [x, x]), d[i], (v) => { d[i] = v; $("span", b).textContent = v; }); return b; };
        const t = el(`<label class="inp"><input aria-label="内容" spellcheck="false"></label>`); $("input", t).value = d[1]; $("input", t).oninput = (e) => { d[1] = e.target.value; };
        w.append(s(0, kinds), t, s(2, acts())); $(".x2", r).onclick = () => r.remove(); return r; };
    deals.forEach((d) => list.append(line(d)));
    const add = el(`<button class="btn sm">${ic("plus")}加一条</button>`); add.onclick = () => { const r = line(["动这里的稿子", "", "先问我"]); list.append(r); $("input", r).focus(); };
    n.append(h, pair, botsApart(), sec(only() ? "《星瑕》里说死的" : "说死的规矩", add), list, el(`<div style="height:14px"></div>`), card(row("talk")));
    return n;
}

/* 新对话的松紧合成了一处；个别 Bot 可以另设（在 Bot 页“想改稿子时”）。这里列出哪几个另设了，点一下过去改，也能从这里给一个 Bot 另设 */
function botsApart() {
    const r = el(`<div class="apart" data-item="apart"><span class="lab"><span>另设了的 Bot</span></span><div class="chips2"></div></div>`), box = $(".chips2", r);
    const toBot = (id, open = false) => { R.bot = id; go("bot", `bm.${id}`); if (open) requestAnimationFrame(() => $(`[data-item="bm.${id}"] .sel`, win)?.click()); };
    bind((id) => {
        if (id && id !== "appr" && !id.startsWith("bm.") && id !== "R") return;
        const apart = BOTS.filter((b) => S.all[`bm.${b.id}`]), rest = BOTS.filter((b) => !S.all[`bm.${b.id}`]);
        box.replaceChildren(...apart.map((b) => { const c = el(`<button class="bchip" data-bot="${b.id}" title="去 Bot 页改${esc(b.name)}">${face(b, "sm")}<b>${esc(b.name)}</b><span>${modeName(S.all[`bm.${b.id}`])}</span></button>`); c.onclick = () => toBot(b.id); return c; }));
        if (!apart.length) box.append(el(`<span class="none2">都跟着上面的松紧</span>`));
        if (rest.length) { const a = el(`<button class="btn sm txt" aria-haspopup="listbox">${ic("plus")}给一个 Bot 另设</button>`); a.onclick = () => popup(a, rest.map((b) => [b.id, b.name]), null, (v) => toBot(v, true)); a.dataset.menuw = "150"; box.append(a); }
    });
    return S.scope === "book" ? fence("appr", r) : r;
}
