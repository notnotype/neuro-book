/** 章认章号，不认文件名（docs/specs/writing/pipeline.md 输出 18）：改了名、挪了卷，按章号在活页夹里找到它此刻的文件。 */

import {BINDER_DIR, binderPathVisible, chapterFileName, chapterOfFile} from "nbook/plugins/canon/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

const inBinder = (path: string): boolean => path.startsWith(`${BINDER_DIR}/`);

/** 文件名里写着这个章号。 */
export const namesChapter = (path: string, chapterId: string): boolean => inBinder(path) && chapterOfFile(path) === chapterId;

/**
 * 这一章的文件此刻的相对路径；没有了为 null。`known` 是调用方记得的路径，靠前的先认，还在就不去找。文件名里没有章号的只认路径。
 */
export async function chapterFile(files: Pick<WorkspaceFiles, "read" | "list">, projectId: string, chapterId: string, known: readonly string[]): Promise<string | null> {
    for (const path of new Set(known)) if ((await files.read(`projects://${projectId}/${path}`)).ok) return path;
    if (!known.some((path) => namesChapter(path, chapterId))) return null;
    const found: string[] = [];
    const folders = [""];
    for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
        const listed = await files.list(`projects://${projectId}/${BINDER_DIR}${folder === "" ? "" : `/${folder}`}`);
        if (!listed.ok) continue;
        for (const entry of listed.value.entries) {
            const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
            if (!binderPathVisible(path)) continue;
            if ("kind" in entry && entry.kind === "directory") folders.push(path);
            else found.push(path);
        }
    }
    const name = chapterFileName(found, chapterId);
    return name === undefined ? null : `${BINDER_DIR}/${name}`;
}
