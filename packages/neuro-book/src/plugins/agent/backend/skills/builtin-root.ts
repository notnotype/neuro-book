/**
 * 找应用随包分发的内置 Skill 根目录（docs/specs/agent/skills.md 的 `builtin` 来源、docs/specs/radar/analytics-and-tools.md 输出 8）：
 * 同内置表情包（`stickers/backend/builtin-root.ts`）与缺省 bot（`bots/backend/builtin-root.ts`），按包根定位：
 * - 打包后的应用包位于 `<包>/builtin-skills/`（由 `scripts/pack-app.ts` 复制进包）；
 * - 源码运行、开发服务与测试位于 `<包>/src/plugins/agent/builtin-skills/`。
 */

import {existsSync} from "node:fs";
import {join} from "node:path";

import {packageRootOf} from "nbook/backend/package-root";

/** 在打包后的应用包里的目录名。 */
export const PACKED_BUILTIN_SKILLS_DIRECTORY = "builtin-skills";
/** 在源码里的位置（相对包根的各段）：源码运行时读这里，打包时从这里复制。 */
export const SOURCE_BUILTIN_SKILLS_DIRECTORY = ["src", "plugins", "agent", "builtin-skills"] as const;

/** `from` 是起点目录（缺省本模块所在目录），测试用它模拟安装解包布局。 */
export function locateBuiltinSkills(from: string = import.meta.dir): string | null {
    const root = packageRootOf(from);
    if (root === null) return null;
    return [join(root, PACKED_BUILTIN_SKILLS_DIRECTORY), join(root, ...SOURCE_BUILTIN_SKILLS_DIRECTORY)].find((candidate) => existsSync(candidate)) ?? null;
}
