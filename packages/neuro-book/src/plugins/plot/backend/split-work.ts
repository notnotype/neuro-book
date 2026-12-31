/** `nbook.plot/split-work` 的实现：拆粗纲那条流程（`split-flow.ts`）要读世界的两步，各取一份快照、在同一个同步段里算完。 */

import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";
import type {CanonReadView} from "@notnotype/nb-canon/schema";

import type {CanonProject} from "nbook/plugins/canon/shared/contracts";

import {checkAnswer} from "../core/split/answer";
import {splitPrompt} from "../core/split/material";
import type {plotSplitWorkContract} from "../shared/split";
import {fail, fitted} from "./results";

export function remoteSplitWork(canon: CanonProject): RemoteImplementation<typeof plotSplitWorkContract> {
    const onLine = async (input: {readonly chapter: string; readonly line: string}): Promise<CanonReadView | ReturnType<typeof fail>> => {
        const snapshot = await canon.snapshot();
        if ("code" in snapshot) return fail(snapshot.code);
        const {view} = snapshot;
        if (!view.chapters.includes(input.chapter)) return fail("chapter-not-found");
        const found = view.line === input.line ? view : view.onLine(input.line);
        return "code" in found ? fail(found.code) : found;
    };
    return {
        methods: {
            prompt: async (input) => {
                const view = await onLine(input);
                return "ok" in view ? view : fitted(splitPrompt(view, input));
            },
            check: async (input) => {
                const view = await onLine(input);
                return "ok" in view ? view : fitted(checkAnswer(view, input));
            },
        },
        events: {},
    };
}
