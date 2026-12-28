/* 画布：题目、图与自己画的标注。答案只存在 store 里，画布和核对单都从这里读、往这里写。 */
(() => {
    const params = new URLSearchParams(window.__query || location.search);
    const source = window.CASES[params.get("case")] ?? window.CASES.default;
    const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
    const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);

    /** 评审板里的图的原始尺寸，裁切要用。 */
    const SIZE = {chat: [2000, 1250], home: [2000, 1250], detail: [2000, 1250], settings: [2000, 1250]};
    const sizeOf = (name) => SIZE[name] ?? [1440, 900];
    /** 把图裁到 box（百分比）铺满元素：元素的宽高比与 box 一致时不变形。 */
    const cropStyle = (name, [x, y, w, h]) => {
        const at = (start, span) => (span >= 100 ? 0 : (start / (100 - span)) * 100);
        return `background-image:url(img/${name}.webp);background-size:${10000 / w}% auto;background-position:${at(x, w)}% ${at(y, h)}%`;
    };
    /** 标注在整张图上的位置：标注框是相对裁切框记的。 */
    const boxInImage = (annotation) => {
        const question = source.questions.find((q) => q.id === annotation.q);
        const [name, [x, y, w, h]] = question.figs[annotation.fig];
        const [bx, by, bw, bh] = annotation.box;
        return {name, box: [x + (bx * w) / 100, y + (by * h) / 100, (bw * w) / 100, (bh * h) / 100]};
    };

    const listeners = new Set();
    const store = {
        questions: source.questions.map((q, index) => ({...q, num: index + 1})),
        values: structuredClone(source.values ?? {}),
        notes: {...source.notes},
        images: Object.fromEntries(Object.entries(source.images ?? {}).map(([id, names]) => [id, names.map((name) => ({src: `img/${name}.webp`, name}))])),
        annotations: structuredClone(source.annotations ?? []).filter((a) => source.questions.some((q) => q.id === a.q)),
        overall: source.overall ?? "",
        onChange: (fn) => listeners.add(fn),
        changed: () => listeners.forEach((fn) => fn()),
        pick(question, value, checked) {
            if (question.type === "multi") {
                const kept = (store.values[question.id] ?? []).filter((item) => item !== value);
                const next = checked ? [...kept, value] : kept;
                if (next.length > 0) store.values[question.id] = next;
                else delete store.values[question.id];
            } else {
                store.values[question.id] = value;
            }
            store.changed();
        },
        picked: (question, value) => (question.type === "multi" ? (store.values[question.id] ?? []).includes(value) : store.values[question.id] === value),
        answered: (question) => question.type === "text" ? (store.values[question.id] ?? "").trim() !== "" : store.values[question.id] !== undefined,
    };

    /** 一道题的选项，画布与核对单共用；每道选择题最后都有“其他，按我说的来”。 */
    function options(question, place, {recommend = false, other = "其他，按我说的来"} = {}) {
        const type = question.type === "multi" ? "checkbox" : "radio";
        return [...question.options, [window.OTHER, other]].map(([value, label]) => {
            const node = el(`<label class="opt"><input type="${type}" name="${place}-${question.id}" value="${value}"${value === window.OTHER ? ` aria-label="其他，按我说的来"` : ""}><span class="mark"></span><span class="label">${esc(label)}${recommend && value === question.recommend ? `<span class="rec">推荐</span>` : ""}</span></label>`);
            const input = node.querySelector("input");
            const sync = () => { input.checked = store.picked(question, value); };
            sync();
            store.onChange(sync);
            input.addEventListener("change", () => store.pick(question, value, input.checked));
            return node;
        });
    }

    const scene = document.getElementById("scene");
    scene.append(
        el(`<header class="topbar"><span class="back">${icon("arrow-left")}待审</span><h1>Bot 面板：融合清单与还原稿</h1><span class="ver num">v2</span></header>`),
        el(`<main class="canvas"></main>`),
        el(`<div class="dock"><span class="count num"></span><button type="button" class="btn ghost">${icon("highlighter")}标注</button><button type="button" class="btn" data-open-sheet>核对提交</button></div>`),
    );
    const canvas = scene.querySelector(".canvas");
    for (const question of store.questions.filter((q) => q.onPage)) {
        const node = el(`<section class="ask" data-ask="${question.id}"><div class="ask-bar"><div class="ask-text"><h2><span class="num">${question.num}</span>${esc(question.label)}</h2><p>${esc(question.desc ?? "")}</p></div><div class="ask-opts"></div></div><div class="figs"></div></section>`);
        if (question.type !== "text") node.querySelector(".ask-opts").append(...options(question, "page"));
        question.figs.forEach(([name, box, caption], index) => {
            const [w, h] = sizeOf(name);
            const fig = el(`<figure class="fig"><figcaption>${esc(caption)}</figcaption><div class="crop" style="aspect-ratio:${(box[2] * w) / (box[3] * h)};${cropStyle(name, box)}"></div></figure>`);
            for (const a of store.annotations.filter((item) => item.q === question.id && item.fig === index && !item.missing)) {
                fig.querySelector(".crop").append(el(`<div class="pin" data-pin="${a.id}" style="left:${a.box[0]}%;top:${a.box[1]}%;width:${a.box[2]}%;height:${a.box[3]}%"></div>`));
            }
            node.querySelector(".figs").append(fig);
        });
        canvas.append(node);
    }
    const count = scene.querySelector(".count");
    const syncCount = () => { count.textContent = `${store.questions.filter(store.answered).length} / ${store.questions.length} 题`; };
    syncCount();
    store.onChange(syncCount);

    /** 跳回画面：滚到那道题或那处标注，亮一下边。 */
    let fade = 0;
    store.reveal = (selector) => {
        const target = canvas.querySelector(selector);
        if (!target) return;
        const smooth = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
        const offset = target.getBoundingClientRect().top - canvas.getBoundingClientRect().top;
        canvas.scrollTo({top: canvas.scrollTop + offset - (target.matches(".pin") ? 120 : 12), behavior: smooth});
        canvas.querySelectorAll(".is-here").forEach((node) => node.classList.remove("is-here"));
        target.classList.add("is-here");
        clearTimeout(fade);
        fade = setTimeout(() => target.classList.remove("is-here"), 1800);
    };
    Object.assign(window, {store, el, esc, options, cropStyle, boxInImage, sizeOf});
})();
