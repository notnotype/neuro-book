/**
 * 外壳的全局快捷键判定。外壳在冒泡阶段监听，先处理按键的元素（例如 xterm）拦下的按键这里看不到；
 * 焦点在 `.xterm` 里时一律不接管，终端要原样收到按键。
 * - `/`：打开全局搜索；焦点在可编辑处或对话框里时不处理，那里的 `/` 是要打进去的字。
 * - Ctrl+K / ⌘K：开合全局搜索，输入框与 `textarea` 里也接管（判定在 `App.vue`）；
 *   代价是 macOS 文本框里的 Ctrl+K“删到行尾”不可用。别的对话框里不打开。
 * - Ctrl+\ / ⌘\：收放侧栏。Ctrl+. 或 Ctrl+J（macOS 用 ⌘）：聚焦蜂群指挥条。
 * - Esc：收起浮层速览的侧栏。
 * 接管时退出键盘的 Ctrl+]（决定点 11）不在这里处理。
 * 判定只看按键与焦点所在的元素，不用 DOM 类型（L1 测试在 Node 类型下导入它，用结构相同的对象代替）。
 */

export type ShortcutKey = {key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; isComposing: boolean; defaultPrevented: boolean};
export type ShortcutTarget = {tagName: string; isContentEditable: boolean; closest(selector: string): unknown; getAttribute(name: string): string | null} | null;

/** 不接受文字输入的 input 类型：焦点在它们上面时 `/` 仍可用来聚焦搜索。 */
const NON_TEXT_INPUTS = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"]);

export function isEditableTarget(target: ShortcutTarget): boolean {
    if (!target) return false;
    const tag = target.tagName.toUpperCase();
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") return !NON_TEXT_INPUTS.has((target.getAttribute("type") ?? "text").toLowerCase());
    return target.isContentEditable || target.closest(".xterm") !== null;
}

/** 这次按键要不要把焦点挪到搜索框（`/` 或 `Ctrl+K / ⌘K`）。 */
export function wantsSearchFocus(event: ShortcutKey, target: ShortcutTarget): boolean {
    if (event.isComposing || event.defaultPrevented) return false;
    const slash = event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey;
    const commandK = event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
    if (!slash && !commandK) return false;
    if (isEditableTarget(target)) return false;
    return !(target?.closest("[role='dialog'], [role='alertdialog']"));
}

/** `Ctrl+\` 或 `⌘\` 展开/收起上下文次浮岛（即使焦点在普通输入框内也可触发，组字或模态弹窗或 xterm 内不抢）。 */
export function wantsSidebarToggle(event: ShortcutKey, target: ShortcutTarget): boolean {
    if (event.isComposing || event.defaultPrevented) return false;
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false;
    if (event.key !== "\\") return false;
    if (target?.closest(".xterm")) return false;
    return !(target?.closest("[role='dialog'], [role='alertdialog']"));
}

/**
 * `Esc` 收起浮层速览的侧栏。焦点在对话框、弹出层、菜单、下拉列表、可编辑处或 xterm 里时不处理：
 * 那里的 `Esc` 有自己的含义。
 */
export function wantsOverlayDismiss(event: ShortcutKey, target: ShortcutTarget): boolean {
    if (event.isComposing || event.defaultPrevented || event.key !== "Escape") return false;
    if (isEditableTarget(target)) return false;
    return !(target?.closest("[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']"));
}

/** `Ctrl+. / ⌘.` 或 `Ctrl+J / ⌘J` 聚焦蜂群总控台底部指挥条（与全局搜索 `Ctrl+K / ⌘K` 完全解耦零死锁）。 */
export function wantsSwarmCommandFocus(event: ShortcutKey, target: ShortcutTarget): boolean {
    if (event.isComposing || event.defaultPrevented) return false;
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false;
    const lower = event.key.toLowerCase();
    if (event.key !== "." && lower !== "j") return false;
    if (target?.closest(".xterm")) return false;
    return !(target?.closest("[role='dialog'], [role='alertdialog']"));
}
