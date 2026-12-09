/**
 * 把块放进离屏测量层、读出真实高度，供 `paginateBlocks` 装页。
 *
 * 为什么分批：长章有上千个块，一次性把它们全部挂进测量层并读高度，会在一帧里完成建 DOM、排版与强制回流，
 * 主线程卡住几百毫秒到数秒，期间翻页键与滚动都没有响应。这里每批只挂一小批块，读完高度就换下一批，批与批之间让出一帧，
 * 每批的块数按上一批的耗时调整（目标是单批不超过一帧的一半），所以慢机器上批更小、快机器上批更大。
 * 测量层里同一时刻最多只有一批块，DOM 不会随章长累积。
 *
 * 每次测量带一个会话号；换章、排版参数变化、卸载时旧会话作废，旧会话在下一个等待点返回 `null`，调用方丢弃结果。
 */

import {nextTick, ref} from "vue";
import type {Ref} from "vue";

import type {ReaderBlock} from "../../source";

/** 测量层暴露给测量器的两个元素。 */
export interface MeasureLayerHandle {
    readonly host: HTMLElement | null;
    readonly folio: HTMLElement | null;
    readonly tail: HTMLElement | null;
}

export interface BlockMeasurement {
    /** 与传入的块一一对应的高度。 */
    readonly heights: readonly number[];
    /** 章扉的高度，已含它与首块之间的间距。 */
    readonly folioHeightPx: number;
    /** 末页收尾区的高度，已含它与正文之间的外边距。 */
    readonly tailHeightPx: number;
}

const INITIAL_BATCH = 48;
const MIN_BATCH = 12;
const MAX_BATCH = 256;
const BATCH_BUDGET_MS = 8;
/** 章扉与首块之间的间距，与紧凑章扉的下边距一致。 */
const FOLIO_GAP_PX = 24;
/** 量不到章扉时的估计值（没有测量层元素时才会用到）。 */
const FALLBACK_FOLIO_PX = 120;
/** 量不到收尾区时的估计值：一行按钮加分隔线与外边距。 */
const FALLBACK_TAIL_PX = 96;

function nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export function useBlockMeasurer(layer: Ref<MeasureLayerHandle | null>) {
    /** 测量层此刻挂出的块下标范围 `[renderedFrom, renderedTo)`，测量层只渲染这一批。 */
    const renderedFrom = ref(0);
    const renderedTo = ref(0);
    const widthPx = ref(0);
    let session = 0;

    /** 作废进行中的测量并清空测量层。 */
    function cancel(): void {
        session += 1;
        renderedFrom.value = 0;
        renderedTo.value = 0;
    }

    /**
     * 在 `textWidth` 宽度下量出所有块、章扉与末页收尾区的高度。被新的测量或 `cancel` 打断时返回 `null`。
     */
    async function measure(blocks: readonly ReaderBlock[], textWidth: number): Promise<BlockMeasurement | null> {
        session += 1;
        const mine = session;
        renderedFrom.value = 0;
        renderedTo.value = 0;
        widthPx.value = textWidth;
        await nextTick();
        if (mine !== session) return null;

        const folioEl = layer.value?.folio ?? null;
        const folioHeightPx = folioEl ? Math.ceil(folioEl.getBoundingClientRect().height) + FOLIO_GAP_PX : FALLBACK_FOLIO_PX;

        const tailEl = layer.value?.tail ?? null;
        const tailHeightPx = tailEl ? Math.ceil(tailEl.getBoundingClientRect().height) : FALLBACK_TAIL_PX;

        const heights: number[] = new Array<number>(blocks.length).fill(0);
        let batch = INITIAL_BATCH;
        let from = 0;
        while (from < blocks.length) {
            const to = Math.min(blocks.length, from + batch);
            const startedAt = performance.now();
            renderedFrom.value = from;
            renderedTo.value = to;
            await nextTick();
            if (mine !== session) return null;
            const host = layer.value?.host ?? null;
            if (!host) return null;
            const nodes = host.querySelectorAll<HTMLElement>("[data-measure-idx]");
            for (const node of nodes) {
                const index = Number(node.dataset.measureIdx ?? "-1");
                if (index >= from && index < to) heights[index] = Math.ceil(node.getBoundingClientRect().height);
            }
            const spent = performance.now() - startedAt;
            batch = spent > BATCH_BUDGET_MS ? Math.max(MIN_BATCH, Math.floor(batch / 2)) : Math.min(MAX_BATCH, batch * 2);
            from = to;
            if (from < blocks.length) {
                await nextFrame();
                if (mine !== session) return null;
            }
        }
        if (mine !== session) return null;
        // 量完立刻清空，测量层不留着上千个节点。
        renderedFrom.value = 0;
        renderedTo.value = 0;
        return {heights, folioHeightPx, tailHeightPx};
    }

    return {renderedFrom, renderedTo, widthPx, measure, cancel};
}
