/**
 * 取书函数（docs/specs/canon/agent-tools.md 输出 27 到 30、失败表与验收 7 到 15）：写与不写 `project`、几种找不到书的回话、
 * 没有项目登记与别的租约被拒、租约的释放与取消、给审批的判定对象。
 *
 * 项目服务用一个只替换“租约”的假的：登记表、短名与引用的解析规则是真实的（合同用例拿它与真实登记表对过），不起项目子进程。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {randomUUID} from "node:crypto";
import {rm} from "node:fs/promises";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {Type} from "typebox";
import {Value} from "typebox/value";

import {createProjectRegistry} from "nbook/server/projects/registry";

import {BOOK_PARAMETER, BookParameter, bookRequired, bookSubjects, requireBook, withBook} from "./book-ref";
import type {BookRef} from "./book-ref";
import type {
    ProjectAcquireResult,
    ProjectCreateResult,
    ProjectLease,
    ProjectMetadataPatch,
    ProjectMetadataRead,
    ProjectRecord,
    ProjectRegisterResult,
    ProjectRegistryRead,
    ProjectsService,
    ProjectState,
    ProjectUnregisterResult,
    ProjectUpdateResult,
} from "./projects";

interface Book {
    readonly id: string;
    readonly name: string;
    /** 书名；null 是身份文件里没有书名。 */
    readonly title: string | null;
}

type Rejection = Extract<ProjectAcquireResult, {readonly status: "rejected"}>;

/**
 * `ProjectsService` 的替身：登记表在内存里，引用的解析与真实登记表一致（先比 id、再比短名，见合同用例）。只有租约是假的：
 * 记下每次 `acquire` 的引用与每份租约被释放了几次。`unknown-project` 的 detail 与真实管理器同写法，带着引用本身。
 */
class FakeProjects implements ProjectsService {
    readonly acquireCalls: string[] = [];
    readonly leases: {readonly lease: ProjectLease; released: number}[] = [];
    /** 设了就让 `list()` 失败成这个样子（登记表读不了）。 */
    listFailure: string | null = null;
    /** 设了，对已登记的项目也拒绝租约。 */
    rejection: Rejection | null = null;
    /** 取到租约的那一刻触发，用来造“取到租约时调用已被取消”。 */
    onAcquired: (() => void) | null = null;
    /** 这些 id 的身份文件读不出（`readMetadata` 失败）。 */
    unreadableIdentity = new Set<string>();

    constructor(readonly books: Book[]) {}

    #find(reference: string): Book | null {
        return this.books.find((book) => book.id === reference) ?? this.books.find((book) => book.name === reference) ?? null;
    }

    async list(): Promise<ProjectRegistryRead<ReadonlyArray<ProjectState>>> {
        if (this.listFailure !== null) return {ok: false, reason: "registry-invalid", detail: this.listFailure};
        return {ok: true, value: this.books.map((book) => ({id: book.id, name: book.name, path: `/books/${book.name}`, state: "stopped", generation: null, pid: null}))};
    }

    async resolve(reference: string): Promise<ProjectRegistryRead<ProjectRecord | null>> {
        const found = this.#find(reference);
        return {ok: true, value: found === null ? null : {id: found.id, name: found.name, path: `/books/${found.name}`}};
    }

    async acquire(reference: string): Promise<ProjectAcquireResult> {
        this.acquireCalls.push(reference);
        const found = this.#find(reference);
        if (found === null) return {status: "rejected", reason: "unknown-project", detail: `没有登记的项目：${reference}`};
        if (this.rejection !== null) return this.rejection;
        const entry = {
            released: 0,
            lease: {
                id: found.id,
                name: found.name,
                generation: 1,
                revoked: new AbortController().signal,
                release: (): void => {
                    entry.released += 1;
                },
            } satisfies ProjectLease,
        };
        this.leases.push(entry);
        this.onAcquired?.();
        return {status: "acquired", lease: entry.lease};
    }

    async readMetadata(id: string): Promise<ProjectMetadataRead> {
        const found = this.books.find((book) => book.id === id);
        if (found === undefined) return {ok: false, reason: "unknown-project", detail: `没有登记的项目：${id}`};
        if (this.unreadableIdentity.has(id)) return {ok: false, reason: "identity-invalid", detail: "身份文件读不出"};
        return {ok: true, metadata: {title: found.title, description: null, color: null, cover: null}, problems: []};
    }

    register(): Promise<ProjectRegisterResult> {
        throw new Error("取书不登记作品");
    }

    create(): Promise<ProjectCreateResult> {
        throw new Error("取书不新建作品");
    }

    updateMetadata(_id: string, _patch: ProjectMetadataPatch): Promise<ProjectUpdateResult> {
        throw new Error("取书不改作品信息");
    }

    unregister(): Promise<ProjectUnregisterResult> {
        throw new Error("取书不移出作品");
    }
}

const book = (name: string, title: string | null): Book => ({id: randomUUID(), name, title});

/** 一次取书的结果：成功带回 `run` 看到的书与租约，失败带码与文字。 */
type Outcome = {readonly ok: true; readonly book: BookRef; readonly lease: ProjectLease} | {readonly ok: false; readonly code: string; readonly text: string};

function call(projects: ProjectsService | null, sessionProject: string | undefined, given: unknown, signal: AbortSignal = new AbortController().signal): Promise<Outcome> {
    return withBook<Outcome>(projects, {project: sessionProject}, given, signal, async (found, lease) => ({ok: true, book: found, lease}), (code, text) => ({ok: false, code, text}));
}

function failure(outcome: Outcome): {readonly code: string; readonly text: string} {
    if (outcome.ok) throw new Error(`期望失败，得到 ${JSON.stringify(outcome.book)}`);
    return outcome;
}

/** 失败文字只讲短名：任何已登记项目的 id 都不能出现（输出 28）。 */
function expectNoIds(text: string, fake: FakeProjects, ...more: string[]): void {
    for (const id of [...fake.books.map((item) => item.id), ...more]) expect(text).not.toContain(id);
}

const xingxia = book("xingxia", "星夏");
const beishan = book("beishan", "北山");
const plain = book("plain", null);

describe("canon.agent-tools 输出 27：写与不写 project", () => {
    it("没写：落到会话所属的作品（会话头里是项目 id），不是显式指定", async () => {
        const fake = new FakeProjects([xingxia, beishan]);
        const outcome = await call(fake, xingxia.id, undefined);
        expect(outcome).toMatchObject({ok: true, book: {id: xingxia.id, name: "xingxia", explicit: false}});
        expect(fake.acquireCalls).toEqual([xingxia.id]);
    });

    it("写了短名：落到那本书，不论会话有没有所属作品", async () => {
        const fake = new FakeProjects([xingxia, beishan]);
        expect(await call(fake, xingxia.id, "beishan")).toMatchObject({ok: true, book: {id: beishan.id, name: "beishan", explicit: true}});
        expect(await call(fake, undefined, "beishan")).toMatchObject({ok: true, book: {id: beishan.id, name: "beishan", explicit: true}});
        expect(fake.acquireCalls).toEqual(["beishan", "beishan"]);
    });

    it("写项目 id 也认；写的恰是所属作品的短名或 id 时与不写落在同一本书，只是标明是写了的", async () => {
        const fake = new FakeProjects([xingxia, beishan]);
        expect(await call(fake, xingxia.id, beishan.id)).toMatchObject({ok: true, book: {id: beishan.id, explicit: true}});
        const byName = await call(fake, xingxia.id, "xingxia");
        const byId = await call(fake, xingxia.id, xingxia.id);
        const unwritten = await call(fake, xingxia.id, undefined);
        for (const outcome of [byName, byId, unwritten]) expect(outcome).toMatchObject({ok: true, book: {id: xingxia.id, name: "xingxia"}});
        expect([byName, byId, unwritten].map((outcome) => (outcome.ok ? outcome.book.explicit : null))).toEqual([true, true, false]);
    });

    it.each([
        ["空串", ""],
        ["数字", 3],
        ["null", null],
        ["对象", {name: "xingxia"}],
        ["数组", ["xingxia"]],
        ["布尔", false],
    ])("写了但写错（%s）：unknown-project，不回落到所属作品，也不去取租约", async (_label, given) => {
        const fake = new FakeProjects([xingxia, beishan]);
        const {code, text} = failure(await call(fake, xingxia.id, given));
        expect(code).toBe("unknown-project");
        expect(text).toContain("短名");
        expect(text).toContain("xingxia（星夏）");
        expectNoIds(text, fake);
        expect(fake.acquireCalls).toEqual([]);
    });
});

describe("canon.agent-tools 输出 28：找不到书", () => {
    it("没写、会话也没有所属作品：no-project，请它写短名并列出已登记的（带书名、不含 id）", async () => {
        const fake = new FakeProjects([xingxia, beishan, plain]);
        const {code, text} = failure(await call(fake, undefined, undefined));
        expect(code).toBe("no-project");
        expect(text).toContain("project");
        expect(text).toContain("xingxia（星夏）");
        expect(text).toContain("beishan（北山）");
        expectNoIds(text, fake);
        expect(fake.acquireCalls).toEqual([]);
    });

    it("写的对不上任何已登记的作品：unknown-project，引用它写的字符串，说明写短名而不是书名，并列出已登记的", async () => {
        const fake = new FakeProjects([xingxia, beishan]);
        const {code, text} = failure(await call(fake, xingxia.id, "星夏"));
        expect(code).toBe("unknown-project");
        expect(text).toContain("“星夏”");
        expect(text).toContain("短名");
        expect(text).toContain("书名");
        expect(text).toContain("xingxia（星夏）、beishan（北山）");
        expectNoIds(text, fake);
        // 租约释放与拒绝都与“没取到”无关：没有取到过租约。
        expect(fake.leases).toEqual([]);
    });

    it("写的是项目 id 写法但没登记：同样不回显会话所属作品的 id", async () => {
        const fake = new FakeProjects([xingxia]);
        const stray = randomUUID();
        const {code, text} = failure(await call(fake, xingxia.id, stray));
        expect(code).toBe("unknown-project");
        // 这是模型自己写的字符串，原样引用；会话头里的 id 不出现。
        expect(text).toContain(stray);
        expect(text).not.toContain(xingxia.id);
    });

    it("写了 project:// 或 projects://：同码，改为提示只写短名；会话有所属作品时多一句“要用本书时不写这个参数”，没有时不说", async () => {
        const fake = new FakeProjects([xingxia, beishan]);
        for (const address of ["project://", "project://notes/a.md", "projects://beishan", "projects://beishan/notes/a.md"]) {
            const withSession = failure(await call(fake, xingxia.id, address));
            expect(withSession.code).toBe("unknown-project");
            expect(withSession.text).toContain("不带地址");
            expect(withSession.text).toContain("不写这个参数");
            expect(withSession.text).toContain("xingxia（星夏）");
            expectNoIds(withSession.text, fake);

            const without = failure(await call(fake, undefined, address));
            expect(without.code).toBe("unknown-project");
            expect(without.text).toContain("不带地址");
            expect(without.text).not.toContain("不写这个参数");
        }
        // 提示是认出了地址写法，不是把它当引用去试：本书也不是用 project:// 取的。
        expect(fake.acquireCalls).toEqual([]);
    });

    it("没写、会话所属的作品已不在登记表里：unknown-project，说所属作品已不在书架上、请告诉用户；不叫它改 project，不含那个 id", async () => {
        const fake = new FakeProjects([beishan]);
        const gone = randomUUID();
        const {code, text} = failure(await call(fake, gone, undefined));
        expect(code).toBe("unknown-project");
        expect(text).toContain("不在书架上");
        expect(text).toContain("用户");
        expect(text).not.toContain(gone);
        expect(text).not.toContain("短名");
        expect(text).not.toContain("beishan");
        // 写了别的书的短名照常能用。
        expect(await call(fake, gone, "beishan")).toMatchObject({ok: true, book: {id: beishan.id}});
    });
});

describe("canon.agent-tools 输出 28：已登记作品的清单", () => {
    it("每本写“短名（书名）”，没有书名或身份文件读不出的只写短名", async () => {
        const fake = new FakeProjects([xingxia, plain, beishan]);
        fake.unreadableIdentity.add(beishan.id);
        const {text} = failure(await call(fake, undefined, undefined));
        expect(text).toContain("xingxia（星夏）、plain、beishan");
        expect(text).not.toContain("plain（");
        expect(text).not.toContain("beishan（");
    });

    it("至多 20 本：多的写总数并指向 projects://", async () => {
        const many = Array.from({length: 25}, (_, index) => book(`b${String(index + 1).padStart(2, "0")}`, `书${String(index + 1).padStart(2, "0")}`));
        const fake = new FakeProjects(many);
        const {text} = failure(await call(fake, undefined, undefined));
        expect(text).toContain("b01（书01）");
        expect(text).toContain("b20（书20）");
        expect(text).not.toContain("b21");
        expect(text).toContain("共 25 本");
        expect(text).toContain("projects://");
        expectNoIds(text, fake);
    });

    it("恰好 20 本：全列，没有“共 N 本”的收尾", async () => {
        const exactly = Array.from({length: 20}, (_, index) => book(`c${String(index + 1).padStart(2, "0")}`, null));
        const {text} = failure(await call(new FakeProjects(exactly), undefined, undefined));
        expect(text).toContain("c20");
        expect(text).not.toContain("共 20 本");
    });

    it("登记表读不了：省略清单，失败码不变", async () => {
        const fake = new FakeProjects([xingxia]);
        fake.listFailure = "登记表坏了";
        for (const given of [undefined, "nope"]) {
            const {code, text} = failure(await call(fake, undefined, given));
            expect(code).toBe(given === undefined ? "no-project" : "unknown-project");
            expect(text).not.toContain("xingxia");
        }
    });

    it("书架上一本也没有：照样回话，不列清单", async () => {
        const fake = new FakeProjects([]);
        const {code, text} = failure(await call(fake, undefined, undefined));
        expect(code).toBe("no-project");
        expect(text).toContain("project");
    });
});

describe("canon.agent-tools 失败表：project-unavailable", () => {
    it("这个实例没有项目登记：project-unavailable；没有所属作品又没写时仍先是 no-project", async () => {
        for (const given of ["xingxia", undefined]) {
            const {code, text} = failure(await call(null, xingxia.id, given));
            expect(code).toBe("project-unavailable");
            expect(text).toContain("没有项目登记");
        }
        expect(failure(await call(null, undefined, undefined)).code).toBe("no-project");
    });

    it.each(["registry-invalid", "admission-closed", "create-failed", "generation-gone"] as const)("租约被拒的别的原因（%s）不并进 unknown-project：交回原因与详情", async (reason) => {
        const fake = new FakeProjects([xingxia]);
        fake.rejection = {status: "rejected", reason, detail: `详情 ${reason}`};
        for (const [session, given] of [[xingxia.id, undefined], [undefined, "xingxia"]] as const) {
            const {code, text} = failure(await call(fake, session, given));
            expect(code).toBe("project-unavailable");
            expect(text).toContain(reason);
            expect(text).toContain(`详情 ${reason}`);
        }
    });
});

describe("租约的释放与取消", () => {
    it("成功：交给 run 的租约在 run 结束后释放一次", async () => {
        const fake = new FakeProjects([xingxia]);
        let releasedDuringRun = -1;
        const result = await withBook(fake, {project: xingxia.id}, undefined, new AbortController().signal, async () => {
            releasedDuringRun = fake.leases[0]!.released;
            return "done";
        }, () => "failed");
        expect(result).toBe("done");
        expect(releasedDuringRun).toBe(0);
        expect(fake.leases.map((entry) => entry.released)).toEqual([1]);
    });

    it("run 抛错：原样抛出，租约照样释放一次", async () => {
        const fake = new FakeProjects([xingxia]);
        const boom = new Error("世界服务挂了");
        await expect(withBook(fake, {project: xingxia.id}, undefined, new AbortController().signal, async () => {
            throw boom;
        }, () => "failed")).rejects.toBe(boom);
        expect(fake.leases.map((entry) => entry.released)).toEqual([1]);
    });

    it("取到租约时调用已被取消：cancelled，不运行 run，租约释放", async () => {
        const fake = new FakeProjects([xingxia]);
        const controller = new AbortController();
        fake.onAcquired = () => controller.abort();
        let ran = false;
        const outcome = await withBook<Outcome>(fake, {project: xingxia.id}, undefined, controller.signal, async (found, lease) => {
            ran = true;
            return {ok: true, book: found, lease};
        }, (code, text) => ({ok: false, code, text}));
        expect(failure(outcome).code).toBe("cancelled");
        expect(ran).toBe(false);
        expect(fake.leases.map((entry) => entry.released)).toEqual([1]);
    });

    it("run 看到的租约就是取到的那份：书的 id 与短名来自它", async () => {
        const fake = new FakeProjects([xingxia, beishan]);
        const outcome = await call(fake, undefined, "beishan");
        if (!outcome.ok) throw new Error(outcome.text);
        expect(outcome.lease).toBe(fake.leases[0]!.lease);
        expect(outcome.book).toEqual({id: outcome.lease.id, name: outcome.lease.name, explicit: true});
    });
});

describe("canon.agent-tools 输出 30：审批的判定对象", () => {
    it("没写 project：没有判定对象", () => {
        expect(bookSubjects({})).toEqual([]);
        expect(bookSubjects({project: undefined, other: 1})).toEqual([]);
    });

    it("写了：交出 kind 为 project、值是模型写的原字符串（短名与 id 写法不换算）", () => {
        expect(bookSubjects({project: "beishan"})).toEqual([{kind: "project", value: "beishan"}]);
        expect(bookSubjects({project: beishan.id})).toEqual([{kind: "project", value: beishan.id}]);
        expect(bookSubjects({project: "  北山 "})).toEqual([{kind: "project", value: "  北山 "}]);
    });

    it("写错了（空串、非字符串）也交出，规则按书匹配时不因写错漏掉", () => {
        expect(bookSubjects({project: ""})).toEqual([{kind: "project", value: ""}]);
        expect(bookSubjects({project: 3})).toEqual([{kind: "project", value: "3"}]);
    });
});

describe("参数声明：BOOK_PARAMETER 与 BookParameter 同一个说明、同一个判据", () => {
    it("非空字符串，说明对模型只讲短名", () => {
        expect(BOOK_PARAMETER.type).toBe("string");
        expect(BOOK_PARAMETER.minLength).toBe(1);
        expect(BOOK_PARAMETER.description).toContain("短名");
        expect(BOOK_PARAMETER.description).toContain("不写是这个会话所属的书");
        expect(BOOK_PARAMETER.description).toContain("必须写");
        expect(BOOK_PARAMETER.description).not.toMatch(/\bid\b/iu);
        expect((BookParameter as {readonly description?: string}).description).toBe(BOOK_PARAMETER.description);
    });

    it("TypeBox 版放进方法的参数对象里是可选的：不写通过，写非空字符串通过，空串与非字符串被拒", () => {
        const Args = Type.Object({project: BookParameter}, {additionalProperties: false});
        expect(Value.Check(Args, {})).toBe(true);
        expect(Value.Check(Args, {project: "xingxia"})).toBe(true);
        for (const bad of ["", 3, null, {}, false]) expect(Value.Check(Args, {project: bad})).toBe(false);
    });
});

describe("合同：替身的引用解析与真实登记表一致", () => {
    let tmp = "";
    beforeAll(async () => {
        tmp = await createTestTmpRoot("neuro-book-shared", "book-ref");
    });
    afterAll(async () => {
        if (tmp !== "") await rm(tmp, {recursive: true, force: true});
    });

    it("先比 id、再比短名：同一批引用在真实登记表与替身里解析到同一个项目", async () => {
        const stateRoot = `${tmp}/state`;
        const registry = createProjectRegistry({stateRoot, cwd: tmp});
        const created = [];
        for (const title of ["星夏", "北山", "第三本"]) {
            const result = await registry.create({title, parent: tmp});
            if (!result.ok) throw new Error(JSON.stringify(result));
            created.push(result.project);
        }
        const fake = new FakeProjects(created.map((project) => ({id: project.id, name: project.name, title: null})));
        // 引用既有 id、短名，也有一个写成另一本 id 的短名撞不上的名字、没登记的名字与空串。
        const references = [...created.flatMap((project) => [project.id, project.name]), "nope", "", created[0]!.id.toUpperCase()];
        for (const reference of references) {
            const real = await registry.resolve(reference);
            const fakeOne = await fake.resolve(reference);
            expect(real.ok && fakeOne.ok).toBe(true);
            expect(fakeOne.ok ? fakeOne.value?.id ?? null : "x").toBe(real.ok ? real.value?.id ?? null : "y");
        }
    });
});

describe("没有所属作品时 project 必填（permissions.md 输出 29）", () => {
    it("bookRequired 与 withBook 对“没有所属作品”是同一个判据：会话头没有项目才必填", () => {
        expect(bookRequired({})).toBe(true);
        expect(bookRequired({project: undefined})).toBe(true);
        expect(bookRequired({project: "p1"})).toBe(false);
    });

    it("requireBook 把 project 并进 required、版本加 +book；已经必填的原样不动，不改传入的对象", () => {
        const declaration = {version: "2", parameters: {type: "object", properties: {project: {type: "string"}}, required: ["names"]}};
        expect(requireBook(declaration)).toEqual({version: "2+book", parameters: {type: "object", properties: {project: {type: "string"}}, required: ["names", "project"]}});
        expect(declaration.parameters.required).toEqual(["names"]);
        const required = {version: "4", parameters: {required: ["project"]}};
        expect(requireBook(required)).toBe(required);
    });
});
