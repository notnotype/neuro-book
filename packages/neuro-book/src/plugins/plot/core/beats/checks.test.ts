/**
 * 拍、一场戏、视角与标签的 13 种检查与不变量诊断及 `causalCheckMatches`（docs/specs/plot/beats.md 输出 19、20）。
 */

import {describe, expect, it} from "bun:test";
import type {Decision, PluginRecord, StoryChange, WriteRequest} from "@notnotype/nb-canon/schema";

import {BEAT_DIAGNOSTIC_IDS, MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {signAuthorization} from "../../testing/authorization";
import {PlotWorld} from "../../testing/world";
import {
    beatCheckDiagnostics,
    beatDanglingWritten,
    beatDiscardedCause,
    beatIsolated,
    beatRootless,
    beatSceneDeleted,
    beatSimultaneousApart,
    beatUnordered,
    beatUnreachableCause,
    causalCheckMatches,
    perspectiveAfterRetired,
    sceneLineMixed,
    sceneSingle,
    sceneSpanBroken,
    tellingPerspectiveDeleted,
} from "./checks";

const END = {kind: "chapter" as const, chapter: "3", edge: "end" as const};

function putRecord(world: PlotWorld, id: string, kind: string, data: unknown): string {
    return world.publish([{ref: {kind: "record", id}, after: {id, kind, version: 1, data} satisfies PluginRecord}])[id]!;
}

function updateChange(world: PlotWorld, id: string, patch: Partial<StoryChange>): void {
    const existing = world.world.data.changes.get(id)!;
    world.publish([{ref: {kind: "change", id}, after: {...existing, ...patch}}]);
}

function deleteRecord(world: PlotWorld, id: string, mergedInto?: string): void {
    const existing = world.world.data.records.get(id)!;
    world.publish([{ref: {kind: "record", id}, after: {...existing, deleted: true, ...(mergedInto === undefined ? {} : {mergedInto})}}]);
}

describe("plot.beats 输出 19：四项拍检查与 causalCheckMatches", () => {
    it("孤立的拍：无前因无后果且非日常时命中；日常、连着前因或后果、落选与撤销的不命中", () => {
        const w = new PlotWorld(["1", "2", "3"]);
        const a = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "起点"});
        const b = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "后果", causedBy: [{change: a}]});
        const lone = w.change({kind: "chapter", chapter: "1", key: 3}, {text: "孤立"});
        const daily = w.change({kind: "chapter", chapter: "1", key: 4}, {text: "日常", standalone: true});
        const undone = w.change({kind: "chapter", chapter: "1", key: 5}, {text: "撤销"});
        updateChange(w, undone, {status: "undone"});

        const view = w.view();
        expect(beatIsolated(view, END, "planned").map((f) => f.objects[0]!.id)).toEqual([lone]);
        expect(causalCheckMatches(view, "isolated", END)).toEqual(new Set([lone]));
        // daily、a、b、undone 都不在结果里
        expect(causalCheckMatches(view, "isolated", END).has(a)).toBe(false);
        expect(causalCheckMatches(view, "isolated", END).has(b)).toBe(false);
        expect(causalCheckMatches(view, "isolated", END).has(daily)).toBe(false);
        expect(causalCheckMatches(view, "isolated", END).has(undone)).toBe(false);
    });

    it("写了没下文：定了且写了、有前因无后果且无收尾标注时命中；设想、未写、带收尾标注或已有后果不命中", () => {
        const w = new PlotWorld(["1", "2", "3"]);
        w.texts.set("1", "第一句正文。第二句正文。第三句正文。\n");
        const cause = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "起因"});
        const dangling = w.change({kind: "chapter", chapter: "1", key: 2}, {
            text: "写了没下文",
            causedBy: [{change: cause}],
            told: [{source: "chapter", chapter: "1", quote: "第一句正文"}],
        });
        const ending = w.change({kind: "chapter", chapter: "1", key: 3}, {
            text: "写了但收尾",
            causedBy: [{change: cause}],
            marks: [{kind: MARK_IDS.ending, version: 1}],
            told: [{source: "chapter", chapter: "1", quote: "第二句正文"}],
        });
        const unwritten = w.change({kind: "chapter", chapter: "1", key: 4}, {
            text: "没写正文",
            causedBy: [{change: cause}],
            told: [{source: "outline", chapter: "1", anchor: "细纲"}],
        });
        const idea = w.change({kind: "chapter", chapter: "1", key: 5}, {
            text: "设想",
            certainty: "idea",
            causedBy: [{change: cause}],
            told: [{source: "chapter", chapter: "1", quote: "第三句正文"}],
        });

        const view = w.view();
        expect(beatDanglingWritten(view, END, "planned").map((f) => f.objects[0]!.id)).toEqual([dangling]);
        expect(causalCheckMatches(view, "danglingWritten", END)).toEqual(new Set([dangling]));
        expect(causalCheckMatches(view, "danglingWritten", END).has(ending)).toBe(false);
        expect(causalCheckMatches(view, "danglingWritten", END).has(unwritten)).toBe(false);
        expect(causalCheckMatches(view, "danglingWritten", END).has(idea)).toBe(false);
    });

    it("没有起因：无有效前因但有后果且非开端/非旁白时命中；开端标注、旁白、只有撤销前因时正确判定", () => {
        const w = new PlotWorld(["1", "2", "3"]);
        const root = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "无起因"});
        const opening = w.change({kind: "chapter", chapter: "1", key: 2}, {
            text: "开端",
            marks: [{kind: MARK_IDS.opening, version: 1}],
        });
        const narration = w.change({kind: "chapter", chapter: "1", key: 3}, {text: "旁白", nature: "narration"});
        w.change({kind: "chapter", chapter: "1", key: 4}, {
            text: "后果",
            causedBy: [{change: root}, {change: opening}, {change: narration}],
        });

        const view = w.view();
        expect(beatRootless(view, END, "planned").map((f) => f.objects[0]!.id)).toEqual([root]);
        expect(causalCheckMatches(view, "rootless", END)).toEqual(new Set([root]));
    });

    it("没排先后与 causalCheckMatches 按读取位置截断（无先后拍不截断）", () => {
        const w = new PlotWorld(["1", "2", "3"]);
        const early = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "第 1 章孤立"});
        const late = w.change({kind: "chapter", chapter: "3", key: 1}, {text: "第 3 章孤立"});
        const unplaced = w.change({kind: "unscheduled"}, {text: "没排先后"});

        const view = w.view();
        expect(beatUnordered(view, END, "planned").map((f) => f.objects[0]!.id)).toEqual([unplaced]);
        const atCh1 = causalCheckMatches(view, "isolated", {kind: "chapter", chapter: "1", edge: "end"});
        expect(atCh1.has(early)).toBe(true);
        expect(atCh1.has(unplaced)).toBe(true);
        expect(atCh1.has(late)).toBe(false);
    });

    it("beatCheckDiagnostics 导出全部 13 个诊断 id", () => {
        const map = beatCheckDiagnostics();
        expect(Object.keys(map).sort()).toEqual(Object.values(BEAT_DIAGNOSTIC_IDS).sort());
    });
});

describe("plot.beats 输出 20：九项插件不变量与提示诊断", () => {
    it("一场戏：少于两拍（single）、跨度夹入不允许的拍（spanBroken）、允许同场/同时组/别的场、已删一场戏（sceneDeleted）", () => {
        const w = new PlotWorld(["1", "2", "3"]);
        const s1 = putRecord(w, "tmp:s1", RECORD_IDS.beatScene, {title: "第一场"});
        const s2 = putRecord(w, "tmp:s2", RECORD_IDS.beatScene, {title: "第二场"});
        const sSingle = putRecord(w, "tmp:sSingle", RECORD_IDS.beatScene, {title: "单拍场"});
        const sDel = putRecord(w, "tmp:sDel", RECORD_IDS.beatScene, {title: "已删场"});

        const p1 = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "s1-1", marks: [{kind: MARK_IDS.inScene, version: 1, scene: s1}]});
        const intruder = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "夹入的拍"});
        const p2 = w.change({kind: "chapter", chapter: "1", key: 3}, {text: "s1-2", marks: [{kind: MARK_IDS.inScene, version: 1, scene: s1}]});
        // s2 跨度里夹着 s1 的拍（别的未删除一场戏），以及与 s2 成员同时的拍：不应报 spanBroken
        const q1 = w.change({kind: "chapter", chapter: "2", key: 1}, {text: "s2-1", marks: [{kind: MARK_IDS.inScene, version: 1, scene: s2}]});
        w.change({kind: "chapter", chapter: "2", key: 2}, {text: "与 q1 同时", when: [{kind: "after", of: q1, gap: {min: 0, max: 0, unit: "day"}, basis: {kind: "author"}}]});
        w.change({kind: "chapter", chapter: "2", key: 3}, {text: "s2-2", marks: [{kind: MARK_IDS.inScene, version: 1, scene: s2}]});
        // 单拍场与已删场
        w.change({kind: "chapter", chapter: "3", key: 1}, {text: "唯一成员", marks: [{kind: MARK_IDS.inScene, version: 1, scene: sSingle}]});
        const orphan = w.change({kind: "chapter", chapter: "3", key: 2}, {text: "指向已删场", marks: [{kind: MARK_IDS.inScene, version: 1, scene: sDel}]});
        deleteRecord(w, sDel);

        const view = w.view();
        expect(sceneSingle(view, END, "planned").map((f) => f.objects[0]!.id)).toEqual([sSingle]);
        const broken = sceneSpanBroken(view, END, "planned");
        expect(broken.map((f) => f.objects.map((o) => o.id))).toEqual([[s1, intruder]]);
        expect(beatSceneDeleted(view, END, "planned").map((f) => f.objects[0]!.id)).toEqual([orphan]);
        expect(p1).toBeTruthy();
        expect(p2).toBeTruthy();
    });

    it("一场戏跨线（sceneLineMixed）与够不着的前因（unreachableCause）", () => {
        const w = new PlotWorld(["1", "2", "3"]);
        const cut = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "切口"});
        const fork = w.publish([{
            ref: {kind: "change", id: "tmp:fork"},
            after: {
                id: "tmp:fork",
                booked: true,
                text: "分叉",
                at: {after: cut},
                told: [],
                involves: [],
                patches: [],
                status: "active",
                nature: "fork",
                fork: {line: "tmp:sub", name: "子线", parent: "main", cut, type: "branch"},
                by: {kind: "author"},
            },
        }]);
        const subLine = fork["tmp:sub"]!;
        const mixedScene = putRecord(w, "tmp:mixed", RECORD_IDS.beatScene, {title: "跨线场"});
        const onMain = w.change({kind: "chapter", chapter: "2", key: 1}, {text: "主线拍", marks: [{kind: MARK_IDS.inScene, version: 1, scene: mixedScene}]});
        const onSub = w.change({kind: "chapter", chapter: "2", key: 2, line: subLine}, {text: "子线拍", line: subLine, marks: [{kind: MARK_IDS.inScene, version: 1, scene: mixedScene}]});
        // 从 sub 再分出 sub2，建 x 依赖 onSub；然后把 sub2 的父线改回 main，onSub 变成旁支线上的够不着前因
        const fork2 = w.publish([{
            ref: {kind: "change", id: "tmp:fork2"},
            after: {
                id: "tmp:fork2",
                booked: true,
                text: "二分叉",
                line: subLine,
                at: {after: onSub},
                told: [],
                involves: [],
                patches: [],
                status: "active",
                nature: "fork",
                fork: {line: "tmp:sub2", name: "子线二", parent: subLine, cut: onSub, type: "branch"},
                by: {kind: "author"},
            },
        }]);
        const fork2Id = fork2["tmp:fork2"]!;
        const sub2Line = fork2["tmp:sub2"]!;
        const effectOnSub2 = w.change({kind: "chapter", chapter: "3", key: 1, line: sub2Line}, {text: "引用旁支", line: sub2Line, causedBy: [{change: onSub}]});
        const {line: _oldLine, ...restFork2} = w.world.data.changes.get(fork2Id)!;
        w.publish([{
            ref: {kind: "change", id: fork2Id},
            after: {...restFork2, at: {after: cut}, fork: {...restFork2.fork!, parent: "main", cut}},
        }]);

        const mainView = w.view();
        expect(sceneLineMixed(mainView, END, "planned").map((f) => f.objects[0]!.id)).toEqual([mixedScene]);
        // 只在场所在的主线上报，不在子线上重复报
        const subView = mainView.onLine(subLine);
        if ("code" in subView) throw new Error(subView.code);
        expect(sceneLineMixed(subView, END, "planned")).toEqual([]);
        const sub2View = mainView.onLine(sub2Line);
        if ("code" in sub2View) throw new Error(sub2View.code);
        expect(beatUnreachableCause(sub2View, END, "planned").map((f) => f.objects.map((o) => o.id))).toEqual([[effectOnSub2, onSub]]);
        expect(onMain).toBeTruthy();
    });

    it("同时组不挨着（simultaneousApart）：中间夹着组外有先后的拍时每组报一条", () => {
        const w = new PlotWorld(["1", "2", "3"]);
        const x = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "X"});
        w.change({kind: "chapter", chapter: "1", key: 2}, {text: "夹在中间"});
        w.change({kind: "chapter", chapter: "1", key: 3}, {text: "Y 与 X 同时", when: [{kind: "after", of: x, gap: {min: 0, max: 0, unit: "day"}, basis: {kind: "author"}}]});

        const view = w.view();
        const apart = beatSimultaneousApart(view, END, "planned");
        expect(apart.map((f) => f.objects[0]!.id)).toEqual([x]);
        expect(apart[0]!.params).toEqual({gap: 1});
    });

    it("落选的前因（discardedCause）：指向已定决策未选中组里的拍时命中", () => {
        const w = new PlotWorld(["1", "2", "3"]);
        const kept = w.change({kind: "chapter", chapter: "1", key: 1}, {text: "选中", certainty: "idea"});
        const dropped = w.change({kind: "chapter", chapter: "1", key: 2}, {text: "落选", certainty: "idea"});
        const decId = w.publish([{
            ref: {kind: "decision", id: "tmp:dec"},
            after: {
                id: "tmp:dec",
                text: "选哪条",
                status: "pending",
                about: [],
                groups: [
                    {id: "g1", label: "甲", changes: [kept]},
                    {id: "g2", label: "乙", changes: [dropped]},
                ],
                hints: [],
            } satisfies Decision,
        }])["tmp:dec"]!;
        const stored = w.world.data.decisions.get(decId)!;
        const req: WriteRequest = {
            requestId: "decide-group",
            by: {kind: "author"},
            what: "edit",
            title: "拍板",
            baseVersion: w.world.version,
            puts: [{ref: {kind: "decision", id: decId}, after: {...stored, status: "decided", chosen: "g1", conclusion: "选甲"}}],
        };
        const res = w.world.publish({...req, authorizations: [signAuthorization(req, decId, "pending→decided")]}, "t");
        if (!res.ok) throw new Error(JSON.stringify(res.failure));
        w.world = res.world;
        const effect = w.change({kind: "chapter", chapter: "2", key: 1}, {text: "依赖落选拍", causedBy: [{change: dropped}]});

        const view = w.view();
        expect(beatDiscardedCause(view, END, "planned").map((f) => f.objects.map((o) => o.id))).toEqual([[effect, dropped]]);
    });

    it("视角退役后讲述（perspectiveAfterRetired）与已删视角（tellingPerspectiveDeleted），并沿 mergedInto 解析", () => {
        const w = new PlotWorld(["1", "2", "3"]);
        const retiredP = putRecord(w, "tmp:p1", RECORD_IDS.perspective, {name: "老视角", color: "blue", order: 0, start: "1", retired: "1"});
        const mergedFrom = putRecord(w, "tmp:p2", RECORD_IDS.perspective, {name: "并出的视角", color: "teal", order: 1, start: "1"});
        const deletedP = putRecord(w, "tmp:p3", RECORD_IDS.perspective, {name: "已删视角", color: "rose", order: 2, start: "1"});

        const c1 = w.change({kind: "chapter", chapter: "2", key: 1}, {
            text: "退役后讲述（经 mergedInto 解析到老视角）",
            told: [{source: "outline", chapter: "2", anchor: "a", marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: mergedFrom}]}],
        });
        const c2 = w.change({kind: "chapter", chapter: "2", key: 2}, {
            text: "已删视角讲述",
            told: [{source: "outline", chapter: "2", anchor: "b", marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: deletedP}]}],
        });
        deleteRecord(w, mergedFrom, retiredP);
        deleteRecord(w, deletedP);

        const view = w.view();
        const retiredFindings = perspectiveAfterRetired(view, END, "planned");
        expect(retiredFindings.map((f) => f.objects[0]!.id)).toEqual([c1]);
        expect(retiredFindings[0]!.params).toMatchObject({perspective: retiredP, retired: "1", chapter: "2"});

        const deletedFindings = tellingPerspectiveDeleted(view, END, "planned");
        expect(deletedFindings.map((f) => f.objects[0]!.id)).toEqual([c2]);
        expect(deletedFindings[0]!.params).toMatchObject({perspective: deletedP});
    });
});
