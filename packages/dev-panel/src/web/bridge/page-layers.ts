import {isBridgeElement} from "./selector.js";

/**
 * 页面里盖在内容上的层（t27）：页面自己用 `<dialog>` 做的弹层、写标注的输入框、回复标注的浮层，以及内嵌子页里的这些。
 * 这里只数有几层、记住打开的先后，数目一变就报给外壳；浏览器历史归外壳管（`host/back-layers.ts`），
 * 用户按返回时外壳叫页面关最上面那一层。
 */

export type PageLayer = {isOpen: () => boolean; close: () => void};

export type PageLayersController = {
    /** 开始盯页面里 `<dialog>` 的开合。 */
    init: () => void;
    /** 自带开合通知的浮层（标注输入框、回复浮层）在开合之后调用；`force` 时数目没变也报一次。 */
    refresh: (force?: boolean) => void;
    /** 内嵌子页报来的层数。 */
    setChild: (iframe: HTMLIFrameElement, count: number) => void;
    closeTop: () => void;
};

/**
 * 算作弹层的 `<dialog>`：模态的，或者固定定位盖在页面上的。`<dialog open>` 直接排在正文里（缺省绝对定位）的是版式，
 * 把它算进来会让返回键白按一次。
 */
function isOverlayDialog(dialog: HTMLDialogElement): boolean {
    if (!dialog.open || isBridgeElement(dialog)) return false;
    try {
        if (dialog.matches(":modal")) return true;
    } catch {
        // 不认识 `:modal` 的环境只看定位。
    }
    return getComputedStyle(dialog).position === "fixed";
}

function closeDialog(dialog: HTMLDialogElement): void {
    // `requestClose` 与按 Esc 一样先发 `cancel`，页面拦得住；拦住了层数不变，外壳会把记录垫回去。
    if (typeof dialog.requestClose === "function") {
        dialog.requestClose();
        return;
    }
    if (dialog.dispatchEvent(new Event("cancel", {cancelable: true}))) dialog.close();
}

export function createPageLayers(options: {extras: PageLayer[]; post: (count: number) => void}): PageLayersController {
    type Entry = {key: unknown; close: () => void};
    let stack: Entry[] = [];
    const children = new Map<HTMLIFrameElement, {id: number; count: number}>();
    let childSequence = 0;
    let reported = 0;

    function openNow(): Entry[] {
        const found: Entry[] = [];
        for (const dialog of document.querySelectorAll("dialog")) {
            if (isOverlayDialog(dialog)) found.push({key: dialog, close: () => closeDialog(dialog)});
        }
        for (const extra of options.extras) {
            if (extra.isOpen()) found.push({key: extra, close: extra.close});
        }
        for (const [iframe, {id, count}] of children) {
            if (!iframe.isConnected) {
                children.delete(iframe);
                continue;
            }
            for (let index = 0; index < count; index += 1) {
                found.push({key: `child-${id}:${index}`, close: () => iframe.contentWindow?.postMessage({type: "nbdev:close-layer"}, "*")});
            }
        }
        return found;
    }

    function refresh(force = false): void {
        const open = openNow();
        const keys = new Set(open.map((entry) => entry.key));
        stack = stack.filter((entry) => keys.has(entry.key));
        const known = new Set(stack.map((entry) => entry.key));
        stack.push(...open.filter((entry) => !known.has(entry.key)));
        if (!force && stack.length === reported) return;
        reported = stack.length;
        options.post(reported);
    }

    return {
        init() {
            if (typeof MutationObserver === "undefined") return;
            new MutationObserver(() => refresh()).observe(document.documentElement, {subtree: true, childList: true, attributes: true, attributeFilter: ["open"]});
            refresh();
        },
        refresh,
        setChild(iframe, count) {
            const id = children.get(iframe)?.id ?? (childSequence += 1);
            children.set(iframe, {id, count});
            refresh(true);
        },
        closeTop() {
            refresh();
            stack.at(-1)?.close();
            // 不论关没关成都报一次：外壳已经按关掉记了账。
            refresh(true);
        },
    };
}
