/**
 * 归属插件的单数地址与自有根（docs/specs/agent/resources.md 的“输入与前置条件”与输出 22）：贡献点 `agent.ownerRoots`、它的声明，
 * 以及挑出生效登记、按会话的归属改写与拼自有目录的函数。服务端的资源视图与浏览器的对话侧共用这一份，同一个地址两边改写成同一个
 * 全局地址。
 *
 * 登记在进程生命期内不变（声明只在插件登记时定），两端各在 `nbook.agent` 的入口激活时挑一次，之后只查表。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {ContributionDeclarations, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";

import {parseAddress, pathProblem} from "nbook/plugins/files/shared/contracts";

export const OWNER_ROOTS_POINT = "agent.ownerRoots";

/**
 * 声明里的名字与路径只收字符串：不合规的由 `validOwnerRoots` 判、写 `agent.owner-root-invalid`。写成 schema 的 `pattern` 会让内核先拒掉，
 * 诊断就不是 Spec 写的那一条了。
 */
export const OwnerRootDeclarationSchema = Type.Object({
    /** 单数地址的名字，例如 `bot`。 */
    name: Type.String(),
    /** 改写到的方案，例如 `bots`。 */
    scheme: Type.String(),
    /** 给了就是自有根；`except` 是根下不算自有目录的相对路径。 */
    own: Type.Optional(Type.Object({except: Type.Optional(Type.Array(Type.String()))}, {additionalProperties: false})),
    /** 同一个 `owner.id` 的几个会话都写这个根：`write` 覆盖已有文件前先核对会话见过的内容。 */
    shared: Type.Optional(Type.Literal(true)),
}, {additionalProperties: false});
export type AgentOwnerRootDeclaration = Static<typeof OwnerRootDeclarationSchema>;

/** 只有顶层声明：两端都要同一批声明，浏览器不能等服务端入口激活。贡献 id 以插件 id 加点开头，名字在声明里（同名的冲突才诊断得出）。 */
export const ownerRootsPoint: ContributionPointDefinition<AgentOwnerRootDeclaration> = {id: OWNER_ROOTS_POINT, implementation: "none", idPrefix: "plugin", schema: OwnerRootDeclarationSchema};

/** 一条生效的登记。 */
export interface OwnerRoot {
    readonly name: string;
    /** 登记它的插件：会话头的 `owner.plugin` 是它时才改写。 */
    readonly plugin: string;
    readonly scheme: string;
    /** 自有根的例外（相对根）；不是自有根为 null。 */
    readonly except: readonly string[] | null;
    readonly shared: boolean;
}

/** 生效的登记，按名字。 */
export type OwnerRoots = ReadonlyMap<string, OwnerRoot>;

/** 已有含义的单数地址与全局方案，登记不能占（resources.md 输出 22）。 */
const RESERVED_NAMES: ReadonlySet<string> = new Set(["project", "session", "profile", "tmp", "user", "projects"]);
/**
 * 第三方插件的 id 不能以 `nbook.` 开头（runtime/plugin-manifest.md 的“清单无效”），所以这个前缀就是内置插件。同 `files.schemes` 的
 * 注册表（`files/backend/registry.ts`）：单数地址改写成方案地址，方案只收内置插件，登记也只收内置插件。
 */
const BUILTIN_PREFIX = "nbook.";

/** 合法的方案名：`parseAddress` 认得出 `<名字>://` 且整段就是方案名。 */
const isSchemeName = (name: string): boolean => {
    const parsed = parseAddress(`${name}://`);
    return parsed.ok && parsed.address.scheme === name && parsed.address.path === "";
};

function declarationProblem(plugin: string, declaration: AgentOwnerRootDeclaration): string | null {
    if (!plugin.startsWith(BUILTIN_PREFIX)) return "only built-in plugins can register owner roots";
    if (!isSchemeName(declaration.name)) return `${declaration.name} is not a valid scheme name`;
    if (RESERVED_NAMES.has(declaration.name)) return `${declaration.name} is reserved`;
    if (!isSchemeName(declaration.scheme)) return `${declaration.scheme} is not a valid scheme name`;
    // 空串是根本身：整个根都是例外就不必登记自有根，按写错处理。
    for (const item of declaration.own?.except ?? []) {
        if (item === "") return "an except path cannot be empty";
        const problem = pathProblem(item);
        if (problem !== null) return `except path ${item}: ${problem}`;
    }
    return null;
}

/**
 * 挑出生效的登记（resources.md 输出 22）。不合规的这一条不生效、报 `owner-root-invalid`；两个插件登记同一个名字时两条都不生效、报
 * `owner-root-conflict`，结果不随加载顺序变。不合规的先剔掉，不参与同名的比较。`report` 不给时不报：诊断只在服务端写一次，浏览器
 * 按同一批声明算出同一张表。
 */
export function validOwnerRoots(declarations: ContributionDeclarations, report?: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void): OwnerRoots {
    const byName = new Map<string, OwnerRoot[]>();
    for (const descriptor of declarations.list<AgentOwnerRootDeclaration>(OWNER_ROOTS_POINT)) {
        const {declaration, plugin} = descriptor;
        const problem = declarationProblem(plugin, declaration);
        if (problem !== null) {
            report?.("owner-root-invalid", `the owner root ${descriptor.id} of ${plugin} is left out: ${problem}`, {id: descriptor.id, plugin, name: declaration.name});
            continue;
        }
        const list = byName.get(declaration.name) ?? [];
        list.push({name: declaration.name, plugin, scheme: declaration.scheme, except: declaration.own === undefined ? null : [...(declaration.own.except ?? [])], shared: declaration.shared === true});
        byName.set(declaration.name, list);
    }
    const valid = new Map<string, OwnerRoot>();
    for (const [name, list] of byName) {
        if (list.length === 1) valid.set(name, list[0]!);
        else report?.("owner-root-conflict", `${list.map((item) => item.plugin).join(" and ")} both register the owner root ${name}; neither is used`, {name, plugins: list.map((item) => item.plugin)});
    }
    return valid;
}

export type OwnerRootAddress =
    | {readonly ok: true; readonly address: string}
    | {readonly ok: false; readonly code: "no-owner-root" | "invalid-address"; readonly detail: string};

/**
 * `owner.id` 要能原样当方案下的一段：内核对会话头只限定字符（`[A-Za-z0-9._-]`），`.`、`..` 照样收，拼出来的 `boxes://..` 不是合法的
 * 全局地址。空串与 `/` 也在这里挡，不依赖内核那条限定一直不变。
 */
const isSegment = (id: string): boolean => id !== "" && !id.includes("/") && pathProblem(id) === null;

/** 这个会话改写得了这条登记：归属的插件就是登记的插件，`owner.id` 是合法的一段。 */
const rewritable = (owner: SessionOwner | undefined, root: OwnerRoot): boolean => owner !== undefined && owner.plugin === root.plugin && isSegment(owner.id);

/**
 * `<name>://<path>` 按会话的归属改写（resources.md 输出 22）。名字没有生效的登记时为 null：它不是单数地址，调用方原样交出。路径先校验
 * 再拼接，不做去点段（输出 1）。`owner` 为 undefined 是没有归属；`owner.id` 不是合法的一段时同样得 `no-owner-root`。
 */
export function ownerRootAddress(name: string, path: string, owner: SessionOwner | undefined, roots: OwnerRoots): OwnerRootAddress | null {
    const root = roots.get(name);
    if (root === undefined) return null;
    const problem = pathProblem(path);
    if (problem !== null) return {ok: false, code: "invalid-address", detail: `${name}://${path}: ${problem}`};
    if (owner === undefined || owner.plugin !== root.plugin) return {ok: false, code: "no-owner-root", detail: `${name}:// is only available in sessions owned by ${root.plugin}`};
    if (!isSegment(owner.id)) return {ok: false, code: "no-owner-root", detail: `the session's owner id ${JSON.stringify(owner.id)} cannot name a directory under ${root.scheme}://`};
    const base = `${root.scheme}://${owner.id}`;
    return {ok: true, address: path === "" ? base : `${base}/${path}`};
}

/**
 * 这个会话的自有根与例外、几个会话共用的根（单数写法，宿主布局的 `own` 与 `sharedWrites`，permissions.md 输出 26）。只给改写得了的：归属的插件就是登记的插件、`owner.id`
 * 是合法的一段。改写不了的根进了布局会让整份自有目录展开失败（host-kit.md 输出 10），所以不满足条件的会话不加。按名字排，结果不随
 * 登记先后变。
 */
export function ownLayoutOf(owner: SessionOwner | undefined, roots: OwnerRoots): {readonly roots: readonly string[]; readonly except: readonly string[]; readonly shared: readonly string[]} {
    const usable = [...roots.values()].filter((root) => rewritable(owner, root)).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const own = usable.filter((root) => root.except !== null);
    return {
        roots: own.map((root) => `${root.name}://`),
        except: own.flatMap((root) => root.except!.map((item) => `${root.name}://${item}`)),
        shared: usable.filter((root) => root.shared).map((root) => `${root.name}://`),
    };
}
