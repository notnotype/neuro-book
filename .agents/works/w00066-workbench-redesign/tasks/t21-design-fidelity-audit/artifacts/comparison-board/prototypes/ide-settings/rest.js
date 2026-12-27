/* 设置窗口其余八页：作品、服务商与模型、Bot、本领与联网、网络代理、统计与隐私、插件、高级。
   控件、行、卡片沿用 app.js；这里只放每页自己的排法与页面上的样例状态。状态全在内存里，刷新就回到初值 */
const {BOTS, JOBS, TOOLS, MODELS, ROLES, VENDORS, PLUGINS, SKILLS, MODE_O} = window;

/* ── 页面上的样例状态（不是设置项的东西：接了哪几家、装了哪些插件……） ── */
const R = window.R = {
    reset(empty = false) {
        Object.assign(R, {
            provs: empty ? [] : [
                {id: "deepseek", name: "DeepSeek", c: "#4d6bfe", g: "D", key: "sk-••••••••3f9a", url: "https://api.deepseek.com", api: "OpenAI 兼容", models: [["ds-pro", true], ["ds-flash", true], ["ds-r", true], ["ds-chat", false]]},
                {id: "ollama", name: "这台电脑上的 Ollama", c: "#3c3c3c", g: "O", local: true, url: "http://127.0.0.1:11434/v1", api: "OpenAI 兼容", models: [["qwen", true]]},
            ],
            open: empty ? null : "deepseek", conn: empty ? {step: "pick"} : null, tested: {},
            bot: "lyra", jobOpen: null, line: [["context", "上下文", "left", true], ["usage", "用量", "right", true], ["cost", "花费", "right", true], ["model", "模型", "right", false]],
            skills: structuredClone(SKILLS), skillOpen: null, keys: {deepseek: true, tavily: false}, blocked: ["zhihu.com", "baike.baidu.com"],
            test: null, catalog: "12 月 21 日更新过，共 412 个模型", preview: false, plugins: structuredClone(PLUGINS), pending: 0,
            mirrors: [["https://github.com/", "https://ghfast.example.cn/https://github.com/"]], copied: null, wiped: false,
        });
        for (const r of ROLES) { S.all[`rm.${r.id}`] = empty ? null : r.m; S.all[`re.${r.id}`] = r.e; }
    },
};
R.reset();
const poke = () => live.forEach((f) => f("R"));
const face = (b, cls = "") => (b.img ? `<span class="face ${cls}"><img src="${b.img}" alt=""></span>` : `<span class="face ${cls}" style="--f:${b.tint}">${b.glyph}</span>`);
const mark = (v) => `<span class="vmark" style="--v:${v.c}">${v.g}</span>`;
const modeName = (m) => MODE_O.find(([k]) => k === m)?.[1];
const roleName = (id) => ROLES.find((r) => r.id === id)?.name;
const modelName = (id) => MODELS.find(([k]) => k === id)?.[1] ?? id;
const H = (t, ...tail) => sec(t, ...tail);
// 随状态出现与收起的一块：按高度展开、收起（设计语言“随状态出现的一行：按高度展开”）；减弱动效时直接换
function reveal(n, show) {
    if (n._want === show) return; const first = n._want === undefined; n._want = show; n.getAnimations().forEach((a) => a.cancel());
    if (first || calm.matches || !n.isConnected) { n.hidden = !show; return; }
    const ease = "cubic-bezier(.22,1,.36,1)";
    if (show) { n.hidden = false; const h = n.offsetHeight; n.animate([{height: "0px", opacity: 0}, {height: `${h}px`, opacity: 1}], {duration: 220, easing: ease}).onfinish = () => {}; }
    else { const h = n.offsetHeight; n.style.overflow = "hidden"; n.animate([{height: `${h}px`, opacity: 1}, {height: "0px", opacity: 0}], {duration: 170, easing: ease}).onfinish = () => { if (!n._want) n.hidden = true; n.style.overflow = ""; }; }
}
// 一颗按钮按下后原地转一会儿，再交结果（草稿里的“进行中”）
function busy(b, ms, word, done) { const w = b.textContent; b.style.minWidth = `${b.offsetWidth}px`; b.innerHTML = `${ic("loader-circle", "spin")}${word}`; b.setAttribute("aria-busy", "true"); setTimeout(() => { b.removeAttribute("aria-busy"); b.textContent = w; b.style.minWidth = ""; done(); }, ms); }
// 会丢东西的操作：贴着按钮开一张小确认卡，写清丢的是什么，确认的按钮写动作
function confirmAt(anchor, text, go, yes = "删掉") {
    shutMenu?.(); const m = el(`<div class="menu ask2" role="alertdialog" aria-label="${esc(text)}"><p>${esc(text)}</p><div class="acts"><button class="btn sm">先不</button><button class="btn sm danger">${yes}</button></div></div>`);
    document.body.append(m); const r = anchor.getBoundingClientRect(); m.style.left = `${clamp(r.right - m.offsetWidth, 8, innerWidth - m.offsetWidth - 8)}px`; m.style.top = `${r.top - m.offsetHeight - 8 > 8 ? r.top - m.offsetHeight - 8 : r.bottom + 8}px`;
    const close = () => { m.remove(); shutMenu = null; removeEventListener("pointerdown", away, true); anchor.focus({focusVisible: false}); }, away = (e) => { if (!m.contains(e.target)) close(); };
    close.anchor = anchor; shutMenu = close; addEventListener("pointerdown", away, true);
    const [no, ok] = $$("button", m); no.onclick = close; ok.onclick = () => { close(); go(); };
    m.onkeydown = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }; no.focus();
}
// 一行：名字（可带约束小字）+ 右边一组控件；不对应单个设置项时用它
const line = (name, right, {item, sub, cls = ""} = {}) => { const n = el(`<div class="row ${cls}" ${item ? `data-item="${item}"` : ""}><div class="labs"><div class="lab"><span>${name}</span></div>${sub ? `<small class="sub">${sub}</small>` : ""}</div></div>`); if (right) n.append(right); return n; };
const group = (...xs) => { const n = el(`<div class="ctl"></div>`); n.append(...xs.filter(Boolean)); return n; };
const btn = (t, cls = "", on = null) => { const b = el(`<button class="btn ${cls}">${t}</button>`); b.onclick = on ?? (() => nudge(b)); return b; };
const sel = (id, cls = "") => C.sel(id, cls);
// 一行的控件随条件停用，名字下面写原因（停用的控件说得出原因）
function gate(r, on, why) {
    $$("button, input", r).forEach((x) => { if (!x.closest(".lab")) x.disabled = !on; }); r.classList.toggle("off", !on);
    let labs = $(".labs", r); if (!labs) { labs = el(`<div class="labs"></div>`); r.prepend(labs); labs.append($(".lab", r)); }
    let w = $(".why", r); if (!w) { w = el(`<small class="sub why"></small>`); labs.append(w); } w.textContent = why; w.hidden = on; $$(".sub:not(.why)", labs).forEach((x) => { x.hidden = !on; });
}

/* ══ 作品 ══ */
function pageWork() {
    const n = el(`<div></div>`), only = S.scope === "book";
    // 新作品：两行，右边一张小样，看得出场景、IDE 与助手出来多少
    const thumb = el(`<div class="wthumb" aria-hidden="true"><div class="wt-top"><i></i><i></i><i></i></div><div class="wt-body"><i class="wt-tree"></i><i class="wt-page"><b></b><b></b><b></b><b></b></i><i class="wt-chat"></i><i class="wt-ai"><b></b></i></div></div>`);
    bind(() => { thumb.dataset.mode = get("newmode"); thumb.dataset.ai = get("assist"); });
    const nw = el(`<div class="card split"></div>`), l1 = el(`<div></div>`); l1.append(row("newmode"), row("assist")); nw.append(l1, thumb);

    // 目录：右边是活的目录小样，层级线、.md 跟着设置变
    const T = [[0, "folder-open", "manuscripts", ".binder"], [1, "folder-open", "第一卷 伪装日常"], [2, "file-text", "家长会与旧账", ".md"], [2, "file-text", "暗流初动", ".md", 1], [2, "file-text", "雨夜来客", ".md"], [1, "folder", "第二卷 穹顶之下"], [0, "folder", "lorebook", ".content"], [0, "file-text", "大纲", ".md"]];
    const tree = el(`<div class="wtree" aria-label="目录的样子">${T.map(([d, i, t, x, on]) => `<div class="tl ${on ? "on" : ""}" style="--d:${d}">${[...Array(d)].map((_, k) => `<i class="g ${on && k === d - 1 ? "deep" : ""}" style="--k:${k}"></i>`).join("")}${ic(i)}<span>${t}${x ? `<em class="${x === ".md" ? "md" : ""}">${x}</em>` : ""}</span></div>`).join("")}</div>`);
    bind(() => { tree.dataset.g = get("guides"); tree.classList.toggle("nomd", get("hidemd")); });
    const dir = el(`<div class="card split wide"></div>`), l2 = el(`<div></div>`); l2.append(...rowsOf("guides", "hidemd", "follow")); dir.append(l2, tree);

    n.append(H("书架"), card(row("lib"), row("startup")), H("新作品"), nw, H("目录"), dir);
    // 故事时间三项只有作品那一层：看所有作品时只留一个去处
    if (only) n.append(H("故事时间"), card(...rowsOf("cal", "dayone", "fuzzy")));
    else { const go2 = btn("在《星瑕》里定", "sm"); go2.onclick = () => { scopeTo("book"); $(`[data-item=cal]`, win)?.scrollIntoView({block: "center"}); }; n.append(H("故事时间"), card(line("历法、故事的第 1 天、“几天”算多久", go2, {item: "cal"}))); }
    return n;
}

/* ══ 服务商与模型 ══ */
function pageModel() {
    const n = el(`<div></div>`);
    const addBtn = btn(`${ic("plus")}接上一家`, "sm"); addBtn.onclick = () => { R.conn = {step: "pick"}; R.open = null; poke(); $(".conn", n)?.scrollIntoView({block: "nearest"}); };
    const provHead = H("服务商", addBtn), provBox = el(`<div class="provs"></div>`);
    bind((id) => { if (id && id !== "R") return; addBtn.hidden = !R.provs.length || !!R.conn; drawProvs(); });
    function drawProvs() {
        const keep = $(".conn input", provBox)?.value; provBox.replaceChildren();
        if (R.conn) provBox.append(connect(keep));
        if (R.provs.length) provBox.append(card(...R.provs.map(prov)));
    }
    function prov(p) {
        const on = R.open === p.id, used = p.models.filter(([, x]) => x).length;
        const r = el(`<div class="prov ${on ? "open" : ""}" data-prov="${p.id}"><button class="row phead" aria-expanded="${on}">${mark(p)}<span class="pn"><b>${esc(p.name)}</b><small>${used} 个模型在用${p.local ? "" : "，密钥只存在这台电脑上"}</small></span><span class="ok-dot">连得上</span>${ic("chevron-down", "chev")}</button><div class="pbody"></div></div>`);
        $(".phead", r).onclick = () => { R.open = on ? null : p.id; poke(); };
        if (!on) return r;
        const b = $(".pbody", r), list = el(`<div class="mlist"></div>`);
        if (!p.local) b.append(line("密钥", group(el(`<span class="val mono">${p.key}</span>`), btn("换一把", "sm"))));
        const u = el(`<label class="inp wide"><input aria-label="接口地址" spellcheck="false"></label>`); $("input", u).value = p.url;
        b.append(line(p.local ? "它的地址" : "接口地址", u));
        const testAll = btn("测一下全部", "sm"); testAll.onclick = () => { const ms = p.models.filter(([, x]) => x); ms.forEach(([m], i) => setTimeout(() => { R.tested[m] = "run"; poke(); setTimeout(() => { R.tested[m] = `${[820, 640, 1310, 990][i % 4]} ms`; poke(); }, 520); }, i * 260)); };
        b.append(el(`<div class="mhead"><span>模型</span></div>`)); $(".mhead", b).append(testAll);
        for (const [m, use] of p.models) {
            const t = R.tested[m], x = el(`<label class="mrow"><input type="checkbox" class="cb" ${use ? "checked" : ""}><span>${modelName(m) === m ? "DeepSeek Chat（旧）" : modelName(m)}</span><span class="tst ${t === "run" ? "run" : t ? "okk" : ""}">${t === "run" ? `${ic("loader-circle", "spin")}正在试` : t ? `${ic("check")}能用，${t}` : ""}</span></label>`);
            $("input", x).onchange = (e) => { const k = p.models.find(([q]) => q === m); k[1] = e.target.checked; poke(); }; list.append(x);
        }
        b.append(list);
        const more = el(`<details class="more"><summary>${ic("chevron-right")}更多</summary><div></div></details>`);
        const s1 = el(`<button class="sel" data-menuw="0"><span>${p.api}</span>${ic("chevron-down")}</button>`); s1.onclick = () => popup(s1, [["OpenAI 兼容", "OpenAI 兼容"], ["OpenAI Responses", "OpenAI Responses"], ["Anthropic", "Anthropic"], ["Gemini", "Gemini"]], p.api, (v) => { p.api = v; poke(); });
        const s2 = el(`<button class="sel"><span>${p.proxy ?? "跟着应用设置"}</span>${ic("chevron-down")}</button>`); s2.onclick = () => popup(s2, ["跟着应用设置", "跟随系统", "自己填", "不走代理"].map((x) => [x, x]), p.proxy ?? "跟着应用设置", (v) => { p.proxy = v; poke(); });
        $("div", more).append(line("接口格式", group(btn("测一下", "sm"), s1)), line("代理", s2), line("请求头", btn(`${ic("plus")}加一条`, "sm")), line("新出的模型自动加进来", el(`<button class="sw" role="switch" aria-checked="true" aria-label="新出的模型自动加进来"></button>`)));
        $(".sw", more).onclick = (e) => e.currentTarget.setAttribute("aria-checked", e.currentTarget.getAttribute("aria-checked") !== "true");
        b.append(more);
        const rm = btn(`去掉${p.local ? "这台电脑上的模型" : ` ${p.name}`}…`, "sm bad"); rm.onclick = () => confirmAt(rm, `去掉 ${p.name}？用它的几档会变成没绑定，密钥也一起删掉。`, () => { R.provs = R.provs.filter((x) => x !== p); if (!R.provs.length) { R.conn = {step: "pick"}; for (const r of ROLES) S.all[`rm.${r.id}`] = null; } poke(); }, "去掉");
        b.append(el(`<div class="pfoot"></div>`)); $(".pfoot", b).append(rm);
        return r;
    }
    // 接上一家：与“还没有模型”时对话旁边那块面板是同一套步子（选一家、贴密钥、真连一次），在这里就地走完
    function connect(keep) {
        const c = R.conn, v = VENDORS.find((x) => x.id === c.v), box = el(`<div class="card conn" data-step="${c.step}"></div>`);
        const back = (to) => { const b = el(`<button class="x2" aria-label="返回">${ic("arrow-left")}</button>`); b.onclick = () => { R.conn = to; poke(); }; return b; };
        if (c.step === "pick") {
            const [rec, ...rest] = VENDORS;
            box.append(el(`<div class="chead"><b>${R.provs.length ? "再接一家" : "先接上一家模型"}</b></div>`));
            if (R.provs.length) { const x = el(`<button class="btn sm txt">先不接</button>`); x.onclick = () => { R.conn = null; poke(); }; $(".chead", box).append(x); }
            const pick = (id) => { R.conn = {step: "key", v: id}; poke(); requestAnimationFrame(() => $(".conn input", win)?.focus()); };
            const rc = el(`<button class="rec" data-v="${rec.id}">${mark(rec)}<span class="pn"><b>${rec.name}<em class="tag hot">推荐</em></b><small>国内直连，读 10 万字约 3 毛钱</small></span>${ic("chevron-right")}</button>`); rc.onclick = () => pick(rec.id);
            const ls = el(`<div class="vlist">${rest.map((x) => `<button data-v="${x.id}">${mark(x)}<b>${x.name}</b>${x.far ? `<em class="tag">要开代理</em>` : ""}${ic("chevron-right")}</button>`).join("")}<button data-v="more"><span class="vmark ghost">${ic("ellipsis")}</span><b>别的接法</b>${ic("chevron-right")}</button></div>`);
            ls.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.v === "more") { R.conn = {step: "more"}; poke(); } else pick(b.dataset.v); };
            box.append(rc, ls);
        } else if (c.step === "more") {
            box.append(el(`<div class="chead"><b>别的接法</b></div>`)); $(".chead", box).prepend(back({step: "pick"}));
            const ls = el(`<div class="vlist">
                <button>${`<span class="vmark ghost">${ic("laptop")}</span>`}<span class="pn"><b>这台电脑上的模型</b><small>Ollama、LM Studio 这些</small></span>${ic("chevron-right")}</button>
                <button>${`<span class="vmark ghost">${ic("server")}</span>`}<span class="pn"><b>中转站或别的地址</b><small>有地址和密钥就能接</small></span>${ic("chevron-right")}</button>
                <div class="vrow">${`<span class="vmark" style="--v:#10a37f">${ic("message-square-text")}</span>`}<span class="pn"><b>ChatGPT 账号</b><small>用你的 ChatGPT 套餐，不用密钥</small></span></div></div>`);
            const g = btn("用 ChatGPT 登录", "sm"); $(".vrow", ls).append(g); $$("button.vlist > button, .vlist > button", ls).forEach((b) => { b.onclick = () => nudge($("b", b)); });
            box.append(ls);
        } else {
            box.append(el(`<div class="chead">${mark(v)}<b>${v.name}</b></div>`)); $(".chead", box).prepend(back({step: "pick"}));
            const how = el(`<p class="how">到<button class="link">${v.site}</button>${v.google ? "用谷歌账号登录" : "注册，充一点钱"}，创建一把密钥，复制回来。</p>`); $(".link", how).onclick = (e) => nudge(e.currentTarget);
            const k = el(`<div class="kf"><label class="inp key"><input type="password" aria-label="密钥" placeholder="贴到这里" spellcheck="false" autocomplete="off"><button class="peek" aria-label="看一眼">${ic("eye")}</button></label><button class="btn pri">接上</button></div>`), i = $("input", k), go2 = $(".pri", k);
            if (keep) i.value = keep;
            const can = () => { go2.disabled = !i.value.trim() || c.step === "go"; }; i.oninput = can; can();
            $(".peek", k).onclick = () => { i.type = i.type === "password" ? "text" : "password"; };
            i.onkeydown = (e) => { if (e.key === "Enter" && !go2.disabled) go2.click(); };
            const st = el(`<div class="steps" role="status" aria-live="polite"></div>`);
            go2.onclick = () => {
                c.step = "go"; can(); i.readOnly = true; const words = [`正在连 ${v.name}`, "找到 6 个模型", "试着说一句话"]; let k2 = 0;
                const tick = () => { st.innerHTML = words.map((w, j) => `<span class="${j < k2 ? "done" : j === k2 ? "now" : ""}">${j < k2 ? ic("check") : j === k2 ? ic("loader-circle", "spin") : ""}${w}</span>`).join(""); };
                tick(); const t = setInterval(() => { k2++; tick(); if (k2 < 3) return; clearInterval(t);
                    setTimeout(() => { const was = R.provs.length; R.provs.push({id: v.id === "deepseek" && R.provs.some((x) => x.id === "deepseek") ? `${v.id}2` : v.id, name: v.name, c: v.c, g: v.g, key: `sk-••••••••${i.value.slice(-4)}`, url: v.id === "deepseek" ? "https://api.deepseek.com" : `https://api.${v.id}.example`, api: "OpenAI 兼容", models: v.id === "deepseek" ? [["ds-pro", true], ["ds-flash", true], ["ds-r", true]] : [[`${v.name} 主力`, true]]});
                        if (!was) for (const r of ROLES) S.all[`rm.${r.id}`] = r.m; // 第一家接上时，替你把各档都选好
                        R.conn = null; R.open = R.provs.at(-1).id; poke(); }, 360); }, 560);
            };
            box.append(how, k, el(`<small class="sub keep">${ic("lock-keyhole")}密钥只存在这台电脑上</small>`), st);
        }
        return box;
    }

    // 谁来做：四档按强弱排，再是专精；每一档一个模型、一个思考档
    const roles = el(`<div class="card roles" data-item="roles"></div>`), roleSec = H("谁来做");
    const rrow = (r) => { const x = el(`<div class="row rrow" data-item="rm.${r.id}"><span class="ricon">${ic(r.ic)}</span><div class="labs"></div></div>`); const l = lab(`rm.${r.id}`, r.name); $(".labs", x).append(l, el(`<small class="sub">${r.d}</small>`));
        const m = sel(`rm.${r.id}`, "msel"), e = sel(`re.${r.id}`, "esel"); bind(() => { m.classList.toggle("unset", !get(`rm.${r.id}`)); e.disabled = !get(`rm.${r.id}`); }); x.append(group(m, e)); return x; };
    roles.append(...ROLES.filter((r) => !r.sp).map(rrow), el(`<div class="subh">专精</div>`), ...ROLES.filter((r) => r.sp).map(rrow), line("", btn(`${ic("plus")}加一个专精`, "sm"), {cls: "addrow"}));
    bind((id) => { if (id && id !== "R") return; const none = !R.provs.length; reveal(roleSec, !none); reveal(roles, !none); });

    // 对话太长时：三种写法，线跟着换单位
    const cv = el(`<div class="ctl"></div>`), cs = C.seg("compact"), cnum = el(`<label class="inp short"><input aria-label="压缩的线" inputmode="numeric"><span class="u"></span></label>`);
    bind((id) => { if (id && id !== "compact") return; const m = get("compact"); $(".u", cnum).textContent = {reserve: "token", percent: "%", tokens: "token"}[m]; $("input", cnum).value = {reserve: "16000", percent: "80", tokens: "96000"}[m]; });
    cv.append(cs, cnum); const crow = el(`<div class="row" data-item="compact"></div>`); crow.append(lab("compact"), cv);

    // 别的 AI 程序：外部 Agent 的接入（w72 的“外部 Agent”页），写入的两项就在这里改，不再跳去别处
    const extRows = el(`<div></div>`); extRows.append(row("extask"), row("extbook"), row("extway"));
    const cfgs = el(`<div class="cfgs"></div>`);
    const id8 = {xingxia: "8c2e4a10-5b7d-4f2e-9a61-3d0c7b5e2f14", wugang: "1b9f3e77-0c42-4a8d-b5e1-6a2d9c4f8e03"}, origin = "http://127.0.0.1:4217";
    const conf = (cl) => { const p = id8[get("extbook")], url = `${origin}/mcp?client=${cl}${p ? `&project=${p}` : ""}`, args = ["mcp", "--client", cl, ...(p ? ["--project", p] : [])];
        if (cl === "codex") return ["[mcp_servers.neurobook]", ...(get("extway") === "address" ? [`url = "${url}"`] : [`command = "nbook"`, `args = [${args.map((a) => `"${a}"`).join(", ")}]`]), "tool_timeout_sec = 330"].join("\n");
        return get("extway") === "address" ? `claude mcp add --scope user --transport http neurobook "${url}"` : `claude mcp add --scope user neurobook -- nbook ${args.join(" ")}`; };
    for (const [cl, nm, where] of [["codex", "Codex", "加进 ~/.codex/config.toml"], ["claude", "Claude Code", "在终端里运行"]]) {
        const b = el(`<div class="cfg" data-cfg="${cl}"><div class="cfh"><b>${nm}</b><small>${where}</small><button class="btn sm cp"><span class="a">${ic("copy")}复制</span><span class="b">${ic("check")}已复制</span></button></div><pre></pre></div>`);
        $(".cp", b).onclick = () => { R.copied = cl; poke(); }; cfgs.append(b);
        bind((id) => { const t = conf(cl); if ($("pre", b).textContent !== t) { $("pre", b).textContent = t; if (id && id !== "R" && R.copied === cl) { R.copied = null; } } b.classList.toggle("copied", R.copied === cl); });
    }
    bind((id) => { if (id && id !== "ext") return; reveal(extRows, get("ext")); reveal(cfgs, get("ext")); });
    const extCard = card(row("ext"), extRows); const extWrap = el(`<div></div>`); extWrap.append(extCard, cfgs);

    n.append(provHead, provBox, roleSec, roles, H("花钱"), card(row("warn"), row("cap")), H("请求不顺时"), card(...rowsOf("retry", "first", "idle", "orattr")), H("对话太长时"), card(crow), H("别的 AI 程序来用 NeuroBook"), extWrap);
    return n;
}

/* ══ Bot ══ */
function pageBot() {
    const n = el(`<div></div>`);
    // 最上面一排 Bot，选中的放在纸上；最后一格添一位
    const strip = el(`<div class="bots" role="radiogroup" aria-label="选一个 Bot"></div>`);
    const add = el(`<button class="badd" aria-haspopup="listbox">${`<span class="face add">${ic("plus")}</span>`}<span>添一位</span></button>`);
    add.onclick = () => popup(add, [...JOBS.map((j) => [j.id, `照“${j.name}”的样子`]), ["-", "-"], ["own", "自己写一个"]], null, (v) => {
        const j = JOBS.find((x) => x.id === v) ?? JOBS[0], id = `b${BOTS.length}`; BOTS.push({id, name: "新来的", job: j.id, glyph: "新", tint: "#5f6f86", mem: 0});
        ITEMS[`bm.${id}`] = {page: "bot", sec: "Bot", t: "新来的想改稿子时", s: "想改稿子时", old: [], def: null, shared: true, o: [[null, "跟着总的"], ...MODE_O]}; S.all[`bm.${id}`] = null;
        R.bot = id; go("bot", null, true); requestAnimationFrame(() => { const i = $(".bname input", win); i?.focus(); i?.select(); });
    });
    const drawStrip = () => { strip.replaceChildren(...BOTS.map((b) => { const x = el(`<button role="radio" data-bot="${b.id}" aria-checked="${b.id === R.bot}" tabindex="${b.id === R.bot ? 0 : -1}">${face(b)}<span>${esc(b.name)}</span>${get(`bm.${b.id}`) ? `<i class="odot" title="另设了松紧"></i>` : ""}</button>`); x.onclick = () => { R.bot = b.id; poke(); }; return x; }), add);
        strip.onkeydown = (e) => { const d = {ArrowRight: 1, ArrowLeft: -1}[e.key]; if (!d) return; e.preventDefault(); const i = clamp(BOTS.findIndex((b) => b.id === R.bot) + d, 0, BOTS.length - 1); R.bot = BOTS[i].id; poke(); $(`[data-bot=${R.bot}]`, strip)?.focus(); }; };

    const detail = el(`<div class="card bcard"></div>`);
    let drawn = null;
    const drawDetail = () => {
        const b = BOTS.find((x) => x.id === R.bot); if (drawn === b.id) return; drawn = b.id;
        const head = el(`<div class="bhead">${`<button class="avbtn" aria-label="换头像">${face(b, "big")}<span class="cam">${ic("image-plus")}</span></button>`}<label class="bname"><input aria-label="名字" maxlength="20" spellcheck="false"></label></div>`);
        $("input", head).value = b.name; $("input", head).oninput = (e) => { b.name = e.target.value || b.name; $(`[data-bot=${b.id}] span:not(.face)`, strip).textContent = e.target.value; };
        $(".avbtn", head).onclick = (e) => nudge($("span.cam", e.currentTarget));
        // 岗位
        const js = el(`<button class="sel" aria-haspopup="listbox"><span></span>${ic("chevron-down")}</button>`), jl = () => JOBS.find((j) => j.id === b.job).name;
        $("span", js).textContent = jl(); js.onclick = () => popup(js, JOBS.map((j) => [j.id, j.name]), b.job, (v) => { b.job = v; $("span", js).textContent = jl(); });
        const see = btn("看这个岗位", "sm txt"); see.onclick = () => { R.jobOpen = b.job; poke(); $(`[data-job=${b.job}]`, win)?.scrollIntoView({block: "center", behavior: calm.matches ? "auto" : "smooth"}); };
        const jrow = line("岗位", group(see, js), {item: "job"});
        // 想改稿子时：缺省跟着总的；另设了写出来，旁边能还原
        const mk = `bm.${b.id}`, ms = el(`<button class="sel msel2" aria-haspopup="listbox"><span></span>${ic("chevron-down")}</button>`);
        const opts = () => [[null, `跟着总的：${modeName(S.all.appr)}`], ...MODE_O];
        ms.onclick = () => popup(ms, opts(), get(mk), (v) => set(mk, v)); bind(() => { $("span", ms).textContent = opts().find(([k]) => k === get(mk))[1]; });
        const mrow = el(`<div class="row" data-item="${mk}"></div>`); mrow.append(lab(mk), ms);
        // 人设与记忆
        const prow = line("人设", group(btn("在目录里看", "sm txt"), btn("改人设")), {item: "persona", sub: `记得 ${b.mem} 件事，每一场聊天都记得`});
        const del = btn(`删掉${esc(b.name)}…`, "sm bad"); del.onclick = () => confirmAt(del, `删掉${b.name}？人设、记得的事和聊天一起删掉，找不回。`, () => { const i = BOTS.indexOf(b); BOTS.splice(i, 1); R.bot = BOTS[0].id; go("bot", null, true); });
        const foot = el(`<div class="pfoot"></div>`); if (BOTS.length > 1) foot.append(del);
        detail.replaceChildren(head, jrow, mrow, prow, foot);
        detail.classList.remove("swap"); void detail.offsetWidth; detail.classList.add("swap");
    };
    bind((id) => { if (id && id !== "R" && !id.startsWith("bm.") && id !== "appr") return; drawStrip(); drawDetail(); });

    // 岗位：每个岗位用哪一档、能用哪些工具；松紧不在这里定（合成了一处，见动手前先问）
    const jobs = el(`<div class="card jobs" data-item="profiles"></div>`);
    const jobSub = (j) => { const who = BOTS.filter((b) => b.job === j.id).map((b) => b.name).join("、"); return `${roleName(get(`jr.${j.id}`))}模型，${j.t.length} 件工具，${j.skills} 样本领${who ? `；${who}在用` : ""}`; };
    const drawJobs = () => { jobs.replaceChildren(...JOBS.map((j) => {
        const on = R.jobOpen === j.id, who = BOTS.filter((b) => b.job === j.id).map((b) => b.name).join("、");
        const x = el(`<div class="job ${on ? "open" : ""}" data-job="${j.id}"><button class="row phead" aria-expanded="${on}"><span class="pn"><b>${j.name}</b><small>${jobSub(j)}</small></span>${ic("chevron-down", "chev")}</button><div class="pbody"></div></div>`);
        $(".phead", x).onclick = () => { R.jobOpen = on ? null : j.id; poke(); };
        if (on) { const tl = el(`<div class="tools">${TOOLS.map(([k, t], i) => `<label><input type="checkbox" class="cb" data-i="${i}" ${j.t.includes(i) ? "checked" : ""}><span>${t}</span></label>`).join("")}</div>`);
            tl.onchange = (e) => { const i = +e.target.dataset.i; j.t = e.target.checked ? [...j.t, i] : j.t.filter((q) => q !== i); $(".phead small", x).textContent = jobSub(j); };
            $(".pbody", x).append(row(`jr.${j.id}`), line("能用的工具", null, {cls: "toph"}), tl, line("会的本领", btn(j.skills ? `${j.skills} 样，去挑` : "去挑", "sm"))); }
        return x; })); };
    bind((id) => { if (id && id !== "R" && !id.startsWith("jr.")) return; if (id?.startsWith("jr.")) { $$(".job .phead small", jobs).forEach((s, i) => { const j = JOBS[i], who = BOTS.filter((b) => b.job === j.id).map((b) => b.name).join("、"); s.textContent = jobSub(j); }); return; } drawJobs(); });

    // 输入框下面那一行：上面一条预览，下面每一项能勾、能放左边或右边
    const prev = el(`<div class="lprev" aria-hidden="true"><div class="lbox">和星璃说点什么</div><div class="lbar"><span class="L"></span><span class="Rr"></span></div></div>`);
    const show = {context: "上下文 32%", usage: "↑18k ↓2.1k", cost: "$0.12", model: "DeepSeek V4 Pro"};
    const lrows = el(`<div class="lrows"></div>`);
    const drawLine = () => {
        $(".L", prev).innerHTML = R.line.filter((x) => x[3] && x[2] === "left").map((x) => `<i>${show[x[0]]}</i>`).join(""); $(".Rr", prev).innerHTML = R.line.filter((x) => x[3] && x[2] === "right").map((x) => `<i>${show[x[0]]}</i>`).join("");
        lrows.replaceChildren(...R.line.map((x, i) => { const r = el(`<div class="lr"><label><input type="checkbox" class="cb" ${x[3] ? "checked" : ""}><span>${x[1]}</span></label><div class="seg mini" role="radiogroup" aria-label="${x[1]}放哪边" style="--n:2;--at:${x[2] === "left" ? 0 : 1}"><button role="radio" aria-checked="${x[2] === "left"}">左边</button><button role="radio" aria-checked="${x[2] === "right"}">右边</button></div><button class="x2" aria-label="上移${x[1]}" ${i ? "" : "disabled"}>${ic("chevron-up")}</button></div>`);
            $("input", r).onchange = (e) => { x[3] = e.target.checked; drawLine(); }; $$(".seg button", r).forEach((b, k) => { b.onclick = () => { x[2] = k ? "right" : "left"; drawLine(); }; });
            $(".x2", r).onclick = () => { R.line.splice(i - 1, 0, R.line.splice(i, 1)[0]); drawLine(); }; return r; })); };
    drawLine();
    const lcard = el(`<div class="row tall" data-item="line"><div class="labs"><div class="lab"><span>输入框下面那一行</span></div></div></div>`); const lw = el(`<div class="lwrap"></div>`); lw.append(prev, lrows); lcard.append(lw);

    const jobAdd = btn(`${ic("plus")}新建岗位`, "sm");
    n.append(strip, detail, H("岗位", jobAdd), jobs, H("聊天"), card(lcard, row("packs"), row("resume")), H("派出去的活"), card(...rowsOf("depth", "per", "jobs", "shbg")));
    return n;
}

/* ══ 本领与联网 ══ */
function pageSkill() {
    const n = el(`<div></div>`);
    const list = el(`<div class="card skills" data-item="skills"></div>`);
    const drawSkills = () => { list.replaceChildren(); R.skills.forEach((g, gi) => { list.append(el(`<div class="subh">${g.g}</div>`));
        g.list.forEach((s, si) => { const k = `${gi}.${si}`, on = R.skillOpen === k, st = s[2];
            const r = el(`<div class="sk ${on ? "open" : ""}" data-skill="${s[0]}"><div class="skr"><span class="pn"><b>${s[0]}</b><small title="${s[1]}">${s[1]}</small></span><span class="badge2 ${st}">${st === "init" ? "还没装好" : st === "run" ? `${ic("loader-circle", "spin")}正在装` : ""}</span><span class="ia"></span><button class="btn sm txt">打开</button><button class="x2 chev" aria-expanded="${on}" aria-label="细看${s[0]}">${ic("chevron-down")}</button></div><div class="skd" ${on ? "" : "hidden"}><dl><dt>位置</dt><dd class="mono">${gi === 0 ? `~/NeuroBook/skills/${s[0]}/SKILL.md` : gi === 1 ? `plugins/nb-story/skills/${s[0]}` : `内置/${s[0]}`}</dd><dt>许可</dt><dd>${gi === 1 ? "MIT" : "随 NeuroBook"}</dd>${st === "init" ? `<dt>要先装</dt><dd>它要的 Python 包还没装（pyyaml）</dd>` : ""}</dl></div></div>`);
            if (st === "init") { const b = btn("装好", "sm"); b.onclick = () => { s[2] = "run"; drawSkills(); setTimeout(() => { s[2] = "ok"; drawSkills(); }, 1400); }; $(".ia", r).append(b); }
            $(".chev", r).onclick = () => { R.skillOpen = on ? null : k; drawSkills(); }; list.append(r); }); }); };
    drawSkills();
    const folder = btn(`${ic("folder-open")}打开本领文件夹`, "sm");

    // 上网查资料：换了谁搜，密钥与接口地址跟着换；搜得多细只有 Tavily 有
    const key = el(`<div class="ctl"></div>`);
    bind((id) => { if (id && id !== "web" && id !== "R") return; const p = get("web"), has = R.keys[p]; key.replaceChildren();
        if (has) { const c = btn("清除", "sm txt"); c.onclick = () => { R.keys[p] = false; poke(); }; key.append(el(`<span class="val mono">已填好</span>`), c); }
        else { const i = el(`<label class="inp"><input type="password" placeholder="贴到这里" aria-label="${p === "tavily" ? "Tavily" : "DeepSeek"} 的密钥" spellcheck="false"></label>`); $("input", i).onkeydown = (e) => { if (e.key === "Enter" && e.target.value) { R.keys[p] = true; poke(); } }; $("input", i).onblur = (e) => { if (e.target.value) { R.keys[p] = true; poke(); } }; key.append(i); } });
    const krow = el(`<div class="row" data-item="webkey"><div class="labs"><div class="lab"><span>密钥</span></div><small class="sub"></small></div></div>`); krow.append(key);
    bind((id) => { if (id && id !== "web") return; $(".sub", krow).textContent = get("web") === "deepseek" ? "和服务商里的 DeepSeek 分开存，可以填同一把" : "Tavily 每月送 1000 点"; });
    const dRow = row("depthw"); bind((id) => { if (id && id !== "web") return; reveal(dRow, get("web") === "tavily"); });
    // 不去这些网站
    const tags = el(`<div class="tagin"></div>`);
    const drawTags = () => { tags.replaceChildren(...R.blocked.map((t) => { const x = el(`<span class="tg">${esc(t)}<button aria-label="去掉 ${esc(t)}">${ic("x")}</button></span>`); $("button", x).onclick = () => { R.blocked = R.blocked.filter((q) => q !== t); drawTags(); $("input", tags).focus(); }; return x; }), el(`<input aria-label="加一个网站" placeholder="加一个，回车" spellcheck="false">`));
        $("input", tags).onkeydown = (e) => { const v = e.target.value.trim(); if (e.key === "Enter" && v) { R.blocked.push(v); drawTags(); $("input", tags).focus(); } if (e.key === "Backspace" && !v && R.blocked.length) { R.blocked.pop(); drawTags(); $("input", tags).focus(); } }; };
    drawTags();
    const brow = el(`<div class="row tall" data-item="block"></div>`); brow.append(lab("block"), tags);
    const more = el(`<details class="more"><summary>${ic("chevron-right")}接口地址</summary><div></div></details>`); const u1 = row("dsurl"), u2 = row("tvurl"); $("div", more).append(u1, u2);
    bind((id) => { if (id && id !== "web") return; u1.hidden = get("web") !== "deepseek"; u2.hidden = get("web") !== "tavily"; });
    n.append(H("本领", folder), list, H("上网查资料"), card(row("web"), krow, dRow, row("webn"), brow, more));
    return n;
}

/* ══ 网络代理 ══ */
function pageNet() {
    const n = el(`<div></div>`);
    // 一条路：这台电脑、代理、外面；直连时代理那一站让开
    const route = el(`<div class="route" aria-hidden="true"><span class="st">${ic("laptop")}<b>这台电脑</b></span><i class="ln a"></i><span class="st px">${ic("shield-check")}<b class="pxa"></b></span><i class="ln b"></i><span class="st">${ic("globe")}<b>外面</b></span></div>`);
    const now = el(`<p class="now" role="status"></p>`);
    const url = row("proxyurl"), err = $(".sub", url);
    const test = btn("测一下", "sm"), res = el(`<span class="tres" role="status"></span>`);
    function drawTest() { res.className = `tres ${R.test?.ok ? "okk" : R.test ? "bad" : ""}`; res.innerHTML = R.test ? `${ic(R.test.ok ? "check" : "circle-alert")}${R.test.t}` : ""; }
    bind((id) => { if (id && !["proxy", "proxyurl"].includes(id)) return; const m = get("proxy"), u = get("proxyurl").trim(), bad = m === "custom" && u && !/^https?:\/\/[^@\s]+$/.test(u);
        route.dataset.m = m; $(".pxa", route).textContent = m === "custom" ? (u && !bad ? u.replace(/^https?:\/\//, "") : "还没填") : "127.0.0.1:7890";
        now.innerHTML = m === "system" ? `正在用 <b class="mono">http://127.0.0.1:7890</b>，来自系统设置（GNOME）` : m === "direct" ? "不走代理，直接连" : bad ? `<span class="bad">代理地址不对，还没用上</span>` : u ? `正在用 <b class="mono">${esc(u)}</b>，自己填的` : "填上代理地址才会走代理";
        reveal(url, m === "custom"); err.classList.toggle("bad", !!bad); if (id === "proxy") R.test = null; drawTest(); });
    test.onclick = () => busy(test, 900, "正在测", () => { const m = get("proxy"); R.test = m === "custom" && !get("proxyurl") ? {ok: false, t: "还没填代理地址"} : {ok: true, t: m === "direct" ? "直连：出口 IP 81.2.69.160，88 ms" : "连上了：出口 IP 203.0.113.8，230 ms"}; drawTest(); });
    const head = H("代理"); head.dataset.item = "proxy"; const hl = lab("proxy", ""); $("span", hl).remove(); hl.style.marginRight = "auto"; $("h2", head).style.marginRight = "8px"; head.append(hl, C.seg("proxy"));
    const rc = el(`<div class="card netc"></div>`), top = el(`<div class="rtop"></div>`); top.append(route, now); rc.append(top, url, line("通不通", group(res, test)));
    // 模型名单
    const up = btn("现在更新", "sm"), when = el(`<span class="val">${R.catalog}</span>`); up.onclick = () => busy(up, 1100, "正在更新", () => { R.catalog = "刚刚更新过，共 418 个模型"; when.textContent = R.catalog; });
    n.append(head, rc, H("模型名单"), card(row("catalog"), line("上一次", group(when, up))));
    return n;
}

/* ══ 统计与隐私 ══ */
function pageStat() {
    const n = el(`<div></div>`);
    const nums = el(`<div class="nums"></div>`), drawNums = () => { nums.innerHTML = (R.wiped ? [["今天", "0", "字"], ["这个月", "0", "字"], ["这个月模型花了", "0", "元"]] : [["今天", "1,204", "字"], ["这个月", "38,610", "字"], ["这个月模型花了", "12.40", "元"]]).map(([a, b, c]) => `<div><small>${a}</small><b>${b}<em>${c}</em></b></div>`).join(""); };
    drawNums();
    const wipe = btn("清除全部统计…", "sm bad"); wipe.onclick = () => confirmAt(wipe, "清除本机记下的全部字数和模型用量？清了找不回。", () => { R.wiped = true; drawNums(); }, "全部清除");
    const sc = el(`<div class="card statc" data-item="stats"></div>`); const ft = el(`<div class="pfoot" data-item="wipe"></div>`); ft.append(wipe); sc.append(nums, ft);
    const open = btn(`${ic("chart-column")}打开统计`, "sm");
    // 发给 NeuroBook 的：基础统计关着时，后两项也不发，停用并说清原因
    const r2 = row("beat"), r3 = row("usage");
    bind((id) => { if (id && id !== "basic") return; for (const r of [r2, r3]) gate(r, get("basic"), "基础统计关着时不发送"); });
    const pv = el(`<pre class="pv" hidden>{\n  "version": "0.9.3",\n  "os": "linux-x64",\n  "locale": "zh-CN",\n  "region": "GB",\n  "daysSinceLast": 1,\n  "installWeek": "2026-W47"\n}</pre>`);
    const look = btn("看看下一份发什么", "sm txt"); look.setAttribute("aria-expanded", "false"); look.onclick = () => { R.preview = !R.preview; look.setAttribute("aria-expanded", R.preview); look.textContent = R.preview ? "收起" : "看看下一份发什么"; reveal(pv, R.preview); };
    reveal(pv, R.preview);
    const sent = line("最近一次发送", group(el(`<span class="val">今天 09:12</span>`), look), {item: "sent"});
    // 问卷
    const sv = line("写作习惯小调查", btn("参加", "sm"), {item: "survey", sub: "6 道题，12 月 31 日截止"});
    bind((id) => { if (id && id !== "invites") return; reveal(sv, get("invites")); });
    const iss = line("记下的问题", group(el(`<span class="val">2 份，都没发</span>`), btn("看看", "sm")));
    n.append(H("我写了多少", open), sc, H("发给 NeuroBook 的"), card(row("basic"), r2, r3, sent, pv), H("问卷与反馈"), card(row("invites"), sv, row("issues"), iss, row("tellus")));
    return n;
}

/* ══ 插件 ══ */
function pagePlug() {
    const n = el(`<div></div>`);
    const st = el(`<div class="restart" role="status"></div>`), list = el(`<div class="card plist" data-item="plist"></div>`);
    const drawP = () => {
        st.innerHTML = R.pending ? `<span>${R.pending} 处改动，重启后生效</span>` : ""; if (R.pending) { const b = btn("现在重启", "sm pri"); b.onclick = () => busy(b, 1200, "正在重启", () => { R.pending = 0; R.plugins.forEach((p) => { p.was = p.on; }); drawP(); }); st.append(b); }
        list.replaceChildren(...R.plugins.map((p) => { const x = el(`<div class="row plug" data-plugin="${p.id}"><span class="ptile" style="--v:${p.c}">${ic("puzzle")}</span><div class="labs"><div class="lab"><span>${p.name}</span></div><small class="sub">${p.v}，来自${p.from}${p.gone ? "；重启后卸掉" : ""}</small></div><button class="sw" role="switch" aria-label="启用${p.name}" aria-checked="${p.on}" ${p.gone ? "disabled" : ""}></button><button class="x2 more" aria-label="${p.name}的更多操作" aria-haspopup="menu">${ic("ellipsis")}</button></div>`);
            $(".sw", x).onclick = () => { p.on = !p.on; R.pending = R.plugins.filter((q) => q.on !== (q.was ?? PLUGINS.find((o) => o.id === q.id)?.on ?? q.on) || q.gone).length; drawP(); $(`[data-plugin=${p.id}] .sw`, list).focus(); };
            const mo = $(".more", x); mo.onclick = () => popup(mo, [["up", "检查更新"], ["dir", "打开它的文件夹"], ["-", "-"], ["rm", "卸载…"]], null, (v) => { if (v === "rm") confirmAt(mo, `卸载${p.name}？重启后删掉它的安装文件夹，它的设置和数据留着。`, () => { p.gone = true; R.pending++; drawP(); }, "卸载"); else nudge($(".lab span", x)); });
            return x; }));
    };
    drawP();
    const head = H("装着的插件", st, btn(`${ic("store")}市场`, "sm"), btn(`${ic("plus")}安装…`, "sm"));
    const chk = btn("现在检查", "sm"); chk.onclick = () => busy(chk, 1000, "正在检查", () => { $(".val", chk.parentElement).textContent = "都是最新的"; });
    // 下载镜像：前缀换成镜像地址
    const mm = el(`<div class="card mirrors" data-item="mirrors"></div>`);
    const drawM = () => { mm.replaceChildren(...R.mirrors.map((m, i) => { const r = el(`<div class="row mrr"><label class="inp"><input aria-label="原地址的开头" spellcheck="false"></label>${ic("arrow-right", "dim")}<label class="inp"><input aria-label="换成" spellcheck="false" placeholder="https://"></label><button class="x2" aria-label="去掉这一条">${ic("x")}</button></div>`); const [a, b] = $$("input", r); a.value = m[0]; b.value = m[1]; a.oninput = () => { m[0] = a.value; }; b.oninput = () => { m[1] = b.value; }; $(".x2", r).onclick = () => { R.mirrors.splice(i, 1); drawM(); }; return r; }), el(`<small class="sub foot2">镜像下载的文件只核对有没有传坏，不防镜像动手脚；只加你信得过的。</small>`)); };
    drawM();
    const madd = btn(`${ic("plus")}加一条`, "sm"); madd.onclick = () => { R.mirrors.push(["", ""]); drawM(); $$(".mrr input", mm).at(-2)?.focus(); };
    n.append(head, list, H("更新"), card(row("autoup"), line("上一次检查", group(el(`<span class="val">今天 08:40</span>`), chk))), H("下载镜像", madd), mm);
    return n;
}

/* ══ 高级 ══ */
function pageAdv() {
    const n = pagePlain("adv");
    // 记录关着时，跟着它的三项拨不动并说原因
    const deps = ["body", "days", "heads"].map((k) => $(`[data-item=${k}]`, n));
    bind((id) => { if (id && id !== "trace") return; deps.forEach((r) => gate(r, get("trace"), "记录关着，这一项不起作用")); });
    // 画出能放的位置：只在拖动手感是“只画出会放在哪”时起作用（外观里那一项）
    const sx = $("[data-item=sectors]", n); bind((id) => { if (id && id !== "drag") return; reveal(sx, get("drag") === "mark"); });
    const h = $$(".sec", n).find((s) => $("h2", s).textContent === "桌面版"); h?.append(el(`<em class="tag">只在桌面版</em>`));
    const m = $$(".sec", n).find((s) => $("h2", s).textContent === "模型请求记录"); m?.append(btn(`${ic("scroll-text")}打开模型请求`, "sm"));
    return n;
}

Object.assign(BUILD, {work: pageWork, model: pageModel, bot: pageBot, skill: pageSkill, net: pageNet, stat: pageStat, plug: pagePlug, adv: pageAdv});
