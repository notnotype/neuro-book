import {describe, expect, test} from "bun:test";

import {buildDiagnosticRegistry, buildRegistry, ChapterOrder, type Authorization, type Decision, type Entry, type RevertRequest, type StoryChange, type StoryChangeDraft, type WriteRequest} from "../src/index";
import {isMember} from "../src/engine/events";
import {changeItem} from "../src/service/reads";
import {discardedBy} from "../src/world/certainty";
import {TellingLocator} from "../src/world/tellings";
import {decisionView} from "../src/world/decisions";
import {World, type RevertMeta, type WorldOptions, type WriteResult} from "../src/world/world";
import {digest, PROJECT, sign, verify} from "./fixtures/authorization";
import {keyAt, PERSON} from "./fixtures/world";

function options(extra: Partial<WorldOptions> = {}): WorldOptions {
    return {
        order: new ChapterOrder(["ch1", "ch2", "ch20"]),
        registry: buildRegistry([PERSON]),
        reductions: () => undefined,
        chapterText: () => "",
        digest,
        project: PROJECT,
        verifyAuthorSource: verify,
        diagnostics: buildDiagnosticRegistry([{plugin: "nbook.plot", declaration: {id: "nbook.plot.leak", version: 2, level: "pending", label: "知情越界", key: ["objects", "telling"]}}]),
        ...extra,
    };
}

let sequence = 0;
function request(puts: WriteRequest["puts"], baseVersion: number, by: WriteRequest["by"] = {kind: "agent", session: "s1"}): WriteRequest {
    return {requestId: `d-${String(++sequence)}`, by, what: "edit", title: "决策", baseVersion, puts};
}
const withAuth = (input: WriteRequest, ...authorizations: Authorization[]): WriteRequest => ({...input, authorizations});

function ok(result: WriteResult | {readonly ok: false; readonly failure: unknown}): Extract<WriteResult, {ok: true}> {
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    return result;
}
const failure = (result: WriteResult | {ok: false; failure: unknown}) => (result.ok ? null : result.failure);
const problems = (result: WriteResult) => (!result.ok && result.failure.code === "validation-failed" ? result.failure.problems.map((problem) => [problem.code, problem.path]) : []);

const pending = (id: string, extra: Partial<Decision> = {}): Decision => ({id, text: "哥哥的秘密在哪一章揭开", status: "pending", about: [], hints: [], ...extra});
const putDecision = (decision: Decision) => ({ref: {kind: "decision" as const, id: decision.id}, after: decision});
const person = (id: string, name: string): Entry => ({id, type: "人物", parent: null, folder: "", order: 0, init: {name, aliases: [], summary: "", text: [], data: {}}});

/** 一条待定的决策 d1（Agent 写的，带建议），版本 1。 */
function start(extra: Partial<WorldOptions> = {}): {world: World; id: string} {
    const created = ok(World.empty(options(extra)).publish(request([putDecision(pending("tmp:d", {suggestion: {conclusion: "第 20 章", by: {kind: "agent", session: "s1"}}}))], 0), "t"));
    return {world: created.world, id: created.ids["tmp:d"]!};
}
const stored = (world: World, id: string) => world.data.decisions.get(id)!;

describe("canon.model 验收场景 9：决策", () => {
    test("新建的待定决策不能带结论、理由、约束（只在已定时起作用的字段），否则读起来像作者定过又重新打开", () => {
        const world = World.empty(options());
        const forged = world.publish(request([putDecision(pending("tmp:d", {conclusion: "第 3 章揭开", reason: "作者说过", constraints: ["只给暗示"]}))], 0), "t");
        expect(problems(forged as WriteResult).map(([code]) => code)).toEqual(["invalid-transition"]);
        expect(ok(world.publish(request([putDecision(pending("tmp:d", {candidates: ["第 3 章", "第 20 章"]}))], 0), "t")).world.data.decisions.size).toBe(1);
    });

    test("建议标作者未确认；不带来源转成已定被拒；带来源转成已定；之后 Agent 改约束被拒；作者带来源重新打开", () => {
        const {world, id} = start();
        expect(decisionView(stored(world, id), () => undefined).unconfirmed).toBe(true);

        const decide = request([putDecision({...stored(world, id), status: "decided", conclusion: "定在第 20 章，前面只给暗示"})], 1);
        expect(failure(world.publish(decide, "t"))).toMatchObject({code: "author-source-required", needed: [{decision: id, transition: "pending→decided"}]});
        const decided = ok(world.publish(withAuth(decide, sign(decide, id, "pending→decided")), "t"));
        const after = stored(decided.world, id);
        expect(after).toMatchObject({status: "decided", conclusion: "定在第 20 章，前面只给暗示", source: {author: "作者", id: "m1"}});
        expect(after.suggestion).toBeUndefined();
        expect(decided.revision.authorizations).toHaveLength(1);
        // 存下的授权事后能核对绑的就是这次修订：`binds.request` 与修订存的请求摘要相同。
        expect(decided.revision.authorizations![0]!.source.binds.request).toBe(decided.revision.requestDigest);
        expect(decisionView(after, () => undefined).reason).toBe("作者没说理由");

        const constrain = request([putDecision({...after, constraints: ["第 19 章前不能明说"]})], 2);
        expect(failure(decided.world.publish(constrain, "t"))).toMatchObject({code: "author-source-required", needed: [{transition: "edit"}]});

        const {source: _source, ...withoutSource} = after;
        const reopen = request([putDecision({...withoutSource, source: after.source, status: "pending"} as Decision)], 2, {kind: "author"});
        const auth = sign(reopen, id, "decided→pending");
        const reopened = ok(decided.world.publish(withAuth(reopen, auth), "t"));
        expect(stored(reopened.world, id)).toMatchObject({status: "pending", source: auth.source});
        expect(decisionView(stored(reopened.world, id), () => undefined).earlier).toEqual({conclusion: "定在第 20 章，前面只给暗示"});
    });
});

describe("canon.model 状态与转换、输出 31、32：决策的转换", () => {
    test("不在表里的转换与改法都拒收；已定里改要定的事拒收；待定里 Agent 改候选不要来源", () => {
        const {world, id} = start();
        expect(problems(world.publish(request([putDecision({...stored(world, id), status: "superseded"})], 1), "t"))).toContainEqual(["invalid-transition", undefined]);
        // 带上宿主签好的授权也一样：报的是转换不合法，不是授权没用上。
        const skip = request([putDecision({...stored(world, id), status: "superseded"})], 1);
        expect(problems(world.publish(withAuth(skip, sign(skip, id, "pending→superseded" as Parameters<typeof sign>[2])), "t"))).toContainEqual(["invalid-transition", undefined]);
        expect(problems(world.publish(request([putDecision({...stored(world, id), conclusion: "偷偷写进去"})], 1), "t"))).toEqual([["invalid-transition", undefined]]);
        expect(ok(world.publish(request([putDecision({...stored(world, id), candidates: ["第 20 章", "第 25 章"]})], 1), "t")).ok).toBe(true);
        expect(problems(World.empty(options()).publish(request([putDecision(pending("tmp:x", {status: "dropped"}))], 0), "t"))).toEqual([["invalid-transition", undefined]]);
    });

    test("已定转成被取代：supersededBy 指向同一请求里新建并已定的决策，两项授权各签各的；指向待定的拒收", () => {
        const {world, id} = start();
        const decide = request([putDecision({...stored(world, id), status: "decided", conclusion: "第 20 章"})], 1, {kind: "author"});
        const decided = ok(world.publish(withAuth(decide, sign(decide, id, "pending→decided")), "t")).world;
        const old = stored(decided, id);
        const replace = request([
            putDecision(pending("tmp:new", {status: "decided", conclusion: "改到第 25 章"})),
            putDecision({...old, status: "superseded", supersededBy: "tmp:new"}),
        ], 2, {kind: "author"});
        const result = ok(decided.publish(withAuth(replace, sign(replace, "tmp:new", "new→decided"), sign(replace, id, "decided→superseded")), "t"));
        expect(stored(result.world, id)).toMatchObject({status: "superseded", supersededBy: result.ids["tmp:new"]});
        // 修订里存的是请求原样的授权（新建的决策还是临时 id），签名照样验得过。
        expect(result.revision.authorizations!.map((item) => [item.decision, verify(item.source)])).toEqual([["tmp:new", true], [id, true]]);

        const toPending = request([putDecision(pending("tmp:p")), putDecision({...old, status: "superseded", supersededBy: "tmp:p"})], 2, {kind: "author"});
        expect(problems(decided.publish(withAuth(toPending, sign(toPending, id, "decided→superseded")), "t"))).toEqual([["invalid-transition", "supersededBy"]]);
    });

    test("请求里改了出处：source-not-writable；取出重新打开后的整份对象只改候选写回：不要来源，出处不变", () => {
        const {world, id} = start();
        const forged = {author: "作者", via: "message", id: "x", quote: "", time: "", binds: {project: "", requestId: "", request: "", decision: id, transition: "edit", fields: ""}, signature: ""};
        expect(failure(world.publish(request([putDecision({...stored(world, id), source: forged})], 1), "t"))).toEqual({code: "source-not-writable", ref: {kind: "decision", id}});

        const decide = request([putDecision({...stored(world, id), status: "decided", conclusion: "第 20 章"})], 1, {kind: "author"});
        const decided = ok(world.publish(withAuth(decide, sign(decide, id, "pending→decided")), "t")).world;
        const reopen = request([putDecision({...stored(decided, id), status: "pending"})], 2, {kind: "author"});
        const reopened = ok(decided.publish(withAuth(reopen, sign(reopen, id, "decided→pending")), "t")).world;
        const source = stored(reopened, id).source;
        const edited = ok(reopened.publish(request([putDecision({...stored(reopened, id), candidates: ["第 21 章"]})], 3), "t")).world;
        expect(stored(edited, id).source).toEqual(source);
    });
});

describe("canon.model 输出 33：挂的对象", () => {
    test("条目不存在、章不在章序里、范围倒着、诊断的稳定键与登记的组成部分不符都拒收；版本不同的只查通用形状", () => {
        const world = World.empty(options());
        const about = (items: Decision["about"], extra: Partial<Decision> = {}) => problems(world.publish(request([putDecision(pending("tmp:d", {about: items, ...extra}))], 0), "t"));
        expect(about([{kind: "entry", id: "e99"}])).toEqual([["invalid-about", "about[0]"]]);
        expect(about([{kind: "chapter", id: "ch9"}])).toEqual([["invalid-about", "about[0]"]]);
        expect(about([], {scope: {from: "ch20", to: "ch1"}})).toEqual([["invalid-about", "scope"]]);
        expect(about([{kind: "diagnostic", id: "nbook.plot.leak", version: 2, key: {objects: [{kind: "entry", id: "e1"}]}}])).toEqual([["invalid-about", "about[0]"]]);
        expect(about([{kind: "diagnostic", id: "nbook.plot.leak", version: 2, key: {objects: [{kind: "entry", id: "e1"}], telling: "t1"}}])).toEqual([]);
        expect(about([{kind: "diagnostic", id: "nbook.plot.leak", version: 1, key: {objects: [{kind: "entry", id: "e1"}]}}])).toEqual([]);
        expect(about([{kind: "diagnostic", id: "leak", version: 1, key: {detail: "x"}}])).toEqual([["invalid-about", "about[0]"]]);
    });

    test("被挂的条目后来删了：决策照常存在，读取时那一项标已删除；改它的候选照样可以", () => {
        const created = ok(World.empty(options()).publish(request([{ref: {kind: "entry", id: "tmp:p"}, after: person("tmp:p", "星瑕")}], 0, {kind: "author"}), "t"));
        const p = created.ids["tmp:p"]!;
        const withDecision = ok(created.world.publish(request([putDecision(pending("tmp:d", {about: [{kind: "entry", id: p}]}))], 1), "t"));
        const id = withDecision.ids["tmp:d"]!;
        const deleted = ok(withDecision.world.publish(request([{ref: {kind: "entry", id: p}, after: {...withDecision.world.data.entries.get(p)!, deleted: true}}], 2, {kind: "author"}), "t")).world;
        expect(decisionView(stored(deleted, id), (entry) => deleted.data.entries.get(entry)).deletedAbout).toEqual([0]);
        expect(ok(deleted.publish(request([putDecision({...stored(deleted, id), candidates: ["第 3 章"]})], 3), "t")).ok).toBe(true);
    });
});

describe("canon.revisions 输出 21、验收场景 7：作者来源", () => {
    test("自己拼的签名、挪到另一条决策、改了结论、用在另一次请求、同一请求 id 下换了别的对象：都是 author-source-invalid", () => {
        const two = ok(World.empty(options()).publish(request([putDecision(pending("tmp:a")), putDecision(pending("tmp:b", {text: "另一件事"}))], 0), "t"));
        const [a, b] = [two.ids["tmp:a"]!, two.ids["tmp:b"]!];
        const world = two.world;
        const decideA = request([putDecision({...stored(world, a), status: "decided", conclusion: "X"})], 1, {kind: "author"});
        const auth = sign(decideA, a, "pending→decided");
        const reasonOf = (result: WriteResult) => (!result.ok && result.failure.code === "author-source-invalid" ? result.failure.problems.map((problem) => problem.reason) : result.ok ? "ok" : result.failure.code);

        expect(reasonOf(world.publish(withAuth(decideA, {...auth, source: {...auth.source, signature: "made-up"}}), "t"))).toEqual(["signature"]);
        const decideB = request([putDecision({...stored(world, b), status: "decided", conclusion: "X"})], 1, {kind: "author"});
        expect(reasonOf(world.publish(withAuth(decideB, {...auth, decision: b}), "t"))).toEqual(["binds-mismatch"]);
        const decideY = {...decideA, puts: [putDecision({...stored(world, a), status: "decided", conclusion: "Y"})]};
        expect(reasonOf(world.publish(withAuth(decideY, auth), "t"))).toEqual(["binds-mismatch"]);
        const otherRequest = {...decideA, requestId: "another"};
        expect(reasonOf(world.publish(withAuth(otherRequest, auth), "t"))).toEqual(["binds-mismatch"]);

        const withPoint = request([{ref: {kind: "entry", id: "tmp:k"}, after: person("tmp:k", "知识点")}, putDecision({...stored(world, a), status: "decided", conclusion: "X", about: [{kind: "entry", id: "tmp:k"}]})], 1, {kind: "author"});
        const pointAuth = sign(withPoint, a, "pending→decided");
        expect(reasonOf(world.publish(withAuth(withPoint, pointAuth), "t"))).toBe("ok");
        const swapped = {...withPoint, puts: [{ref: {kind: "entry" as const, id: "tmp:k"}, after: person("tmp:k", "换了一个")}, withPoint.puts[1]!]};
        expect(reasonOf(world.publish(withAuth(swapped, pointAuth), "t"))).toEqual(["binds-mismatch"]);
    });

    test("签名校验对什么都答通过时，挪到另一条决策照样被拒：binds 是内核比的；没有校验时一律不通过；用不上的、重复的授权都拒收", () => {
        const two = ok(World.empty(options({verifyAuthorSource: () => true})).publish(request([putDecision(pending("tmp:a")), putDecision(pending("tmp:b"))], 0), "t"));
        const [a, b] = [two.ids["tmp:a"]!, two.ids["tmp:b"]!];
        const decideA = request([putDecision({...stored(two.world, a), status: "decided", conclusion: "X"})], 1, {kind: "author"});
        const auth = sign(decideA, a, "pending→decided");
        const decideB = request([putDecision({...stored(two.world, b), status: "decided", conclusion: "X"})], 1, {kind: "author"});
        expect(failure(two.world.publish(withAuth(decideB, {...auth, decision: b}), "t"))).toMatchObject({code: "author-source-invalid", problems: [{reason: "binds-mismatch"}]});

        const noVerifier = two.world.withOptions({...two.world.options, verifyAuthorSource: undefined});
        expect(failure(noVerifier.publish(withAuth(decideA, auth), "t"))).toMatchObject({code: "author-source-invalid", problems: [{reason: "no-verifier"}]});
        // 宿主没给项目标识：同样不验。否则一个按空项目标识签的来源（这里的校验对什么都答通过）就能在各个项目之间挪用。
        const noProject = two.world.withOptions({...two.world.options, project: undefined});
        const anyProject = {...auth, source: {...auth.source, binds: {...auth.source.binds, project: ""}}};
        expect(failure(noProject.publish(withAuth(decideA, anyProject), "t"))).toMatchObject({code: "author-source-invalid", problems: [{reason: "no-verifier"}]});
        const candidates = request([putDecision({...stored(two.world, a), candidates: ["第 20 章"]})], 1);
        expect(failure(two.world.publish(withAuth(candidates, sign(candidates, a, "edit")), "t"))).toMatchObject({code: "author-source-invalid", problems: [{reason: "authorization-unused"}]});
        expect(failure(two.world.publish(withAuth(decideA, auth, auth), "t"))).toMatchObject({code: "author-source-invalid", problems: [{reason: "authorization-duplicate"}]});
    });

    test("还原改过两条已定决策的修订：不带授权得到 author-source-required；预览列出两项，照签后还原成功，决策回到待定", () => {
        const two = ok(World.empty(options()).publish(request([putDecision(pending("tmp:a")), putDecision(pending("tmp:b"))], 0), "t"));
        const [a, b] = [two.ids["tmp:a"]!, two.ids["tmp:b"]!];
        const decideBoth = request([putDecision({...stored(two.world, a), status: "decided", conclusion: "X"}), putDecision({...stored(two.world, b), status: "decided", conclusion: "Z"})], 1, {kind: "author"});
        const decided = ok(two.world.publish(withAuth(decideBoth, sign(decideBoth, a, "pending→decided"), sign(decideBoth, b, "pending→decided")), "t"));

        const meta: RevertMeta = {requestId: "revert-1", by: {kind: "agent", session: "s1"}};
        expect(failure(decided.world.revert(decided.revision.id, false, meta, "t"))).toMatchObject({code: "author-source-required", needed: [{decision: a, transition: "revert"}, {decision: b, transition: "revert"}]});
        const preview = decided.world.previewRevert(decided.revision.id, false, meta, "t");
        if ("ok" in preview) throw new Error(JSON.stringify(preview.failure));
        expect(preview.needed.map((item) => item.decision)).toEqual([a, b]);
        const revertRequest: RevertRequest = {revert: decided.revision.id, withDependents: false, requestId: meta.requestId, by: meta.by};
        const authorizations = preview.needed.map((item) => sign(revertRequest, item.decision, "revert", item.fields));
        const reverted = ok(decided.world.revert(decided.revision.id, false, {...meta, authorizations}, "t"));
        expect(reverted.revision.authorizations!.map((item) => item.source.binds.request)).toEqual([reverted.revision.requestDigest, reverted.revision.requestDigest]);
        expect([stored(reverted.world, a).status, stored(reverted.world, b).status]).toEqual(["pending", "pending"]);
        expect(stored(reverted.world, a).source).toBeUndefined();
        expect(reverted.revision.authorizations).toHaveLength(2);
    });
});

describe("canon.model 验收场景 14、输出 48；canon.revisions 输出 31：待定决策的几组拍", () => {
    const BODY = "他回来了。";
    const groupOptions = () => options({chapterText: () => BODY});
    const outline = (chapter = "ch1") => ({source: "outline" as const, chapter, anchor: "回来"});
    const body = (chapter = "ch1") => ({source: "chapter" as const, chapter, quote: "他回来了"});
    /** 一拍设想：`key` 是章内序号，保证先后键互不相同。 */
    const idea = (id: string, key: number, extra: Partial<StoryChangeDraft> = {}): StoryChangeDraft => ({
        id, text: id.replace(/^tmp:/u, ""), certainty: "idea", at: keyAt(1, key), told: [outline()] as StoryChangeDraft["told"], involves: [], patches: [], status: "active", by: {kind: "author"}, ...extra,
    });
    const definedChange = (id: string, key: number): StoryChangeDraft => {
        const {certainty: _certainty, ...rest} = idea(id, key);
        return rest;
    };
    const putChange = (change: StoryChangeDraft | StoryChange) => ({ref: {kind: "change" as const, id: change.id}, after: change});
    const groups = (...items: [string, string[]][]) => items.map(([id, changes]) => ({id, label: `${id} 组`, changes}));
    const author = {kind: "author"} as const;

    /** 决策“哥哥回不回来”：甲组两拍、乙组一拍，都是设想，在主线。 */
    function brother(): {world: World; decision: string; a1: string; a2: string; b1: string} {
        const created = ok(World.empty(groupOptions()).publish(request([
            putChange(idea("tmp:a1", 10)), putChange(idea("tmp:a2", 20)), putChange(idea("tmp:b1", 30)),
            putDecision(pending("tmp:d", {groups: groups(["甲", ["tmp:a1", "tmp:a2"]], ["乙", ["tmp:b1"]])} as Partial<Decision>)),
        ], 0, author), "t"));
        const ids = created.ids;
        return {world: created.world, decision: ids["tmp:d"]!, a1: ids["tmp:a1"]!, a2: ids["tmp:a2"]!, b1: ids["tmp:b1"]!};
    }
    const change = (world: World, id: string): StoryChange => world.data.changes.get(id)!;
    const adoptRequest = (world: World, decision: string, chosen: string) => request([putDecision({...stored(world, decision), status: "decided", conclusion: "哥哥回来", chosen})], world.version, author);
    const adopt = (world: World, decision: string, chosen = "甲") => {
        const input = adoptRequest(world, decision, chosen);
        return ok(world.publish(withAuth(input, sign(input, decision, "pending→decided")), "t"));
    };
    const problemList = (result: WriteResult) => (!result.ok && result.failure.code === "validation-failed" ? result.failure.problems : []);

    test("把甲组的一拍直接改成定了：拒收（candidate-certainty）；写决策时临时 id 在组里被换成真 id", () => {
        const {world, decision, a1, a2, b1} = brother();
        expect(stored(world, decision).groups).toEqual([{id: "甲", label: "甲 组", changes: [a1, a2]}, {id: "乙", label: "乙 组", changes: [b1]}]);
        const {certainty: _certainty, ...defined} = change(world, a1);
        const result = world.publish(request([putChange(defined as StoryChange)], world.version, author), "t");
        expect(problemList(result as WriteResult).map((problem) => [problem.code, problem.ref?.id])).toEqual([["candidate-certainty", a1]]);
    });

    test("作者带来源拍板选甲：同一次修订里甲组两拍变成定了，乙组那拍仍是设想并读取标落选；转换里的授权只绑请求本身，不含派生的改动", () => {
        const {world, decision, a1, a2, b1} = brother();
        const request_ = adoptRequest(world, decision, "甲");
        const decided = ok(world.publish(withAuth(request_, sign(request_, decision, "pending→decided")), "t"));
        expect([a1, a2].map((id) => change(decided.world, id).certainty)).toEqual([undefined, undefined]);
        expect(change(decided.world, b1).certainty).toBe("idea");
        expect(decided.revision.authorizations![0]!.source.binds.request).toBe(decided.revision.requestDigest);
        // 请求里只有决策一项：甲组两拍的确定度是写入派生的，在同一次修订的操作里。
        expect(decided.revision.ops.flatMap((op) => (op.kind === "chapters" ? [] : [op.ref.kind])).sort()).toEqual(["change", "change", "decision"]);
        expect(discardedBy(decided.world.data.decisions, b1)).toEqual({decision, group: "乙"});
        expect(discardedBy(decided.world.data.decisions, a1)).toBeUndefined();
        // 甲组的拍没记账，在按计划模式里、不在实际模式里；乙组的设想两种模式都不含。
        expect([a1, a2].map((id) => [isMember(change(decided.world, id), "planned"), isMember(change(decided.world, id), "actual")])).toEqual([[true, false], [true, false]]);
        expect([isMember(change(decided.world, b1), "planned"), isMember(change(decided.world, b1), "actual")]).toEqual([false, false]);
    });

    test("读取一拍时带“落选”：已定的决策里没选中的组、放弃的决策的全部组；待定的候选和选中的组不算", () => {
        const {world, decision, a1, b1} = brother();
        const read = (target: World, id: string) => changeItem(target, target.data.changes.get(id)!, "main", new TellingLocator(() => "", () => target.options.order));
        expect([a1, b1].map((id) => read(world, id).discarded)).toEqual([undefined, undefined]);
        const decided = adopt(world, decision).world;
        expect([a1, b1].map((id) => read(decided, id).discarded)).toEqual([undefined, {decision, group: "乙"}]);
        const drop = request([putDecision({...stored(world, decision), status: "dropped"})], world.version, author);
        const dropped = ok(world.publish(withAuth(drop, sign(drop, decision, "pending→dropped" as Parameters<typeof sign>[2])), "t")).world;
        expect([a1, b1].map((id) => read(dropped, id).discarded)).toEqual([{decision, group: "甲"}, {decision, group: "乙"}]);
    });

    test("拍板：没有 chosen、选不存在的组、待定的决策带 chosen 都拒收", () => {
        const {world, decision} = brother();
        const noChosen = request([putDecision({...stored(world, decision), status: "decided", conclusion: "X"})], world.version, author);
        expect(problemList(world.publish(withAuth(noChosen, sign(noChosen, decision, "pending→decided")), "t")).map((problem) => problem.code)).toContain("invalid-transition");
        const unknown = adoptRequest(world, decision, "丙");
        expect(problemList(world.publish(withAuth(unknown, sign(unknown, decision, "pending→decided")), "t")).map((problem) => problem.code)).toEqual(["invalid-transition"]);
        const chosenPending = request([putDecision({...stored(world, decision), chosen: "甲"})], world.version);
        expect(problemList(world.publish(chosenPending, "t")).map((problem) => problem.code)).toContain("invalid-transition");
    });

    test("之后记账写下甲组的一拍；作者重新打开被拒（invalid-transition，列出那一拍）；撤回记账、去掉正文讲述后重新打开成功，两拍回到设想并清空 chosen", () => {
        const {world, decision, a1, a2} = brother();
        const decided = adopt(world, decision).world;
        // 正文讲述写进甲组的 a1：自动记账。
        const written = ok(decided.publish(request([putChange({...change(decided, a1), told: [...change(decided, a1).told, body()] as StoryChange["told"]})], decided.version, author), "t")).world;
        expect(change(written, a1).booked).toBe(true);

        const reopen = (target: World) => {
            const input = request([putDecision({...stored(target, decision), status: "pending"} as Decision)], target.version, author);
            return target.publish(withAuth(input, sign(input, decision, "decided→pending")), "t");
        };
        const blocked = reopen(written);
        expect(problemList(blocked as WriteResult)).toMatchObject([{code: "invalid-transition", detail: {changes: [a1]}}]);

        const {booked: _booked, ...unbooked} = change(written, a1);
        const cleaned = ok(written.publish(request([putChange({...unbooked, told: [outline()]} as StoryChange)], written.version, author), "t")).world;
        const reopened = ok(reopen(cleaned as World) as WriteResult).world;
        expect(stored(reopened, decision)).toMatchObject({status: "pending"});
        expect(stored(reopened, decision).chosen).toBeUndefined();
        expect([a1, a2].map((id) => change(reopened, id).certainty)).toEqual(["idea", "idea"]);
    });

    test("只有已记账而没有正文讲述、或只有正文讲述而没记账（作者撤回过）的选中拍，同样挡住重新打开", () => {
        const {world, decision, a1, a2} = brother();
        const decided = adopt(world, decision).world;
        const bookedOnly = ok(decided.publish(request([putChange({...change(decided, a2), booked: true})], decided.version, author), "t")).world;
        const reopenRequest = (target: World) => request([putDecision({...stored(target, decision), status: "pending"} as Decision)], target.version, author);
        const first = reopenRequest(bookedOnly);
        expect(problemList(bookedOnly.publish(withAuth(first, sign(first, decision, "decided→pending")), "t") as WriteResult)).toMatchObject([{code: "invalid-transition", detail: {changes: [a2]}}]);
        const bodyOnly = ok(decided.publish(request([putChange({...change(decided, a1), told: [...change(decided, a1).told, body()] as StoryChange["told"]})], decided.version, author), "t")).world;
        // 写入把它记上了；作者撤回记账后正文讲述仍在，仍然挡着。
        const {booked: _booked, ...retracted} = change(bodyOnly, a1);
        const unbooked = ok(bodyOnly.publish(request([putChange(retracted as StoryChange)], bodyOnly.version, author), "t")).world;
        const second = reopenRequest(unbooked);
        expect(problemList(unbooked.publish(withAuth(second, sign(second, decision, "decided→pending")), "t") as WriteResult)).toMatchObject([{code: "invalid-transition", detail: {changes: [a1]}}]);
    });

    test("已定以后选中那组的拍不能直接改回设想（candidate-certainty）；落选组的拍不能直接改成定了", () => {
        const {world, decision, a1, b1} = brother();
        const decided = adopt(world, decision).world;
        expect(problemList(decided.publish(request([putChange({...change(decided, a1), certainty: "idea"})], decided.version, author), "t") as WriteResult).map((problem) => [problem.code, problem.ref?.id])).toEqual([["candidate-certainty", a1]]);
        const {certainty: _certainty, ...defined} = change(decided, b1);
        expect(problemList(decided.publish(request([putChange(defined as StoryChange)], decided.version, author), "t") as WriteResult).map((problem) => [problem.code, problem.ref?.id])).toEqual([["candidate-certainty", b1]]);
    });

    test("同时违反 candidate-certainty 与 invalid-certainty 时只报前者", () => {
        const {world, decision, a1} = brother();
        const decided = adopt(world, decision).world;
        const booked = ok(decided.publish(request([putChange({...change(decided, a1), booked: true})], decided.version, author), "t")).world;
        const bad = booked.publish(request([putChange({...change(booked, a1), certainty: "idea"})], booked.version, author), "t");
        expect(problemList(bad as WriteResult).map((problem) => problem.code)).toEqual(["candidate-certainty"]);
    });

    test.each([
        ["groups 与 candidates 同时给", (ids: Record<string, string>) => ({groups: groups(["甲", [ids.a!]]), candidates: ["第 3 章"]})],
        ["组 id 不是合法标识符", (ids: Record<string, string>) => ({groups: [{id: "has space", label: "x", changes: [ids.a!]}]})],
        ["同一决策里组 id 重复", (ids: Record<string, string>) => ({groups: groups(["甲", [ids.a!]], ["甲", [ids.b!]])})],
        ["组的标签超长", (ids: Record<string, string>) => ({groups: [{id: "甲", label: "长".repeat(201), changes: [ids.a!]}]})],
        ["一组没有拍", () => ({groups: groups(["甲", []])})],
        ["同一拍在两个组里", (ids: Record<string, string>) => ({groups: groups(["甲", [ids.a!]], ["乙", [ids.a!]])})],
        ["组里的拍不存在", () => ({groups: groups(["甲", ["no-such-change"]])})],
        ["待定决策的拍不是设想", (ids: Record<string, string>) => ({groups: groups(["甲", [ids.defined!]])})],
    ])("%s：拒收", (_name, make) => {
        const seeded = ok(World.empty(groupOptions()).publish(request([putChange(idea("tmp:a", 10)), putChange(idea("tmp:b", 20)), putChange(definedChange("tmp:defined", 30))], 0, author), "t"));
        const ids = {a: seeded.ids["tmp:a"]!, b: seeded.ids["tmp:b"]!, defined: seeded.ids["tmp:defined"]!};
        const result = seeded.world.publish(request([putDecision({...pending("tmp:d"), ...make(ids)} as Decision)], seeded.world.version, author), "t");
        expect(result.ok).toBe(false);
    });

    test("同一拍不能同时在两个决策的组里；组数超过 20 拒收", () => {
        const {world, a1} = brother();
        const second = world.publish(request([putDecision(pending("tmp:e", {groups: groups(["丙", [a1]])} as Partial<Decision>))], world.version, author), "t");
        expect(problemList(second as WriteResult).map((problem) => problem.code)).toContain("invalid-candidates");
        const many = Array.from({length: 21}, (_, index) => ({id: `g${String(index)}`, label: "x", changes: [a1]}));
        const tooMany = world.publish(request([putDecision(pending("tmp:f", {groups: many} as Partial<Decision>))], world.version, author), "t");
        expect(problemList(tooMany as WriteResult).map((problem) => problem.code)).toContain("invalid-candidates");
    });

    test("同一决策里不同组的拍互不比较先后：乙组的拍是甲组的前因、先后在它之后也不算 causal-inverted", () => {
        const {world, a1, b1} = brother();
        // b1 排在 a1 之后（key 30 > 10），b1 又是 a1 的前因：一般情形下“因晚于果”，不同组的候选之间不比。
        const linked = world.publish(request([putChange({...change(world, a1), causedBy: [{change: b1}]})], world.version, author), "t");
        expect(linked.ok).toBe(true);
    });

    test("还原拍板的修订：甲组一拍之后自动记账了，单独还原得到 invalid-certainty；撤回那一拍的记账、清掉正文讲述后，作者带来源还原成功，决策回到待定、甲组回到设想", () => {
        const {world, decision, a1, a2} = brother();
        const decided = adopt(world, decision);
        const written = ok(decided.world.publish(request([putChange({...change(decided.world, a1), told: [...change(decided.world, a1).told, body()] as StoryChange["told"]})], decided.world.version, author), "t")).world;
        expect(change(written, a1).booked).toBe(true);

        /** 还原请求要按预览给的 `fields` 签授权：每次还原发一个新请求 id。 */
        const revertAs = (target: World, requestId: string) => {
            const meta: RevertMeta = {requestId, by: author};
            const preview = target.previewRevert(decided.revision.id, false, meta, "t");
            if ("ok" in preview) return preview;
            const revertRequest: RevertRequest = {revert: decided.revision.id, withDependents: false, requestId, by: author};
            return target.revert(decided.revision.id, false, {...meta, authorizations: preview.needed.map((item) => sign(revertRequest, item.decision, "revert", item.fields))}, "t");
        };
        const blocked = revertAs(written, "revert-adopt");
        expect(failure(blocked)).toMatchObject({code: "validation-failed", problems: [{code: "invalid-certainty", ref: {id: a1}}]});

        const {booked: _booked, ...unbooked} = change(written, a1);
        const cleaned = ok(written.publish(request([putChange({...unbooked, told: [outline()]} as StoryChange)], written.version, author), "t")).world;
        const reverted = ok(revertAs(cleaned, "revert-adopt-2"));
        expect(stored(reverted.world, decision).status).toBe("pending");
        expect([a1, a2].map((id) => change(reverted.world, id).certainty)).toEqual(["idea", "idea"]);
    });
});

describe("canon.model 输出 48、canon.worldlines：待定决策的拍在同一条线上", () => {
    const outline = {source: "outline" as const, chapter: "ch1", anchor: "回来"};
    const idea = (id: string, key: number, extra: Partial<StoryChangeDraft> = {}): StoryChangeDraft => ({
        id, text: id.replace(/^tmp:/u, ""), certainty: "idea", at: keyAt(1, key), told: [outline] as StoryChangeDraft["told"], involves: [], patches: [], status: "active", by: {kind: "author"}, ...extra,
    });
    const put = (change: StoryChangeDraft) => ({ref: {kind: "change" as const, id: change.id}, after: change});
    const groups = (...items: [string, string[]][]) => items.map(([id, changes]) => ({id, label: `${id} 组`, changes}));

    /** 主线上的切口 cut（键 5）与从它分出的子线；主线上有设想 a（键 10）、子线上有设想 b1、b2（键 20、30）。 */
    function forkedWorld() {
        const opened = ok(World.empty(options({chapterText: () => "他回来了。"})).publish(request([
            {ref: {kind: "change", id: "tmp:cut"}, after: {id: "tmp:cut", text: "cut", at: keyAt(1, 5), told: [outline], involves: [], patches: [], status: "active", by: {kind: "author"}} as StoryChangeDraft},
            put(idea("tmp:a", 10)),
        ], 0, {kind: "author"}), "t"));
        const created = ok(opened.world.publish(request([
            {ref: {kind: "change", id: "tmp:f"}, after: {id: "tmp:f", text: "f", at: keyAt(1, 40), told: [outline], involves: [], patches: [], status: "active", by: {kind: "author"}, nature: "fork", fork: {line: "tmp:l", name: "分支", parent: "main", cut: opened.ids["tmp:cut"]!, type: "branch"}} as StoryChangeDraft},
        ], opened.world.version, {kind: "author"}), "t"));
        const line = created.ids["tmp:l"]!;
        const onLine = ok(created.world.publish(request([put(idea("tmp:b1", 20, {line})), put(idea("tmp:b2", 30, {line}))], created.world.version, {kind: "author"}), "t"));
        return {world: onLine.world, a: opened.ids["tmp:a"]!, b1: onLine.ids["tmp:b1"]!, b2: onLine.ids["tmp:b2"]!};
    }

    test("待定决策的各组拍分在两条线上：拒收（invalid-candidates）；都在子线上，或都在主线上，照常", () => {
        const {world, a, b1, b2} = forkedWorld();
        const decide = (...items: [string, string[]][]) => world.publish(request([putDecision(pending("tmp:d", {groups: groups(...items)} as Partial<Decision>))], world.version, {kind: "author"}), "t");
        expect(problems(decide(["甲", [a]], ["乙", [b1]]))).toEqual([["invalid-candidates", "groups"]]);
        expect(decide(["甲", [b1]], ["乙", [b2]]).ok).toBe(true);
        expect(decide(["甲", [a]]).ok).toBe(true);
    });
});
