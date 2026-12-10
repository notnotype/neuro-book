/**
 * 脱敏要认的已知值的收集（docs/specs/feedback/issue-reports.md 输出 5 第 1 到 3 步；纯函数 `redact` 的入参，`redact.ts`）：主目录、
 * 状态根、系统临时目录、各已登记项目的根目录与名称、登录名。
 *
 * 每次记下报告时现收：项目登记表随时在变。项目的书名要读各项目的身份文件，按项目缓存一小段时间（同一个会话常连着报几份）；
 * 书名可以被作者改，所以缓存有寿命，不是一直有效。Spec 要求的值（登记表、主目录、临时目录、登录名）读不到时不抛，落到 `complete: false`，由 `redact` 把结果标为核对不过
 * （输出 5 末尾：读不到这些值时这份标“不发送”）；只有书名读不到的项目不算，见 `collect`。
 */

import {realpath} from "node:fs/promises";

import {projectFolderName} from "nbook/shared/projects";
import type {ProjectsService} from "nbook/shared/projects";

import type {KnownValues} from "./redact";

/** 书名缓存的寿命。 */
export const TITLE_CACHE_MS = 60_000;

export interface KnownValueSources {
    /** 状态根（宿主给的路径，不保证是真实路径）。 */
    readonly stateRoot: string;
    /** 以下三项取运行时的值；读不到时抛，由收集器记为不完整。 */
    readonly home: () => string;
    readonly tmp: () => string;
    readonly login: () => string;
    /** 只用 `list` 与 `readMetadata`。 */
    readonly projects: Pick<ProjectsService, "list" | "readMetadata">;
    readonly now: () => number;
    readonly warn: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/**
 * `KnownValues` 里 `home`、`stateRoot`、`tmp` 与项目根目录都给两种写法：宿主报的与 `realpath` 之后的（Spec 输出 5 第 1 步）。
 * 主目录等的真实路径（符号链接另一头）认不出，是 `redact` 接口的缺口，见交付摘要。
 */
export class KnownValueCollector {
    readonly #sources: KnownValueSources;
    readonly #titles = new Map<string, {readonly title: string | null; readonly at: number}>();

    constructor(sources: KnownValueSources) {
        this.#sources = sources;
    }

    async collect(): Promise<KnownValues> {
        const {stateRoot, projects, warn} = this.#sources;
        let complete = true;
        const incomplete = (step: string, error: unknown): void => {
            complete = false;
            warn("feedback.known-values-incomplete", "a value that redaction needs could not be read; the report is not kept", {step, error: error instanceof Error ? error.message : String(error)});
        };
        const attempt = <T>(step: string, read: () => T): T | null => {
            try {
                return read();
            } catch (error) {
                incomplete(step, error);
                return null;
            }
        };
        const home = attempt("home", this.#sources.home);
        const tmp = attempt("tmp", this.#sources.tmp);
        const login = attempt("login", this.#sources.login);
        const projectRoots: string[] = [];
        const projectNames: string[] = [];
        try {
            const listed = await projects.list();
            if (!listed.ok) {
                incomplete("projects", new Error(listed.detail));
            } else {
                const now = this.#sources.now();
                for (const project of listed.value) {
                    projectRoots.push(project.path, ...(await this.#real(project.path)));
                    projectNames.push(project.name, projectFolderName(project.path));
                    const title = await this.#title(project.id, now);
                    // 书名是计划另加的已知值，不在 Spec 第 2 步的名单里：读不出只少认这一项，项目根与名称、短名照认
                    // （读不出的项目多半已被删、移走或盘没挂，不能让它拖垮此后每一份报告）。
                    if (title !== undefined && title !== null) projectNames.push(title);
                }
            }
        } catch (error) {
            incomplete("projects", error);
        }
        const withReal = async (path: string | null): Promise<string | readonly string[] | null> => (path === null ? null : [path, ...(await this.#real(path))]);
        return {home: await withReal(home), stateRoot: await withReal(stateRoot), tmp: await withReal(tmp), projectRoots, projectNames, login, complete};
    }

    /**
     * 真实路径与登记的路径不同时才有。解析不了（目录已经不在了）不算不完整：文字里不会有它的真实路径，登记的写法照样认；
     * 否则书架上留着一个删掉的作品，就让每份报告都脱敏失败。
     */
    async #real(path: string): Promise<string[]> {
        try {
            const resolved = await realpath(path);
            return resolved === path ? [] : [resolved];
        } catch {
            return [];
        }
    }

    /** 书名；没有书名为 null；读不到为 undefined（不缓存，下次再试）。 */
    async #title(id: string, now: number): Promise<string | null | undefined> {
        const cached = this.#titles.get(id);
        if (cached !== undefined && now - cached.at < TITLE_CACHE_MS) return cached.title;
        const read = await this.#sources.projects.readMetadata(id);
        if (!read.ok) {
            this.#sources.warn("feedback.known-values-title-unreadable", "a project's title could not be read; that title is not redacted, the project's root and names still are", {projectId: id, reason: read.reason});
            return undefined;
        }
        this.#titles.set(id, {title: read.metadata.title, at: now});
        return read.metadata.title;
    }
}
