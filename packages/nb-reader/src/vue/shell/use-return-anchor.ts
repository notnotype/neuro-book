/**
 * “回到刚才的位置”：跳转（目录换章、拖进度、上下章按钮）前记下当前位置，一段时间内给读者一个回去的入口。
 * 拖动进度是连续的一串变化，只在这一串的第一下记位置，否则回去回到的是拖动途中的某一点（`beginScrub`）。
 */

import {onBeforeUnmount, shallowRef} from "vue";
import type {ShallowRef} from "vue";

import {JUMP_RETURN_TIMEOUT_MS} from "../../layout";
import type {ReaderJumpAnchor} from "../types";

/** 一串拖动里，停手多久就算这串结束；之后再拖是新的一串，重新记位置。 */
const SCRUB_IDLE_MS = 1200;

export interface ReturnAnchorApi {
    readonly anchor: ShallowRef<ReaderJumpAnchor | null>;
    /** 记下当前位置并重新计时；没有可记的位置（没有章）时不动。 */
    record(): void;
    beginScrub(): void;
    clear(): void;
}

export function useReturnAnchor(snapshot: () => ReaderJumpAnchor | null): ReturnAnchorApi {
    const anchor = shallowRef<ReaderJumpAnchor | null>(null);
    let expiry: ReturnType<typeof setTimeout> | null = null;
    let scrubbing = false;
    let scrubIdle: ReturnType<typeof setTimeout> | null = null;

    function record(): void {
        const next = snapshot();
        if (next === null) return;
        anchor.value = next;
        if (expiry !== null) clearTimeout(expiry);
        expiry = setTimeout(() => {
            expiry = null;
            anchor.value = null;
        }, JUMP_RETURN_TIMEOUT_MS);
    }

    function clear(): void {
        if (expiry !== null) clearTimeout(expiry);
        expiry = null;
        anchor.value = null;
        scrubbing = false;
    }

    function beginScrub(): void {
        if (!scrubbing) {
            record();
            scrubbing = true;
        }
        if (scrubIdle !== null) clearTimeout(scrubIdle);
        scrubIdle = setTimeout(() => {
            scrubbing = false;
            scrubIdle = null;
        }, SCRUB_IDLE_MS);
    }

    onBeforeUnmount(() => {
        if (expiry !== null) clearTimeout(expiry);
        if (scrubIdle !== null) clearTimeout(scrubIdle);
    });

    return {anchor, record, beginScrub, clear};
}
