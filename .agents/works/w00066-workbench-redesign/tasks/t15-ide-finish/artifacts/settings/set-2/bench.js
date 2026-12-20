// 设置窗口后面的工作台：照 1-收着.png 的位置与尺寸写，颜色跟着配色走。也放评审用的切换条。
(() => {
    const i = (name, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">${window.LUCIDE[name]}</svg>`;
    const css = `
    .bench { position: fixed; inset: 0; background: var(--ground); font-size: 14px; }
    .bench svg { color: inherit; }
    .b-top { position: absolute; inset: 0 0 auto; height: 44px; display: flex; align-items: center; padding: 0 10px 0 14px; }
    .b-logo { display: flex; align-items: center; gap: 4px; font: 800 17px/1 Fraunces, serif; }
    .b-top > span { margin-left: 16px; display: flex; align-items: center; gap: 4px; }
    .b-top > span + span { margin-left: 18px; }
    .b-cmd { position: absolute; left: 50%; translate: -50% 0; width: 360px; height: 28px; border-radius: 6px; background: var(--well); display: flex; align-items: center; gap: 4px; padding: 0 10px; color: var(--text-2); }
    .b-cmd small { margin-left: auto; font-size: 12px; }
    .b-right { margin-left: auto !important; gap: 14px !important; }
    .b-mode { display: flex; height: 24px; border-radius: 12px; background: var(--well); padding: 2px; font-size: 12px; line-height: 20px; }
    .b-mode b { font-weight: 400; padding: 0 10px; border-radius: 10px; } .b-mode b + b { background: var(--card); }
    .b-isle { position: absolute; top: 45px; bottom: 29px; border-radius: 12px; background: var(--island); box-shadow: 0 0 0 1px var(--card-line), 0 1px 3px color-mix(in srgb, var(--shade) 10%, transparent); overflow: hidden; }
    .b-rail { position: absolute; top: 7px; bottom: 7px; width: 32px; display: flex; flex-direction: column; gap: 4px; align-items: center; }
    .b-rail > * { width: 32px; height: 32px; display: grid; place-items: center; border-radius: 6px; color: var(--text-2); flex: none; }
    .b-rail .on { background: var(--well-2); color: var(--text); }
    .b-rail .sp { flex: 1; }
    .b-rail button:hover { background: var(--well); }
    .b-tree { position: absolute; left: 64px; right: 12px; top: 0; bottom: 0; line-height: 28px; }
    .b-tree div { display: flex; align-items: center; gap: 6px; height: 28px; white-space: nowrap; }
    .b-tree svg { color: var(--text-3); }
    .b-tree .h { font-weight: 600; height: 48px; } .b-tree .d1 { padding-left: 16px; } .b-tree .d2 { padding-left: 36px; } .b-tree .sel { background: var(--well-2); border-radius: 6px; }
    .b-page { position: absolute; inset: 40px 0 0; background: var(--paper); border-radius: 12px 12px 0 0; }
    .b-tab { position: absolute; left: 20px; top: 8px; height: 33px; padding: 0 14px; display: flex; gap: 8px; align-items: center; background: var(--paper); border-radius: 8px 8px 0 0; font-weight: 600; z-index: 1; }
    .b-prose { width: 600px; max-width: calc(100% - 80px); margin: 70px auto; font: 17px/34px var(--song); } .b-prose h2 { font-size: 26px; margin-bottom: 26px; } .b-prose p { text-indent: 2em; }
    .b-chat { position: absolute; left: 12px; right: 60px; top: 0; bottom: 32px; display: flex; flex-direction: column; }
    .b-chat header { height: 48px; display: flex; align-items: center; justify-content: center; gap: 5px; }
    .b-me { align-self: flex-end; background: var(--well); border-radius: 12px; padding: 10px 14px; margin: 14px 0 18px; max-width: 220px; line-height: 23px; } .b-it { line-height: 24px; padding: 0 2px; }
    .b-in { margin-top: auto; height: 78px; border-radius: 10px; background: var(--well); position: relative; }
    .b-in b { position: absolute; right: 7px; bottom: 7px; width: 28px; height: 28px; border-radius: 8px; background: var(--accent); color: var(--on); display: grid; place-items: center; opacity: .5; }
    .b-in span { position: absolute; left: 12px; bottom: 11px; display: flex; gap: 12px; color: var(--text-3); }
    .b-foot { position: absolute; inset: auto 0 0; height: 28px; display: flex; align-items: center; gap: 12px; padding: 0 14px; font-size: 12px; }
    .b-foot .warn { color: #8b5413; display: flex; gap: 4px; align-items: center; } :root[data-dark] .b-foot .warn { color: #e3a247; }
    .b-foot .r { margin-left: auto; display: flex; gap: 12px; align-items: center; } .b-foot .r span { display: flex; gap: 3px; align-items: center; }
    .shots { position: fixed; z-index: 60; left: 50%; bottom: 2px; translate: -50% 0; display: flex; gap: 2px; font-size: 12px; }
    .shots button { height: 24px; padding: 0 10px; border-radius: 8px; color: var(--text-2); } .shots button:hover { background: var(--well); } .shots button[aria-pressed="true"] { background: var(--card); color: var(--text); font-weight: 600; }
    @media (max-width: 1100px) { .b-top > span:not(.b-right):nth-of-type(n+2), .b-foot .r { display: none; } }
    `;
    document.head.append(Object.assign(document.createElement("style"), {textContent: css}));
    const tree = (cls, icon, text) => `<div class="${cls}">${icon}${text}</div>`;
    document.getElementById("bench").innerHTML = `
    <div class="b-top"><div class="b-logo">${window.MARK}NeuroBook</div><span>${i("book-open", 15)}星瑕${i("chevron-down", 13)}</span><span>文件</span><span>编辑</span><span>视图</span><span>帮助</span>
        <div class="b-cmd">${i("search", 14)}搜索命令<small>Ctrl+Shift+P</small></div>
        <span class="b-right">${i("panel-left", 17)}${i("panel-bottom", 17)}${i("panel-right", 17)}<div class="b-mode"><b>场景</b><b>IDE</b></div></span></div>
    <div class="b-isle" style="left:9px;width:319px">
        <div class="b-rail" style="left:5px"><span class="on">${i("folder-kanban", 20)}</span><span>${i("book", 20)}</span><span>${i("list-tree", 20)}</span><span class="sp"></span><span>${i("chart-no-axes-column", 20)}</span><span>${i("user", 18)}</span><button id="gear" type="button" class="on" aria-label="设置">${i("settings", 20)}</button></div>
        <div class="b-tree">${tree("h", i("chevron-down", 14), "文件")}${tree("", i("chevron-down", 14), "星瑕")}${tree("d1", i("chevron-down", 14) + i("folder-open", 16), "第二卷 穹顶之下")}${["暗流初动", "雨夜来客", "旧账本里的名字"].map(t => tree("d2", i("file-text", 15), t)).join("")}${tree("d2 sel", i("file-text", 15), "钟楼没有响")}${["她站在天桥下面", "第三份合同", "回家的末班车", "不该接的电话", "星瑾的假期"].map(t => tree("d2", i("file-text", 15), t)).join("")}${tree("", i("chevron-right", 14), "用户资产")}</div></div>
    <div class="b-isle" style="left:338px;right:369px"><div class="b-tab">${i("file-text", 15)}钟楼没有响${i("x", 14)}</div><div class="b-page"><div class="b-prose"><h2>钟楼没有响</h2><p>雨是七点差五分停的。星瑾把伞收起来，抖了抖，水珠落在石阶上，很快看不见了。</p><p>她站在钟楼底下，数着街对面的窗户，一扇一扇亮起来。</p></div></div></div>
    <div class="b-isle" style="right:9px;width:350px"><div class="b-chat"><header>${i("feather", 15)}钟楼那段怎么收</header><div class="b-me">钟没响，读者会不会以为我忘了？</div><div class="b-it">会有一点。第六章只有一句提到停钟，多半没人记得。可以让她路过时看见修钟的梯子还架着。</div><div class="b-me">好，写一句，别太明。</div><div class="b-it">加在第三段后面：<br>钟楼的脚手架还没拆，梯子搭在上面，像是忘了收。</div><div class="b-in"><span>${i("plus", 16)}${i("smile-plus", 16)}</span><b>${i("arrow-up", 15)}</b></div></div>
        <div class="b-rail" style="right:7px"><span class="on">${i("messages-square", 20)}</span><span>${i("scroll-text", 20)}</span><span>${i("panel-right-close", 18)}</span><span class="sp"></span><span>${i("bot", 20)}</span><span>${i("history", 20)}</span></div></div>
    <div class="b-foot">星瑕<span class="warn">${i("circle-alert", 13)}待处理 2</span><div class="r">今日 0 字<span>${i("git-branch", 13)}故事线：按章节自动</span>${i("bell", 14)}显示面板</div></div>`;
})();
