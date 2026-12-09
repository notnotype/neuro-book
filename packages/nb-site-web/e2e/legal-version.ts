import {readFileSync} from "node:fs";
import {resolve} from "node:path";

/**
 * 两份条款的版本（`src/legal/zh-CN/` 的 front matter），与构建产物发给站点的是同一处来源：注册要求提交的版本与服务端启动时
 * 读到的一致。假账号接口与真实站点都从这里取，条款改版时不用另改日期。
 */
export const LEGAL_VERSION = legalVersion();

function legalVersion(): string {
    const versions = ["privacy", "terms"].map((name) => {
        const path = resolve(import.meta.dirname, "..", "src", "legal", "zh-CN", `${name}.md`);
        const version = /^---\n(?:.*\n)*?version:\s*(\S+)\n/u.exec(readFileSync(path, "utf8"))?.[1];
        if (version === undefined) throw new Error(`${path} 里没有版本`);
        return version;
    });
    if (versions[0] !== versions[1]) throw new Error(`两份条款版本不一致：${versions.join("、")}`);
    return versions[0]!;
}
