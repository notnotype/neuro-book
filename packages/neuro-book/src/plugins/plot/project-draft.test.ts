import {expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";
import {Type} from "typebox";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {createPartitionOwner} from "nbook/plugins/storage/backend/owner";
import {createPartition} from "nbook/plugins/storage/backend/partition";
import {createStorageFacade} from "nbook/plugins/storage/shared/facade";
import {defineRecord} from "nbook/shared/storage";
import {createProjectDraft} from "./web/project-draft";

test("连续输入在离开时只发布最后一版；保存失败后可修改本地草稿并重试", async () => {
    const root = await createTestTmpRoot("neuro-book-plot", "draft");
    const owner = createPartitionOwner(createPartition({path: join(root, "project.sqlite")}), "project", () => undefined);
    const consumer = {instanceId: "window", location: "browser", client: "window", plugin: "nbook.plot", entry: "browser", generation: 1, via: null} as const;
    const facade = createStorageFacade(consumer, {project: () => owner.route(consumer), user: () => ({ok: false, code: "no-project", detail: "作品草稿"})});
    const record = defineRecord({key: "note", scope: "project", locality: "shared", version: 1, maxBytes: 48, schema: Type.Object({text: Type.String()})});
    try {
        const opened = await facade.service.open(record);
        if (!opened.ok) throw new Error(opened.code);
        const published: string[] = [];
        const subscription = await opened.handle.subscribe(snapshot => {
            if (snapshot.status === "ok") published.push(snapshot.value.text);
        });
        if (!subscription.ok) throw new Error(subscription.code);
        const draft = createProjectDraft(facade.service, record, () => ({text: ""}), () => true);
        await waitUntil("草稿可写", () => draft.status.value === "ready");
        for (const text of ["章", "章节", "章节末尾"]) {
            draft.set({text}, "after-input");
            expect((await opened.handle.read()).status).toBe("missing");
        }
        expect(draft.board.value.text).toBe("章节末尾");
        await draft.flushPending();
        expect(published).toEqual(["章节末尾"]);

        draft.set({text: "太长".repeat(30)});
        await waitUntil("保存超限", () => draft.error.value === "too-large");
        draft.set({text: "缩短后继续写"}, "after-input");
        expect(draft.board.value.text).toBe("缩短后继续写");
        expect(draft.dirty.value).toBe(true);
        await draft.flush();
        expect(await opened.handle.read()).toMatchObject({status: "ok", value: {text: "缩短后继续写"}});
        expect(draft.dirty.value).toBe(false);
    } finally {
        facade.release();
        owner.close();
        await rm(root, {force: true, recursive: true});
    }
});
