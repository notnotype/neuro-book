/**
 * Profile 目录（docs/specs/agent/contributions.md 输出 7、8、11）：插件经 `agent.profiles` 贡献的与用户在状态根里写的。
 * key 由来源前缀区分（插件的以插件 id 开头，用户的以 `user.` 开头），同名不覆盖。
 *
 * 插件 Profile 的目录来自清单声明，不激活提供方；解析时才触发 `onAgentProfile:<key>`。提供方发布或撤回时通知用这个
 * key 的会话重新解析（内核的 `profilesChanged`）。
 */

import type {ContributionDeclarations, ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import type {AnyProfile} from "@notnotype/nb-harness/kernel/contracts";

import type {ProfileEntry, ProfileProblem, ProfileStatus} from "../shared/contracts";
import {EXTENSIONS_POINT, onAgentProfile, PROFILES_POINT} from "../shared/points";
import type {AgentProfileDeclaration, AgentProfileImplementation} from "../shared/points";

import type {ToolRequirements} from "../shared/profile-tools";

type Handle = ContributionHandle<AgentProfileDeclaration, AgentProfileImplementation>;

/** 用户级 Profile 的一层（`profile-bundles.ts`）；目录只经这个形状用它。 */
export interface UserProfiles {
    /** `problem`：最近一次打包或求值的错误；`usable`：有没有成功过的包（有错误时还在用上一次的），`tools`、`modelNeeds` 来自它。 */
    list(): readonly {readonly key: string; readonly name: string; readonly description: string; readonly tools: ToolRequirements; readonly modelNeeds?: ProfileEntry["modelNeeds"]; readonly referencedExtensions?: readonly string[]; readonly usable: boolean; readonly problem?: ProfileProblem}[];
    resolve(key: string): AnyProfile | undefined;
}

export const USER_PROFILE_PREFIX = "user.";

export interface ProfileCatalogOptions {
    readonly declarations: ContributionDeclarations;
    readonly activate: (event: string) => Promise<boolean>;
    /** 这些 key 的 Profile 变了：用它们的会话重新解析。 */
    readonly changed: (keys: readonly string[]) => void;
    /** 提供方的发布与撤回：目录的状态可能变了，界面要重取。 */
    readonly catalogChanged: () => void;
    /** 此刻所有工具声明的 id（算可用性）。 */
    readonly toolIds: () => ReadonlySet<string>;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export class ProfileCatalog {
    readonly #published = new Map<string, Handle>();
    readonly #merged = new WeakMap<Handle, {readonly base: AnyProfile; readonly profile: AnyProfile}>();
    #user: UserProfiles | null = null;

    constructor(private readonly options: ProfileCatalogOptions) {}

    readonly receiver: ContributionReceiver<AgentProfileDeclaration, AgentProfileImplementation> = {
        published: (handle) => {
            this.#published.set(handle.id, handle);
            this.options.changed([handle.id]);
            this.options.catalogChanged();
        },
        revoke: (handle) => {
            if (this.#published.get(handle.id) !== handle) return;
            this.#published.delete(handle.id);
            this.options.changed([handle.id]);
            this.options.catalogChanged();
        },
    };

    /** 扩展的发布或撤回：引用了它的 Profile 的可用性可能变了。 */
    extensionsChanged(): void {
        this.options.catalogChanged();
    }

    attachUser(user: UserProfiles): void {
        this.#user = user;
    }

    list(): ProfileEntry[] {
        const tools = this.options.toolIds();
        // 引用的扩展按清单里的声明算（不激活提供方）：拼错或没装提供它的插件，在目录里就看得到，不等选了才在建会话时失败。
        const extensions = new Set(this.options.declarations.list(EXTENSIONS_POINT).map((descriptor) => descriptor.id));
        const availability = (requirements: ToolRequirements, referenced: readonly string[] = []): {status: ProfileStatus; problem?: ProfileProblem} => {
            const missing = requirements.required.filter((id) => !tools.has(id));
            if (missing.length > 0) return {status: "unavailable", problem: {code: "tools-missing", tools: missing}};
            const absent = referenced.filter((id) => !extensions.has(id));
            return absent.length === 0 ? {status: "ok"} : {status: "unavailable", problem: {code: "extensions-missing", extensions: absent}};
        };
        const fromPlugins = this.options.declarations.list<AgentProfileDeclaration>(PROFILES_POINT).map((descriptor): ProfileEntry => ({
            key: descriptor.id,
            name: descriptor.declaration.name,
            description: descriptor.declaration.description,
            source: descriptor.plugin,
            ...availability(descriptor.declaration.tools, descriptor.declaration.referencedExtensions),
            ...(descriptor.declaration.hidden === true ? {hidden: true as const} : {}),
            ...(descriptor.declaration.icon === undefined ? {} : {icon: descriptor.declaration.icon}),
            tools: descriptor.declaration.tools,
            ...(descriptor.declaration.defaultTools === false ? {defaultTools: false as const} : {}),
            ...(descriptor.declaration.referencedExtensions === undefined ? {} : {referencedExtensions: descriptor.declaration.referencedExtensions}),
            ...(descriptor.declaration.role === undefined ? {} : {role: descriptor.declaration.role}),
            ...(descriptor.declaration.modelNeeds === undefined ? {} : {modelNeeds: descriptor.declaration.modelNeeds}),
            ...(descriptor.declaration.agents === undefined ? {} : {agents: descriptor.declaration.agents}),
            ...(descriptor.declaration.skills === undefined ? {} : {skills: descriptor.declaration.skills}),
            ...(descriptor.declaration.stickers === undefined ? {} : {stickers: descriptor.declaration.stickers}),
            ...(descriptor.declaration.starters === undefined ? {} : {starters: descriptor.declaration.starters}),
            ...(descriptor.declaration.display === undefined ? {} : {display: descriptor.declaration.display}),
        }));
        const pluginKeys = new Set(fromPlugins.map((entry) => entry.key));
        const fromUser = (this.#user?.list() ?? []).map((profile): ProfileEntry => ({
            key: profile.key,
            name: profile.name,
            description: profile.description,
            source: "user",
            // 插件已用了这个 key：插件的优先，用户的这份不可用（同名不覆盖，contributions.md 输出 7）。
            // 从来没成功过的解析不到，算不可用；成功过的继续用上一次的包，算有错误（输出 12）。
            ...(pluginKeys.has(profile.key) ? {status: "unavailable", problem: {code: "key-taken"}} : profile.problem === undefined ? availability(profile.tools, profile.referencedExtensions) : {status: profile.usable ? "error" : "unavailable", problem: profile.problem}),
            ...(profile.usable ? {tools: {required: [...profile.tools.required], optional: [...profile.tools.optional]}} : {}),
            ...(profile.usable && profile.referencedExtensions !== undefined ? {referencedExtensions: [...profile.referencedExtensions]} : {}),
            ...(profile.modelNeeds === undefined ? {} : {modelNeeds: profile.modelNeeds}),
        }));
        return [...fromPlugins, ...fromUser];
    }

    /** 工具集用的要求：插件 Profile 来自声明，用户 Profile 来自装载好的 Profile。 */
    /**
     * 来源按登记判定，不只看前缀：发布者 `user` 的插件也能贡献 `user.` 开头的 key（平台只保留 `nbook`），插件贡献了的就是插件的。
     */
    #fromPlugin(key: string): boolean {
        return this.options.declarations.get(PROFILES_POINT, key) !== null;
    }

    requirements(key: string): ToolRequirements {
        if (!this.#fromPlugin(key) && key.startsWith(USER_PROFILE_PREFIX)) {
            const found = this.#user?.list().find((profile) => profile.key === key);
            return found?.tools ?? {required: [], optional: []};
        }
        const declared = this.options.declarations.get<AgentProfileDeclaration>(PROFILES_POINT, key)?.declaration;
        if (declared === undefined) return {required: [], optional: []};
        return {...declared.tools, ...(declared.defaultTools === false ? {defaultTools: false as const} : {})};
    }

    /** 声明里的缺省模型角色；用户级 Profile 没有声明，用 Profile 设置。 */
    defaultRole(key: string): string | undefined {
        return this.options.declarations.get<AgentProfileDeclaration>(PROFILES_POINT, key)?.declaration.role;
    }

    /**
     * 插件 Profile 的引用只认声明（contributions.md 的“按需扩展”）：交给内核的是实现加上声明的 `referencedExtensions`。结果按句柄
     * 记下：内核按对象相等判断 Profile 没变，每次交一个新对象会让每次 `profilesChanged` 都把扩展摘下再装回。
     */
    #withDeclaredReferences(handle: Handle): AnyProfile {
        // 先经句柄取实现：入口停止中、撤回还没送达时它抛错（算解析不到），缓存不能绕过这一步。
        const implementation = handle.implementation();
        const cached = this.#merged.get(handle);
        if (cached !== undefined && cached.base === implementation) return cached.profile;
        const declared = handle.declaration.referencedExtensions;
        const own = implementation.referencedExtensions;
        if (own !== undefined && JSON.stringify([...own].sort()) !== JSON.stringify([...(declared ?? [])].sort())) {
            this.options.report("profile-references-mismatch", `profile ${handle.id} lists referencedExtensions in its implementation that differ from its declaration; the declaration is used`, {profile: handle.id, declared: declared ?? [], implementation: [...own]});
        }
        const merged = declared === undefined && own === undefined ? implementation : {...implementation, referencedExtensions: declared ?? []} as AnyProfile;
        this.#merged.set(handle, {base: implementation, profile: merged});
        return merged;
    }

    /** 内核的 `profiles.resolve`：插件的要激活提供方。 */
    async resolve(key: string): Promise<AnyProfile | undefined> {
        if (!this.#fromPlugin(key)) return key.startsWith(USER_PROFILE_PREFIX) ? this.#user?.resolve(key) : undefined;
        let handle = this.#published.get(key);
        if (handle === undefined && await this.options.activate(onAgentProfile(key))) handle = this.#published.get(key);
        if (handle === undefined) return undefined;
        try {
            return this.#withDeclaredReferences(handle);
        } catch (error) {
            // 句柄在激活与取实现之间被撤回：算解析不到，撤回已经通知会话。
            this.options.report("profile-revoked-while-resolving", `profile ${key} was withdrawn while it was being resolved`, {profile: key, message: error instanceof Error ? error.message : String(error)});
            return undefined;
        }
    }
}
