/**
 * 会话主项目的短名（docs/specs/agent/resources.md 输出 1）：资源视图要把 `projects://<主项目短名>/…` 改写成与 `project://` 相同的
 * id 写法，改写是同步的，而登记表只有异步接口（`projectsKey`）。所以这里按登记表记一份 id 到短名的表，资源视图每次改写时同步查。
 *
 * 何时读（`refresh`，调用方在 agent.ts）：入口激活时、每次打开会话之前各发起一次，都不等，登记表卡住时不挡住激活与打开；建带作品的
 * 会话、表里还没有这本书时等一次读。入口激活以后才登记的作品（开着服务端时书架上新加的书）靠这一次才查得到，否则它的会话里短名写法
 * 照样绕过 `project://` 的规则。重启后恢复的会话在激活时那次读完成之前查不到短名：这段时间里的审批不改写短名写法（审批钩子每次调用
 * 现建资源视图，读完之后的调用就认得）。每次整张换掉：作品移出书架再加回会换短名（runtime/projects.md 输出 1），空出来的旧短名可能
 * 被别的作品占用，旧表会把它一直改写成这本书。
 */

import type {ProjectsService} from "nbook/shared/projects";

/** 资源视图用的查询：查不到（没读到、登记表读不了、项目不在登记表里）时交回 undefined，视图照旧不改写短名写法。 */
export interface ProjectNames {
    nameOf(project: string): string | undefined;
}

type Report = (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export class ProjectNameTable implements ProjectNames {
    #names: ReadonlyMap<string, string> = new Map();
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
        for (const project of this.#reported) if (this.#names.has(project)) this.#reported.delete(project);
    }

    /** 表里有没有这本书；不写诊断（建会话前判断要不要等一次读用）。 */
    has(project: string): boolean {
        return this.#names.has(project);
    }

    nameOf(project: string): string | undefined {
        const name = this.#names.get(project);
        if (name === undefined && this.projects !== null && !this.#reported.has(project)) {
            this.#reported.add(project);
            this.report("project-name-unknown", `the short name of project ${project} is not known; projects://<short name> is not treated as project:// in this session`, {project});
        }
        return name;
    }
}
