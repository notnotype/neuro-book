/**
 * 会话 `home/` 里由宿主写入、Agent 只读的子目录：附件、全文、后台命令的输出（docs/specs/agent/resources.md 输出 4、12）。名单与
 * 判断只有这一份：方案登记的写授权（`schemes.ts` 的 `sessionRule`）与审批的自有目录例外（`resources.ts` 的会话布局
 * `own.except`）都取它，改一处另一处跟着变。
 */

import {ambiguousSegmentName, sameSegmentName} from "@notnotype/nb-harness/kit/files";

export const HOST_WRITTEN = ["attachments", "artifacts", "jobs"] as const;

/**
 * `home/` 下的第一段是不是宿主写的子目录。名字不分大小写（大写与小写两个方向都比）：大小写不敏感的卷上 `Attachments` 就是
 * `attachments`，Linux 上它是另一个目录，照样不许 Agent 写，两种卷上结果一样。在 Windows 上可能是别的名字的段（8.3 短名形态的
 * `ATTACH~1`、以 `~数字` 结尾的、结尾的点与空格、含 `:` 的：NTFS 上 `attachments:x` 是 `attachments` 的数据流）也算：推不出它
 * 指向哪个目录，与审批的自有目录用同一条规则（`ambiguousSegmentName`）。
 */
export const isHostWritten = (segment: string): boolean => ambiguousSegmentName(segment) || HOST_WRITTEN.some((name) => sameSegmentName(name, segment));
