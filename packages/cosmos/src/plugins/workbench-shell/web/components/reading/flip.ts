/** 精读弹层的展开起点：让弹层（居中、尺寸已知）看上去从来源卡片长出来。 */

import type {SourceRect} from "../../state/workbench";

/** 与 `ReadingSheet` 给 `ModalDialog` 的宽高一致。 */
export const SHEET_WIDTH = "min(92vw, 1280px)";
export const SHEET_HEIGHT = "min(88vh, 840px)";

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export function flipVariables(origin: SourceRect, viewport: {readonly width: number; readonly height: number}): Record<string, string> {
    const width = Math.min(viewport.width * 0.92, 1280);
    const height = Math.min(viewport.height * 0.88, 840);
    const scaleX = clamp(origin.width / width, 0.28, 0.92);
    const scaleY = clamp(origin.height / height, 0.24, 0.92);
    return {
        "--cosmos-flip-x": `${String(Math.round(origin.left + origin.width / 2 - viewport.width / 2))}px`,
        "--cosmos-flip-y": `${String(Math.round(origin.top + origin.height / 2 - viewport.height / 2))}px`,
        "--cosmos-flip-scale": `${scaleX.toFixed(3)}, ${scaleY.toFixed(3)}`,
    };
}
