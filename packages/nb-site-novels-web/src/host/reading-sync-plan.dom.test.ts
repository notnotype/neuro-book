/** 同步计划的纯函数：逐条规则对输入输出，见 `src/host/reading-sync-plan.ts` 文件头。 */
import {describe, expect, it} from "vitest";
import type {ReadingSyncResponse} from "@notnotype/nb-site-novels-contract/constants";

import {planPositionSync, planPrefsSync} from "./reading-sync-plan";
import type {StoredReadingPosition} from "./storage";

const local = (workId: string, updatedAt: number, extra: Partial<StoredReadingPosition["position"]> = {}): StoredReadingPosition => ({
    workId,
    position: {chapterId: `c_${workId}`, updatedAt, ...extra},
});
const server = (workId: string, updatedAt: number) => ({workId, chapterId: `s_${workId}`, paragraphKey: null, blockIndex: null, updatedAt});
const sync = (patch: Partial<ReadingSyncResponse>): ReadingSyncResponse => ({serverTime: 9_999, positions: [], removals: [], prefs: null, ...patch});

describe("planPositionSync", () => {
    it("服务端新就写本机，本机新就推，相等不动", () => {
        const plan = planPositionSync(
            [local("w_srv", 100), local("w_loc", 300), local("w_eq", 200)],
            sync({positions: [server("w_srv", 200), server("w_loc", 200), server("w_eq", 200)]}),
        );
        expect(plan.writeLocal.map((item) => item.workId)).toEqual(["w_srv"]);
        expect(plan.writeLocal[0]!.position).toEqual({chapterId: "s_w_srv", paragraphKey: null, blockIndex: undefined, updatedAt: 200});
        expect(plan.push.map((item) => item.workId)).toEqual(["w_loc"]);
        expect(plan.removeLocal).toEqual([]);
    });

    it("服务端有、本机没有的拉下来；本机独有的推上去（游客期间读过的并进账号）", () => {
        const plan = planPositionSync([local("w_guest", 50)], sync({positions: [server("w_other", 70)]}));
        expect(plan.writeLocal.map((item) => item.workId)).toEqual(["w_other"]);
        expect(plan.push.map((item) => item.workId)).toEqual(["w_guest"]);
    });

    it("删除标记：本机记录不比标记新就删本机，比标记新说明删后又读过、推上去", () => {
        const plan = planPositionSync(
            [local("w_old", 100), local("w_edge", 200), local("w_reread", 300)],
            sync({removals: [{workId: "w_old", removedAt: 200}, {workId: "w_edge", removedAt: 200}, {workId: "w_reread", removedAt: 200}]}),
        );
        expect([...plan.removeLocal].sort()).toEqual(["w_edge", "w_old"]);
        expect(plan.push.map((item) => item.workId)).toEqual(["w_reread"]);
        expect(plan.writeLocal).toEqual([]);
    });

    it("服务端采用时丢掉本机的滚动位置与页码，推送时不带它们；缺时间戳的旧存档按 1 推", () => {
        const plan = planPositionSync([local("w_a", 10, {scrollTop: 800, pageIndex: 3, paragraphKey: "p1", blockIndex: 4}), {workId: "w_old", position: {chapterId: "c", updatedAt: 0}}], sync({}));
        expect(plan.push).toEqual([
            {workId: "w_a", chapterId: "c_w_a", paragraphKey: "p1", blockIndex: 4, updatedAt: 10},
            {workId: "w_old", chapterId: "c", paragraphKey: null, blockIndex: null, updatedAt: 1},
        ].sort((a, b) => b.updatedAt - a.updatedAt));
    });
});

describe("planPrefsSync", () => {
    const prefs = {fontSize: 19};
    const serverPrefs = {prefs: {fontSize: 21}, updatedAt: 500};

    it("本机从没改过：有服务端的就采用，没有就什么都不做（缺省值不盖掉账号设置）", () => {
        expect(planPrefsSync({prefs, updatedAt: null}, serverPrefs)).toEqual({kind: "adopt", prefs: {fontSize: 21}, updatedAt: 500});
        expect(planPrefsSync({prefs, updatedAt: null}, null)).toEqual({kind: "none"});
    });

    it("都有时较新的一方胜，相等不动；服务端没有时把本机改过的推上去", () => {
        expect(planPrefsSync({prefs, updatedAt: 400}, serverPrefs).kind).toBe("adopt");
        expect(planPrefsSync({prefs, updatedAt: 600}, serverPrefs)).toEqual({kind: "push", prefs, updatedAt: 600});
        expect(planPrefsSync({prefs, updatedAt: 500}, serverPrefs)).toEqual({kind: "none"});
        expect(planPrefsSync({prefs, updatedAt: 600}, null)).toEqual({kind: "push", prefs, updatedAt: 600});
    });
});
