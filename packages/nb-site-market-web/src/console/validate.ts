import {MARKET_LIMITS, MARKET_RESERVED_PUBLISHERS} from "@notnotype/nb-site-market-contract/constants";

/**
 * 控制台表单的本地检查：写错的立刻在输入旁提示，不等服务端回 `bad_request`。规则与服务端一致（`nb-site-market` 的
 * `claimPublisher`、`registerPlugin`），服务端仍是最终判断；这里放得比服务端松的地方（平台自己保留的名字）由服务端的 `publisher_taken` 兜住。
 * 返回文案键的后缀（`console.problem.<值>`），合格时返回 `null`。
 */
export type FieldProblem = "empty" | "segment" | "tooLong" | "reserved" | "idShape" | "idPublisher" | "repository";

/** 一个小写 id 段：字母开头，只含小写字母、数字与连字符（`nb-runtime` 的清单规则）。 */
const ID_SEGMENT = /^[a-z][a-z0-9-]*$/u;
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/([A-Za-z0-9._-]{1,100})$/u;

export function publisherNameProblem(name: string): FieldProblem | null {
    if (name === "") return "empty";
    if (name.length > MARKET_LIMITS.publisherNameMax) return "tooLong";
    if (!ID_SEGMENT.test(name)) return "segment";
    if ((MARKET_RESERVED_PUBLISHERS as readonly string[]).includes(name)) return "reserved";
    return null;
}

/** 插件 id 是 `发布者.名字`；发布者必须是自己名下的。 */
export function pluginIdProblem(id: string, ownPublishers: readonly string[]): FieldProblem | null {
    if (id === "") return "empty";
    if (id.length > MARKET_LIMITS.pluginIdMax) return "tooLong";
    const segments = id.split(".");
    if (segments.length !== 2 || !segments.every((segment) => ID_SEGMENT.test(segment))) return "idShape";
    return ownPublishers.includes(segments[0]!) ? null : "idPublisher";
}

/** GitHub 的 `owner/repo`；仓库名不收 `.`、`..` 与 `.git` 结尾（拼进地址后指向别的东西）。 */
export function repositoryProblem(value: string): FieldProblem | null {
    if (value === "") return "empty";
    if (value.length > MARKET_LIMITS.repositoryMax) return "tooLong";
    const name = REPOSITORY.exec(value)?.[1];
    if (name === undefined || name === "." || name === ".." || name.toLowerCase().endsWith(".git")) return "repository";
    return null;
}
