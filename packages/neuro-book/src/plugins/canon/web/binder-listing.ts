/**
 * 活页夹里的全部文件，路径相对活页夹目录（`shared/binder-files.ts` 的“路径”）。章节平铺在活页夹里，作者在资源管理器里挪进子文件夹
 * 的也算，所以有子文件夹时逐层列；没有时只有一次请求。
 */

import {formatResource} from "nbook/plugins/files/shared/contracts";
import type {FilesService} from "nbook/plugins/files/shared/contracts";

import {BINDER_DIR, binderPathVisible} from "../shared/binder-files";

/** 活页夹里一条相对路径的资源地址。 */
export const binderAddress = (path: string): string => formatResource({scheme: "project", path: path === "" ? BINDER_DIR : `${BINDER_DIR}/${path}`});

/** 活页夹目录列不出来时为 null；其中一个子文件夹列不出来时跳过它。 */
export async function listBinder(files: Pick<FilesService, "list">): Promise<readonly string[] | null> {
    const found: string[] = [];
    const walk = async (directory: string): Promise<boolean> => {
        const listed = await files.list(binderAddress(directory));
        if (!listed.ok) return false;
        const inner: string[] = [];
        for (const entry of listed.value.entries) {
            const path = directory === "" ? entry.name : `${directory}/${entry.name}`;
            if (!binderPathVisible(path)) continue;
            if (entry.kind === "file") found.push(path);
            else if (entry.kind === "directory") inner.push(path);
        }
        for (const path of inner) await walk(path);
        return true;
    };
    return (await walk("")) ? found : null;
}
