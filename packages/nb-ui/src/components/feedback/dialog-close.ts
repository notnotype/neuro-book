/**
 * `ModalDialog` 与 `FloatingWindow` 共用的关闭、确认与焦点处理（合同见 docs/ui-development-spec.md 的“浮层的打开与关闭”）。
 *
 * 关闭先发 `request-close`，`closeOnRequest` 为真时随即发 `update:open(false)`；宿主要自己决定（守卫）时传
 * `:close-on-request="false"`。`dirty` 为真时不立刻关，先打开放弃确认，选“放弃”才发 `update:open(false)`；
 * 两个都给时以 `closeOnRequest` 为准（宿主已经接手）。行为不随宿主挂了哪些监听变化。确认按钮只发 `confirm`。
 * reka 自己的外部点击与 Escape 关闭都拦下，由这里判定后发出。
 */
import {nextTick, onScopeDispose, ref, watch} from "vue";
import {devWarn} from "../../dev-warn";
import {useCloseHandoff} from "./close-handoff";

export type DialogCloseOptions<Reason extends string> = {
    readonly open: () => boolean;
    readonly busy: () => boolean;
    readonly closeOnRequest: () => boolean;
    readonly closeOnEsc: () => boolean;
    /** 有没保存的改动：为真时关闭请求先走放弃确认。`undefined` 与 `false` 在这里一样，区别只在开发构建的提醒。 */
    readonly dirty: () => boolean | undefined;
    /**
     * Escape 只在焦点在外框里时处理（浮动窗口）：reka 在 window 上冒泡阶段监听，不看焦点，不加这条时页面上任何地方按
     * Escape 都会关掉最上层的窗口。焦点不在里面时既不请求关闭，也不拦下这次按键，页面自己的 Escape 照常工作。
     */
    readonly escapeNeedsFocusInside: boolean;
    /** 组件名，只用在开发构建的提醒里。 */
    readonly name: string;
    readonly initialFocus: () => string | undefined;
    /** 外框元素：初始焦点在它里面找，找不到时聚焦它。 */
    readonly panel: {readonly value: HTMLElement | null};
    readonly emitRequest: (reason: Reason | "escape") => void;
    readonly emitOpen: (value: boolean) => void;
    readonly emitConfirm: () => void;
    readonly emitClosed: () => void;
};

export function useDialogClose<Reason extends string>(options: DialogCloseOptions<Reason>) {
    /** 放弃确认开着没有。它是叠在本框之上的一层模态，由组件自己画（见 ModalDialog.vue、FloatingWindow.vue）。 */
    const discardOpen = ref(false);
    /**
     * 放弃确认第一次要用时才挂上：它自己建在 ModalDialog 上，常驻的话每个框都带一个、而它里面的 ModalDialog 又带一个，
     * 一层套一层挂不完。挂上之后不再卸，留着它的退场动画与 `closed`。
     */
    const discardMounted = ref(false);
    /** 打开放弃确认之前焦点在框里的哪个元素：选“继续编辑”后还回去（确认框没有触发器，自己不归还焦点）。 */
    let focusBeforeDiscard: HTMLElement | null = null;
    /** 这次放弃确认是不是以“放弃”结束；是的话框也在关，焦点交给框自己的关闭流程。 */
    let discarded = false;
    let warnedMissingDirty = false;
    /**
     * `confirmDiscard` 正在等的答复。这一问不是关闭：选“放弃”时框不关，答复交给宿主去换内容；选“继续编辑”、
     * 宿主关了框或组件卸载时答“不换”。
     */
    let discardWaiter: ((discarded: boolean) => void) | null = null;
    const answerDiscard = (discarded: boolean): void => {
        const waiter = discardWaiter;
        discardWaiter = null;
        waiter?.(discarded);
    };

    // 放弃确认开着时宿主自己把框关了：确认跟着收掉，下次打开不会带着它。
    watch(options.open, (open) => {
        if (!open) discardOpen.value = false;
    });
    // 放弃确认收起而不是因为“放弃”（继续编辑、Esc、框关了）：等着的宿主得到“不换”。
    watch(discardOpen, (open) => {
        if (!open) answerDiscard(false);
    });
    onScopeDispose(() => answerDiscard(false));
    // 面板挂上之后再看里面有没有输入：reka 的传送层比组件晚一拍挂载，打开的那一刻面板还不在。
    watch(() => (options.open() ? options.panel.value : null), (panel) => {
        if (panel !== null) void nextTick(warnIfInputsWithoutDirty);
    }, {immediate: true, flush: "post"});

    /**
     * 框里有输入、调用方却没说有没有改动：开发构建提醒一次（每个实例一次）。显式传 `false` 表示调用方想过了，不提醒。
     * 机检只看得到同一个模板里的输入，输入在子组件里时靠这里兜底（规范“4.2 同类零件的分工”）。
     */
    function warnIfInputsWithoutDirty(): void {
        if (warnedMissingDirty || options.dirty() !== undefined) return;
        const panel = options.panel.value;
        if (panel === null || panel.querySelector("input, textarea, select, [contenteditable='true']") === null) return;
        warnedMissingDirty = true;
        devWarn(`${options.name} 里有输入控件，但没有传 dirty：填到一半关掉会直接丢掉内容。有改动时传 :dirty="true"，确实不需要时显式传 :dirty="false"。`);
    }

    function openDiscard(): void {
        const active = document.activeElement;
        focusBeforeDiscard = active instanceof HTMLElement && options.panel.value?.contains(active) === true ? active : null;
        discarded = false;
        discardMounted.value = true;
        discardOpen.value = true;
    }

    function requestClose(reason: Reason | "escape"): void {
        if (options.busy()) return;
        options.emitRequest(reason);
        if (!options.closeOnRequest()) return;
        if (options.dirty() === true) {
            openDiscard();
            return;
        }
        options.emitOpen(false);
    }

    /**
     * 宿主换对象之前问一句（只用一个窗口编辑几个对象时）：没有改动直接答“可以换”；有改动时弹同一个放弃确认，
     * 选“放弃”答“可以换”、框不关，选“继续编辑”答“不换”。已经在问的时候再问，答“不换”。
     */
    function confirmDiscard(): Promise<boolean> {
        if (!options.open() || options.dirty() !== true) return Promise.resolve(true);
        if (discardOpen.value) return Promise.resolve(false);
        openDiscard();
        return new Promise((resolve) => {
            discardWaiter = resolve;
        });
    }

    /** 放弃确认里选了“放弃”：宿主在等（换对象）时把答复交给它、框不关；否则是关闭请求，关掉框。 */
    function discard(): void {
        discarded = true;
        if (discardWaiter !== null) {
            const waiter = discardWaiter;
            discardWaiter = null;
            discardOpen.value = false;
            waiter(true);
            return;
        }
        discardOpen.value = false;
        options.emitOpen(false);
    }

    /** 放弃确认关完了（`closed`）：选的是“继续编辑”时，焦点回到打开确认之前的位置。 */
    function onDiscardClosed(): void {
        const target = focusBeforeDiscard;
        focusBeforeDiscard = null;
        if (!discarded && options.open() && target?.isConnected === true) target.focus({preventScroll: true});
    }

    function confirm(): void {
        if (options.busy()) return;
        options.emitConfirm();
    }

    const handoff = useCloseHandoff(options.open);

    /** `closed`：内容卸载完、焦点栈释放之后才发（见 close-handoff.ts）。 */
    function onCloseAutoFocus(): void {
        handoff.schedule(options.emitClosed);
    }

    /** reka 想自己关（外部点击、Escape）都已在这里拦掉；外部点击由宿主自己判定（模态看遮罩，窗口不关）。 */
    function preventDismiss(event: Event): void {
        event.preventDefault();
    }

    /**
     * Escape：只有最上层收得到（reka 判定）。reka 在 window 上冒泡阶段监听，内层控件已经处理过（`.prevent`）的、
     * 输入法正在组字时按的，都不算关闭。
     */
    function onEscapeKeyDown(event: KeyboardEvent): void {
        if (options.escapeNeedsFocusInside && !focusInside()) return;
        const handled = event.defaultPrevented || event.isComposing || event.keyCode === 229;
        event.preventDefault();
        if (!handled && options.closeOnEsc()) requestClose("escape");
    }

    function focusInside(): boolean {
        const active = document.activeElement;
        return active !== null && options.panel.value?.contains(active) === true;
    }

    function onOpenAutoFocus(event: Event): void {
        const selector = options.initialFocus();
        if (selector === undefined) return;
        event.preventDefault();
        const element = options.panel.value;
        (element?.querySelector<HTMLElement>(selector) ?? element)?.focus({preventScroll: true});
    }

    return {requestClose, confirmDiscard, confirm, discardOpen, discardMounted, discard, onDiscardClosed, onCloseAutoFocus, preventDismiss, onEscapeKeyDown, onOpenAutoFocus};
}
