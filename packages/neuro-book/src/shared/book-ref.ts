/**
 * 取书：Agent 的工具与 eval 方法里“这次调用落在哪本书”的唯一实现（docs/specs/canon/agent-tools.md 输出 27、28、30）。
 *
 * 放在 `src/shared/`、不依赖任何插件与 nb-harness：设定与剧情两个插件的后端都要用，而跨插件的运行时导入只能指向对方的
 * `shared/contracts.ts`（`architecture.test.ts`），所以它不交工具结果，只交 `{code, text}`，由各插件包成自己的结果；各插件
 * 在它之上套自己的世界合同。架构测试保证这两个插件不再自己读会话所属的作品、不自己取租约。
 *
 * 对模型只讲短名：会话头与程序间传的是项目 id，代码两种都认，但失败文字里不出现任何项目 id（模型自己写在 `project` 里的字符串
 * 原样引用除外）。
 */

import {Type} from "typebox";

import type {ProjectLease, ProjectsService} from "./projects";

/** 这次调用落在的书。 */
export interface BookRef {
    /** 项目 id。 */
    readonly id: string;
    /** 短名。 */
    readonly name: string;
    /** 调用写了 `project`（与不写、落到会话所属的作品相区别；写的恰是所属作品时也为真）。 */
    readonly explicit: boolean;
}

/**
 * `project` 参数的说明，对模型只讲短名。最后一句要求写入别的书时也写：漏写的写入会静默落到会话所属的作品，
 * 所以写入的回话总标作品名（输出 29），这里先请它每次都写。
 */
const BOOK_DESCRIPTION = "哪本书：作品的短名（projects:// 列出的短名）。不写是这个会话所属的书；会话没有所属的书时必须写。读写别的书时每次都写，包括写入。";

/** 工具声明里 `parameters.properties.project` 的 JSON Schema。内核在审批之前按它校验：空串与非字符串到不了 `execute`。 */
export const BOOK_PARAMETER = {type: "string", minLength: 1, description: BOOK_DESCRIPTION} as const;

/** eval 方法的参数里 `project` 的 TypeBox 版：与 `BOOK_PARAMETER` 同一个判据、同一段说明，可选。 */
export const BookParameter = Type.Optional(Type.String({minLength: 1, description: BOOK_DESCRIPTION}));

/**
 * 这个会话的 `book` 工具要不要把 `project` 声明成必填（permissions.md 输出 29）：会话没有所属作品，漏写 `project` 时 `withBook` 只能返回
 * `no-project`，而那是批准之后才发生的。判据只在这里，工具集的声明与 `withBook` 对“没有所属作品”的理解一致。
 */
export const bookRequired = (session: BookSession): boolean => session.project === undefined;

/** 必填 `project` 的声明版本后缀（`requireBook`）。 */
export const BOOK_VERSION_SUFFIX = "+book";

/**
 * 给 `book` 工具的声明加上“`project` 必填”：写进 `parameters.required`，版本加 `+book` 后缀。内核只认版本来判断工具集有没有变，所以声明
 * 因会话而异（有所属作品的会话与改动前一字不差）时，版本必须跟着变，否则同一个版本在不同会话里写着不同的参数。
 */
export function requireBook<D extends {readonly parameters: Readonly<Record<string, unknown>>; readonly version: string}>(declaration: D): D {
    const required = Array.isArray(declaration.parameters["required"]) ? (declaration.parameters["required"] as string[]) : [];
    if (required.includes("project")) return declaration;
    return {...declaration, parameters: {...declaration.parameters, required: [...required, "project"]}, version: `${declaration.version}${BOOK_VERSION_SUFFIX}`};
}

/** 取书失败的码：前三个是失败表里的，`cancelled` 是调用在取到租约时已被取消。 */
export type BookFailureCode = "no-project" | "unknown-project" | "project-unavailable" | "cancelled";

/** 清单里至多列出的作品数；多的写总数并指向 `projects://`。 */
const LISTED_LIMIT = 20;

/**
 * 已登记作品的清单，接在失败文字后面：每本写“短名（书名）”，没有书名的只写短名；用户说的是书名，所以带上。登记表读不了时返回空串
 * （省略清单，不另编一句）。书名只是提示：读不出的那本照写短名。
 */
async function registeredText(projects: ProjectsService | null): Promise<string> {
    if (projects === null) return "";
    let listed;
    try {
        listed = await projects.list();
    } catch {
        return "";
    }
    if (!listed.ok) return "";
    if (listed.value.length === 0) return "书架上还没有作品。";
    const shown = listed.value.slice(0, LISTED_LIMIT);
    const entries = await Promise.all(shown.map(async (project) => {
        try {
            const read = await projects.readMetadata(project.id);
            const title = read.ok ? read.metadata.title : null;
            return title === null ? project.name : `${project.name}（${title}）`;
        } catch {
            return project.name;
        }
    }));
    const more = listed.value.length > LISTED_LIMIT ? `等共 ${String(listed.value.length)} 本，读 projects:// 看全部` : "";
    return `已登记：${entries.join("、")}${more}。`;
}

/** 写的是地址（`project://`、`projects://…`）而不是短名。 */
const isAddress = (given: string): boolean => given.startsWith("project://") || given.startsWith("projects://");

/**
 * 会话里与取书有关的一项：会话所属的作品（会话头里的项目 id，没有则缺省）。工具实现的 `create(session)` 收到的会话对象本身就带它，
 * 原样交给 `withBook`；读它的只有 `withBook`（架构测试拦别处读 `session.project`），所以调用方不解构、不转手。
 */
export interface BookSession {
    readonly project?: string | undefined;
}

/**
 * 找到这次调用的书、取它的项目租约、运行 `run`、释放租约。失败交 `fail(code, text)` 包成调用方自己的结果。
 *
 * 先后：没写 `project` 又没有所属作品为 `no-project`；没有项目登记为 `project-unavailable`；写了但写错（空串、非字符串）与写了地址
 * 为 `unknown-project`，不回落到所属作品、也不去取租约；其余交 `projects.acquire`。租约被拒时，`unknown-project` 与别的原因分开：
 * 前者按来源说话（模型写的名字对不上，或会话所属的作品已被移出书架），后者仍是 `project-unavailable`。
 *
 * 取到租约后先看调用有没有被取消，`run` 抛的错原样抛出，租约在 `finally` 里释放。
 */
export async function withBook<R>(
    projects: ProjectsService | null,
    session: BookSession,
    given: unknown,
    signal: AbortSignal,
    run: (book: BookRef, lease: ProjectLease) => Promise<R>,
    fail: (code: BookFailureCode, text: string) => R,
): Promise<R> {
    const sessionProject = session.project;
    const explicit = given !== undefined;
    if (!explicit && sessionProject === undefined) {
        return fail("no-project", `这个会话没有所属的作品。要在 project 参数里写哪本书：作品的短名。${await registeredText(projects)}`);
    }
    if (projects === null) return fail("project-unavailable", "这个实例没有项目登记，设定工具用不了。");

    if (explicit && (typeof given !== "string" || given === "")) {
        const what = given === "" ? "project 不能是空串" : `project 要写成字符串，收到的是 ${given === null ? "null" : typeof given}`;
        return fail("unknown-project", `${what}，要写作品的短名。${await registeredText(projects)}`);
    }
    if (typeof given === "string" && isAddress(given)) {
        const hint = sessionProject === undefined ? "" : "要用本书时不写这个参数；";
        return fail("unknown-project", `project 只写作品的短名，不带地址。${hint}别的书写它的短名。${await registeredText(projects)}`);
    }

    const reference = typeof given === "string" ? given : sessionProject!;
    const acquired = await projects.acquire(reference);
    if (acquired.status === "rejected") {
        if (acquired.reason !== "unknown-project") return fail("project-unavailable", `作品打不开：${acquired.reason}（${acquired.detail}）`);
        // 被拒的 detail 带着引用本身；会话头里的引用是项目 id，不交给模型。
        if (!explicit) return fail("unknown-project", "这个会话所属的作品已经不在书架上，设定工具用不了；请告诉用户。");
        return fail("unknown-project", `没有叫“${reference}”的作品。project 写作品的短名，不是书名。${await registeredText(projects)}`);
    }
    const {lease} = acquired;
    try {
        if (signal.aborted) return fail("cancelled", "调用已取消。");
        return await run({id: lease.id, name: lease.name, explicit}, lease);
    } finally {
        lease.release();
    }
}

/** 给审批的判定对象（输出 30）：规则与审批模型据此知道这次调用指的是哪本书。形状与 `agent.tools` 的 `ToolSubject` 的通用一支相同。 */
export interface BookSubject {
    readonly kind: "project";
    readonly value: string;
}

/**
 * 写了 `project` 时交出 `{kind: "project", value: <模型写的原字符串>}`，没写交空。字面比：短名与 id 写法不换算；写错的值也交出，
 * 免得按书写的拒绝规则被写错的值绕开（内核在审批之前已按参数声明拒收它们，这里是兜底）。
 */
export function bookSubjects(args: Readonly<Record<string, unknown>>): readonly BookSubject[] {
    const given = args["project"];
    if (given === undefined) return [];
    return [{kind: "project", value: typeof given === "string" ? given : String(given)}];
}
