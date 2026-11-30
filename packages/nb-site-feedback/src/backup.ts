/**
 * 备份时在副本上去掉逐份答卷（docs/specs/site/feedback.md 的不承诺与副作用一节：备份不带逐份答卷与答卷编号，只带问卷与汇总）。
 * 入口的备份命令写出副本之后调用它，随后对副本 `VACUUM`、`quick_check`；约定见 `nb-site-server/src/module.ts` 的
 * `SiteModule.prepareBackupCopy`：同步、返回 `undefined`、不留未提交的事务。
 *
 * `feedback_survey_id_used` 留在副本里：用副本恢复之后，用过的 `id` 仍不会再分配。恢复之前记入过的答卷再重发会被当作新的一份
 * （编号没进副本），见 Spec 的不承诺。
 */

import type {Database} from "bun:sqlite";

export function prepareFeedbackBackupCopy(copy: Database): undefined {
    // 副本是备份命令新开的连接，`secure_delete` 是 SQLite 的缺省（关）：不开时删掉的答卷原样留在页里，副本准备失败、
    // 入口不再 `VACUUM` 时 `.partial` 里就带着答卷（同统计模块 `backup.ts` 的理由）。
    copy.exec("PRAGMA secure_delete = ON");
    copy.exec("DELETE FROM feedback_response");
    return undefined;
}
