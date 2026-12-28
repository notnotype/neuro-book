/* 核对单：每道题都摊开选项，点一下就改；改动直接写进 store，画布上的同一道题跟着变。 */
(() => {
    const sheet = document.getElementById("sheet");
    const live = document.getElementById("live");
    const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
    const filled = (q) => store.answered(q) || (store.notes[q.id] ?? "").trim() !== "" || (store.images[q.id] ?? []).length > 0;
    const snapshot = (q) => JSON.stringify([store.values[q.id] ?? null, (store.notes[q.id] ?? "").trim(), (store.images[q.id] ?? []).map((i) => i.src)]);
    const wholeSnapshot = () => JSON.stringify([store.overall.trim(), (store.images[""] ?? []).map((i) => i.src), store.annotations.map((a) => [a.id, a.note])]);
    /** 上一次交出去的样子：再打开时只交改过的。 */
    const sent = {questions: {}, whole: JSON.stringify(["", [], []]), count: 0};
    const changed = () => store.questions.filter((q) => filled(q) && snapshot(q) !== sent.questions[q.id]);
    const wholeChanged = () => wholeSnapshot() !== sent.whole;
    const answerText = (q) => {
        if (q.type === "text") return store.values[q.id] ?? "";
        const names = new Map([...q.options, [window.OTHER, "其他，按我说的来"]]);
        return [store.values[q.id] ?? []].flat().map((value) => names.get(value)).join("、");
    };

    /* ---- 一个写字的框：看和改是同一个框，能贴图、拖图、选图 ---- */
    function field({value, placeholder, label, target, onInput}) {
        const node = el(`<div class="field"><textarea rows="1" aria-label="${esc(label)}" placeholder="${esc(placeholder)}"></textarea></div>`);
        const area = node.querySelector("textarea");
        area.value = value;
        area.addEventListener("input", () => onInput(area.value));
        if (target !== undefined) {
            const input = el(`<input type="file" accept="image/*" multiple hidden>`);
            const button = el(`<button type="button" class="icon-btn" aria-label="附图片" title="附图片，也可以直接粘贴">${icon("image-plus")}</button>`);
            button.addEventListener("click", () => input.click());
            input.addEventListener("change", () => { attach(target, input.files); input.value = ""; });
            node.append(button, input);
        }
        return node;
    }
    function attach(target, files) {
        const images = [...files].filter((file) => file.type.startsWith("image/"));
        if (images.length === 0) return false;
        store.images[target] = [...(store.images[target] ?? []), ...images.map((file) => ({src: URL.createObjectURL(file), name: file.name}))];
        store.changed();
        return true;
    }
    /** 在 node 里任何地方粘贴、拖入图片，都附到 target 上。 */
    function acceptImages(node, target) {
        const mark = (on) => node.querySelector(".field")?.classList.toggle("is-dropping", on);
        node.addEventListener("paste", (event) => { if (attach(target, event.clipboardData.files)) event.preventDefault(); });
        node.addEventListener("dragover", (event) => { event.preventDefault(); mark(true); });
        node.addEventListener("dragleave", () => mark(false));
        node.addEventListener("drop", (event) => { event.preventDefault(); mark(false); attach(target, event.dataTransfer.files); });
    }
    function thumbs(target) {
        const node = el(`<div class="thumbs"></div>`);
        let shown = null;
        const sync = () => {
            const list = store.images[target] ?? [];
            if (list === shown) return;
            shown = list;
            node.replaceChildren(...list.map((image) => thumb(image, () => { store.images[target] = store.images[target].filter((item) => item !== image); store.changed(); })));
        };
        sync();
        store.onChange(sync);
        return node;
    }
    function thumb(image, remove) {
        const node = el(`<div class="thumb"><button type="button" aria-label="看大图：${esc(image.name)}" style="background-image:url(${image.src})"></button></div>`);
        node.firstElementChild.addEventListener("click", () => {
            const viewer = document.getElementById("viewer");
            viewer.replaceChildren(el(`<img src="${image.src}" alt="${esc(image.name)}">`));
            viewer.onclick = () => viewer.close();
            viewer.showModal();
        });
        if (remove) {
            const drop = el(`<button type="button" class="drop" aria-label="去掉这张图">${icon("x")}</button>`);
            drop.addEventListener("click", remove);
            node.append(drop);
        }
        return node;
    }

    /* ---- 底部上方的一行话：缺必答、刚清掉什么、能撤销 ---- */
    let notice = null;
    let noticeTimer = 0;
    function say(text, undo) {
        clearTimeout(noticeTimer);
        notice = {text, action: "撤销", run: () => { undo(); notice = null; store.changed(); }};
        noticeTimer = setTimeout(() => { notice = null; store.changed(); }, 8000);
        store.changed();
    }

    /* ---- 一道题 ---- */
    function questionRow(q) {
        const title = q.onPage
            ? `<button type="button" class="q-title" title="回到画面里的这道题">${esc(q.label)}${icon("locate")}</button>`
            : `<span class="q-title">${esc(q.label)}<span class="off">页面里没有</span></span>`;
        const text = q.type === "text";
        const node = el(`<section class="q" data-q="${q.id}" aria-label="第 ${q.num} 题">
            <span class="q-num num">${q.num}</span>
            <div>
                <div class="q-head">${title}<span class="q-tools">
                    <span class="slot"><span class="todo">${q.required ? "必答" : "没答"}</span><button type="button" class="icon-btn" data-clear aria-label="清除第 ${q.num} 题" title="清除">${icon("eraser")}</button></span>
                    ${text ? "" : `<button type="button" class="icon-btn" data-write aria-label="给第 ${q.num} 题写一句" title="写一句、附图片">${icon("message-square-plus")}</button>`}
                </span></div>
                ${q.stale ? `<p class="q-stale">${esc(q.stale)}</p>` : ""}
                ${text ? "" : `<div class="q-opts" role="${q.type === "multi" ? "group" : "radiogroup"}" aria-label="${esc(q.label)}"></div>`}
                <div class="words"><div></div></div>
            </div>
        </section>`);
        const words = node.querySelector(".words");
        const box = field({
            value: (text ? store.values[q.id] : store.notes[q.id]) ?? "", placeholder: text ? "写在这里" : "写一句", label: `第 ${q.num} 题，写一句`, target: q.id,
            onInput: (value) => { if (text) store.values[q.id] = value; else store.notes[q.id] = value; store.changed(); },
        });
        const area = box.querySelector("textarea");
        words.firstElementChild.append(box, thumbs(q.id));
        acceptImages(node, q.id);
        const write = () => { words.classList.add("is-open"); area.focus({preventScroll: true}); area.setSelectionRange(area.value.length, area.value.length); keepVisible(node); };

        if (!text) {
            node.querySelector(".q-opts").append(...options(q, "sheet", {recommend: !store.answered(q), other: "按我说的来"}));
            // 卡片窄，“其他，按我说的来”只写后半句：两个选项加它正好排成一行，八道题也扫得完；读屏仍念全称。
            // 选了“其他”就把光标放进写字的框里，少点一下。用键盘在选项间走动时不抢焦点。
            node.querySelector(`input[value="${window.OTHER}"]`).addEventListener("click", (event) => {
                if (event.currentTarget.checked && event.detail > 0) write();
            });
            node.querySelector("[data-write]").addEventListener("click", write);
        }
        area.addEventListener("blur", () => setTimeout(() => { if (!node.contains(document.activeElement)) sync(); }));
        node.querySelector("button.q-title")?.addEventListener("click", () => store.reveal(`[data-ask="${q.id}"]`));
        node.querySelector("[data-clear]").addEventListener("click", () => {
            const before = [store.values[q.id], store.notes[q.id], store.images[q.id]];
            const put = ([value, note, images]) => {
                if (value === undefined) delete store.values[q.id]; else store.values[q.id] = value;
                store.notes[q.id] = note ?? "";
                store.images[q.id] = images ?? [];
                area.value = (text ? value : note) ?? "";
            };
            put([]);
            say(`清掉了第 ${q.num} 题`, () => put(before));
        });
        const sync = () => {
            node.classList.toggle("is-empty", !filled(q));
            node.classList.toggle("is-filled", filled(q));
            const other = !text && store.picked(q, window.OTHER);
            words.classList.toggle("is-open", text || other || (store.notes[q.id] ?? "").trim() !== "" || (store.images[q.id] ?? []).length > 0 || words.contains(document.activeElement));
        };
        sync();
        store.onChange(sync);
        return node;
    }
    /** 展开写字的框以后，让这一整题留在看得见的地方。 */
    function keepVisible(node) {
        setTimeout(() => node.scrollIntoView({block: "nearest", behavior: calm() ? "auto" : "smooth"}), calm() ? 0 : 120);
    }

    /* ---- 自己画的标注 ---- */
    function markRow(annotation) {
        const node = el(`<div class="markrow" data-mark="${annotation.id}">${icon("highlighter")}</div>`);
        const box = field({value: annotation.note, placeholder: "写一句", label: `标注：${annotation.where}`, onInput: (value) => { annotation.note = value; store.changed(); }});
        const drop = el(`<button type="button" class="icon-btn" aria-label="删掉这条标注" title="删掉">${icon("trash-2")}</button>`);
        drop.addEventListener("click", () => {
            const index = store.annotations.indexOf(annotation);
            store.annotations.splice(index, 1);
            say("删掉了一条标注", () => store.annotations.splice(index, 0, annotation));
        });
        box.append(drop);
        node.append(box);
        if (annotation.missing) {
            node.append(el(`<span class="gone">原来的位置没了</span>`));
        } else {
            const {name, box: area} = boxInImage(annotation);
            const [w, h] = sizeOf(name);
            // 小图与标注框的宽高比不同：以框的中心为准，往外多带一点周围的画面。
            const span = Math.max((area[2] * w) / 100, ((area[3] * h) / 100) * (72 / 46), w * 0.16);
            const bw = Math.min(100, (span / w) * 100);
            const bh = Math.min(100, ((span * 46) / 72 / h) * 100);
            const clamp = (center, size) => Math.max(0, Math.min(100 - size, center - size / 2));
            const link = el(`<button type="button" class="crop-link" aria-label="回到画面：${esc(annotation.where)}" title="回到画面：${esc(annotation.where)}" style="${cropStyle(name, [clamp(area[0] + area[2] / 2, bw), clamp(area[1] + area[3] / 2, bh), bw, bh])}"></button>`);
            link.addEventListener("click", () => store.reveal(`[data-pin="${annotation.id}"]`));
            node.append(link);
        }
        return node;
    }
    function marks() {
        const node = el(`<section class="marks" aria-label="标注"><h3 class="num"></h3><div></div></section>`);
        const rows = new Map(store.annotations.map((a) => [a, markRow(a)]));
        const sync = () => {
            node.hidden = store.annotations.length === 0;
            node.querySelector("h3").textContent = `${store.annotations.length} 条标注`;
            const list = store.annotations.map((a) => rows.get(a));
            const holder = node.lastElementChild;
            if (holder.children.length !== list.length) holder.replaceChildren(...list);
            document.querySelectorAll("[data-pin]").forEach((pin) => { pin.hidden = !store.annotations.some((a) => a.id === pin.dataset.pin); });
        };
        sync();
        store.onChange(sync);
        return node;
    }

    /* ---- 三个样子：核对、回执、以前交过的 ---- */
    const head = (inner) => `<header class="sheet-head">${inner}<span class="spacer"></span>`;
    const closeButton = `<button type="button" class="icon-btn" data-close aria-label="收起" title="收起">${icon("x")}</button></header>`;

    function reviewView() {
        const view = el(`<div style="display:contents">
            ${head(`<h2>核对</h2><span class="state num"></span><button type="button" class="missing num"></button>`)}
            <button type="button" class="btn ghost sm" data-history>${icon("history")}<span class="num">交过 ${window.HISTORY.length} 次</span></button>${closeButton}
            <div class="sheet-body"></div>
            <footer class="sheet-foot">
                <div class="notice"><span></span><button type="button" class="btn ghost sm"></button></div>
                <div class="compose"><div class="overall"></div><button type="button" class="btn primary num" data-submit></button></div>
            </footer>
        </div>`);
        const body = view.querySelector(".sheet-body");
        body.append(...store.questions.map(questionRow), marks());
        const overall = view.querySelector(".overall");
        overall.append(thumbs(""), field({value: store.overall, placeholder: "给整份写一句", label: "整份备注", target: "", onInput: (value) => { store.overall = value; store.changed(); }}));
        acceptImages(overall, "");

        body.addEventListener("scroll", () => body.classList.toggle("is-scrolled", body.scrollTop > 0), {passive: true});

        const state = view.querySelector(".state");
        const missing = view.querySelector(".missing");
        const toNext = () => {
            const next = store.questions.find((q) => q.required && !filled(q)) ?? store.questions.find((q) => !filled(q));
            if (!next) return;
            const row = body.querySelector(`[data-q="${next.id}"]`);
            row.scrollIntoView({block: "center", behavior: calm() ? "auto" : "smooth"});
            row.querySelector("input, textarea").focus({preventScroll: true});
        };
        missing.addEventListener("click", toNext);
        const line = view.querySelector(".notice");
        const lineAction = line.querySelector("button");
        let lineRun = null;
        lineAction.addEventListener("click", () => lineRun?.());
        const submit = view.querySelector("[data-submit]");
        const sync = () => {
            const empty = store.questions.filter((q) => !filled(q));
            state.hidden = empty.length > 0;
            state.textContent = `${store.questions.length} 题都答了`;
            missing.hidden = empty.length === 0;
            missing.textContent = `${empty.length} 题没答`;
            const required = empty.filter((q) => q.required);
            const shown = notice ?? (required.length > 0 ? {text: `第 ${required.map((q) => q.num).join("、")} 题必答，答了才能交`, action: "去答", run: toNext, warn: true} : null);
            line.hidden = !shown;
            line.classList.toggle("is-warn", shown?.warn === true);
            if (shown) { line.firstElementChild.textContent = shown.text; lineAction.textContent = shown.action; lineRun = shown.run; }
            const count = changed().length;
            const annotated = JSON.parse(wholeSnapshot())[2].length > 0 && wholeChanged() ? store.annotations.length : 0;
            const parts = [count > 0 ? `${count} 题` : "", annotated > 0 ? `${annotated} 条标注` : ""].filter(Boolean);
            const again = sent.count > 0;
            submit.disabled = required.length > 0 || (again && count === 0 && !wholeChanged());
            submit.textContent = submit.disabled && again ? "已经交了" : parts.length > 0 ? `${again ? "再交" : "提交"} ${parts.join("、")}` : wholeChanged() ? "提交备注" : "都跳过，提交";
        };
        sync();
        store.onChange(sync);
        submit.addEventListener("click", () => {
            const width = submit.offsetWidth;
            submit.style.width = `${width}px`;
            submit.disabled = true;
            submit.innerHTML = `<svg class="icon spin" viewBox="0 0 24 24" aria-label="正在提交">${window.ICONS["loader-circle"]}</svg>`;
            setTimeout(() => { submit.style.width = ""; send(); }, 650);
        });
        return view;
    }

    function send() {
        const list = changed();
        const entry = {
            when: "刚刚", version: "第 2 版", read: false, note: store.overall.trim(),
            items: list.map((q) => [q.label, answerText(q), q.type === "text" ? "" : (store.notes[q.id] ?? "").trim(), store.images[q.id] ?? []]),
            marks: wholeChanged() ? store.annotations.map((a) => a.note) : [],
        };
        const images = list.reduce((sum, q) => sum + (store.images[q.id] ?? []).length, (store.images[""] ?? []).length);
        const summary = [entry.items.length > 0 && `${entry.items.length} 题`, entry.marks.length > 0 && `${entry.marks.length} 条标注`, images > 0 && `${images} 张图`, entry.note !== "" && "整份备注"].filter(Boolean).join("、") || "全部跳过";
        window.HISTORY.unshift(entry);
        for (const q of store.questions) sent.questions[q.id] = snapshot(q);
        sent.whole = wholeSnapshot();
        sent.count += 1;
        notice = null;
        store.changed();
        show(receiptView(summary));
        live.textContent = `交好了，${summary}`;
    }
    function receiptView(summary) {
        return el(`<div style="display:contents">
            ${head(`${icon("check").replace("icon", "icon done")}<h2>交好了</h2>`)}${closeButton}
            <div class="receipt"><p class="num">${esc(summary)}</p><p>已通知 Bot 面板那个会话，还没读</p></div>
            <footer class="receipt-foot"><button type="button" class="btn ghost" data-history>看交了什么</button><button type="button" class="btn ghost" data-edit>再改改</button><button type="button" class="btn" data-close>收起</button></footer>
        </div>`);
    }
    function historyView() {
        const past = (entry) => {
            const node = el(`<article class="past"><header><b class="num">${entry.when}</b><span>${entry.version}，${entry.read ? "Agent 已读" : "还没读"}</span></header><dl></dl></article>`);
            const list = node.querySelector("dl");
            const add = (term, answer, mine, images = []) => {
                list.append(el(`<dt>${esc(term)}</dt>`));
                if (answer) list.append(el(`<dd>${esc(answer)}</dd>`));
                if (mine) list.append(el(`<dd class="mine">${esc(mine)}</dd>`));
                if (images.length > 0) { const dd = el(`<dd><div class="thumbs"></div></dd>`); dd.firstElementChild.append(...images.map((image) => thumb(image))); list.append(dd); }
            };
            entry.items.forEach((item) => add(...item));
            (entry.marks ?? []).forEach((text) => add("标注", "", text));
            if (entry.note) add("整份备注", "", entry.note);
            return node;
        };
        const view = el(`<div style="display:contents">${head(`<button type="button" class="icon-btn" data-edit data-back aria-label="回到核对" title="回到核对">${icon("arrow-left")}</button><h2>以前交过的</h2>`)}${closeButton}<div class="sheet-body"></div></div>`);
        view.querySelector(".sheet-body").append(...window.HISTORY.map(past));
        return view;
    }

    /** 换样子时高度滑过去，内容淡入；核对那一份一直留着，回来时滚动位置和没写完的字都在。 */
    const review = reviewView();
    let current = null;
    function show(view) {
        if (view === current) return;
        const body = current?.querySelector(".sheet-body");
        if (current === review && body) review.dataset.scroll = String(body.scrollTop);
        const before = current ? sheet.offsetHeight : 0;
        sheet.replaceChildren(view);
        current = view;
        if (view === review) {
            view.querySelector("[data-history] .num").textContent = `交过 ${window.HISTORY.length} 次`;
            view.querySelector(".sheet-body").scrollTop = Number(review.dataset.scroll ?? 0);
        }
        if (before === 0 || calm()) return;
        const timing = {duration: 280, easing: "cubic-bezier(0.23, 1, 0.32, 1)"};
        sheet.animate([{height: `${before}px`}, {height: `${sheet.offsetHeight}px`}], timing);
        for (const child of view.children) child.animate([{opacity: 0}, {opacity: 1}], {...timing, duration: 140});
    }

    const opener = document.querySelector("[data-open-sheet]");
    function toggle(open) {
        sheet.classList.toggle("is-open", open);
        document.body.classList.toggle("sheet-open", open);
        opener.setAttribute("aria-expanded", String(open));
        if (open) { if (current !== review) show(review); sheet.focus({preventScroll: true}); }
        else opener.focus({preventScroll: true});
    }
    opener.addEventListener("click", () => toggle(!sheet.classList.contains("is-open")));
    sheet.addEventListener("click", (event) => {
        if (event.target.closest("[data-close]")) toggle(false);
        else if (event.target.closest("[data-history]")) { show(historyView()); sheet.focus({preventScroll: true}); }
        else if (event.target.closest("[data-edit]")) { show(review); sheet.focus({preventScroll: true}); }
    });
    sheet.addEventListener("keydown", (event) => {
        if (event.key === "Escape") { if (event.target.matches("textarea")) sheet.focus({preventScroll: true}); else toggle(false); }
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) current.querySelector("[data-submit]:enabled")?.click();
    });

    // 打开这一页时核对单已经开着，不播入场。
    show(review);
    sheet.classList.add("is-open");
    document.body.classList.add("sheet-open");
    opener.setAttribute("aria-expanded", "true");
})();
