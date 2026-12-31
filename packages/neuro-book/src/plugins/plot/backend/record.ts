/** `nbook.plot/record` 的实现：每次取一份快照，在同一个同步段里算完。 */

import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";
import type {CanonReadView} from "@notnotype/nb-canon/schema";

import type {CanonProject} from "nbook/plugins/canon/shared/contracts";

import {composeFollow, composeRecord} from "../core/record/compose";
import {recordPrompt} from "../core/record/material";
import type {plotRecordContract, RecordComposed} from "../shared/record";
import {fail, fitted} from "./results";

export function remoteRecord(canon: CanonProject): RemoteImplementation<typeof plotRecordContract> {
    const on = async (chapter: string | null, text: string | null): Promise<CanonReadView | ReturnType<typeof fail>> => {
        const snapshot = await canon.snapshot();
        if ("code" in snapshot) return fail(snapshot.code);
        const {view} = snapshot;
        if (chapter === null) return view;
        if (!view.chapters.includes(chapter)) return fail("chapter-not-found");
        return text !== null && view.chapterTextDigest(chapter) !== text ? fail("stale-text") : view;
    };
    return {
        methods: {
            prompt: async ({chapter, text}) => {
                const view = await on(chapter, text);
                return "ok" in view ? view : fitted(recordPrompt(view, chapter));
            },
            compose: async ({text, ...input}) => {
                const view = await on(input.chapter, text);
                return "ok" in view ? view : fitted(composeRecord(view, input) as {-readonly [K in keyof RecordComposed]: RecordComposed[K] extends readonly (infer T)[] ? T[] : RecordComposed[K]});
            },
            follow: async ({text, ...input}) => {
                const view = await on(input.chapter, text);
                return "ok" in view ? view : fitted({request: composeFollow(view, input)});
            },
        },
        events: {},
    };
}
