/**
 * 键盘接线：判定规则在核心的 `resolveReaderKeyCommand`，这里只把浏览器事件换成它要的摘要、执行结果。
 * 监听挂在 `window` 上，只在外壳挂载期间注册，卸载时清掉。
 */

import {onBeforeUnmount, onMounted} from "vue";

import {resolveReaderKeyCommand} from "../../gestures";
import type {ReaderKeyCommand} from "../../gestures";
import type {ReadingMode} from "../../prefs";

/** 焦点在这些控件里时方向键与空格归控件自己（输入、单选组、滑块、列表、标签页），不翻页。 */
const KEY_EATING_SELECTOR = [
    "input",
    "textarea",
    "select",
    '[contenteditable=""]',
    '[contenteditable="true"]',
    '[role="textbox"]',
    '[role="combobox"]',
    '[role="spinbutton"]',
    '[role="slider"]',
    '[role="radio"]',
    '[role="radiogroup"]',
    '[role="tablist"]',
    '[role="tab"]',
    '[role="listbox"]',
    '[role="option"]',
    '[role="menu"]',
    '[role="menuitem"]',
].join(",");

function isKeyEatingTarget(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest(KEY_EATING_SELECTOR) !== null;
}

/**
 * 空格是这些控件的“激活”键：焦点在栏上的按钮、链接时，空格交给它们，不翻页。
 * 只让出空格：方向键与 PageUp、PageDown 对它们没有含义，点过目录按钮后焦点留在按钮上，这些键仍要能翻页。
 */
const SPACE_ACTIVATED_SELECTOR = ["button", "a[href]", "summary", '[role="button"]', '[role="switch"]', '[role="checkbox"]', '[role="link"]', '[role="menuitemcheckbox"]', '[role="menuitemradio"]'].join(",");

function isSpaceActivatedTarget(target: EventTarget | null): boolean {
    return target instanceof Element && target.closest(SPACE_ACTIVATED_SELECTOR) !== null;
}

/** 页面上有开着的对话框（例如宿主经 `login` 插槽放的登录框）：外壳不知道它，但它开着时按键不该翻页。 */
function hostDialogOpen(): boolean {
    return document.querySelector('[role="dialog"], [role="alertdialog"]') !== null;
}

export function useReaderKeys(options: {
    readonly mode: () => ReadingMode;
    /** 外壳自己的面板（目录、进度、设置、评论）开着。 */
    readonly overlayOpen: () => boolean;
    readonly listenBarOpen: () => boolean;
    readonly barsOpen: () => boolean;
    readonly run: (command: Exclude<ReaderKeyCommand, "none">) => void;
}): void {
    function onKeydown(event: KeyboardEvent): void {
        if ((event.key === " " || event.code === "Space") && isSpaceActivatedTarget(event.target)) return;
        const command = resolveReaderKeyCommand(
            {
                key: event.key,
                code: event.code,
                altKey: event.altKey,
                ctrlKey: event.ctrlKey,
                metaKey: event.metaKey,
                shiftKey: event.shiftKey,
                // 输入法组字时部分浏览器只给 keyCode 229，`isComposing` 为假。
                isComposing: event.isComposing || event.keyCode === 229,
                defaultPrevented: event.defaultPrevented,
                isEditableTarget: isKeyEatingTarget(event.target),
            },
            {mode: options.mode(), overlayOpen: options.overlayOpen() || hostDialogOpen(), listenBarOpen: options.listenBarOpen(), barsOpen: options.barsOpen()},
        );
        if (command === "none") return;
        event.preventDefault();
        options.run(command);
    }

    onMounted(() => window.addEventListener("keydown", onKeydown));
    onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
}
