/**
 * 程序自带的 `Resources/version.json`（Hutch 构建时写入）里壳要用的几个字段。
 *
 * Electrobun 2.0.8 的 `Updater.getLocalInfo()` 要先让原生更新器配置成功，程序不在 `%LOCALAPPDATA%\<标识>\<通道>\app` 下
 * （便携包）又不是 dev 通道时配置失败、调用抛错；2.0.6 只读这个文件、读不到给空字段。壳需要的版本、通道与标识不依赖更新器，
 * 所以更新器不可用时由壳自己读这个文件（`desktop/src/bun/index.ts` 的 `readLocalInfo`），读不到的给空串，与 2.0.6 的“读不到本地信息”相同。
 */

export interface LocalInfo {
    readonly version: string;
    readonly hash: string;
    readonly channel: string;
    readonly identifier: string;
    readonly name: string;
}

/** 读不到版本信息（开发运行没有这个文件）时的值。 */
export const EMPTY_LOCAL_INFO: LocalInfo = {version: "", hash: "", channel: "", identifier: "", name: ""};

/** 取 `version.json` 的字段；不是 JSON 对象时交回空值，字段不是字符串时那个字段为空串。 */
export function parseLocalInfo(text: string): LocalInfo {
    let document: unknown;
    try {
        document = JSON.parse(text);
    } catch {
        return EMPTY_LOCAL_INFO;
    }
    if (typeof document !== "object" || document === null || Array.isArray(document)) return EMPTY_LOCAL_INFO;
    const field = (key: keyof LocalInfo): string => {
        const value = (document as Record<string, unknown>)[key];
        return typeof value === "string" ? value : "";
    };
    return {version: field("version"), hash: field("hash"), channel: field("channel"), identifier: field("identifier"), name: field("name")};
}
