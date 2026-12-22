import type {BridgeContext, BridgePin, BridgePinInput, BridgeQuestion, DraftStateSnapshot, EmbedOptions, NbdevSdk, PageMessage, ShellMessage} from "./protocol.js";

/**
 * 评审板页面里的桥接与 `window.nbdev` 富交互 SDK（t23、t25）：
 * 产物来源给每个 HTML 回应注入这段脚本（`src/server/artifact-bridge.ts`），它同时承担两件事：
 * 1. 默认在每个 `[data-nbdev-question]` 末尾放一块 Shadow DOM 答题控件（标了 `data-nbdev-ui="custom"` 时跳过，让页面自己画高表现力选卡）；
 * 2. 暴露 `window.nbdev` SDK（`draft`、`context`、`stage`、`pins`、`embed`）并自动挂载 `[data-nbdev-embed]` 同产物交互原型。
 *
 * 页面里填的只发给外壳当草稿，提交仍在外壳的侧栏里按（页面脚本能伪造消息，最多改动草稿）。
 * 不在面板的 iframe 里（单独打开、直接访问）时不给父窗口发消息、也不画默认答题控件，页面照旧是只读的稿，但 `embed` 与 `window.nbdev` 照常可用。
 * 由服务端用 Bun.Transpiler 单独转译、不打包：这里不能从别的文件导入运行时的值（只能 `import type`），也不进 Vite 构建。
 */
(() => {
    const MARKER = "__nbdevAnswerBridge";
    const pageGlobal = window as unknown as Record<string, unknown>;
    // 页面自己也写了这个脚本标签，或者注入了两次：只跑一份，否则每道题下面两块控件。
    if (pageGlobal[MARKER]) return;
    pageGlobal[MARKER] = true;

    const inFrame = window.parent !== window;

    /** 文字题打字时攒一会儿再发：每个键都发会让外壳每个键都写一次本机存储。离开文字框时立刻发。 */
    const TEXT_DEBOUNCE_MS = 300;
    const CONFIRM_OPTIONS = [{value: "true", label: "同意"}, {value: "false", label: "不同意"}];
    /** 与 src/core/questions.ts 的 BUILTIN_OTHER_VALUE / BUILTIN_OTHER_LABEL 保持一致（脚本单独转译，不导入运行时值）。 */
    const OTHER_VALUE = "__other__";
    const OTHER_LABEL = "其他";
    /** 与 src/core/attachments.ts 的 ATTACHMENT_TYPES、MAX_ATTACHMENT_BYTES 保持一致（同上，不导入运行时值）；外壳与服务端还会再查。 */
    const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
    const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

    function otherValueOf(question: BridgeQuestion): string | null {
        if (question.type !== "single" && question.type !== "multi") return null;
        return question.options.some((opt) => opt.value === "other") ? "other" : OTHER_VALUE;
    }

    function choiceOptionsOf(question: BridgeQuestion): Array<{value: string; label: string}> {
        if (question.type === "confirm") return CONFIRM_OPTIONS;
        if (question.type !== "single" && question.type !== "multi") return question.options;
        if (question.options.some((opt) => opt.value === "other")) return question.options;
        return [...question.options, {value: OTHER_VALUE, label: OTHER_LABEL}];
    }

    type Block = {
        host: HTMLElement;
        root: ShadowRoot;
        /** 题型、选项、状态与只读原因：这几样变了才重建控件，否则就地更新（不打断正在输入的文字框）。 */
        shape: string;
        /** 文字题还没发出去的改动。 */
        pendingText: {timer: ReturnType<typeof setTimeout>; value: string} | null;
        /** 「其他」自由输入框还没发出去的说明改动。 */
        pendingComment: {timer: ReturnType<typeof setTimeout>; value: string} | null;
    };
    const blocks = new Map<string, Block>();
    const embeddedIframes = new Set<HTMLIFrameElement>();

    let currentQuestions: BridgeQuestion[] = [];
    let currentDisabledReason: string | null = null;
    let currentNote = "";
    let currentNoteAttachments = 0;
    let currentPins: BridgePin[] = [];
    let currentContext: BridgeContext = {
        theme: "light",
        workId: "",
        taskId: null,
        artifactId: "",
        version: null,
        devUrls: [],
    };
    /** 独立打开时的本地草稿映射（不在 iframe 里时让页面自绘选卡也能看到点击反馈）。 */
    const localValues: Record<string, unknown> = {};
    const localComments: Record<string, string> = {};

    const draftListeners = new Set<(state: DraftStateSnapshot) => void>();
    const contextListeners = new Set<(context: Readonly<BridgeContext>) => void>();
    const pinListeners = new Set<(pins: BridgePin[]) => void>();

    function post(message: PageMessage, transfer: Transferable[] = []): void {
        if (!inFrame) return;
        // 父窗口是面板（另一个来源）；沙箱 iframe 自己是不透明来源，拿不到父窗口的来源，只能写 "*"。发出去的只有草稿与舞台意图。
        window.parent.postMessage(message, "*", transfer);
    }

    /** 本地先挡一道（外壳与服务端还会再查）：不是白名单里的图片、空文件、超过上限的直接报错，不发出去。 */
    function imageProblem(file: Blob): string | null {
        if (file.type !== "" && !IMAGE_TYPES.includes(file.type)) return "只能附 PNG、JPEG、WebP 或 GIF 图片";
        if (file.size === 0) return "图片是空文件";
        if (file.size > MAX_IMAGE_BYTES) return "图片超过 10 MB";
        return null;
    }

    /** 把一张图交给外壳；`file.name` 有就用它当原文件名。 */
    async function attachImage(id: string | null, file: Blob, name?: string): Promise<void> {
        const problem = imageProblem(file);
        if (problem) throw new Error(problem);
        if (!inFrame) return;
        const data = await file.arrayBuffer();
        const fileName = name ?? (typeof (file as File).name === "string" ? (file as File).name : "");
        post({type: "nbdev:attach", id, name: fileName, mime: file.type, data}, [data]);
    }

    /** 剪贴板与拖放里的图片文件：有的浏览器粘贴截图时 `files` 为空、只在 `items` 里给文件。 */
    function imageFiles(transfer: DataTransfer | null): File[] {
        if (!transfer) return [];
        const files = [...transfer.files];
        if (files.length > 0) return files.filter((file) => file.type.startsWith("image/"));
        return [...transfer.items].flatMap((item) => {
            if (item.kind !== "file" || !item.type.startsWith("image/")) return [];
            const file = item.getAsFile();
            return file ? [file] : [];
        });
    }

    /** 默认答题块里贴图：逐张交给外壳，本地挡下的原因写在块里的状态行。 */
    function attachFromBlock(id: string, block: Block, files: readonly File[]): void {
        for (const file of files) {
            attachImage(id, file).catch((error: unknown) => {
                const status = block.root.querySelector(".status");
                if (status) {
                    status.className = "status error";
                    status.textContent = error instanceof Error ? error.message : String(error);
                }
            });
        }
    }

    function snapshotContext(): Readonly<BridgeContext> {
        return Object.freeze({
            theme: currentContext.theme,
            workId: currentContext.workId,
            taskId: currentContext.taskId,
            artifactId: currentContext.artifactId,
            version: currentContext.version,
            devUrls: [...currentContext.devUrls],
        });
    }

    function snapshotDraft(): DraftStateSnapshot {
        const values: Record<string, unknown> = {};
        const comments: Record<string, string> = {};
        if (currentQuestions.length > 0) {
            for (const q of currentQuestions) {
                if (q.value !== null && q.value !== undefined) values[q.id] = Array.isArray(q.value) ? [...q.value] : q.value;
                if (typeof q.comment === "string" && q.comment !== "") comments[q.id] = q.comment;
            }
        } else {
            for (const [key, value] of Object.entries(localValues)) values[key] = Array.isArray(value) ? [...value] : value;
            for (const [key, text] of Object.entries(localComments)) if (text !== "") comments[key] = text;
        }
        return {
            questions: currentQuestions.map((q) => ({
                ...q,
                options: q.options.map((opt) => ({...opt})),
                recommend: [...q.recommend],
                value: Array.isArray(q.value) ? [...q.value] : q.value,
            })),
            values,
            comments,
            note: currentNote,
            disabledReason: currentDisabledReason,
            attachments: Object.fromEntries(currentQuestions.filter((q) => (q.attachments ?? 0) > 0).map((q) => [q.id, q.attachments ?? 0])),
            noteAttachments: currentNoteAttachments,
        };
    }

    function snapshotPins(): BridgePin[] {
        return currentPins.map((pin) => ({...pin}));
    }

    function notifyDraft(): void {
        if (draftListeners.size === 0) return;
        const snap = snapshotDraft();
        for (const fn of [...draftListeners]) {
            try {
                fn(snap);
            } catch (error) {
                console.error("nbdev.draft.onChange 回调出错：", error);
            }
        }
    }

    function notifyContext(): void {
        const snap = snapshotContext();
        for (const iframe of [...embeddedIframes]) {
            if (!iframe.isConnected) {
                embeddedIframes.delete(iframe);
                continue;
            }
            iframe.contentWindow?.postMessage({type: "nbdev:context", context: snap} satisfies ShellMessage, "*");
        }
        if (contextListeners.size === 0) return;
        for (const fn of [...contextListeners]) {
            try {
                fn(snap);
            } catch (error) {
                console.error("nbdev.onContextChange 回调出错：", error);
            }
        }
    }

    function notifyPins(): void {
        if (pinListeners.size === 0) return;
        const snap = snapshotPins();
        for (const fn of [...pinListeners]) {
            try {
                fn(snap);
            } catch (error) {
                console.error("nbdev.pins.onChange 回调出错：", error);
            }
        }
    }

    /** 逐个比属性值，不拼选择器：题号来自消息，不用操心转义。 */
    function questionElement(id: string): HTMLElement | null {
        return [...document.querySelectorAll<HTMLElement>("[data-nbdev-question]")].find((node) => node.getAttribute("data-nbdev-question") === id) ?? null;
    }

    /** 标了 `data-nbdev-ui="custom"`（元素本身或任意祖先）时，页面自绘交互控件并调 `nbdev.draft.set`，跳过默认 Shadow DOM 注入。 */
    function isCustomUi(target: HTMLElement): boolean {
        return target.closest('[data-nbdev-ui="custom"]') !== null;
    }

    const STYLE = `
:host { all: initial; display: block; margin: 12px 0 4px; }
* { box-sizing: border-box; }
.box { margin: 0; padding: 10px 12px 12px; border: 1px solid #cfc9bd; border-radius: 8px; background: #fbfaf6; color: #1d1b17; font: 14px/1.55 system-ui, -apple-system, "Segoe UI", "PingFang SC", "Noto Sans CJK SC", sans-serif; outline: 2px dashed transparent; outline-offset: 3px; transition: outline-color 120ms ease, background-color 120ms ease; }
.box[data-dragging] { outline-color: #0b63c5; background: #eef4fb; }
@media (prefers-reduced-motion: reduce) { .box { transition: none; } }
.status.error { color: #a12a1f; }
.images { color: #0a5aa8; }
legend { padding: 0 4px; font-weight: 600; font-size: 13px; color: #3b3832; }
.tag { margin-left: 6px; padding: 0 6px; border-radius: 999px; font-size: 12px; font-weight: 500; background: #fbe7c6; color: #6d4300; }
.tag.opt-tag { background: #efece5; color: #5c574e; font-weight: 400; }
.opts { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
.opts.row { flex-direction: row; flex-wrap: wrap; gap: 4px 16px; }
label.opt { display: flex; align-items: flex-start; gap: 8px; padding: 4px 6px; border-radius: 6px; cursor: pointer; }
label.opt:hover { background: #f0ece3; }
label.opt input { margin: 4px 0 0; accent-color: #0b63c5; width: 16px; height: 16px; flex: none; }
.rec { margin-left: 4px; font-size: 12px; color: #0a5aa8; }
.other-wrap { margin-top: 6px; padding-left: 24px; }
.other-wrap[hidden] { display: none; }
textarea { width: 100%; min-height: 4.5em; margin-top: 4px; padding: 6px 8px; border: 1px solid #b9b2a5; border-radius: 6px; background: #fff; color: inherit; font: inherit; resize: vertical; }
textarea.other-input { min-height: 3.4em; margin-top: 0; }
textarea:focus-visible, input:focus-visible, button:focus-visible { outline: 2px solid #0b63c5; outline-offset: 2px; }
.foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; font-size: 13px; color: #5c574e; }
.changed { color: #0a5aa8; font-weight: 500; }
button { padding: 2px 10px; border: 1px solid #b9b2a5; border-radius: 6px; background: #fff; color: #1d1b17; font: inherit; font-size: 13px; cursor: pointer; }
button:hover { background: #f0ece3; }
.answer { font-weight: 500; overflow-wrap: anywhere; }
.reason { margin: 4px 0 0; font-size: 13px; color: #5c574e; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@keyframes nbdev-flash { from { box-shadow: 0 0 0 4px rgba(11, 99, 197, 0.45); } to { box-shadow: 0 0 0 4px rgba(11, 99, 197, 0); } }
.flash { animation: nbdev-flash 1.6s ease-out; }
`;

    function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, string>> = {}, text?: string): HTMLElementTagNameMap[K] {
        const node = document.createElement(tag);
        for (const [name, value] of Object.entries(props)) if (value !== undefined) node.setAttribute(name, value);
        if (text !== undefined) node.textContent = text;
        return node;
    }

    function blockFor(id: string, target: HTMLElement): Block {
        const existing = blocks.get(id);
        if (existing && existing.host.isConnected && existing.host.parentElement === target) return existing;
        existing?.host.remove();
        const host = element("div", {"data-nbdev-answer": id});
        const root = host.attachShadow({mode: "open"});
        target.append(host);
        const block: Block = {host, root, shape: "", pendingText: null, pendingComment: null};
        blocks.set(id, block);
        return block;
    }

    function flushText(id: string, block: Block): void {
        if (!block.pendingText) return;
        clearTimeout(block.pendingText.timer);
        const {value} = block.pendingText;
        block.pendingText = null;
        post({type: "nbdev:draft", id, value: value.trim() === "" ? null : value});
    }

    function flushComment(id: string, block: Block): void {
        if (!block.pendingComment) return;
        clearTimeout(block.pendingComment.timer);
        const {value} = block.pendingComment;
        block.pendingComment = null;
        post({type: "nbdev:comment", id, text: value});
    }

    /** 重建一道题的控件。只在题型、选项、状态或只读原因变了时调用。 */
    function build(block: Block, question: BridgeQuestion, disabledReason: string | null): void {
        const {root} = block;
        root.replaceChildren(element("style", {}, STYLE));
        if (question.state === "answered") {
            const box = element("div", {class: "box", role: "group", "aria-label": `答题：${question.label}`});
            const line = element("div", {class: "foot"});
            line.append(element("span", {}, "已答："), element("span", {class: "answer"}, question.answerText ?? ""));
            box.append(line, element("p", {class: "reason"}, "要改答，在右边侧栏点“改答”。"));
            root.append(box);
            return;
        }
        const box = element("fieldset", {class: "box"});
        if (disabledReason !== null) box.disabled = true;
        const legend = element("legend", {}, "在这里答");
        legend.append(element("span", {class: "sr"}, `：${question.label}`));
        if (question.required) legend.append(element("span", {class: "tag"}, "必答"));
        else legend.append(element("span", {class: "tag opt-tag"}, "选答，可跳过"));
        box.append(legend);
        if (question.type === "text") {
            const textarea = element("textarea", {"aria-label": question.label, rows: "3"});
            textarea.addEventListener("input", () => {
                if (block.pendingText) clearTimeout(block.pendingText.timer);
                block.pendingText = {value: textarea.value, timer: setTimeout(() => flushText(question.id, block), TEXT_DEBOUNCE_MS)};
            });
            textarea.addEventListener("blur", () => flushText(question.id, block));
            box.append(textarea);
        } else {
            const multi = question.type === "multi";
            const options = choiceOptionsOf(question);
            const otherVal = otherValueOf(question);
            const list = element("div", {class: question.type === "confirm" ? "opts row" : "opts"});
            for (const option of options) {
                const label = element("label", {class: "opt"});
                const input = element("input", {type: multi ? "checkbox" : "radio", name: `nbdev-${question.id}`, value: option.value});
                input.addEventListener("change", () => {
                    const nextValue = readChoice(block, question);
                    post({type: "nbdev:draft", id: question.id, value: nextValue});
                    if (otherVal !== null) {
                        const wrap = block.root.querySelector<HTMLElement>(".other-wrap");
                        if (wrap) {
                            const pickedOther = Array.isArray(nextValue) ? nextValue.includes(otherVal) : nextValue === otherVal;
                            const wasHidden = wrap.hidden;
                            wrap.hidden = !pickedOther;
                            if (pickedOther && wasHidden) wrap.querySelector<HTMLTextAreaElement>("textarea.other-input")?.focus();
                        }
                    }
                });
                const text = element("span", {}, option.label);
                if (question.recommend.includes(option.value)) text.append(element("span", {class: "rec"}, "推荐"));
                label.append(input, text);
                list.append(label);
            }
            box.append(list);
            if (otherVal !== null) {
                const otherWrap = element("div", {class: "other-wrap"});
                otherWrap.hidden = true;
                const otherInput = element("textarea", {
                    class: "other-input",
                    rows: "2",
                    "aria-label": `${question.label}：其他说明`,
                    placeholder: "请填写其他想法或补充说明（可选）",
                });
                otherInput.addEventListener("input", () => {
                    if (block.pendingComment) clearTimeout(block.pendingComment.timer);
                    block.pendingComment = {value: otherInput.value, timer: setTimeout(() => flushComment(question.id, block), TEXT_DEBOUNCE_MS)};
                });
                otherInput.addEventListener("blur", () => flushComment(question.id, block));
                otherWrap.append(otherInput);
                box.append(otherWrap);
            }
        }
        const foot = element("div", {class: "foot"});
        foot.append(element("span", {class: "status", role: "status"}), element("span", {class: "images"}));
        if (disabledReason === null) {
            // 贴图的三种入口（事项 #86）：粘贴、拖到这块上、点“附图片”选文件；图交给外壳上传，传好的进草稿，在侧栏里看得到。
            const attach = element("button", {type: "button", class: "attach"}, "附图片");
            attach.addEventListener("click", () => {
                // 选择框临时建、不挂进块里：块里的 input 都是答题控件（同步取值、读选中项都按 input 找）。
                const picker = element("input", {type: "file", accept: IMAGE_TYPES.join(","), multiple: ""});
                picker.addEventListener("change", () => attachFromBlock(question.id, block, [...(picker.files ?? [])]), {once: true});
                picker.click();
            });
            foot.append(attach);
            let depth = 0;
            const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") === true;
            box.addEventListener("paste", (event) => {
                const files = imageFiles(event.clipboardData);
                if (files.length === 0) return;
                event.preventDefault();
                attachFromBlock(question.id, block, files);
            });
            box.addEventListener("dragenter", (event) => {
                if (!carriesFiles(event)) return;
                event.preventDefault();
                depth += 1;
                box.setAttribute("data-dragging", "");
            });
            box.addEventListener("dragover", (event) => {
                if (carriesFiles(event)) event.preventDefault();
            });
            box.addEventListener("dragleave", (event) => {
                if (!carriesFiles(event)) return;
                depth = Math.max(0, depth - 1);
                if (depth === 0) box.removeAttribute("data-dragging");
            });
            box.addEventListener("drop", (event) => {
                depth = 0;
                box.removeAttribute("data-dragging");
                if (!carriesFiles(event)) return;
                event.preventDefault();
                attachFromBlock(question.id, block, imageFiles(event.dataTransfer));
            });
        }
        if (question.type !== "text") {
            const clear = element("button", {type: "button", class: "clear"}, "清除 / 跳过");
            clear.addEventListener("click", () => {
                if (block.pendingComment) {
                    clearTimeout(block.pendingComment.timer);
                    block.pendingComment = null;
                }
                const otherInput = block.root.querySelector<HTMLTextAreaElement>("textarea.other-input");
                const hadComment = otherInput !== null && otherInput.value.trim() !== "";
                if (otherInput) otherInput.value = "";
                const otherWrap = block.root.querySelector<HTMLElement>(".other-wrap");
                if (otherWrap) otherWrap.hidden = true;
                post({type: "nbdev:draft", id: question.id, value: null});
                if (hadComment) post({type: "nbdev:comment", id: question.id, text: ""});
            });
            foot.append(clear);
        }
        box.append(foot);
        if (disabledReason !== null) box.append(element("p", {class: "reason"}, disabledReason));
        root.append(box);
    }

    /** 选择题当前选中的取值：单选、确认没选是 `null`，多选全取消也是 `null`（外壳当作清空）。 */
    function readChoice(block: Block, question: BridgeQuestion): unknown {
        const checked = [...block.root.querySelectorAll<HTMLInputElement>("input:checked")].map((input) => input.value);
        if (question.type === "multi") return checked.length === 0 ? null : checked;
        if (checked.length === 0) return null;
        return question.type === "confirm" ? checked[0] === "true" : checked[0];
    }

    /** 把草稿里的取值写回控件，不重建：文字框正在输入（有焦点或有没发出去的改动）时不动它。 */
    function sync(block: Block, question: BridgeQuestion): void {
        if (question.state === "answered") return;
        const {root} = block;
        if (question.type === "text") {
            const textarea = root.querySelector("textarea");
            const value = typeof question.value === "string" ? question.value : "";
            if (textarea && root.activeElement !== textarea && block.pendingText === null && textarea.value !== value) textarea.value = value;
        } else {
            const selected = new Set(Array.isArray(question.value) ? question.value.map(String) : question.value === null || question.value === undefined ? [] : [String(question.value)]);
            for (const input of root.querySelectorAll<HTMLInputElement>("input")) input.checked = selected.has(input.value);
            const otherVal = otherValueOf(question);
            const otherWrap = root.querySelector<HTMLElement>(".other-wrap");
            if (otherVal !== null && otherWrap) {
                const pickedOther = selected.has(otherVal) || selected.has(OTHER_VALUE);
                otherWrap.hidden = !pickedOther;
                const otherInput = otherWrap.querySelector<HTMLTextAreaElement>("textarea.other-input");
                const comment = typeof question.comment === "string" ? question.comment : "";
                if (otherInput && root.activeElement !== otherInput && block.pendingComment === null && otherInput.value !== comment) {
                    otherInput.value = comment;
                }
            }
            const clear = root.querySelector<HTMLButtonElement>("button.clear");
            if (clear) clear.hidden = selected.size === 0;
        }
        const status = root.querySelector(".status");
        if (status) {
            status.className = question.changed ? "status changed" : "status";
            status.textContent = question.changed ? "已填，还没提交：在右边侧栏提交" : "";
        }
        const images = root.querySelector(".images");
        if (images) images.textContent = (question.attachments ?? 0) > 0 ? `已附 ${question.attachments} 张图片，在右边侧栏看` : "";
    }

    function applyState(message: Extract<ShellMessage, {type: "nbdev:state"}>): void {
        currentQuestions = message.questions;
        currentDisabledReason = message.disabledReason;
        if (typeof message.note === "string") currentNote = message.note;
        if (typeof message.noteAttachments === "number") currentNoteAttachments = message.noteAttachments;
        const pinsChanged = Array.isArray(message.pins) && JSON.stringify(message.pins) !== JSON.stringify(currentPins);
        if (Array.isArray(message.pins)) currentPins = message.pins;

        const seen = new Set<string>();
        for (const question of message.questions) {
            const target = questionElement(question.id);
            if (!target || isCustomUi(target)) continue;
            seen.add(question.id);
            const block = blockFor(question.id, target);
            const shape = JSON.stringify([question.type, question.options, question.recommend, question.required, question.state, question.answerText, message.disabledReason]);
            if (block.shape !== shape) {
                if (block.pendingText) clearTimeout(block.pendingText.timer);
                if (block.pendingComment) clearTimeout(block.pendingComment.timer);
                block.pendingText = null;
                block.pendingComment = null;
                build(block, question, message.disabledReason);
                block.shape = shape;
            }
            sync(block, question);
        }
        // 不再发来的题（撤回、取代、换了版本）或切成了 `data-nbdev-ui="custom"` 的题：控件拿掉。
        for (const [id, block] of blocks) {
            if (seen.has(id)) continue;
            if (block.pendingText) clearTimeout(block.pendingText.timer);
            if (block.pendingComment) clearTimeout(block.pendingComment.timer);
            block.host.remove();
            blocks.delete(id);
        }
        notifyDraft();
        if (pinsChanged) notifyPins();
    }

    function applyContext(context: BridgeContext): void {
        currentContext = {
            theme: context.theme === "dark" ? "dark" : "light",
            workId: typeof context.workId === "string" ? context.workId : "",
            taskId: typeof context.taskId === "string" ? context.taskId : null,
            artifactId: typeof context.artifactId === "string" ? context.artifactId : "",
            version: typeof context.version === "number" ? context.version : null,
            devUrls: Array.isArray(context.devUrls) ? context.devUrls.filter((entry): entry is string => typeof entry === "string") : [],
        };
        document.documentElement.dataset.nbAppearance = currentContext.theme;
        notifyContext();
    }

    function reveal(id: string): void {
        const target = questionElement(id);
        if (!target) return;
        target.scrollIntoView({block: "start", behavior: "smooth"});
        const box = blocks.get(id)?.root.querySelector(".box");
        if (box) {
            box.classList.remove("flash");
            // 强制一次布局，同一道题连点两次也能重新闪。
            void (box as HTMLElement).offsetWidth;
            box.classList.add("flash");
            return;
        }
        if (typeof target.animate === "function") {
            target.animate(
                [{boxShadow: "0 0 0 4px rgba(11, 99, 197, 0.45)"}, {boxShadow: "0 0 0 4px rgba(11, 99, 197, 0)"}],
                {duration: 1400, easing: "ease-out"},
            );
        }
    }

    // ---------- 同产物交互原型内嵌（t25） ----------

    function escapeAttr(value: string): string {
        return value.replace(/&/gu, "&amp;").replace(/"/gu, "&quot;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
    }

    /** 给 fetch 回来的同产物 HTML 注入 `<base href="...">`，确保其相对路径与 `/a/<prefix>/_nbdev/libs/` 在 `srcdoc` 里都能正常解析。 */
    function injectBaseHref(html: string, baseHref: string): string {
        if (/<base\b/iu.test(html)) return html;
        const baseTag = `<base href="${escapeAttr(baseHref)}">`;
        const headMatch = /<head(\s[^>]*)?>/iu.exec(html);
        if (headMatch) {
            const insertAt = headMatch.index + headMatch[0].length;
            return `${html.slice(0, insertAt)}\n${baseTag}${html.slice(insertAt)}`;
        }
        const htmlMatch = /<html(\s[^>]*)?>/iu.exec(html);
        if (htmlMatch) {
            const insertAt = htmlMatch.index + htmlMatch[0].length;
            return `${html.slice(0, insertAt)}\n<head>${baseTag}</head>${html.slice(insertAt)}`;
        }
        return `${baseTag}\n${html}`;
    }

    function normalizeHeight(value: number | string | null | undefined): string {
        if (typeof value === "number" && Number.isFinite(value) && value > 0) return `${value}px`;
        if (typeof value === "string") {
            const trimmed = value.trim();
            if (/^\d+(?:\.\d+)?$/u.test(trimmed)) return `${trimmed}px`;
            if (trimmed !== "") return trimmed;
        }
        return "520px";
    }

    function resolveEmbedUrl(relativePath: string): string {
        const trimmed = relativePath.trim();
        if (trimmed === "" || /^[a-z][a-z0-9+.-]*:/iu.test(trimmed) || trimmed.startsWith("//") || trimmed.includes("\\") || trimmed.includes("\0")) {
            throw new Error(`embed 只接受同产物的相对路径：${relativePath}`);
        }
        const base = new URL(document.baseURI);
        const resolved = new URL(trimmed, base);
        if (resolved.origin !== base.origin) {
            throw new Error(`embed 目标不能跨源：${relativePath}`);
        }
        // 在产物来源 `/a/<prefix>/...` 下，保证目标留在同一个随机前缀内。
        const prefixMatch = /^\/a\/[^/]+\//u.exec(base.pathname);
        if (prefixMatch && !resolved.pathname.startsWith(prefixMatch[0])) {
            throw new Error(`embed 目标超出了当前产物来源：${relativePath}`);
        }
        return resolved.href;
    }

    async function embed(targetEl: HTMLElement, relativePath: string, options: EmbedOptions = {}): Promise<HTMLIFrameElement> {
        const targetUrl = resolveEmbedUrl(relativePath);
        const response = await fetch(targetUrl);
        if (!response.ok) {
            const message = `无法载入内嵌原型 ${relativePath}（HTTP ${response.status}）`;
            targetEl.replaceChildren(element("div", {
                style: "padding:12px 14px;border:1px solid #d9b8b4;border-radius:8px;background:#fdf4f2;color:#9f2c20;font:13px/1.5 system-ui,sans-serif;",
            }, message));
            throw new Error(message);
        }
        const html = await response.text();
        const prepared = injectBaseHref(html, targetUrl);
        const iframe = element("iframe", {
            sandbox: "allow-scripts allow-forms allow-popups",
            referrerpolicy: "no-referrer",
            title: options.title ?? targetEl.getAttribute("data-title") ?? relativePath,
        });
        if (options.className) iframe.className = options.className;
        iframe.style.width = "100%";
        iframe.style.height = normalizeHeight(options.height ?? targetEl.getAttribute("data-height"));
        iframe.style.border = "0";
        iframe.style.display = "block";
        iframe.srcdoc = prepared;
        targetEl.setAttribute("data-nbdev-embed-mounted", "true");
        targetEl.replaceChildren(iframe);
        embeddedIframes.add(iframe);
        return iframe;
    }

    function autoMountEmbeds(): void {
        const nodes = document.querySelectorAll<HTMLElement>("[data-nbdev-embed]");
        for (const node of nodes) {
            if (node.getAttribute("data-nbdev-embed-mounted") === "true") continue;
            const path = node.getAttribute("data-nbdev-embed");
            if (!path || path.trim() === "") continue;
            node.setAttribute("data-nbdev-embed-mounted", "true");
            void embed(node, path).catch((error: unknown) => {
                console.warn("nbdev.embed 自动挂载失败：", error);
            });
        }
    }

    function isEmbeddedSource(source: MessageEventSource | null): HTMLIFrameElement | null {
        if (!source) return null;
        for (const iframe of [...embeddedIframes]) {
            if (!iframe.isConnected) {
                embeddedIframes.delete(iframe);
                continue;
            }
            if (iframe.contentWindow === source) return iframe;
        }
        return null;
    }

    // ---------- `window.nbdev` SDK ----------

    const contextProxy: Readonly<BridgeContext> = Object.defineProperties({} as BridgeContext, {
        theme: {enumerable: true, get: () => currentContext.theme},
        workId: {enumerable: true, get: () => currentContext.workId},
        taskId: {enumerable: true, get: () => currentContext.taskId},
        artifactId: {enumerable: true, get: () => currentContext.artifactId},
        version: {enumerable: true, get: () => currentContext.version},
        devUrls: {enumerable: true, get: () => [...currentContext.devUrls]},
    });

    const sdk: NbdevSdk = {
        get context() {
            return contextProxy;
        },
        onContextChange(fn) {
            contextListeners.add(fn);
            return () => {
                contextListeners.delete(fn);
            };
        },
        draft: {
            set(questionId: string, value: unknown) {
                if (inFrame) {
                    post({type: "nbdev:draft", id: questionId, value});
                    return;
                }
                if (value === null || value === undefined || (Array.isArray(value) && value.length === 0) || (typeof value === "string" && value.trim() === "")) {
                    delete localValues[questionId];
                } else {
                    localValues[questionId] = value;
                }
                notifyDraft();
            },
            comment(questionId: string, text: string) {
                const normalized = String(text ?? "");
                if (inFrame) {
                    post({type: "nbdev:comment", id: questionId, text: normalized});
                    return;
                }
                localComments[questionId] = normalized;
                notifyDraft();
            },
            attach(questionId: string | null, file: Blob, name?: string) {
                return attachImage(questionId, file, name);
            },
            getState: snapshotDraft,
            onChange(fn) {
                draftListeners.add(fn);
                return () => {
                    draftListeners.delete(fn);
                };
            },
        },
        stage: {
            openFullscreen(relativePath: string, title?: string) {
                if (typeof relativePath !== "string" || relativePath.trim() === "") return;
                post({type: "nbdev:stage-fullscreen", path: relativePath.trim(), ...(title ? {title} : {})});
            },
        },
        pins: {
            add(pin: BridgePinInput) {
                const xPct = Number(pin.xPct);
                const yPct = Number(pin.yPct);
                const label = typeof pin.label === "string" ? pin.label.trim() : "";
                const note = typeof pin.note === "string" ? pin.note.trim() : "";
                if (!Number.isFinite(xPct) || !Number.isFinite(yPct) || note === "") return;
                const clamped = {
                    xPct: Math.min(100, Math.max(0, Math.round(xPct * 10) / 10)),
                    yPct: Math.min(100, Math.max(0, Math.round(yPct * 10) / 10)),
                    label,
                    note,
                };
                if (inFrame) {
                    post({type: "nbdev:pin-add", pin: clamped});
                    return;
                }
                currentPins = [...currentPins, {id: `pin-${currentPins.length + 1}`, ...clamped}];
                notifyPins();
            },
            list: snapshotPins,
            onChange(fn) {
                pinListeners.add(fn);
                return () => {
                    pinListeners.delete(fn);
                };
            },
        },
        embed,
    };

    pageGlobal.nbdev = sdk;

    window.addEventListener("message", (event) => {
        const data = event.data as ShellMessage | PageMessage | null;
        if (typeof data !== "object" || data === null) return;

        // 来自宿主面板的消息（只在面板 iframe 里认 `window.parent`）。
        if (inFrame && event.source === window.parent) {
            if (data.type === "nbdev:state" && Array.isArray(data.questions)) applyState(data);
            else if (data.type === "nbdev:reveal" && typeof data.id === "string") reveal(data.id);
            else if (data.type === "nbdev:context" && typeof data.context === "object" && data.context !== null) applyContext(data.context);
            return;
        }

        // 来自本页用 `nbdev.embed` 挂载的同产物子页的消息：下发当前上下文，并把草稿/舞台消息转发给宿主校验。
        const child = isEmbeddedSource(event.source);
        if (!child) return;
        if (data.type === "nbdev:ready") {
            child.contentWindow?.postMessage({type: "nbdev:context", context: snapshotContext()} satisfies ShellMessage, "*");
            return;
        }
        if (data.type === "nbdev:draft" || data.type === "nbdev:comment" || data.type === "nbdev:stage-fullscreen" || data.type === "nbdev:pin-add") {
            post(data);
        } else if (data.type === "nbdev:attach" && data.data instanceof ArrayBuffer) {
            post(data, [data.data]);
        }
    });

    if (inFrame) {
        // 离开页面前把文字框与「其他」说明框里没发出去的改动发掉。
        window.addEventListener("pagehide", () => {
            for (const [id, block] of blocks) {
                flushText(id, block);
                flushComment(id, block);
            }
        });
        post({type: "nbdev:ready"});
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", autoMountEmbeds, {once: true});
    } else {
        autoMountEmbeds();
    }

    if (typeof CustomEvent === "function") {
        window.dispatchEvent(new CustomEvent("nbdev:sdk-ready", {detail: sdk}));
    }
})();
