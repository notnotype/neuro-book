/**
 * 重启与恢复用例共用的流程与宿主：写世界观（可以带要求重来）→ 等确认 → 写大纲。
 *
 * 每次 `openHost` 都新开一条数据库连接与一个 Runner，等于换了一个进程。
 */
import { Database } from "bun:sqlite";

import {
    MemoryActivityExecutor,
    MemoryDefinitionRegistry,
    WorkflowRunner,
    type JsonValue,
    type WorkflowDefinition,
    type WorkflowEvent,
    type WorkflowRunnerOptions,
} from "../../src/index";
import { SqliteWorkflowBackend } from "../../src/bun-sqlite";

export type ActionHandler = (
    input: JsonValue,
    options: { timeoutMs?: number },
) => JsonValue | Promise<JsonValue>;

export type HostOptions = Pick<WorkflowRunnerOptions, "values"> & {
    definition?: WorkflowDefinition;
    actions?: Record<string, ActionHandler>;
    onEvent?: (event: WorkflowEvent) => void;
};

export function pipeline(
    options: { manifestHash?: string; askTitle?: string } = {},
): WorkflowDefinition {
    return {
        key: "pipeline",
        manifestHash: options.manifestHash ?? "sha256:pipeline-v1",
        run: async (workflow, args) => {
            let note = "";
            for (;;) {
                const world = await workflow.callAction("gen.world@1", {
                    args,
                    note,
                });
                const answer = await workflow.ask({
                    kind: "approve",
                    title: options.askTitle ?? "世界观",
                    ref: "confirm-world",
                }) as { go: boolean; note: string };
                if (answer.go) {
                    const outline = await workflow.callAction(
                        "gen.outline@1",
                        { world },
                    );
                    return { world, outline };
                }
                note = answer.note;
            }
        },
    };
}

export function openDatabase(path: string): Database {
    const db = new Database(path, { create: true });
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec("PRAGMA journal_mode = WAL");
    return db;
}

export function openHost(
    path: string,
    options: HostOptions = {},
): {
    db: Database;
    backend: SqliteWorkflowBackend;
    runner: WorkflowRunner;
    /** 各步骤在这个宿主里真正执行的次数。 */
    calls: Record<string, number>;
} {
    const db = openDatabase(path);
    const backend = new SqliteWorkflowBackend(db);
    const calls: Record<string, number> = {};
    const activities = new MemoryActivityExecutor();
    const actions: Record<string, ActionHandler> = {
        "gen.world@1": () => ({ text: "世界" }),
        "gen.outline@1": () => ({ text: "大纲" }),
        ...options.actions,
    };
    for (const [reference, handler] of Object.entries(actions)) {
        activities.registerAction(
            reference,
            (input: JsonValue, _context, callOptions) => {
                calls[reference] = (calls[reference] ?? 0) + 1;
                return handler(input, callOptions);
            },
        );
    }
    const definitions = new MemoryDefinitionRegistry([
        options.definition ?? pipeline(),
    ]);
    const runner = new WorkflowRunner(
        {},
        options.onEvent ? { onEvent: options.onEvent } : {},
        { backend, definitions, activities, values: options.values },
    );
    return { db, backend, runner, calls };
}
