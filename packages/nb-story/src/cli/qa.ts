/**
 * `nbstory qa`：列出、显示与删除问答记录，一个对话一条（docs/specs/story/qa.md 输出 16、F5、F6）；`qa migrate` 把换引擎
 * 之前的会话日志换成内核格式（转换规则见 src/migrate/qa-logs.ts）。只读写书库，不调用模型。
 *
 * 先把位置参数解析成动作并检查用法，再解析书：用法错误的退出码不随书库里有几本书而变。
 */

import {Library} from "../core/library";
import {StoryError} from "../core/errors";
import {QaRecords} from "../core/qa-records";
import {migrateQaLogs, type MigrateReport, type MigrateStatus} from "../migrate/qa-logs";
import {conversationLine, conversationText} from "../qa/format";
import {NEXT_STEP, type CliIo} from "./main";

type Action = {kind: "list"} | {kind: "show"; id: string} | {kind: "remove"; id: string} | {kind: "migrate"; apply: boolean};

/** 记录 id 是时间戳加随机后缀（`newQaRecordId`），不会与 `rm`、`migrate` 撞名。`--apply` 只给 migrate。 */
function actionOf(first: string | undefined, second: string | undefined, apply: boolean): Action | null {
    if (first === "migrate") return second === undefined ? {kind: "migrate", apply} : null;
    if (apply) return null;
    if (first === undefined) return {kind: "list"};
    if (first === "rm") return second === undefined ? null : {kind: "remove", id: second};
    return second === undefined ? {kind: "show", id: first} : null;
}

const STATUS_TEXT: Record<MigrateStatus, string> = {"migratable": "可迁移", "migrated": "已迁移", "already-migrated": "已是新格式", "no-log": "无日志", "failed": "失败"};

function migrateText(report: MigrateReport): string {
    const lines = report.books.flatMap(book => (book.problem === undefined ? book.conversations.map(item => `${book.book}  ${item.id}  ${STATUS_TEXT[item.status]}${item.problem === undefined ? "" : `：${item.problem}`}`) : [`${book.book}  ${STATUS_TEXT.failed}：${book.problem}`]));
    const counts = (Object.keys(STATUS_TEXT) as MigrateStatus[]).filter(status => report.counts[status] > 0).map(status => `${STATUS_TEXT[status]} ${report.counts[status]}`);
    lines.push(counts.length === 0 ? "没有问答记录" : `共 ${report.books.reduce((sum, book) => sum + book.conversations.length, 0)} 个对话：${counts.join("，")}`);
    if (!report.apply && report.counts.migratable > 0) lines.push("加 --apply 迁移；旧日志备份在书目录的 qa/legacy-logs/ 下");
    return lines.join("\n");
}

export async function qaCommand(options: {library: string | undefined; params: Record<string, unknown>; json: boolean}, io: CliIo): Promise<number> {
    const {params, json} = options;
    const action = actionOf(params.first as string | undefined, params.second as string | undefined, params.apply === true);
    if (action === null) {
        io.stderr("用法：nbstory qa、nbstory qa <记录 id>、nbstory qa rm <记录 id>、nbstory qa migrate [--apply]");
        return 2;
    }
    const library = options.library === undefined ? new Library() : new Library(options.library);
    const done = (data: unknown, text: string): number => {
        io.stdout(json ? JSON.stringify({ok: true, data}) : text);
        return 0;
    };
    try {
        // 迁移不带 --book 时处理书库里的每本书（一次迁移完），不按“只有一本才省略”的规矩报 book_ambiguous。
        if (action.kind === "migrate") {
            const report = await migrateQaLogs({library, apply: action.apply, ...(params.book === undefined ? {} : {book: params.book as string})});
            // 报告照常交出；有对话失败时退出码为 1，脚本据此知道要看报告。
            done(report, migrateText(report));
            return report.counts.failed > 0 ? 1 : 0;
        }
        const bookId = await library.resolveBookId(params.book as string | undefined);
        const {generation} = await library.readMeta(bookId);
        const records = new QaRecords(library, bookId);
        switch (action.kind) {
            case "list": {
                const {records: list, broken} = await records.list(generation);
                const lines = [...list.map(conversationLine), ...broken.map(item => `${item.id}  损坏（${item.problem}），可以用 nbstory qa rm ${item.id} 删除`)];
                return done({records: list, broken}, lines.length === 0 ? "这本书还没有问答记录" : lines.join("\n"));
            }
            case "show": {
                const record = await records.get(action.id, generation);
                return done(record, conversationText(record));
            }
            case "remove":
                await records.remove(action.id, generation);
                return done({}, "已删除");
        }
    } catch (error) {
        if (!(error instanceof StoryError)) throw error;
        if (json) io.stdout(JSON.stringify({ok: false, error: {code: error.code, message: error.message}}));
        else {
            const next = error.code === "qa_record_not_found" ? "用 nbstory qa 查看这本书的记录" : error.code === "qa_record_broken" ? `用 nbstory qa rm ${action.kind === "show" || action.kind === "remove" ? action.id : "<记录 id>"} 删除它` : NEXT_STEP[error.code];
            io.stderr(`错误（${error.code}）：${error.message}${next ? `\n下一步：${next}` : ""}`);
        }
        return 1;
    }
}
