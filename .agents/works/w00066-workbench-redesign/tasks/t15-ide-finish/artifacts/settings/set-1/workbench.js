// 窗口后面的工作台：照真实界面画，只有左下角的齿轮能点（重新打开设置）
window.ic = (name, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${window.ICONS[name] ?? ""}</svg>`;
(() => {
    const logo = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6,13 L6,4 L9.6,7 L14.4,7 L18,4 L18,13 Z M8,10 h2 v2 h-2 Z M14,10 h2 v2 h-2 Z" fill="currentColor" fill-rule="evenodd"/><path d="M3,14 H11 V15 H13 V14 H21 V20 H13 V21 H11 V20 H3 Z" fill="currentColor"/></svg>`;
    const row = (d, text, kind = "file", on = false) => `<li style="--d:${d}" class="${on ? "on" : ""}">${kind === "open" ? ic("chevron-down") + ic("folder-open", "f") : kind === "shut" ? ic("chevron-right") + ic("folder", "f") : ic("file-text", "f")}${text}</li>`;
    const tree = [
        row(1, "第一卷 伪装日常", "shut"), row(1, "第二卷 穹顶之下", "open"),
        ...["家长会与旧账", "暗流初动", "雨夜来客", "旧账本里的名字"].map((t) => row(3, t)), row(3, "钟楼没有响", "file", true),
        ...["她站在天桥下面", "第三份合同", "回家的末班车", "不该接的电话", "星瑾的假期", "停电的晚上", "把灯留着", "清晨六点"].map((t) => row(3, t)),
    ].join("");
    const head = (t, open) => `<h6>${ic(open ? "chevron-down" : "chevron-right")}${t}</h6>`;
    document.getElementById("wb").innerHTML = `<div class="wb" inert>
        <div class="wb-top"><div class="logo">${logo}NeuroBook</div><div class="wb-book">${ic("book-open")}星瑕${ic("chevron-down")}</div><span>文件</span><span>编辑</span><span>视图</span><span>帮助</span>
            <div class="wb-cmd">${ic("search")}<span>搜索命令</span><span>Ctrl+Shift+P</span></div>
            <div class="wb-right">${ic("panel-left")}${ic("panel-bottom")}${ic("panel-right")}<div class="wb-pill"><span>场景</span><span>IDE</span></div></div></div>
        <div class="isle"><div class="rail"><i class="on">${ic("folder-kanban")}</i><i>${ic("book")}</i><i>${ic("list-tree")}</i><i class="sp"></i><i>${ic("chart-column")}</i><i class="me">${ic("user")}</i><i class="on">${ic("settings")}</i></div>
            <div class="tree">${head("文件", true)}<ul><li style="--d:0">${ic("chevron-down")}<b>星瑕</b></li>${tree}<li style="--d:0">${ic("chevron-right")}<b>用户资产</b></li></ul><div class="low">${head("Agent 设定")}</div><div style="border-top:1px solid var(--line)">${head("参考资料")}</div></div></div>
        <div class="isle ed"><div class="ed-tabs"><span class="on">${ic("file-text")}钟楼没有响</span><span>旧账本里的名字</span></div><div class="ed-page"><div id="wbpage"></div></div></div>
        <div class="isle"><div class="chat"><div class="hd">${ic("feather")}钟声该怎么收</div><div class="u">那第 8 章怎么接？</div><p>先别让守钟人答话。读者等着那一声钟响，等不到，自己就会往下想。</p><div class="u">再冷一点，别写他等。</div><p>等不等让读者自己想。</p>
            <div class="box"><span>说点什么</span><b>${ic("arrow-up")}</b></div></div>
            <div class="rail"><i class="on">${ic("messages-square")}</i><i>${ic("scroll-text")}</i><i><span class="ava" style="background:#8a5a3c">砚</span></i><i><span class="ava" style="background:#4f7d5b">满</span></i><i class="sp"></i><i>${ic("bot")}</i><i>${ic("history")}</i></div></div>
        <div class="wb-foot"><span>星瑕</span><span class="warn">${ic("circle-alert")}待处理 2</span><span style="margin-left:auto">今日 1,204 字</span><span style="display:flex;gap:4px;align-items:center">${ic("git-branch")}故事线：按章节自动</span>${ic("bell")}<span>显示面板</span></div>
    </div>`;
})();
