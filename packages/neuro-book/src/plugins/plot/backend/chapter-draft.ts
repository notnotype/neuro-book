/**
 * `nbook.plot/chapter-draft` 的实现：每章一条项目记录，读写都直接走存储，不留内存副本，也不进 `PlotStore` 的数据版本。
 * 版本就是存储的 revision：条件保存由存储判，两个带同一版本的写入恰好一个成功。
 */

import {createHash} from "node:crypto";

import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";

import {defineRecord} from "nbook/shared/storage";
import type {StorageService} from "nbook/shared/storage";

import {ChapterDraftSchema, EMPTY_CHAPTER_DRAFT, plotChapterDraftContract} from "../shared/chapter-draft";
import {fail} from "./results";

const DRAFT_RECORD = defineRecord({key: "plot-chapter-draft", scope: "project", locality: "shared", version: 1, keyed: true, maxBytes: 1024 * 1024, schema: ChapterDraftSchema});

/** 资源 id 只收小写字母、数字与几个符号，比章 id 窄。 */
const resourceOf = (chapter: string): string => createHash("sha256").update(chapter).digest("hex").slice(0, 40);

export function remoteChapterDraft(storage: StorageService): RemoteImplementation<typeof plotChapterDraftContract> {
    return {
        methods: {
            read: async ({chapter}) => {
                const opened = await storage.open(DRAFT_RECORD, resourceOf(chapter));
                if (!opened.ok) return fail(opened.code);
                const snapshot = await opened.handle.read();
                if (snapshot.status === "missing") return {ok: true, value: {version: snapshot.revision, draft: EMPTY_CHAPTER_DRAFT}};
                if (snapshot.status === "ok") return {ok: true, value: {version: snapshot.revision, draft: snapshot.value}};
                // 坏了的记录照实说读不出来：当成空的，下一次存就把作者的字盖掉了。
                return fail(snapshot.status === "error" ? snapshot.code : snapshot.status);
            },
            put: async ({chapter, base, patch}) => {
                const opened = await storage.open(DRAFT_RECORD, resourceOf(chapter));
                if (!opened.ok) return fail(opened.code);
                const snapshot = await opened.handle.read();
                if (snapshot.status !== "missing" && snapshot.status !== "ok") return fail(snapshot.status === "error" ? snapshot.code : snapshot.status);
                if (snapshot.revision !== base) return fail("draft-conflict");
                const saved = await opened.handle.save({...(snapshot.status === "ok" ? snapshot.value : EMPTY_CHAPTER_DRAFT), ...patch}, {expect: base});
                if (!saved.ok) return fail(saved.code === "conflict" ? "draft-conflict" : saved.code);
                return {ok: true, value: {version: saved.revision}};
            },
        },
        events: {},
    };
}
