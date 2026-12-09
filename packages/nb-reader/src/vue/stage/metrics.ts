/**
 * 分页用的版心尺寸：由舞台容器的实际宽高换算出正文列宽与单页可用高度，纯函数。
 * 里面的常数是纸面内边距、页眉页脚与气泡轨道的像素账，改动纸面样式时要同步改这里，否则分页会偏高或偏窄。
 */

import {DESKTOP_SPREAD_PAPER_WIDTH_PX} from "../../layout";

export interface StageMetricsInput {
    readonly isMobile: boolean;
    readonly isSpread: boolean;
    readonly fontSize: number;
    /** 偏好里的正文列宽（桌面）。 */
    readonly measure: number;
    /** 分页体的内容区宽高；量不到时调用方先换成缺省值。 */
    readonly boxWidth: number;
    readonly boxHeight: number;
}

export interface StageMetrics {
    /** 块 HTML 的可用宽度，已扣除段评气泡轨道。 */
    readonly textWidth: number;
    readonly pageHeight: number;
}

/** 分页体左右各 56px 内边距。 */
const PAGED_BODY_SIDE_PADDING_PX = 56;
/** 纸面外壳与纸面之间留的 18px，保证列宽不贴边。 */
const PAPER_EDGE_SLACK_PX = 18;
/** 单页与对开纸面的最高值，更高的容器里纸面居中、上下留白。 */
const MAX_PAPER_HEIGHT_PX = 760;
/** 单页的上下内边距、页眉、页脚、页末呼吸与 8px 冗余合计；对开的账也折成这个数。 */
const PAPER_VERTICAL_CHROME_PX = 140;
/** 正文列最宽 41em，再宽行长太长。 */
const MAX_COLUMN_EM = 41;

export function computeStageMetrics(input: StageMetricsInput): StageMetrics {
    const gutter = input.isMobile ? 28 : 44;
    const maxEmWidth = input.fontSize * MAX_COLUMN_EM;
    const sidePadding = PAGED_BODY_SIDE_PADDING_PX * 2;

    if (input.isSpread) {
        const paperWidth = Math.min(DESKTOP_SPREAD_PAPER_WIDTH_PX, Math.max(880, input.boxWidth - sidePadding));
        // 两叶之间一条 3px 的装订线，每叶左右内边距合计 88。
        const halfInner = Math.floor((paperWidth - 3) / 2) - 88 - gutter;
        const paperHeight = Math.min(MAX_PAPER_HEIGHT_PX, Math.max(320, input.boxHeight - 76));
        return {textWidth: Math.max(240, Math.min(maxEmWidth, halfInner)), pageHeight: Math.max(220, paperHeight - PAPER_VERTICAL_CHROME_PX)};
    }

    if (input.isMobile) {
        // 手机纸面左右内边距 18 + 12；顶部安全留白 26、底部页码预留 40 加 8px 冗余。
        return {textWidth: Math.max(220, input.boxWidth - 30 - gutter), pageHeight: Math.max(240, input.boxHeight - 74)};
    }

    const shellWidth = Math.max(360, input.boxWidth - sidePadding);
    const trackWidth = Math.min(input.measure, shellWidth - PAPER_EDGE_SLACK_PX);
    const paperHeight = Math.min(MAX_PAPER_HEIGHT_PX, Math.max(320, input.boxHeight - 76));
    return {textWidth: Math.max(240, Math.min(maxEmWidth, trackWidth - gutter)), pageHeight: Math.max(220, paperHeight - PAPER_VERTICAL_CHROME_PX)};
}
