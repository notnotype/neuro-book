/** 撤回、重做这样的写入会把焦点所在的那一行拿掉，焦点随之掉到页面上，接着按的 Ctrl+Z 就没有人接。这时把它收回到这一块自己身上。 */

import {onBeforeUnmount, onMounted} from "vue";

/** 在组件的 `setup` 里调用；`root` 要能聚焦（`tabindex="-1"`）。作者自己点到别处的不管：那时原来的元素还在。 */
export function useKeepFocus(root: () => HTMLElement | null): void {
    let last: Element | null = null;
    const onFocusIn = (event: FocusEvent): void => {
        last = event.target instanceof Element && root()?.contains(event.target) === true ? event.target : null;
    };
    const observer = new MutationObserver(() => {
        if (last === null || last.isConnected) return;
        last = null;
        if (document.activeElement === null || document.activeElement === document.body) root()?.focus({preventScroll: true});
    });
    onMounted(() => {
        const at = root();
        if (at === null) return;
        document.addEventListener("focusin", onFocusIn);
        observer.observe(at, {childList: true, subtree: true});
    });
    onBeforeUnmount(() => {
        document.removeEventListener("focusin", onFocusIn);
        observer.disconnect();
    });
}
