/**
 * 活页夹里章节文件的名字（docs/specs/workspace/folder-kinds.md 的活页夹清单）：活页夹目录下 `<五位编号>-<章名>.md`，作者在资源
 * 管理器里挪进子文件夹的也算。项目实例读正文（`backend/binder.ts`）、改章卷（剧情插件）与浏览器里“打开这一章”认同一个文件，规则
 * 只写在这里；纯函数，前后端都能用。
 *
 * 下面收“路径”的函数，路径都相对活页夹目录，用 `/` 分段：`00012-标题.md`、`第二卷/00012-标题.md`。
 */

export const BINDER_DIR = "manuscripts.binder";
export const BINDER_MANIFEST = "binder.xml";

const baseOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** 章节文件（`00012-标题.md`）对应的章 id（`12`）；不是章节文件时为 null。编号从 1 起，`00000-…` 不是章。 */
export function chapterOfFile(path: string): string | null {
    const id = Number(/^(\d+)-.*\.md$/u.exec(baseOf(path))?.[1] ?? 0);
    return Number.isSafeInteger(id) && id > 0 ? String(id) : null;
}

/** 章节文件名里的章名（`00012-标题.md` 的“标题”）：章节目录与编辑器标签都取它。不是章节文件，或编号后面是空的，为 null。 */
export function chapterTitleOfFile(path: string): string | null {
    const title = /^\d+-(.*)\.md$/u.exec(baseOf(path))?.[1];
    return title === undefined || title === "" ? null : title;
}

/** 章节文件名里编号那一段：编号补零到五位，再加 `-`。 */
export const chapterFilePrefix = (chapter: string): string => `${chapter.padStart(5, "0")}-`;

/** 一章的章节文件：编号补零到五位的那种写法；同一章有几个文件时取直接放在活页夹里的，再取列表里的第一个。没有时为 undefined。 */
export function chapterFileName(paths: readonly string[], chapter: string): string | undefined {
    const prefix = chapterFilePrefix(chapter);
    const found = paths.filter((path) => baseOf(path).startsWith(prefix) && path.endsWith(".md"));
    return found.find((path) => !path.includes("/")) ?? found[0];
}

/** 活页夹里的一条相对路径会不会是章节文件所在：隐藏的文件与文件夹（以 `.` 开头的任一段）不看。 */
export const binderPathVisible = (path: string): boolean => path !== "" && path.split("/").every((segment) => segment !== "" && !segment.startsWith("."));

/* ---------- 章名与卷名 ---------- */

/** 章名是文件名的一部分，这几个字符写不进文件名；卷名守同一条，免得同一个目录里两种规矩。 */
export const BINDER_NAME_CHARS = /[\\/:*?"<>|\u0000-\u001f\u007f]/u;
/**
 * 名字最长占多少字节（UTF-8）：文件系统的一个文件名至多 255 字节，编号、`.md` 与临时文件的后缀要占去一些，留 240，正好 80 个汉字。
 */
export const BINDER_NAME_MAX_BYTES = 240;

export const binderNameBytes = (name: string): number => new TextEncoder().encode(name).length;

/** 两个名字算不算重名：前后空白、大小写与 Unicode 的写法不同都算同一个。 */
export const sameBinderName = (left: string, right: string): boolean => left.trim().normalize("NFC").toLowerCase() === right.trim().normalize("NFC").toLowerCase();

/** 从 `first` 数起，第一个不与 `taken` 重名的“第 N 章”“第 N 卷”；怎么写由 `write` 给。 */
export function freeOrdinalName(first: number, taken: readonly string[], write: (index: number) => string): string {
    for (let index = first; ; index += 1) {
        const name = write(index);
        if (!taken.some((other) => sameBinderName(other, name))) return name;
    }
}
