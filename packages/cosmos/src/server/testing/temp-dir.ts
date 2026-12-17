import {mkdirSync, mkdtempSync} from "node:fs";
import {join} from "node:path";

import {resolveAgentTempRoot} from "@notnotype/neuro-book-test-support/paths";

/**
 * 在受控系统临时根（`NBOOK_AGENT_TEMP_ROOT`）下创建独立测试目录。
 * 干净机器或新会话下父目录可能尚未创建，因此先 `mkdirSync(..., {recursive: true})` 兜底。
 */
export function makeCosmosTempDir(prefix: string): string {
    const root = resolveAgentTempRoot();
    mkdirSync(root, {recursive: true});
    return mkdtempSync(join(root, prefix));
}
