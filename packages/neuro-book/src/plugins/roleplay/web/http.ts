/** 扮演路由的浏览器一侧（`roleplay/backend/routes.ts`）：交出文件字节、拿回检查报告，以及取卡带来的网页。 */

import {frontendUrl, ROLEPLAY_ROUTE_PREFIX} from "../shared/contracts";
import type {ImportAnswer} from "../shared/contracts";

/** 选好以后又被移走的文件，读它时 fetch 失败：和连不上服务分开说。 */
const unreadable = (error: unknown): boolean => ["NotReadableError", "NotFoundError"].includes(String((error as {name?: unknown} | null)?.name));

export type CardFile = Blob & {readonly name: string};
export type ReadCardFile = (file: CardFile, signal: AbortSignal) => Promise<ImportAnswer | {readonly ok: false; readonly code: "file-unreadable" | "aborted"; readonly detail: string}>;

export const readCardFile: ReadCardFile = async (file, signal) => {
    try {
        const response = await fetch(`${ROLEPLAY_ROUTE_PREFIX}/import?name=${encodeURIComponent(file.name)}`, {method: "POST", body: file, signal});
        return (await response.json()) as ImportAnswer;
    } catch (error) {
        if (signal.aborted) return {ok: false, code: "aborted", detail: ""};
        return {ok: false, code: unreadable(error) ? "file-unreadable" : "unavailable", detail: ""};
    }
};

/** 卡带来的整页文字，交给沙箱运行；取不到是 null。 */
export async function readCardFrontend(card: string, signal: AbortSignal): Promise<string | null> {
    try {
        const response = await fetch(frontendUrl(card), {signal});
        return response.ok ? await response.text() : null;
    } catch {
        return null;
    }
}
