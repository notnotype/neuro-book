/** `nbook.plot/record` 的实现：每次取一份快照，在同一个同步段里算完。 */

import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";
import type {CanonReadView} from "@notnotype/nb-canon/schema";

import type {CanonProject} from "nbook/plugins/canon/shared/contracts";

import {composeFollow, composeRecord, markedChapters} from "../core/record/compose";
import {recordPrompt} from "../core/record/material";
import type {plotRecordContract} from "../shared/record";
import {fail, fitted} from "./results";

/** 合同的类型里数组都可写；这里的结果刚算出来，没有别人拿着。 */
const mutable = <T extends object>(value: T) => value as {-readonly [K in keyof T]: T[K] extends readonly (infer Item)[] ? Item[] : T[K]};

export function remoteRecord(canon: CanonProject): RemoteImplementation<typeof plotRecordContract> {
    const on = async (chapter: string, text: string | null): Promise<CanonReadView | ReturnType<typeof fail>> => {
        const snapshot = await canon.snapshot();
        if ("code" in snapshot) return fail(snapshot.code);
        const {view} = snapshot;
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
                return "ok" in view ? view : fitted(mutable(composeRecord(view, input)));
            },
            follow: async ({text, ...input}) => {
                const view = await on(input.chapter, text);
                return "ok" in view ? view : fitted(mutable(composeFollow(view, input)));
            },
            marked: async () => {
                const snapshot = await canon.snapshot();
                if ("code" in snapshot) return fail(snapshot.code);
                const {view} = snapshot;
                return fitted({chapters: markedChapters(view).map((item) => ({...item, text: view.chapterTextDigest(item.chapter)}))});
            },
        },
        events: {},
    };
}
