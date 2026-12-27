/**
 * 面包屑放不下时收哪几段（docs/specs/workbench/editor.md 输出 60）：整段收起，不截断。先收中间的段、原处写一个“…”，再只留最后
 * 一段，再放不下就整条不显示。两种面包屑（文件、页面）共用。
 *
 * 和排版条同一行时（`[data-crumb-room]` 那一行里有 `[data-editor-toolbar-slot]`），排版条自己会把按钮收进“⋯”，所以它只保底
 * `TOOLBAR_KEEP`，余下的都算面包屑的；一段都放不下时不占位置，全让给排版条。放不放得下只看整行的宽和有没有排版条，不看两边此刻
 * 各分到多少，不会来回跳。
 *
 * 档位写在 `nav` 的 `data-crumb-fit` 上，哪段在哪一档看得见由 `crumb-fit.css` 决定。量的时候直接改这个属性、逐档量实际宽度，不经
 * Vue 重渲染：`ResizeObserver` 的回调里就定下来，这一帧画出来的已经是收好的，拖宽窄时看不到半截字。
 */

import {onBeforeUnmount, ref, watch} from "vue";
import type {Ref} from "vue";

import "./crumb-fit.css";

const FITS = ["all", "ends", "last", "none"] as const;
export type CrumbFit = (typeof FITS)[number];

export interface CrumbFitOptions {
    readonly nav: Readonly<Ref<HTMLElement | null>>;
    /** 各段的文字；变了就重新量。 */
    readonly content: () => string;
    /** 换了档位之后（DOM 已是新的一档）：收起来的段里有焦点、开着下拉时由组件收拾。 */
    readonly changed: () => void;
}

/** 排版条留到“撤销、段落、粗斜体、颜色”都还在的宽度。 */
const TOOLBAR_KEEP = 400;

/** 面包屑最多能占多宽。没有放进编辑组（Lab、测试）时就是它自己的宽。 */
function roomOf(nav: HTMLElement): number {
    const line = nav.closest<HTMLElement>("[data-crumb-room]");
    if (line === null) return nav.clientWidth;
    const toolbar = line.querySelector<HTMLElement>("[data-editor-toolbar-slot]");
    return line.clientWidth - (toolbar !== null && toolbar.childElementCount > 0 ? TOOLBAR_KEEP : 0);
}

/** `nav` 的第一个子元素是各段所在的一行，宽度随内容（`max-content`）。 */
export function useCrumbFit(options: CrumbFitOptions): Readonly<Ref<CrumbFit>> {
    const fit = ref<CrumbFit>("all");
    const measure = (): void => {
        const nav = options.nav.value;
        const row = nav?.firstElementChild;
        if (!nav || !(row instanceof HTMLElement)) return;
        const room = roomOf(nav);
        // 还没排版（所在的标签没显示）：量不到，留着原来的，显示时观察器会再叫一次。
        if (room === 0) return;
        const next = FITS.find((level) => {
            nav.dataset.crumbFit = level;
            const style = getComputedStyle(nav);
            return row.offsetWidth + Number.parseFloat(style.paddingLeft) + Number.parseFloat(style.paddingRight) <= room;
        }) ?? "none";
        nav.dataset.crumbFit = next;
        if (next === fit.value) return;
        fit.value = next;
        options.changed();
    };

    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    watch(options.nav, (nav, _previous, onCleanup) => {
        if (nav === null) return;
        // 有 `ResizeObserver` 时不在这里量：`observe` 会在这一帧绘制前自己回调一次。这里同步量要在 Vue 改到一半时强制算样式与排版
        // （切场景挂载编辑组时，一次就是几百上千个元素）。
        if (observer === null) measure();
        // 排版条晚到、收走时整行的宽不变，所以也看它的槽。
        const line = nav.closest<HTMLElement>("[data-crumb-room]");
        const watched = line === null ? [nav] : [line, ...line.querySelectorAll<HTMLElement>("[data-editor-toolbar-slot]")];
        for (const element of watched) observer?.observe(element);
        onCleanup(() => watched.forEach((element) => observer?.unobserve(element)));
    }, {flush: "post", immediate: true});
    watch(options.content, measure, {flush: "post"});
    // 字体晚到时字宽会变，行宽不变，观察器不会叫。字体早就装好的不用补量。
    const fonts = globalThis.document?.fonts;
    if (fonts !== undefined && fonts.status !== "loaded") void fonts.ready.then(measure);
    onBeforeUnmount(() => observer?.disconnect());
    return fit;
}
