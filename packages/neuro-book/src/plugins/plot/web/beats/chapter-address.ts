/**
 * 活页夹章节地址与章 id 的解析工具（与 `canon/shared/binder-files.ts` 同源规则）。
 *
 * 剧情插件的浏览器端通过公开状态 `nbook.editor/activeDocument` 与资源树右键 `{addresses}`
 * 获知当前正文文件地址；此模块把 `project://manuscripts.binder/00003-章名.md` 还原成章 id（`"3"`）。
 */

const BINDER_CHAPTER_PREFIX = "project://manuscripts.binder/";

/** 若地址指向活页夹中的正文 Markdown 文件，返回对应的章 id（去前导零的十进制正整数串）；否则为 null。 */
export function parseBinderChapterId(address: string | null | undefined): string | null {
    if (typeof address !== "string" || !address.startsWith(BINDER_CHAPTER_PREFIX)) return null;
    const filename = address.slice(BINDER_CHAPTER_PREFIX.length);
    if (filename.includes("/")) return null;
    const match = /^(\d+)-.*\.md$/u.exec(filename);
    if (match === null) return null;
    const n = Number(match[1]);
    if (!Number.isInteger(n) || n <= 0) return null;
    return String(n);
}

/** 从资源树选中的一组地址里提取第一个活页夹章节 id。 */
export function firstBinderChapterId(addresses: readonly string[] | undefined): string | null {
    if (!Array.isArray(addresses)) return null;
    for (const addr of addresses) {
        const id = parseBinderChapterId(addr);
        if (id !== null) return id;
    }
    return null;
}
