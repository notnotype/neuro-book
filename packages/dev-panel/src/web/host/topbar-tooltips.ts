import {nextTick, onBeforeUnmount, onMounted, ref, type Ref} from "vue";

/**
 * 顶栏按钮提示行为控制（t27）：
 * - 鼠标点过按钮或指针移出顶栏（含直接向下移进跨域 iframe 时外层 document 收不到 pointermove）后，
 *   先向触发按钮派发 `pointerleave` 清掉 Reka Tooltip 排上的 300ms 延迟计时器，再把 `suppressed` 脉冲一帧关闭已打开的提示；
 * - 鼠标点击不触发弹窗的动作按钮后释放鼠标焦点，避免移开鼠标后提示滞留；
 * - 键盘聚焦（`:focus-visible`、Tab、方向键、回车/空格）时完整保留提示，且正常悬停其他按钮零延迟阻塞。
 */
export function useTopbarTooltips(containerRef: Ref<HTMLElement | null>) {
    const suppressed = ref(false);
    let modality: "pointer" | "keyboard" = "pointer";
    let lastEnteredButton: HTMLElement | null = null;

    function hasKeyboardFocus(): boolean {
        const el = containerRef.value;
        if (!el) return false;
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || !el.contains(active)) return false;
        try {
            return active.matches(":focus-visible");
        } catch {
            return modality === "keyboard";
        }
    }

    function clearPendingHoverTimer(target?: HTMLElement | null): void {
        const candidates = new Set<HTMLElement>();
        if (target) candidates.add(target);
        if (lastEnteredButton) candidates.add(lastEnteredButton);
        const el = containerRef.value;
        if (el) {
            for (const btn of el.querySelectorAll<HTMLElement>("[data-grace-area-trigger]")) {
                candidates.add(btn);
            }
        }
        for (const node of candidates) {
            try {
                node.dispatchEvent(new PointerEvent("pointerleave", {bubbles: false}));
            } catch {
                node.dispatchEvent(new Event("pointerleave", {bubbles: false}));
            }
        }
        lastEnteredButton = null;
    }

    function dismissNow(target?: HTMLElement | null): void {
        if (hasKeyboardFocus()) return;
        clearPendingHoverTimer(target);
        suppressed.value = true;
        void nextTick(() => {
            suppressed.value = false;
        });
    }

    function onWindowKeydown(event: KeyboardEvent): void {
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        if (event.key === "Tab" || event.key === "Enter" || event.key === " " || event.key.startsWith("Arrow")) {
            modality = "keyboard";
        }
    }

    function onWindowPointerDown(event: PointerEvent): void {
        if (event.pointerType !== "") modality = "pointer";
    }

    function onHeaderPointerOver(event: PointerEvent): void {
        const target = event.target instanceof Element ? event.target.closest<HTMLElement>("button, [role='button']") : null;
        if (target && containerRef.value?.contains(target)) {
            lastEnteredButton = target;
        }
    }

    function onHeaderClick(event: MouseEvent): void {
        // detail === 0 表示键盘触发（Enter/Space），保留焦点与提示。
        if (event.detail === 0) return;
        modality = "pointer";
        const target = event.target instanceof Element ? event.target.closest<HTMLElement>("button, [role='button']") : null;
        if (!target || !containerRef.value?.contains(target)) return;
        // 触发浮层（Popover / DropdownMenu）的按钮由浮层自己管焦点；其余直接按钮在鼠标点完后释放鼠标焦点并收起提示。
        if (!target.hasAttribute("aria-haspopup")) {
            target.blur();
            dismissNow(target);
        }
    }

    function onHeaderPointerLeave(): void {
        dismissNow();
    }

    function onHeaderFocusIn(event: FocusEvent): void {
        // 鼠标打开的 Popover / Dropdown 关闭后把焦点还给触发器时，不是键盘聚焦，不弹出提示。
        if (modality !== "pointer") return;
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (!target || !containerRef.value?.contains(target)) return;
        let focusVisible = false;
        try {
            focusVisible = target.matches(":focus-visible");
        } catch {
            focusVisible = false;
        }
        if (!focusVisible) dismissNow(target);
    }

    onMounted(() => {
        window.addEventListener("keydown", onWindowKeydown, true);
        window.addEventListener("pointerdown", onWindowPointerDown, true);
    });
    onBeforeUnmount(() => {
        window.removeEventListener("keydown", onWindowKeydown, true);
        window.removeEventListener("pointerdown", onWindowPointerDown, true);
    });

    return {
        suppressed,
        onHeaderClick,
        onHeaderPointerOver,
        onHeaderPointerLeave,
        onHeaderFocusIn,
    };
}
