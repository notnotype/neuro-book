/**
 * 方案注册与挂载方案的合同（docs/specs/workspace/resources.md 的“方案注册”“挂载方案”）。
 *
 * 注册方经贡献点 `files.schemes` 交出声明式的挂载方案：根的说明与条目、挂载点、授权规则；真实目录的打开、读写与寿命都由
 * `nbook.files` 管理，注册方不碰文件。服务端插件经写入接口（`workspace-files.ts`）按全局地址访问 `user://`、`projects://`
 * 与已注册的方案。这里不引 Node：类型要能被浏览器构建的共享代码引用。
 */

import type {ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteCause, RemoteFailureCode} from "@notnotype/nb-runtime/remote";
import type {ConsumerIdentity} from "@notnotype/nb-runtime/services";

import type {Baseline, FilesFailureCode} from "./contracts";

export const SCHEMES_POINT = "files.schemes";

/**
 * 贡献 id 就是方案名（不加插件前缀）。`project`、`user`、`projects` 由 `nbook.files` 自己提供，注册被拒；只接受内置插件的
 * 注册，由接收者核对。
 */
export const schemesPoint: ContributionPointDefinition<Record<string, never>> = {id: SCHEMES_POINT, implementation: "required"};

/** `nbook.files` 自己提供、不接受注册的方案。 */
export const RESERVED_SCHEMES: ReadonlySet<string> = new Set(["project", "user", "projects"]);

export type SchemeCapability = "read" | "write" | "list" | "realPath";
/**
 * 授权回调看到的操作。新建、删除、改名、移动属于写能力，复制的源（`copy-source`）属于读能力；复制与移动的目标按 `create`
 * 判。删除、改名、移动与复制只经浏览器合同发起（`schemesFilesContract`），不进写入接口。
 */
export type SchemeOperation = "read" | "list" | "write" | "create" | "realPath" | "delete" | "rename" | "move" | "copy-source";

/** 改动磁盘的操作：注册方的授权回调按“写”判它们。 */
export function writesTo(operation: SchemeOperation): boolean {
    return operation === "write" || operation === "create" || operation === "delete" || operation === "rename" || operation === "move";
}

/** 服务端的 `nbook.agent` 注明的会话（docs/specs/agent/resources.md）；Files 不核对真伪，由 `nbook.agent` 负责。 */
export interface AgentOnBehalf {
    readonly session: string;
    readonly profile: string;
}

export interface SchemeCaller {
    readonly consumer: ConsumerIdentity;
    /** 带了就是 Agent 会话；没带是服务端插件自己。 */
    readonly agent: AgentOnBehalf | null;
}

export interface VirtualEntry {
    readonly name: string;
    readonly title?: string;
    readonly meta?: Readonly<Record<string, string>>;
    /** 条目从哪来（workspace/resources.md）：资源管理器据此决定列不列。给 Agent 的渲染不写它。 */
    readonly origin?: "builtin" | "plugin" | "user";
}

export interface SchemeRoot {
    readonly description: string;
    readonly entries: readonly VirtualEntry[];
}

export interface MountDeclaration {
    /** 挂载点的目录不存在时，第一次写、新建或取真实路径可以建它。 */
    readonly create: boolean;
    /** 挂载点里要随之建好的单段子目录（例如会话的 `home`）。 */
    readonly ensure?: readonly string[];
    /**
     * 这个挂载点自己的容器目录（服务端绝对路径），缺省是方案的 `container`：挂载点来自几个不同目录的方案用它（`skills://` 的内置
     * 与用户的 Skill）。与方案的容器一样必须是真实目录，每次打开都核对。
     */
    readonly container?: string;
    /** 挂载点在容器里的目录名（合法的单段），缺省是挂载点名。 */
    readonly directory?: string;
    /**
     * 订阅变化时只监视挂载点里的这个单段子目录（例如会话的 `home`），缺省监视整个挂载点。监视范围外的写入（会话日志的追加）
     * 不触发事件。它与 `ensure` 的子目录一样不能被改名、移动、删除。
     */
    readonly watch?: string;
}

/** 资源管理器里的分组与组内顺序（docs/specs/workbench/files-explorer.md）；缺省归参考资料组末尾。 */
export interface SchemePresentation {
    readonly group: "agent" | "reference";
    readonly order: number;
    /**
     * 挂载点里的重点子目录（会话的 `home`）：资源管理器展开挂载点时连带展开它，挂载点那一层的其它条目调淡、标只读。通常与挂载
     * 声明的 `watch` 同值；`watch` 按挂载点在服务端解析，浏览器拿不到，所以在这里按方案另写一份。
     */
    readonly focus?: string;
    /**
     * 挂载点按什么起名：会话 id（`sessions`、`temps`）或 Profile 名（`profiles`）。资源管理器据此把当前对话的会话排第一、标出当前
     * Profile（docs/specs/workbench/files-explorer.md），不按方案名写死；没有就不标。
     */
    readonly mounts?: "session" | "profile";
}

export type AuthorizeResult = true | "permission-denied" | "protected-path" | "not-found";

/** 声明式挂载方案：根是虚拟目录，根下第一段（挂载点）对应 `<container>/<挂载点>/`（挂载点可以另给容器与目录名，见 `MountDeclaration`）。 */
export interface MountedSchemeSpec {
    readonly capabilities: readonly SchemeCapability[];
    /** 挂载点所在的容器目录（服务端绝对路径），注册方在激活时建好；它必须是真实目录。 */
    readonly container: string;
    root(caller: SchemeCaller): SchemeRoot | Promise<SchemeRoot>;
    /** 与调用方无关：同一个挂载点的目录被所有调用方共用。不存在的挂载点为 `null`。 */
    mount(name: string): MountDeclaration | null | Promise<MountDeclaration | null>;
    /**
     * `path` 是挂载点内的路径（挂载点本身为空字符串）。Files 对地址里的路径与解析链接后的真实路径各调用一次，都通过才执行；
     * 列出的子项逐项按 `read` 调用。同步、不抛错：它在每个请求的热路径上。
     */
    authorize(caller: SchemeCaller, mount: string, operation: SchemeOperation, path: string): AuthorizeResult;
    /**
     * 拒绝的原因（docs/specs/agent/permissions.md 输出 30）：`authorize` 得 `code` 之后，Files 在拒绝结果的码后面写“（原因）”，给模型看，
     * 让它知道改哪里。参数同 `authorize`，同步、不抛错；不给或交回 `undefined` 时结果只有码。原因按操作与调用方写（读与写、哪个调用方
     * 被拒的原因不同）；资源管理器对已知的码不显示这段文字。
     */
    explain?(caller: SchemeCaller, mount: string, operation: SchemeOperation, path: string, code: Exclude<AuthorizeResult, true>): string | undefined;
    readonly presentation?: SchemePresentation;
    /**
     * 虚拟根的条目变了（新会话、改标题、新的 Profile）时调用 `notify`：有人订阅这个方案的根时 Files 调用它，最后一个订阅
     * 释放时调用交回的函数撤掉。`notify` 可以频繁调用，Files 合并后再推。挂载点的目录由 Files 第一次建出时，Files 自己会通知。
     */
    watchRoot?(notify: () => void): () => void;
}

/** 列出虚拟根得到的值；条目的 `address` 是全局地址。 */
export interface VirtualListing {
    readonly kind: "virtual";
    readonly description: string;
    readonly entries: ReadonlyArray<VirtualEntry & {readonly address: string}>;
}

export type ServerFilesFailureCode = FilesFailureCode | "unsupported-capability" | "project-unavailable" | "invalid-input" | "cancelled";

export type ServerFilesResult<T> =
    | {readonly ok: true; readonly value: T}
    | {readonly ok: false; readonly code: ServerFilesFailureCode | RemoteFailureCode; readonly detail: string; readonly current?: Baseline; readonly cause?: RemoteCause};
