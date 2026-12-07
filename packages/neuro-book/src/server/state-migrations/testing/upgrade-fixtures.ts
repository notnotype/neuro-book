/**
 * 上一版夹具的位置与读法（夹具由 `scripts/state-fixtures/make.ts` 生成，每份的 README 写明来源）。迁移测试
 * （`../upgrade-fixtures.test.ts`）与 bots 插件的测试（`src/plugins/bots/bots.test.ts`）共用。
 */

import {lstat, readdir, readFile} from "node:fs/promises";
import {join, relative, sep} from "node:path";

export const FIXTURES = join(import.meta.dir, "..", "fixtures");
/** 两份夹具：发布版 v0.19.2 真跑；t30 之后、t27 之前的 master 提交真跑（有墓碑与删除标记，不是发布版）。 */
export const FIXTURE_SOURCES = ["v0.19.2", "pre-t27-master"] as const;
/** 夹具里手加的目录残留（头像位置上的目录）与迁移后的名字。 */
export const RESIDUE = "avatar-user.png";
export const RESIDUE_MOVED = "avatar-user-png.moved";

/** 目录下全部普通文件的相对路径（用 `/`，排序）与内容。不收空目录：夹具在 Git 里本来就没有空目录。 */
export async function filesUnder(directory: string): Promise<Map<string, Buffer>> {
    const files = new Map<string, Buffer>();
    async function visit(path: string): Promise<void> {
        for (const name of (await readdir(path)).sort()) {
            const child = join(path, name);
            const stats = await lstat(child);
            if (stats.isDirectory()) await visit(child);
            else if (stats.isFile()) files.set(relative(directory, child).split(sep).join("/"), await readFile(child));
            else throw new Error(`${child} 既不是目录也不是普通文件`);
        }
    }
    await visit(directory);
    return files;
}
