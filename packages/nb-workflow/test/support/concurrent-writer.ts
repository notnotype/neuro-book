/**
 * 子进程：往同一个运行里追加 N 条日志，版本冲突就重读再写。
 * 参数是库文件路径、自己的名字与条数；收到标准输入的一行后才开库，好让两个进程同时建表、同时写。
 */
import { WorkflowBackendConflictError } from "../../src/index";
import { SqliteWorkflowBackend } from "../../src/bun-sqlite";
import { openDatabase } from "./pipeline";
import { sampleRunState } from "./run-state";

const [path, name, countText] = process.argv.slice(2);
if (path === undefined || name === undefined || countText === undefined) {
    throw new Error("usage: concurrent-writer <path> <name> <count>");
}
process.stdout.write("READY\n");
for await (const _line of console) {
    break;
}

const backend = new SqliteWorkflowBackend(openDatabase(path));
const runId = "run_shared";
await backend.createRun(sampleRunState(runId)).catch(ignoreConflict);
for (let index = 0; index < Number(countText); index += 1) {
    for (;;) {
        const current = await backend.loadRun(runId);
        if (!current) {
            throw new Error("shared run disappeared");
        }
        const saved = await backend.saveRun({
            ...current,
            logs: [...current.logs, `${name}-${index}`],
        }, current.revision).catch(ignoreConflict);
        if (saved) {
            break;
        }
    }
}
process.exit(0);

function ignoreConflict(error: unknown): null {
    if (error instanceof WorkflowBackendConflictError) {
        return null;
    }
    throw error;
}
