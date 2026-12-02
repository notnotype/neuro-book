/**
 * 登记归属插件单数地址的测试插件（docs/specs/agent/resources.md 输出 22、验收 12）：描述顶层登记 `agent.ownerRoots`，一个服务端入口注册
 * 它改写到的方案，另一个服务端入口拿 `agentKey` 的门面建归属自己的会话。两个入口分开，不注册方案时照样建得了会话。只由测试使用。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ContributionDeclaration, PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {SCHEMES_POINT} from "nbook/plugins/files/shared/contracts";
import type {MountedSchemeSpec} from "nbook/plugins/files/shared/contracts";

import {agentKey, OWNER_ROOTS_POINT} from "../shared/contracts";
import type {AgentOwnerRootDeclaration, AgentService} from "../shared/contracts";

/** 验收 12 的登记：`box://` 改写到 `boxes://<owner.id>`，是自有根，`lock.md` 除外。 */
export const BOX_ROOT: AgentOwnerRootDeclaration = {name: "box", scheme: "boxes", own: {except: ["lock.md"]}};

export interface BoxPluginOptions {
    /** 插件 id；缺省 `nbook.test-box`（内置插件）。 */
    readonly id?: string;
    readonly declaration?: AgentOwnerRootDeclaration;
    /** 方案的容器目录（已建好的真实目录）。给 null 时不注册方案。 */
    readonly container: string | null;
}

export interface BoxPlugin {
    readonly definition: PluginDefinition;
    /** 浏览器那端登记的同一个插件：只有描述顶层的声明（产品里浏览器也按描述登记每个插件），没有入口。 */
    readonly browserDefinition: PluginDefinition;
    /** 归属这个插件的会话从这里建（`owner.plugin` 由门面盖成这个插件）；入口激活之后才有。 */
    service(): AgentService;
}

/** 挂载点就是会话的 `owner.id`，不存在时第一次写建好；谁都能读写：能不能写不是验收 12 要看的。 */
function boxesSpec(container: string): MountedSchemeSpec {
    return {
        capabilities: ["read", "write", "list", "realPath"],
        container,
        root: () => ({description: "测试用的盒子", entries: []}),
        mount: () => ({create: true}),
        authorize: () => true,
    };
}

export function boxPlugin(options: BoxPluginOptions): BoxPlugin {
    const id = options.id ?? "nbook.test-box";
    const declaration = options.declaration ?? BOX_ROOT;
    let captured: AgentService | null = null;
    const root: ContributionDeclaration<AgentOwnerRootDeclaration> = {capability: OWNER_ROOTS_POINT, id: `${id}.${declaration.name}`, declaration};
    const container = options.container;
    const entries = [defineEntry({
        id: "owner",
        location: "server",
        activationEvents: ["onStartup"],
        dependencies: [{key: agentKey}],
        activate: (context) => {
            captured = context.services.require(agentKey);
            return {};
        },
    })];
    if (container !== null) {
        entries.push(defineEntry({
            id: "scheme",
            location: "server",
            activationEvents: ["onStartup"],
            contributions: [{capability: SCHEMES_POINT, id: declaration.scheme, declaration: {}}],
            activate: () => ({contributions: {[SCHEMES_POINT]: {[declaration.scheme]: boxesSpec(container)}}}),
        }));
    }
    const activated = (): AgentService => {
        if (captured === null) throw new Error(`${id} did not activate`);
        return captured;
    };
    return {
        definition: {id, contributions: [root], entries},
        browserDefinition: {id, contributions: [root], entries: []},
        service: activated,
    };
}
