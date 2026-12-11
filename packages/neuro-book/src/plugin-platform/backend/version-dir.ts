/**
 * 一个插件版本目录（或安装源文件夹）的内容摘要。安装（`inventory.ts`）、启动盘点（`startup.ts`）与升级预览（`preview.ts`）
 * 共用；清单与入口文件的读取在 `@notnotype/nb-plugin-format/manifest-file`。
 */

import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {readdir, stat} from "node:fs/promises";
import {join, relative, sep} from "node:path";

/**
 * 版本目录全部文件的内容摘要（SHA-256 的前 16 个十六进制字符）：按相对路径排序，逐个并入路径、长度与内容。安装时已拒绝
 * 符号链接，这里遇到也跳过，不跟随。
 */
export async function directoryDigest(root: string): Promise<string> {
    const files: string[] = [];
    const walk = async (directory: string): Promise<void> => {
        for (const entry of await readdir(directory, {withFileTypes: true})) {
            const path = join(directory, entry.name);
            if (entry.isDirectory()) await walk(path);
            else if (entry.isFile()) files.push(path);
        }
    };
    await walk(root);
    return filesDigest(root, files.map((path) => relative(root, path).split(sep).join("/")));
}

/**
 * `root` 下这几个文件（`/` 分隔的相对路径）的摘要，与 `directoryDigest` 同一个算法：安装源文件夹里只有复制范围会进安装目录，
 * 对这份范围算出的摘要等于复制之后安装目录的摘要，不用先复制就能与已装目录比较（plugin-sources 输出 13）。
 */
export async function filesDigest(root: string, files: ReadonlyArray<string>): Promise<string> {
    const hash = createHash("sha256");
    // 逐块读：插件可能带几百 MB 的资源，整份读进内存会让启动的内存峰值等于最大的那个文件。
    for (const file of [...files].sort()) {
        const path = join(root, ...file.split("/"));
        hash.update(`${file}\0${String((await stat(path)).size)}\0`);
        for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
    }
    return hash.digest("hex").slice(0, 16);
}
