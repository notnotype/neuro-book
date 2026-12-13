/**
 * 没有所属作品的会话里，声明了 `book` 的工具 `project` 必填（docs/specs/agent/permissions.md 输出 29，agent/contributions.md 输出 29）：
 * 工具集按会话算声明，有所属作品的会话与改动前一字不差。内核据必填的声明在批准之前拒收漏写的调用，这一段在
 * `canon/agent-books-session.test.ts` 与 nb-harness 的 `tools.test.ts` 里；这里只测工具集怎样算出两种声明。
 */

import {describe, expect, test} from "bun:test";

import type {ContributionDeclarations, ContributionDescriptor} from "@notnotype/nb-runtime/plugins";

import {TOOLS_POINT} from "../shared/points";
import type {AgentToolDeclaration} from "../shared/points";
import {AgentTools} from "./tools";

const REQUIREMENTS = {required: [], optional: []};

function toolsOf(items: ReadonlyArray<{id: string; declaration: Partial<AgentToolDeclaration>}>): AgentTools {
    const all = items.map(({id, declaration}): ContributionDescriptor => ({
        capability: TOOLS_POINT,
        id,
        plugin: "acme.book",
        entry: null,
        location: "server",
        declaration: {description: id, parameters: {type: "object"}, version: "1", effect: "read", defaultForAll: true, ...declaration},
    }) as never);
    const declarations: ContributionDeclarations = {
        get: (capability, id) => (all.find((item) => item.capability === capability && item.id === id) as never) ?? null,
        list: (capability) => all.filter((item) => item.capability === capability) as never,
    };
    return new AgentTools({declarations, evalObjectOf: () => undefined, clock: {now: () => 0} as never, activate: async () => true, report: () => undefined, services: () => ({}) as never, catalogChanged: () => undefined});
}

const properties = {project: {type: "string", minLength: 1}, names: {type: "array"}};

describe("book 工具的声明按会话算（permissions.md 输出 29）", () => {
    const tools = toolsOf([
        {id: "acme.book.read", declaration: {version: "2", book: true, parameters: {type: "object", properties, required: ["names"]}}},
        {id: "acme.book.tree", declaration: {version: "3", book: true, parameters: {type: "object", properties}}},
        {id: "acme.book.plain", declaration: {version: "1", parameters: {type: "object", properties}}},
    ]);
    const declared = (project: string | undefined) => Object.fromEntries(tools.forSession(REQUIREMENTS, undefined, false, project === undefined ? {} : {project}).map((item) => [item.id, item]));

    test("没有所属作品：book 工具的 project 加进 required（原有的必填项保留、原来没有 required 的新建）、版本加 +book；没声明 book 的不变", () => {
        const loose = declared(undefined);
        expect(loose["acme.book.read"]).toMatchObject({version: "2+book", parameters: {required: ["names", "project"], properties}});
        expect(loose["acme.book.tree"]).toMatchObject({version: "3+book", parameters: {required: ["project"]}});
        expect(loose["acme.book.plain"]).toMatchObject({version: "1"});
        expect((loose["acme.book.plain"]!.parameters as {required?: unknown}).required).toBeUndefined();
    });

    test("有所属作品：声明与没有 book 标记时一字不差（版本、参数都不变）；注册表里的原声明不被改写", () => {
        const bound = declared("p1");
        // 与注册表里的原声明逐字相等（不是子集匹配）：多挂一个字段、改了 properties 都会挂。声明里的函数每次新建，比数据部分。
        const data = (declaration: unknown): unknown => JSON.parse(JSON.stringify(declaration));
        for (const id of ["acme.book.read", "acme.book.tree", "acme.book.plain"]) expect(data(bound[id]), id).toEqual(data(tools.all().get(id)));
        expect(bound["acme.book.read"]).toMatchObject({version: "2", parameters: {required: ["names"]}});
        expect(bound["acme.book.tree"]).toMatchObject({version: "3"});
        expect((bound["acme.book.tree"]!.parameters as {required?: unknown}).required).toBeUndefined();
        // 先算没有作品的、再算有作品的：前一次的结果不留在共享的声明里。
        declared(undefined);
        expect(declared("p2")["acme.book.tree"]).toMatchObject({version: "3"});
        expect(tools.all().get("acme.book.tree")).toMatchObject({version: "3"});
    });

    test("project 已经在 required 里的声明不重复加、版本也不再加后缀", () => {
        const already = toolsOf([{id: "acme.book.write", declaration: {version: "4", book: true, parameters: {type: "object", properties, required: ["project", "title"]}}}]);
        const [declaration] = already.forSession(REQUIREMENTS, undefined, false, {});
        expect(declaration).toMatchObject({version: "4", parameters: {required: ["project", "title"]}});
    });
});
