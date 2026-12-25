/**
 * 宿主给套件的文件访问（docs/specs/harness/host-kit.md），经 `@notnotype/nb-harness/kit/files` 交出：接口类型、文字的解码规则、
 * 虚拟根的文字与内核资源接口的适配。浏览器会加载它（宿主的文件服务合同从这里转出 `decodeText`、`renderVirtual`），所以值导入
 * 只许 `typebox`，内核的类型只 `import type`。碰磁盘的本机实现在 `./kit/files/local`。
 *
 * 套件不认识任何地址方案：地址怎么改写、哪些根有特殊含义、写入记在谁名下，都在宿主的实现里。哪些写不问、哪些写总要问由布局
 * （`SessionLayout`）给，判法在 `kit/approval`；这里不再有逐个地址的分类（docs/specs/harness/host-kit.md 输出 3 已删）。
 */

import type {Resources, ToolResult, ToolSessionContext} from "../../kernel/contracts.js";

export {relativeInside} from "./inside.js";

/** 失败码是开放字符串：套件只按 `KNOWN_FILE_FAILURES` 里的码分支，宿主自己的码（例如没有主项目）原样交给模型。 */
export type FileFailure = {readonly ok: false; readonly code: string; readonly detail: string};
export type FileResult<T> = {readonly ok: true; readonly value: T} | FileFailure;

/** 含义固定的失败码（host-kit.md 的“失败与恢复”）。 */
export const KNOWN_FILE_FAILURES = ["not-found", "unknown-scheme", "unsupported-capability", "invalid-address", "protected-path", "outside-root", "not-a-file", "not-a-directory", "permission-denied", "conflict", "too-large", "cancelled"] as const;

/** 读到的内容的指纹：只用来原样交回给写的 `expect`，套件不解读。 */
export interface Baseline {
    readonly hash: string;
}
export type WriteExpect = Baseline | "absent" | "any";

/** 本机读路径：只用来读，往里写不经文件访问、不算这次会话的写。 */
export interface Located {
    readonly path: string;
    readonly kind: "file" | "directory" | "other";
}

/** 一层目录项。没有 `kind` 字段，靠它与虚拟根区分。 */
export interface DirectoryListing {
    readonly kind?: undefined;
    readonly entries: ReadonlyArray<{readonly name: string; readonly kind: string}>;
}

/** 虚拟根：条目带全局地址，读根本身得到 `renderVirtual` 的文字。 */
export interface VirtualListing {
    readonly kind: "virtual";
    readonly description: string;
    readonly entries: ReadonlyArray<{readonly address: string; readonly title?: string; readonly meta?: Readonly<Record<string, string>>}>;
}

export interface FileCalls {
    read(address: string, options?: {readonly signal?: AbortSignal}): Promise<FileResult<{readonly bytes: Uint8Array; readonly baseline: Baseline}>>;
    /** 写整份内容，字符串按 UTF-8 编码。 */
    write(address: string, content: Uint8Array | string, options: {readonly expect: WriteExpect; readonly createParents?: boolean; readonly signal?: AbortSignal}): Promise<FileResult<{readonly baseline: Baseline}>>;
}

/**
 * 一个会话看到的文件。地址可以是单数写法，进来先改写。宿主按调用时的会话上下文现建，不按会话缓存：换 Profile 或主项目之后
 * 要按新上下文重新取。
 */
export interface SessionFiles extends FileCalls {
    readonly layout: SessionLayout;
    /**
     * 给模型与界面看的写法（docs/specs/harness/host-kit.md 输出 14）：`global` 下的全局地址写成 `local` 开头，`local` 自带结尾的
     * `/`。缺省没有，地址原样。只经 `shown`、`shownText` 用在格式化出口；读写、比对、授权一律用 `expand` 的结果。宿主要保证
     * `expand(local)` 等于 `global`，换法才能往返。是字段不是方法：地址与文字两种换法出自同一对前缀。
     */
    readonly present?: {readonly global: string; readonly local: string};
    /** 单数地址改写成全局地址，全局地址原样通过（幂等）；同步、不碰磁盘。 */
    expand(address: string): {readonly ok: true; readonly address: string} | FileFailure;
    /**
     * 本机读路径（按宿主的读授权）。方案没登记为 `unknown-scheme`，虚拟根为 `unsupported-capability`。交回的是解析过符号链接的
     * 真实路径：审批按它核对“只写自有目录”的真实位置（docs/specs/agent/permissions.md 输出 26）。
     */
    readPath(address: string, options?: {readonly signal?: AbortSignal}): Promise<FileResult<Located>>;
    list(address: string, options?: {readonly signal?: AbortSignal}): Promise<FileResult<DirectoryListing | VirtualListing>>;
    /**
     * 绑定一次工具调用：经它的写入在宿主的记录里属于这次调用，调用的 `signal` 合进每次读写。工具每次执行只调一次，复用交回的
     * 对象。
     */
    call(call: {readonly invocation: string; readonly signal: AbortSignal}, info?: {readonly title?: string}): FileCalls;
}

/** 这个会话的地址布局：套件不写死任何方案。只放与文件访问和判定有关的；计划文件、日志、项目根由用到它的块各自的选项给。 */
export interface SessionLayout {
    /** `shell` 的工作目录，`grep`、`glob` 不给根时的缺省根（可以写单数地址）。 */
    readonly working: string;
    /**
     * 会话的自有目录（host-kit.md 输出 10）：写只落在 `roots` 下、又不等于也不在任何 `except` 下时算“只写自有目录”，在任何模式与
     * 审批模式下免问（docs/specs/agent/permissions.md 输出 26）。`except` 写成不带结尾 `/` 的地址（带了过不了地址解析）；段名
     * 按 `sameSegmentName` 比较。有一项展开不了时这个会话的调用都不算只写自有目录。
     */
    readonly own: {readonly roots: readonly string[]; readonly except: readonly string[]};
    /** 自有目录之外、`auto` 审批模式下写入工具免问的根（permissions.md 输出 19）。 */
    readonly autoWrites: readonly string[];
    /** 写入总要问的根：规则放行与放行写入都不免，`yolo` 下放行（permissions.md 输出 7）。 */
    readonly confirmWrites: readonly string[];
    /** 几个会话都会写的根，缺省没有：`write` 覆盖真实位置在它下面的已有文件时先核对会话见过的内容（builtin-tools.md 输出 9）。 */
    readonly sharedWrites?: readonly string[];
    /** `shell` 的环境变量：名 → 地址；定位不到本机路径的不设。 */
    readonly shellEnv: Readonly<Record<string, string>>;
    /** 以这个全局地址为根搜索时不进的子目录（以 `/` 开头）。只省下无谓的读，授权仍以 `readPath` 为准。 */
    searchExcludes(root: string): readonly string[];
}

/** 宿主身份保存大结果的全文：会话经 `SessionFiles` 写不了那里，所以与它分开。 */
export interface ArtifactStore {
    /** `label` 只收单段；写入函数正常结束即提交，交回全局地址。 */
    save(label: string, write: (sink: {write(chunk: Uint8Array): Promise<void>}) => Promise<void>): Promise<FileResult<{readonly address: string}>>;
}

/** 工具工厂拿到的服务。 */
export interface KitServices {
    readonly files: SessionFiles;
    readonly artifacts: ArtifactStore;
}

/** 审批、放回、内核资源接口用的工厂。`owner` 是用它的工具 id，作写入分组的缺省标题；不属于哪个工具时为 null。 */
export type SessionFilesFactory = (context: ToolSessionContext, owner: string | null) => SessionFiles;

/**
 * 文字的解码规则（docs/specs/workspace/files.md 的“读取与保存”）：宿主的文件服务读文字、写入接口的 `update` 与内核的资源接口
 * 共用，同一份字节在各处得到同一个结论。只接受 UTF-8；BOM 留在文字里（保存时原样写回），含 NUL 的视为二进制。
 */
export function decodeText(bytes: Uint8Array): string | null {
    if (bytes.includes(0)) return null;
    try {
        return new TextDecoder("utf-8", {fatal: true, ignoreBOM: true}).decode(bytes);
    } catch {
        // 非法 UTF-8：TextDecoder 只给 TypeError，没有更多可记的信息。
        return null;
    }
}

/** 虚拟根的文字呈现：读根本身得到它（docs/specs/agent/resources.md 输出 5）。 */
export function renderVirtual(listing: VirtualListing): string {
    const lines = listing.entries.map((entry) => {
        const meta = Object.entries(entry.meta ?? {}).map(([key, value]) => `${key}: ${value}`).join("，");
        return `- ${entry.address}${entry.title === undefined ? "" : ` ${entry.title}`}${meta === "" ? "" : `（${meta}）`}`;
    });
    return [listing.description, ...(lines.length === 0 ? [] : ["", ...lines])].join("\n");
}

/** 工具的失败结果：码同时放在结果与 `details`，内核的事件读前者，工具的调用方按后者判断，都不看文字。 */
export const failed = (code: string, text: string): ToolResult => ({text, status: "error", code, details: {code}});
export const failure = (result: {readonly code: string; readonly detail: string}): ToolResult => failed(result.code, `${result.code}: ${result.detail}`);

/** 全局地址；改写不了时交回失败结果。 */
export function globalAddress(files: Pick<SessionFiles, "expand">, address: string): {readonly ok: true; readonly address: string} | {readonly ok: false; readonly failure: ToolResult} {
    const expanded = files.expand(address);
    return expanded.ok ? expanded : {ok: false, failure: failure(expanded)};
}

/**
 * 两个路径段名是不是同一个名字（docs/specs/agent/permissions.md 输出 26）：不分大小写，小写与大写两个方向都比。只比小写不够：
 * `attachmentſ`（长 s）小写不变，大写是 `ATTACHMENTS`，在大小写不敏感的卷上它就是 `attachments`。宿主判“宿主写的子目录”与
 * 套件判自有目录的例外都用它，名字比较只有这一份。
 */
export const sameSegmentName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase() || a.toUpperCase() === b.toUpperCase();

/**
 * 在 Windows 上可能指向别的名字的段（docs/specs/agent/permissions.md 输出 26、resources.md 输出 4）：结尾的点与空格会被去掉
 * （`attachments.` 就是 `attachments`）；8.3 短名（`ATTACH~1`、`ABCDEF~2.TXT`）指向卷上的某个长名；含 `:` 的是 NTFS 的流名
 * （`attachments::$INDEX_ALLOCATION` 就是目录 `attachments` 本身）。短名由卷生成、可能是哈希形式，按名字推不出指向谁，所以只看形态、
 * 不看像不像哪个名字：用到它的地方都按“可能就是那个受保护的名字”处理。别的平台上文件名带 `:` 的极少，一并算，代价小。
 *
 * 短名的形态按 8.3 收窄：整段是 ASCII，`~数字` 之前至多 6 个字符、连同 `~数字` 至多 8 个，扩展名至多 3 个；另外以 `~数字` 结尾的
 * 也算（不在乎前面多长，代价小）。`chapter~2-notes.md`、`第3章~2.md` 这种长名不可能是短名，照常是普通名字；`draft~1.md` 恰好是
 * 短名的形态，Linux 上也按可能是别名处理（文件服务拒写 home 下这样的第一段，审批多问一次），换名即可。只在 Linux 上测过，各平台同一条规则。
 */
export const ambiguousSegmentName = (segment: string): boolean => /[. ]$/u.test(segment) || /~\d+$/u.test(segment) || segment.includes(":") || isShortName(segment);

/** 8.3 短名里能出现的字符：字母、数字与 Windows 允许的几个符号（没有点、空格、`~`）。 */
const SHORT_NAME = /^([A-Za-z0-9_\-!#$%&'()@^`{}]{1,6})(~\d{1,6})(?:\.[A-Za-z0-9_\-!#$%&'()@^`{}~]{1,3})?$/u;
const isShortName = (segment: string): boolean => {
    const match = SHORT_NAME.exec(segment);
    return match !== null && match[1]!.length + match[2]!.length <= 8;
};

/** 一个全局地址给模型与界面看的写法（host-kit.md 输出 14）：等于 `present.global` 或在它下面时换成 `present.local` 开头，其余原样。 */
export function shown(files: Pick<SessionFiles, "present">, address: string): string {
    const {present} = files;
    if (present === undefined) return address;
    if (address === present.global) return present.local;
    return address.startsWith(`${present.global}/`) ? `${present.local}${address.slice(present.global.length + 1)}` : address;
}

/** 地址里能接着出现的字符：`present.global` 后面跟着它们时是另一个名字（`projects://book` 与 `projects://book-2`），不换。 */
const ADDRESS_CHAR = /[A-Za-z0-9._~-]/u;

/**
 * 文字里的地址换成给模型看的写法（host-kit.md 输出 14）：`global/` 换成 `local`，`global` 后面不是地址字符或在结尾时也换。
 * 只用于失败文字与文件头这类整行都是工具自己拼的文字，不用于文件正文。
 */
export function shownText(files: Pick<SessionFiles, "present">, text: string): string {
    const {present} = files;
    if (present === undefined || present.global === "") return text;
    const {global, local} = present;
    let result = "";
    let from = 0;
    for (let at = text.indexOf(global); at !== -1; at = text.indexOf(global, from)) {
        const next = text[at + global.length];
        if (next === "/") {
            result += `${text.slice(from, at)}${local}`;
            from = at + global.length + 1;
        } else if (next === undefined || !ADDRESS_CHAR.test(next)) {
            result += `${text.slice(from, at)}${local}`;
            from = at + global.length;
        } else {
            result += text.slice(from, at + global.length);
            from = at + global.length;
        }
    }
    return result + text.slice(from);
}

/**
 * 是不是本机绝对路径的写法（host-kit.md 输出 15）：POSIX 的 `/a`，Windows 的盘符（`C:\\a`、`C:/a`）与 UNC。只看形状、不看平台：
 * 这台机器认不认由 `kit/files/absolute` 判。
 */
export const isLocalPath = (address: string): boolean => /^(?:\/|[A-Za-z]:[\\/]|\\\\)/u.test(address);

/** 在地址后接一段相对路径；`base` 可以是方案的根（`x://`）。只拼接，不校验。 */
export const joinAddress = (base: string, relative: string): string => (base.endsWith("://") || base.endsWith("/") ? `${base}${relative}` : `${base}/${relative}`);

/** 地址的方案名（`://` 之前）。只取形状，不校验。 */
export const schemeOf = (address: string): string => address.slice(0, address.indexOf("://"));

/** 内核的 `Resources.read` 只有文字或抛出：调用方要分辨失败时按 `code`（docs/specs/agent/resources.md 输出 9）。 */
export class ResourceReadError extends Error {
    constructor(readonly code: string, uri: string, detail: string) {
        super(`读不了 ${uri}：${code}（${detail}）`);
        this.name = "ResourceReadError";
    }
}

/** 内核的资源接口：`resolve` 交回全局地址（改写不了的原样交回）；`read` 只在不存在时为空，其它失败抛出。 */
export function kernelResources(files: Pick<SessionFiles, "expand" | "read">): Resources {
    return {
        resolve: (uri) => {
            const expanded = files.expand(uri);
            return expanded.ok ? expanded.address : uri;
        },
        read: async (uri) => {
            const read = await files.read(uri);
            if (!read.ok) {
                if (read.code === "not-found") return undefined;
                throw new ResourceReadError(read.code, uri, read.detail);
            }
            // 与文件服务读文字同一规则：严格 UTF-8、BOM 留在文字里、含 NUL 的不是文字。
            const text = decodeText(read.value.bytes);
            if (text === null) throw new ResourceReadError("not-text", uri, "不是 UTF-8 文本");
            return text;
        },
    };
}
