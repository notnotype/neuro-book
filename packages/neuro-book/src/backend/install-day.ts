/**
 * 安装日的线索：状态根里最早的那个时刻。遥测（docs/specs/telemetry/client.md“副作用与数据”）与问卷
 * （docs/specs/feedback/surveys.md“副作用与数据”的安装日）都在第一次激活时用它判断这个状态根是不是早就在用。
 *
 * 只看状态根的直接子项与 `storage/user.sqlite`（用户层记录所在的库）的时刻，不读任何文件内容。每一项取创建时刻与修改时刻里较早的
 * 那个（创建时刻拿不到或为 0 时只看修改时刻）：从备份恢复或复制来的状态根，创建时刻是恢复的那天，修改时刻还是原来的。
 */

import {readdir, stat} from "node:fs/promises";
import {join} from "node:path";

import {errorText} from "./egress";

/** 看不了的项：状态根本身列不出（`path` 为状态根）或某一项取不到时刻。调用方记进自己的诊断。 */
export type InstallDayIssue = {readonly kind: "root-unreadable" | "entry-unreadable"; readonly path: string; readonly error: string};

/**
 * 状态根里文件与目录的创建、修改时刻里最早的那个（毫秒）；状态根列不出或里面什么都没有时为 null。读目录与取时刻之间消失的项
 * （临时文件）跳过；别的取不到时刻的项跳过并交给 `onIssue`。
 */
export async function earliestStateRootTime(root: string, onIssue?: (issue: InstallDayIssue) => void): Promise<number | null> {
    let names: string[];
    try {
        names = await readdir(root);
    } catch (error) {
        onIssue?.({kind: "root-unreadable", path: root, error: errorText(error)});
        return null;
    }
    const paths = [...names.map((name) => join(root, name)), join(root, "storage", "user.sqlite")];
    let earliest: number | null = null;
    for (const path of paths) {
        let time: number;
        try {
            const info = await stat(path);
            time = info.birthtimeMs > 0 ? Math.min(info.birthtimeMs, info.mtimeMs) : info.mtimeMs;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
            onIssue?.({kind: "entry-unreadable", path, error: errorText(error)});
            continue;
        }
        if (earliest === null || time < earliest) earliest = time;
    }
    return earliest;
}
