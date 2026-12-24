/** 目录里每个文件与子目录的内容，核对“一个字节也没改”用；不存在的目录是空的。 */

import {readdir, readFile} from "node:fs/promises";
import {join, relative} from "node:path";

export async function treeBytes(root: string): Promise<Readonly<Record<string, string>>> {
    const found: Record<string, string> = {};
    const entries = await readdir(root, {recursive: true, withFileTypes: true}).catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
    });
    for (const entry of entries) {
        const path = join(entry.parentPath, entry.name);
        found[relative(root, path)] = entry.isFile() ? await readFile(path, "latin1") : "<目录>";
    }
    return found;
}
