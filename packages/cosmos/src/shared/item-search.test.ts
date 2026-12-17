import {afterEach, describe, expect, test} from "bun:test";
import {rmSync} from "node:fs";
import {join} from "node:path";

import {openCosmosDatabase} from "cosmos/plugins/storage/backend/database";
import {computeContentFingerprint, deriveExternalKey} from "cosmos/plugins/storage/backend/keys";
import {makeCosmosTempDir} from "cosmos/server/testing/temp-dir";

import {searchItems} from "./item-search";

const createdDirs: string[] = [];
afterEach(() => {
    while (createdDirs.length > 0) rmSync(createdDirs.pop()!, {recursive: true, force: true});
});

describe("条目检索", () => {
    test("全文与子串两路都不返回已删除来源的条目", () => {
        const dir = makeCosmosTempDir("cosmos-item-search-");
        createdDirs.push(dir);
        const handle = openCosmosDatabase({dbPath: join(dir, "cosmos.sqlite")});
        try {
            const addSource = handle.db.query("INSERT INTO sources (id, name, kind, created_at, updated_at, deleted_at) VALUES (?, ?, 'rss', 1000, 1000, ?)");
            addSource.run("src-live", "在用来源", null);
            addSource.run("src-gone", "已删来源", 2000);
            const addItem = (id: string, sourceId: string, title: string, contentText: string): void => {
                handle.upsertItemWithFts({
                    id,
                    sourceId,
                    storyId: null,
                    externalKey: deriveExternalKey({externalId: id}),
                    contentFingerprint: computeContentFingerprint({title, contentText}),
                    sourceKind: "rss",
                    title,
                    contentText,
                    capturedAt: 1000,
                    updatedAt: 1000,
                });
            };
            addItem("item-live", "src-live", "Blackwell cooling update", "液冷快接头良率爬坡 manifold");
            addItem("item-gone", "src-gone", "Blackwell cooling rumor", "液冷快接头良率下滑 manifold");

            // 英文词走 FTS 路，“良率”是连续汉字的中段，只有子串路能命中。
            expect(searchItems(handle, "Blackwell", 10).map((hit) => hit.itemId)).toEqual(["item-live"]);
            expect(searchItems(handle, "良率", 10).map((hit) => hit.itemId)).toEqual(["item-live"]);
        } finally {
            handle.close();
        }
    });
});
