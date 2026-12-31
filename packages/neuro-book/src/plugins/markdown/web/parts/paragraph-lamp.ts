/**
 * “只亮当前段”垫在那一段底下的柔光（`MarkdownControl.md` 的“禅模式”）：量那一段在哪、多高，画在字下面一层。灯随光标滑到下一段，
 * 写着写着多出一行时跟着长高。关掉时停在原处淡出，不缩成一条。
 */

import {onBeforeUnmount, shallowRef, watch} from "vue";
import type {Ref, ShallowRef} from "vue";

import {PARAGRAPH_HERE_CLASS} from "@notnotype/nb-markdown/editor";

/** 光比那一段上下各多出这么高。 */
const REACH = 46;

export interface ParagraphLampOptions {
    readonly on: () => boolean;
    /** 正文或选区变一次加一。 */
    readonly version: Readonly<Ref<number>>;
    /** 柔光所在的那层，`top` 从它的上边量起。 */
    readonly box: Readonly<Ref<HTMLElement | null>>;
    readonly paper: Readonly<Ref<HTMLElement | null>>;
    readonly prose: () => HTMLElement | null;
}

export interface Lamp {
    readonly top: number;
    readonly height: number;
}

export function useParagraphLamp(options: ParagraphLampOptions): {readonly lamp: Readonly<ShallowRef<Lamp>>; readonly lit: Readonly<ShallowRef<boolean>>} {
    const lamp = shallowRef<Lamp>({top: 0, height: 0});
    const lit = shallowRef(false);

    function place(): void {
        const here = options.on() ? options.prose()?.querySelector<HTMLElement>(`:scope > .${PARAGRAPH_HERE_CLASS}`) : null;
        const {box} = options;
        if (here === null || here === undefined || box.value === null) {
            lit.value = false;
            return;
        }
        lit.value = true;
        const next = {top: Math.round(here.getBoundingClientRect().top - box.value.getBoundingClientRect().top) - REACH, height: here.offsetHeight + REACH * 2};
        if (lamp.value.top !== next.top || lamp.value.height !== next.height) lamp.value = next;
    }

    watch([options.on, options.version, options.box], place, {flush: "post"});
    // 换纸宽、改字号、插图读完：段落换了地方，正文与选区都没变。
    let observer: ResizeObserver | null = null;
    watch([options.on, options.paper] as const, ([on, paper]) => {
        observer?.disconnect();
        observer = null;
        if (!on || paper === null || typeof ResizeObserver !== "function") return;
        observer = new ResizeObserver(place);
        observer.observe(paper);
    }, {flush: "post", immediate: true});
    onBeforeUnmount(() => observer?.disconnect());

    return {lamp, lit};
}
