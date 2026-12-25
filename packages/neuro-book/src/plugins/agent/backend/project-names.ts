/**
 * 登记表的一份同步副本：作品的短名与目录。目录用来认出指向作品里的本机绝对路径（resources.md 输出 25），时机与限制同短名。
 *
 * 会话主项目的短名（docs/specs/agent/resources.md 输出 1）：资源视图要把 `projects://<主项目短名>/…` 改写成与 `project://` 相同的
 * id 写法，改写是同步的，而登记表只有异步接口（`projectsKey`）。所以这里按登记表记一份 id 到短名的表，资源视图每次改写时同步查。
 *
 * 何时读（`refresh`，调用方在 agent.ts）：入口激活时、每次打开会话之前各发起一次，都不等，登记表卡住时不挡住激活与打开，停止也不被
 * 它拖住。入口激活以后才登记的作品（开着服务端时书架上新加的书）靠打开会话前的那次才查得到。已知限制：第一次审批可能早于这次读完成
 * （新会话建好后立刻发起工具调用、或重启后恢复的会话在激活时那次读完成之前），这段时间里的审批不改写短名写法；窗口只是一次模型往返，
 * 审批钩子每次调用现建资源视图，读完之后的调用就认得。这里的“整张换掉”说的是存的一份：每次读完用新表替换整张旧表，不逐项改；改写时查哪个短名
 * 是资源视图每次现查这份表（resources.ts），两件事不同。作品移出书架再加回会换短名（runtime/projects.md 输出 1），空出来的旧短名可能被别的
 * 作品占用；下一次读完成之前旧表还在，会把旧短名继续改写成这本书。
 */

import {stat} from "node:fs/promises";
import {dirname, join} from "node:path";

import {relativeInside} from "@notnotype/nb-harness/kit/files";

import type {ProjectsService} from "nbook/shared/projects";

/** 资源视图用的查询：查不到（没读到、登记表读不了、项目不在登记表里）时交回 undefined，视图照旧不改写短名写法。 */
export interface ProjectNames {
    nameOf(project: string): string | undefined;
    /** 绝对路径按字面落在哪部作品的目录里（嵌套登记时取最里面的一部）；不解析链接，不在任何作品里时交回 null。 */
    locate(path: string): {readonly project: string; readonly inner: string} | null;
    /**
     * 解析过链接的真实路径是不是在某部作品的控制目录 `.nbook/` 里。写之前先重读登记表：刚加进书架的作品也要保护。
     * 按名字比之外再按目录的身份（设备号与 inode）比，绑定挂载与不区分大小写的文件系统上换个写法也认得出。
     */
    protects(real: string, access: "read" | "write"): Promise<boolean>;
}

/** 作品的控制目录（docs/specs/workspace/resources.md）；文件服务同样按不区分大小写认它。 */
const CONTROL_DIRECTORY = ".nbook";

type Report = (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export class ProjectNameTable implements ProjectNames {
    #names: ReadonlyMap<string, string> = new Map();
    #paths: ReadonlyMap<string, string> = new Map();
    /** 读登记表可能并发（几个会话同时打开）：后发起的读先回来时，先发起的那次不能再把它盖回去。 */
    #started = 0;
    #applied = 0;
    /**
     * 已写过诊断的项目：审批钩子每次调用都现建资源视图，不去重的话一个查不到短名的会话每次工具调用都写好几条。重读后查得到了
     * 就从这里删掉，以后再查不到时重新写。
     */
    readonly #reported = new Set<string>();

    /** `projects` 为 null：这个进程没有项目管理（没有 `projectsKey`），`projects://` 本来就用不了，查不到也不写诊断。 */
    constructor(private readonly projects: ProjectsService | null, private readonly report: Report) {}

    async refresh(): Promise<void> {
        if (this.projects === null) return;
        const sequence = ++this.#started;
        const listed = await this.projects.list();
        if (!listed.ok) {
            this.report("project-names-unavailable", `could not read the project registry for short names: ${listed.detail}`);
            return;
        }
        if (sequence < this.#applied) return;
        this.#applied = sequence;
        this.#names = new Map(listed.value.map((project) => [project.id, project.name]));
        this.#paths = new Map(listed.value.map((project) => [project.id, project.path]));
        for (const project of this.#reported) if (this.#names.has(project)) this.#reported.delete(project);
    }

    nameOf(project: string): string | undefined {
        const name = this.#names.get(project);
        if (name === undefined && this.projects !== null && !this.#reported.has(project)) {
            this.#reported.add(project);
            this.report("project-name-unknown", `the short name of project ${project} is not known; projects://<short name> is not treated as project:// in this session`, {project});
        }
        return name;
    }

    locate(path: string): {readonly project: string; readonly inner: string} | null {
        let found: {readonly project: string; readonly inner: string} | null = null;
        for (const [project, root] of this.#paths) {
            const inner = insideFolded(root, path);
            if (inner !== null && (found === null || inner.length < found.inner.length)) found = {project, inner};
        }
        return found;
    }

    async protects(real: string, access: "read" | "write"): Promise<boolean> {
        // 登记表这一刻读不了时用上一份：它只会少认刚登记的作品，不会放开已知的。
        if (access === "write") await this.refresh().catch(() => undefined);
        const roots = [...this.#paths.values()];
        for (const root of roots) {
            const inner = insideFolded(root, real);
            if (inner !== null && inner.split("/")[0]!.toLowerCase() === CONTROL_DIRECTORY) return true;
        }
        if (access === "read") return false;
        const controls = new Set((await Promise.all(roots.map((root) => identityOf(join(root, CONTROL_DIRECTORY))))).filter((identity) => identity !== null));
        if (controls.size === 0) return false;
        for (let path = real; ; path = dirname(path)) {
            const identity = await identityOf(path);
            if (identity !== null && controls.has(identity)) return true;
            if (dirname(path) === path) return false;
        }
    }
}

const identityOf = async (path: string): Promise<string | null> => stat(path, {bigint: true}).then((stats) => `${String(stats.dev)}:${String(stats.ino)}`, () => null);

/** Windows 的盘符与目录名不区分大小写：按折成小写的写法判上下级，相对部分取原文。 */
function insideFolded(root: string, path: string): string | null {
    if (process.platform !== "win32") return relativeInside(root, path);
    const inner = relativeInside(root.replaceAll("\\", "/").toLowerCase(), path.replaceAll("\\", "/").toLowerCase());
    return inner === null ? null : inner === "" ? "" : path.replaceAll("\\", "/").slice(-inner.length);
}
