/** 作者看到的插件摘要（site.market 输出 33）：各状态的版本数与下次能手动检查的时刻。 */

import {describe, expect, it} from "bun:test";

import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";

import {countsFor, pluginSummary, readPlugin, versionCountsOf} from "./plugin-views";
import {insertPlugin, openMarketDb} from "./testing/db";

const STATES = ["check_failed", "pending", "included", "refused", "withdrawn"] as const;

function summaryOf(db: ReturnType<typeof openMarketDb>, id: string, now: number) {
    return pluginSummary(readPlugin(db, id)!, false, countsFor(versionCountsOf(db, {pluginId: id}), id), now);
}

describe("作者摘要的版本数", () => {
    it("各状态一个数，0 也给；按作者取与按插件取给出同样的数", () => {
        const db = openMarketDb();
        insertPlugin(db, "acme.a", {owner: 7});
        insertPlugin(db, "acme.b", {owner: 7});
        insertPlugin(db, "other.c", {owner: 8});
        const add = (id: string, version: string, state: string) =>
            db.query(`INSERT INTO versions (plugin_id, version, tag, state, pending_reasons, findings_json) VALUES (?, ?, ?, ?, '[]', '[]')`).run(id, version, `v${version}`, state);
        add("acme.a", "1.0.0", "included");
        add("acme.a", "1.1.0", "included");
        add("acme.a", "1.2.0", "pending");
        add("acme.a", "0.9.0", "withdrawn");
        add("other.c", "1.0.0", "refused");

        expect(summaryOf(db, "acme.a", 0).versionCounts).toEqual({check_failed: 0, pending: 1, included: 2, refused: 0, withdrawn: 1});
        expect(summaryOf(db, "acme.b", 0).versionCounts).toEqual({check_failed: 0, pending: 0, included: 0, refused: 0, withdrawn: 0});
        const byOwner = versionCountsOf(db, {ownerUserId: 7});
        expect([...byOwner.keys()]).toEqual(["acme.a"]);
        expect(countsFor(byOwner, "acme.a")).toEqual(summaryOf(db, "acme.a", 0).versionCounts);
        expect(Object.keys(summaryOf(db, "acme.a", 0).versionCounts)).toEqual([...STATES]);
    });
});

describe("下次能手动检查的时刻", () => {
    const db = openMarketDb();
    insertPlugin(db, "acme.a");

    it("没手动检查过是 null；冷却没到给到点的时刻，差一毫秒到点仍给，到点给 null；已下架的照样给", () => {
        expect(summaryOf(db, "acme.a", 0).nextManualCheckAt).toBeNull();
        db.query(`UPDATE plugins SET last_manual_at = 1000 WHERE id = 'acme.a'`).run();
        const due = 1000 + MARKET_LIMITS.manualCheckIntervalMs;
        expect(summaryOf(db, "acme.a", due - 1).nextManualCheckAt).toBe(new Date(due).toISOString());
        expect(summaryOf(db, "acme.a", due).nextManualCheckAt).toBeNull();
        db.query(`UPDATE plugins SET delisted = 1 WHERE id = 'acme.a'`).run();
        expect(summaryOf(db, "acme.a", due - 1).nextManualCheckAt).toBe(new Date(due).toISOString());
    });
});
