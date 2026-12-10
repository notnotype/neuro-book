/**
 * 测试里的项目登记表：宿主能力 `projectsKey` 的替身，只实现 `list` 与 `readMetadata`（问题报告脱敏认已知值只用这两个，
 * `backend/known-values.ts`）。真实的项目管理器要起项目子进程，与脱敏无关；替身的返回形状取自 `shared/projects.ts` 的类型，
 * 登记的路径与书名是测试给的真实目录与文字。其余方法被调用就抛：脱敏之外没人该用它们。
 * 只由测试使用，不含断言。
 */

import type {ProjectMetadata, ProjectState, ProjectsService} from "nbook/shared/projects";

export interface TestProject {
    readonly id: string;
    /** 短名。 */
    readonly name: string;
    /** 登记的项目目录。 */
    readonly path: string;
    /** 书名；没有书名为 null。 */
    readonly title: string | null;
}

export interface TestProjects {
    /** 登记表；测试随时增删。 */
    readonly projects: TestProject[];
    /** 为真时 `list()` 以 `registry-invalid` 失败（登记表读不出）。 */
    listFails: boolean;
    /** 为真时 `readMetadata` 以 `read-failed` 失败（身份文件读不出）。 */
    metadataFails: boolean;
    /** `readMetadata` 被调用了几次；测书名缓存用。 */
    metadataReads: number;
    readonly service: ProjectsService;
}

export function testProjects(initial: readonly TestProject[] = []): TestProjects {
    const unused = (name: string) => (): never => {
        throw new Error(`the test project registry does not implement ${name}`);
    };
    const state: TestProjects = {
        projects: [...initial],
        listFails: false,
        metadataFails: false,
        metadataReads: 0,
        service: {
            list: async () => {
                if (state.listFails) return {ok: false, reason: "registry-invalid", detail: "the registry is unreadable"};
                const entries: ProjectState[] = state.projects.map((project) => ({id: project.id, name: project.name, path: project.path, state: "stopped", generation: null, pid: null}));
                return {ok: true, value: entries};
            },
            readMetadata: async (id) => {
                state.metadataReads += 1;
                if (state.metadataFails) return {ok: false, reason: "read-failed", detail: "the identity file is unreadable"};
                const project = state.projects.find((entry) => entry.id === id);
                if (project === undefined) return {ok: false, reason: "unknown-project", detail: "not registered"};
                const metadata: ProjectMetadata = {title: project.title, description: null, color: null, cover: null};
                return {ok: true, metadata, problems: []};
            },
            register: unused("register"),
            resolve: unused("resolve"),
            acquire: unused("acquire"),
            create: unused("create"),
            updateMetadata: unused("updateMetadata"),
            unregister: unused("unregister"),
        },
    };
    return state;
}
