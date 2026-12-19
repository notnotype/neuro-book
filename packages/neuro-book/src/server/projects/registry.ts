/**
 * 项目登记表：`<状态根>/projects.json`，列出已登记项目的 id、短名与当前路径。只由本服务端进程写入，
 * 进程内串行，写临时文件后改名替换；每次读取都读文件，用户修好或删掉坏掉的登记表后无需重启。
 * 行为合同见 docs/specs/runtime/projects.md（输出第 1、2、14、15 条）。
 */

import {randomUUID} from "node:crypto";
import {mkdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {basename, join} from "node:path";

import type {ProjectCreateInput, ProjectCreateResult, ProjectRecord, ProjectRegisterResult, ProjectRegistryRead, ProjectUnregisterResult} from "nbook/shared/projects";

import {checkProjectDirectory, createProjectDirectory, isProjectId, readProjectIdentity, writeProjectIdentity} from "./identity";
import type {ProjectPathOptions} from "./identity";

export const PROJECT_REGISTRY_FILE = "projects.json";

/**
 * 登记与新建的可选取消（开发入口的样例任务用，`../dev/sample.ts`）。abort 之后不再开始新的写入：排队轮到时、每次异步等待之后、
 * 每次写入之前核对，已开始的那一步照常完成；以 `signal.reason` reject，不改登记表的单写者与串行规则。
 */
export interface ProjectWriteOptions {
    readonly signal?: AbortSignal;
}

/** abort 引起的 reject（`signal.reason` 原样抛出）：调用方要把它与读写失败分开时用这个判断。 */
export function isAbortedBy(signal: AbortSignal | undefined, error: unknown): boolean {
    return signal?.aborted === true && error === signal.reason;
}

export interface ProjectRegistry {
    /** 登记文件的位置；只写进服务端日志，不发给浏览器。 */
    readonly file: string;
    /** 按登记顺序。 */
    list(): Promise<ProjectRegistryRead<ReadonlyArray<ProjectRecord>>>;
    /** 按引用解析：先比 id、再比短名；没有为 null。 */
    resolve(reference: string): Promise<ProjectRegistryRead<ProjectRecord | null>>;
    register(path: string, options?: ProjectWriteOptions): Promise<ProjectRegisterResult>;
    /** 新建作品：建目录、写身份文件，再按 `register` 登记（输出第 14 条）。 */
    create(input: ProjectCreateInput, options?: ProjectWriteOptions): Promise<ProjectCreateResult>;
    /**
     * 从登记表去掉这个 id，不动目录与身份文件。不看项目是否在运行：那是项目管理器的事，它把检查与这次写表按 id 串行
     * （输出第 15 条）。
     */
    unregister(id: string): Promise<Exclude<ProjectUnregisterResult, {readonly reason: "project-running"}>>;
}

/** 短名至多这么多个码点（docs/specs/runtime/projects.md 输出 1）。 */
const SHORT_NAME_MAX = 40;

/**
 * 目录名转短名（docs/specs/runtime/projects.md 输出 1）。只留字母、组合符号、数字与 `-`：短名要当 `projects://<短名>/` 的第一段、
 * 地址栏参数与日志目录名，不能有空白、`/`、`\`、`#`；组合符号（泰文、天城文的元音符号）不留会把字切碎。截断按字素累加，一个字符
 * 不会与它的组合符号分开。
 */
export function shortNameBase(directory: string): string {
    const cleaned = basename(directory).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}-]+/gu, "-").replace(/-+/gu, "-").replace(/^-|-$/gu, "");
    let name = "";
    let length = 0;
    for (const {segment} of new Intl.Segmenter(undefined, {granularity: "grapheme"}).segment(cleaned)) {
        const points = [...segment].length;
        if (length + points > SHORT_NAME_MAX) break;
        name += segment;
        length += points;
    }
    name = name.replace(/-$/u, "");
    return name === "" ? "project" : name;
}

/**
 * Windows 不许用作文件名的设备名：短名是日志目录名（`src/project/config.ts`），按已占用算，得到 `con-2`。短名已转小写、不含点，
 * 所以只比整段。
 */
const WINDOWS_RESERVED = new Set(["con", "prn", "aux", "nul", ...Array.from({length: 9}, (_, index) => `com${String(index + 1)}`), ...Array.from({length: 9}, (_, index) => `lpt${String(index + 1)}`)]);

function uniqueName(base: string, registered: ReadonlySet<string>): string {
    const taken = (name: string): boolean => registered.has(name) || WINDOWS_RESERVED.has(name);
    if (!taken(base)) return base;
    for (let suffix = 2; ; suffix += 1) {
        const candidate = `${base}-${String(suffix)}`;
        if (!taken(candidate)) return candidate;
    }
}

function isRecord(value: unknown): value is ProjectRecord {
    const record = value as Partial<Record<keyof ProjectRecord, unknown>> | null;
    return typeof record === "object" && record !== null && isProjectId(record.id) && typeof record.name === "string" && typeof record.path === "string";
}

export function createProjectRegistry(options: ProjectPathOptions): ProjectRegistry {
    const file = join(options.stateRoot, PROJECT_REGISTRY_FILE);
    // 写入串行：读出、改、写回之间不能插进另一次登记或移出，否则两次写表会互相覆盖或取到同一个短名。
    let queue: Promise<unknown> = Promise.resolve();

    async function read(): Promise<ProjectRegistryRead<ReadonlyArray<ProjectRecord>>> {
        let text: string;
        try {
            text = await readFile(file, "utf8");
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return {ok: true, value: []};
            throw error;
        }
        let value: unknown;
        try {
            value = JSON.parse(text);
        } catch (error) {
            if (!(error instanceof SyntaxError)) throw error;
            return {ok: false, reason: "registry-invalid", detail: "The project registry is not valid JSON"};
        }
        const registry = value as {readonly schema?: unknown; readonly projects?: unknown} | null;
        if (typeof registry !== "object" || registry === null || registry.schema !== 1 || !Array.isArray(registry.projects) || !registry.projects.every(isRecord)) {
            return {ok: false, reason: "registry-invalid", detail: "The project registry does not have the expected shape ({schema: 1, projects: [{id: UUID, name, path}]})"};
        }
        return {ok: true, value: registry.projects.map(({id, name, path}) => ({id, name, path}))};
    }

    async function write(projects: ReadonlyArray<ProjectRecord>, signal: AbortSignal | undefined): Promise<void> {
        signal?.throwIfAborted();
        await mkdir(options.stateRoot, {recursive: true});
        signal?.throwIfAborted();
        const temporary = `${file}.${randomUUID()}.tmp`;
        try {
            await writeFile(temporary, `${JSON.stringify({schema: 1, projects}, null, 2)}\n`);
            // 改名之前取消：临时文件在 finally 里删掉，登记表不变。
            signal?.throwIfAborted();
            await rename(temporary, file);
        } finally {
            await rm(temporary, {force: true});
        }
    }

    async function register(input: string, signal: AbortSignal | undefined): Promise<ProjectRegisterResult> {
        signal?.throwIfAborted();
        // 先读登记表：它坏了就不碰项目目录，不留下身份文件之类的副作用。
        const current = await read();
        signal?.throwIfAborted();
        if (!current.ok) return current;
        const projects = current.value;
        const checked = await checkProjectDirectory(input, options);
        signal?.throwIfAborted();
        if (!checked.ok) return checked;
        const path = checked.path;
        const atPath = projects.find((project) => project.path === path);
        const identity = await readProjectIdentity(path);
        signal?.throwIfAborted();
        if (identity.status === "invalid") return {ok: false, reason: "identity-invalid", detail: identity.detail};

        let id: string;
        if (identity.status === "found") {
            id = identity.id;
        } else if (atPath !== undefined) {
            // 已登记的目录丢了身份文件：按登记表里的 id 重建，仍是同一个项目。
            const restored = await writeIdentity(path, atPath.id, signal);
            if (!restored.ok) return restored;
            id = restored.id;
        } else {
            const created = await writeIdentity(path, randomUUID(), signal);
            if (!created.ok) return created;
            id = created.id;
        }

        const byId = projects.find((project) => project.id === id);
        if (byId !== undefined && byId.path === path) return {ok: true, project: byId};
        if (atPath !== undefined && atPath.id !== id) {
            return {ok: false, reason: "identity-conflict", detail: `The directory ${path} is registered as another project (${atPath.name}), but its identity file has a different id`};
        }
        if (byId !== undefined) {
            // 原路径下仍是同一个 id：这是一份副本，不是移动。
            const original = await readProjectIdentity(byId.path);
            signal?.throwIfAborted();
            if (original.status === "found" && original.id === id) {
                return {ok: false, reason: "identity-conflict", detail: `This directory is a copy of the registered project ${byId.name} (${byId.path}); delete .nbook/project.json in the copy to register it as a new project`};
            }
            const moved = {...byId, path};
            return save(projects.map((project) => (project.id === id ? moved : project)), moved, signal);
        }
        const added = {id, name: uniqueName(shortNameBase(path), new Set(projects.map((project) => project.name))), path};
        return save([...projects, added], added, signal);
    }

    async function save(
        projects: ReadonlyArray<ProjectRecord>,
        project: ProjectRecord,
        signal?: AbortSignal,
    ): Promise<{readonly ok: true; readonly project: ProjectRecord} | {readonly ok: false; readonly reason: "write-failed"; readonly detail: string}> {
        try {
            await write(projects, signal);
        } catch (error) {
            if (isAbortedBy(signal, error)) throw error;
            return {ok: false, reason: "write-failed", detail: `Could not write the project registry: ${error instanceof Error ? error.message : String(error)}`};
        }
        return {ok: true, project};
    }

    async function unregister(id: string): Promise<Exclude<ProjectUnregisterResult, {readonly reason: "project-running"}>> {
        const current = await read();
        if (!current.ok) return current;
        const project = current.value.find((item) => item.id === id);
        if (project === undefined) return {ok: false, reason: "unknown-project", detail: `No registered project: ${id}`};
        return save(current.value.filter((item) => item.id !== id), project);
    }

    function serialized<T>(task: () => Promise<T>): Promise<T> {
        const result = queue.then(task);
        // 队列只管先后；这次操作的失败由 `result` 交给调用方。
        queue = result.catch(() => undefined);
        return result;
    }

    return {
        file,
        list: read,
        async resolve(reference) {
            const current = await read();
            if (!current.ok) return current;
            return {ok: true, value: current.value.find((project) => project.id === reference) ?? current.value.find((project) => project.name === reference) ?? null};
        },
        register(path, writeOptions) {
            return serialized(() => register(path, writeOptions?.signal));
        },
        async create(input, writeOptions) {
            const signal = writeOptions?.signal;
            // 建目录与写身份文件不碰登记表，不占写入队列；只有第三个阶段（登记）排队。
            const created = await createProjectDirectory(input, options, signal);
            if (!created.ok) return created;
            if (input.initialize !== undefined) {
                // 初始化失败或被取消：整个目录是本次排他新建的，里面只有身份文件与本次模板写的东西，递归删掉，书架不留半成品。
                // 登记之后绝不走这条删除（登记失败仍按旧规则保留目录，输出 14）。
                let failure: string | null = null;
                try {
                    signal?.throwIfAborted();
                    const initialized = await input.initialize(created.path, signal);
                    if (!initialized.ok) failure = initialized.detail;
                } catch (error) {
                    failure = error instanceof Error ? error.message : String(error);
                }
                if (signal?.aborted === true || failure !== null) {
                    const left = await rm(created.path, {recursive: true, force: true}).then(() => null, (error: unknown) => error instanceof Error ? error.message : String(error));
                    signal?.throwIfAborted();
                    return {ok: false, reason: "template-failed", path: created.path, detail: `${failure ?? "Initialization failed"}${left === null ? "" : `; the directory ${created.path} was not fully removed: ${left}`}`};
                }
            }
            const registered = await serialized(() => register(created.path, signal));
            if (registered.ok) return registered;
            return {ok: false, reason: "register-failed", cause: registered.reason, path: created.path, detail: registered.detail};
        },
        unregister(id) {
            return serialized(() => unregister(id));
        },
    };
}

async function writeIdentity(
    path: string,
    id: string,
    signal: AbortSignal | undefined,
): Promise<{readonly ok: true; readonly id: string} | {readonly ok: false; readonly reason: "identity-invalid" | "write-failed"; readonly detail: string}> {
    let written;
    try {
        written = await writeProjectIdentity(path, id, signal);
    } catch (error) {
        if (isAbortedBy(signal, error)) throw error;
        return {ok: false, reason: "write-failed", detail: `Could not write the project identity file: ${error instanceof Error ? error.message : String(error)}`};
    }
    if (written.status === "found") return {ok: true, id: written.id};
    return {ok: false, reason: "identity-invalid", detail: written.status === "invalid" ? written.detail : "The project identity file cannot be read back after writing"};
}
