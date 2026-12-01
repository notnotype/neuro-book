/**
 * 反馈模块的读写（docs/specs/site/feedback.md 输出 2 到 15、时序与寿命；docs/specs/feedback/protocol.md 输出 1 到 12）。
 *
 * 每个写操作是一个同步的 `BEGIN IMMEDIATE` 事务，中间没有 `await`：模块只有一条库连接（`ModuleContext.db` 的注释），
 * 同步执行时别的请求与定时任务插不进来。所以“份数上限按这次写入时的份数判”“同一份问卷上并发的两个管理操作按到达先后生效”
 * 不需要别的锁。时间一律由调用方从模块的时钟取来传入。
 *
 * 失败：库一时用不了（`isDbUnavailable`）的错误照原样抛给调用方，由它回 503；别的错误是程序错误，同样抛出（500）。
 * 业务上的拒绝（不在、不是草稿、版本对不上……）以返回值给出，不抛。
 *
 * 问卷的内容（`content` 列）是问卷格式里除 `id` 之外的字段：草稿时由 `draftContent` 补齐、可以还不合完整格式；发布时按完整格式
 * 校验过。发布之后它就是应用取到的那一份（加上 `id`），`PATCH` 改截止时刻时同时改 `content.closesAt` 与 `closes_at` 列。
 */

import {SQLiteError, type Database} from "bun:sqlite";

import {
    CLOSES_WITHIN_DAYS,
    MAX_PUBLISHED,
    isUtcSecond,
    responseIssues,
    surveyIssues,
    type Answer,
    type Environment,
    type Question,
    type Survey,
    type SurveyContent,
} from "@notnotype/nb-site-feedback-contract";
import type {RateLimitCheck} from "@notnotype/nb-site-rate-limit";

export const DAY_MS = 86_400_000;

/** `nowMs` 所在的服务端日（UTC 1970-01-01 起的天数）。 */
export function serverDayAt(nowMs: number): number {
    return Math.floor(nowMs / DAY_MS);
}

/** 服务端日的对外写法 `YYYY-MM-DD`。 */
export function formatServerDay(day: number): string {
    return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** 协议里到秒的 UTC 写法（`closesAt`、`serverTime`）。毫秒部分舍去。 */
export function utcSecond(ms: number): string {
    return `${new Date(Math.floor(ms / 1000) * 1000).toISOString().slice(0, 19)}Z`;
}

/** 管理接口里到毫秒的写法。 */
export function isoTimestamp(ms: number): string {
    return new Date(ms).toISOString();
}

export type SurveyState = "draft" | "published" | "closed";

export interface SurveyRow {
    readonly seq: number;
    readonly id: string;
    readonly state: SurveyState;
    readonly content: string;
    readonly revision: number;
    readonly max_responses: number;
    readonly response_count: number;
    readonly created_at: number;
    readonly published_at: number | null;
    readonly closed_at: number | null;
    readonly closes_at: number | null;
    readonly responses_deleted_at: number | null;
}

/** 截止时刻一到就按已关闭处理，不必有人点关闭，也不靠定时任务翻状态（site.feedback 输出 4）。 */
export function effectiveState(row: SurveyRow, now: number): SurveyState {
    return row.state === "published" && row.closes_at !== null && row.closes_at <= now ? "closed" : row.state;
}

/** 结束时刻：关闭的时刻与截止时刻中较早的那个；还没结束时为 null（site.feedback 术语）。 */
export function endedAt(row: SurveyRow, now: number): number | null {
    if (row.state === "closed") return Math.min(row.closed_at ?? Number.POSITIVE_INFINITY, row.closes_at ?? Number.POSITIVE_INFINITY);
    return row.state === "published" && row.closes_at !== null && row.closes_at <= now ? row.closes_at : null;
}

/** 库里的内容加上 `id`，就是问卷格式的那一份。 */
export function surveyOf(row: SurveyRow): Survey {
    return {id: row.id, ...(JSON.parse(row.content) as SurveyContent)} as Survey;
}

export function contentOf(row: SurveyRow): SurveyContent {
    return JSON.parse(row.content) as SurveyContent;
}

/**
 * 库一时用不了：被别的进程占着写（BUSY）、只读、读写出错、磁盘满、打不开（同统计模块 `store.ts` 的判法与理由）。
 * 依据是错误码的低 8 位，不看说明文字。约束类与别的错误为 false：那是程序错误。
 */
const UNAVAILABLE_PRIMARY_CODES: ReadonlySet<number> = new Set([5, 8, 10, 13, 14]);

export function isDbUnavailable(error: unknown): error is SQLiteError {
    return error instanceof SQLiteError && UNAVAILABLE_PRIMARY_CODES.has(error.errno & 0xff);
}

/** 记入一份答卷的结果（protocol 输出 2 到 9、12 里进事务之后的几步）。 */
export type RecordOutcome =
    | {readonly kind: "accepted"; readonly countQuota: () => void}
    | {readonly kind: "duplicate"}
    | {readonly kind: "not_found"}
    | {readonly kind: "closed"}
    | {readonly kind: "full"}
    | {readonly kind: "invalid"; readonly field: string}
    | {readonly kind: "rate_limited"; readonly retryAfterSeconds: number};

/** 管理操作被拒的原因，与管理接口的失败码一一对应。 */
export type Rejection =
    | {readonly kind: "not_found"}
    | {readonly kind: "not_draft"}
    | {readonly kind: "not_published"}
    | {readonly kind: "stale_revision"}
    | {readonly kind: "too_many_published"}
    | {readonly kind: "validation_failed"; readonly fields: readonly string[]};

export interface ResponseRow {
    readonly response_id: string;
    readonly day: number;
    readonly answers: string;
    readonly environment: string | null;
}

export interface QuestionTally {
    readonly id: string;
    readonly answered: number;
    readonly counts: Readonly<Record<string, number>>;
}

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const ID_LENGTH = 12;

/** 随机的问卷 id：12 个小写字母与数字，约 62 位熵，不可猜，也不透露创建的先后。 */
function randomSurveyId(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(ID_LENGTH));
    let id = "";
    for (const byte of bytes) id += ID_ALPHABET[byte % ID_ALPHABET.length];
    return id;
}

/** 一份答卷让汇总加或减的行：每道答了的题有 `'*'`，单选、多选是选项 id，评分是分数。 */
function tallyKeys(survey: Survey, answers: Readonly<Record<string, Answer>>): [string, string][] {
    const keys: [string, string][] = [];
    for (const question of survey.questions) {
        if (!Object.hasOwn(answers, question.id)) continue;
        const answer = answers[question.id]!;
        keys.push([question.id, "*"]);
        if (question.kind === "single") keys.push([question.id, answer as string]);
        else if (question.kind === "multi") for (const choice of answer as readonly string[]) keys.push([question.id, choice]);
        else if (question.kind === "rating") keys.push([question.id, String(answer)]);
    }
    return keys;
}

export function createFeedbackStore(db: Database) {
    const q = {
        byId: db.query<SurveyRow, [{$id: string}]>("SELECT * FROM feedback_survey WHERE id = $id"),
        idUsed: db.query<{id: string}, [{$id: string}]>("SELECT id FROM feedback_survey_id_used WHERE id = $id"),
        insertIdUsed: db.query<unknown, [{$id: string}]>("INSERT INTO feedback_survey_id_used (id) VALUES ($id)"),
        insertSurvey: db.query<unknown, [{$id: string; $content: string; $max: number; $now: number}]>(
            "INSERT INTO feedback_survey (id, state, content, revision, max_responses, created_at) VALUES ($id, 'draft', $content, 1, $max, $now)",
        ),
        replaceContent: db.query<unknown, [{$id: string; $content: string}]>("UPDATE feedback_survey SET content = $content, revision = revision + 1 WHERE id = $id"),
        publish: db.query<unknown, [{$id: string; $now: number; $closesAt: number}]>(
            "UPDATE feedback_survey SET state = 'published', published_at = $now, closes_at = $closesAt WHERE id = $id",
        ),
        patch: db.query<unknown, [{$id: string; $content: string; $closesAt: number; $max: number}]>(
            "UPDATE feedback_survey SET content = $content, closes_at = $closesAt, max_responses = $max WHERE id = $id",
        ),
        close: db.query<unknown, [{$id: string; $now: number}]>("UPDATE feedback_survey SET state = 'closed', closed_at = $now WHERE id = $id"),
        deleteSurvey: db.query<unknown, [{$id: string}]>("DELETE FROM feedback_survey WHERE id = $id"),
        publishedActive: db.query<{count: number}, [{$now: number}]>("SELECT count(*) AS count FROM feedback_survey WHERE state = 'published' AND closes_at > $now"),
        // 分配过的最大序号（AUTOINCREMENT 的高水位，删了行也不回退）：用现有行的最大值时，删掉最新的一份问卷后，
        // 之前发出去的基准会比它大，被误判成“指向未来”（omp 计划审查第 13 条）。
        maxSeq: db.query<{seq: number | null}, []>("SELECT seq FROM sqlite_sequence WHERE name = 'feedback_survey'"),
        listPage: db.query<SurveyRow, [{$anchor: number; $limit: number; $offset: number}]>(
            "SELECT * FROM feedback_survey WHERE seq <= $anchor ORDER BY seq DESC LIMIT $limit OFFSET $offset",
        ),
        listTotal: db.query<{count: number}, [{$anchor: number}]>("SELECT count(*) AS count FROM feedback_survey WHERE seq <= $anchor"),
        forClients: db.query<SurveyRow, [{$now: number; $limit: number}]>(
            "SELECT * FROM feedback_survey WHERE state = 'published' AND closes_at > $now AND response_count < max_responses ORDER BY published_at, seq LIMIT $limit",
        ),
        responseExists: db.query<{one: number}, [{$id: string; $response: string}]>("SELECT 1 AS one FROM feedback_response WHERE survey_id = $id AND response_id = $response"),
        responseById: db.query<ResponseRow, [{$id: string; $response: string}]>(
            "SELECT response_id, day, answers, environment FROM feedback_response WHERE survey_id = $id AND response_id = $response",
        ),
        insertResponse: db.query<unknown, [{$id: string; $response: string; $day: number; $answers: string; $environment: string | null}]>(
            "INSERT INTO feedback_response (survey_id, response_id, day, answers, environment) VALUES ($id, $response, $day, $answers, $environment)",
        ),
        deleteResponse: db.query<unknown, [{$id: string; $response: string}]>("DELETE FROM feedback_response WHERE survey_id = $id AND response_id = $response"),
        addTally: db.query<unknown, [{$id: string; $question: string; $choice: string}]>(
            "INSERT INTO feedback_tally (survey_id, question_id, choice, count) VALUES ($id, $question, $choice, 1) ON CONFLICT (survey_id, question_id, choice) DO UPDATE SET count = count + 1",
        ),
        subtractTally: db.query<unknown, [{$id: string; $question: string; $choice: string}]>(
            "UPDATE feedback_tally SET count = count - 1 WHERE survey_id = $id AND question_id = $question AND choice = $choice",
        ),
        countDelta: db.query<unknown, [{$id: string; $delta: number}]>("UPDATE feedback_survey SET response_count = response_count + $delta WHERE id = $id"),
        tallyRows: db.query<{question_id: string; choice: string; count: number}, [{$id: string}]>("SELECT question_id, choice, count FROM feedback_tally WHERE survey_id = $id"),
        responsesPage: db.query<ResponseRow, [{$id: string; $anchor: number; $limit: number; $offset: number}]>(
            "SELECT response_id, day, answers, environment FROM feedback_response WHERE survey_id = $id AND day <= $anchor ORDER BY day DESC, response_id LIMIT $limit OFFSET $offset",
        ),
        responsesTotal: db.query<{count: number}, [{$id: string; $anchor: number}]>("SELECT count(*) AS count FROM feedback_response WHERE survey_id = $id AND day <= $anchor"),
        purgeCandidates: db.query<SurveyRow, []>("SELECT * FROM feedback_survey WHERE state <> 'draft' AND responses_deleted_at IS NULL"),
        purgeBatch: db.query<unknown, [{$id: string; $limit: number}]>(
            "DELETE FROM feedback_response WHERE survey_id = $id AND response_id IN (SELECT response_id FROM feedback_response WHERE survey_id = $id LIMIT $limit)",
        ),
        markResponsesDeleted: db.query<unknown, [{$id: string; $now: number}]>("UPDATE feedback_survey SET responses_deleted_at = $now WHERE id = $id"),
    };

    const immediate = <Result>(work: () => Result): Result => db.transaction(work).immediate();

    return {
        get: (id: string): SurveyRow | null => q.byId.get({$id: id}),

        /** 新建一份草稿；`content` 已按 `draft` 口径校验并补齐。回新问卷的 `id`。 */
        create: (content: SurveyContent, maxResponses: number, now: number): string =>
            immediate(() => {
                let id = randomSurveyId();
                while (q.idUsed.get({$id: id}) !== null) id = randomSurveyId();
                q.insertIdUsed.run({$id: id});
                q.insertSurvey.run({$id: id, $content: JSON.stringify(content), $max: maxResponses, $now: now});
                return id;
            }),

        /** `PUT`：整份替换草稿的内容（site.feedback 输出 3、15）。 */
        replace: (id: string, content: SurveyContent, revision: number): Rejection | {readonly kind: "replaced"; readonly revision: number} =>
            immediate(() => {
                const row = q.byId.get({$id: id});
                if (row === null) return {kind: "not_found"};
                if (row.state !== "draft") return {kind: "not_draft"};
                if (row.revision !== revision) return {kind: "stale_revision"};
                q.replaceContent.run({$id: id, $content: JSON.stringify(content)});
                return {kind: "replaced", revision: row.revision + 1};
            }),

        /** 发布（site.feedback 输出 2、15）：按完整格式校验，带全部出问题的字段。 */
        publish: (id: string, revision: number, now: number): Rejection | {readonly kind: "published"} =>
            immediate(() => {
                const row = q.byId.get({$id: id});
                if (row === null) return {kind: "not_found"};
                if (row.state !== "draft") return {kind: "not_draft"};
                if (row.revision !== revision) return {kind: "stale_revision"};
                const survey = surveyOf(row);
                const issues = surveyIssues(survey, "publish", now);
                if (issues.length > 0) return {kind: "validation_failed", fields: [...new Set(issues.map((issue) => issue.path))]};
                if (q.publishedActive.get({$now: now})!.count >= MAX_PUBLISHED) return {kind: "too_many_published"};
                q.publish.run({$id: id, $now: now, $closesAt: Date.parse(survey.closesAt)});
                return {kind: "published"};
            }),

        /** `PATCH`：改已发布、没结束的问卷的截止时刻与答卷上限（site.feedback 输出 3）。 */
        patch: (id: string, changes: {readonly closesAt?: string; readonly maxResponses?: number}, now: number): Rejection | {readonly kind: "patched"} =>
            immediate(() => {
                const row = q.byId.get({$id: id});
                if (row === null) return {kind: "not_found"};
                if (effectiveState(row, now) !== "published") return {kind: "not_published"};
                const fields: string[] = [];
                let closesAt = row.closes_at!;
                if (changes.closesAt !== undefined) {
                    const time = isUtcSecond(changes.closesAt) ? Date.parse(changes.closesAt) : Number.NaN;
                    if (!(time > now && time <= row.published_at! + CLOSES_WITHIN_DAYS * DAY_MS)) fields.push("closesAt");
                    else closesAt = time;
                }
                const max = changes.maxResponses ?? row.max_responses;
                if (max < row.response_count) fields.push("maxResponses");
                if (fields.length > 0) return {kind: "validation_failed", fields};
                const content = {...contentOf(row), closesAt: utcSecond(closesAt)};
                q.patch.run({$id: id, $content: JSON.stringify(content), $closesAt: closesAt, $max: max});
                return {kind: "patched"};
            }),

        /** 关闭（site.feedback 输出 4）：只有已发布、没结束的能关。 */
        close: (id: string, now: number): Rejection | {readonly kind: "closed"} =>
            immediate(() => {
                const row = q.byId.get({$id: id});
                if (row === null) return {kind: "not_found"};
                if (effectiveState(row, now) !== "published") return {kind: "not_published"};
                q.close.run({$id: id, $now: now});
                return {kind: "closed"};
            }),

        /** 删除问卷，连同答卷与汇总（外键级联）；用过的 `id` 留在 `feedback_survey_id_used`（site.feedback 输出 5）。 */
        remove: (id: string): Rejection | {readonly kind: "removed"} =>
            immediate(() => {
                if (q.byId.get({$id: id}) === null) return {kind: "not_found"};
                q.deleteSurvey.run({$id: id});
                return {kind: "removed"};
            }),

        publishedActive: (now: number): number => q.publishedActive.get({$now: now})!.count,

        /** 列表的基准：此刻分配过的最大创建序号（从没建过问卷时为 0）。 */
        listAnchor: (): number => q.maxSeq.get()?.seq ?? 0,

        listPage: (anchor: number, page: number, pageSize: number): {readonly rows: SurveyRow[]; readonly total: number} => ({
            rows: q.listPage.all({$anchor: anchor, $limit: pageSize, $offset: (page - 1) * pageSize}),
            total: q.listTotal.get({$anchor: anchor})!.count,
        }),

        /** 应用取到的清单（protocol 输出 1）：已发布、没过截止、没收满，按发布的先后，至多 5 份。 */
        surveysForClients: (now: number): Survey[] => q.forClients.all({$now: now, $limit: MAX_PUBLISHED}).map(surveyOf),

        /**
         * 记入一份答卷（protocol 输出 12 里进事务之后的几步，顺序不能换）：问卷不在 → 同一个编号已记入（重发）→ 已结束 →
         * 收满 → 其余字段 → 每小时新答卷的额度。`hourly` 只判不计；记入成功时返回的 `countQuota` 由调用方在事务提交之后调用，
         * 所以撞锁、写失败的请求不占额度。`identity` 是已按写法核过的两个编号，`body` 是解析出的请求体。
         */
        record: (identity: {readonly surveyId: string; readonly responseId: string}, body: unknown, now: number, hourly: () => RateLimitCheck): RecordOutcome =>
            immediate((): RecordOutcome => {
                const row = q.byId.get({$id: identity.surveyId});
                if (row === null || row.state === "draft") return {kind: "not_found"};
                if (q.responseExists.get({$id: row.id, $response: identity.responseId}) !== null) return {kind: "duplicate"};
                if (effectiveState(row, now) !== "published") return {kind: "closed"};
                if (row.response_count >= row.max_responses) return {kind: "full"};
                const survey = surveyOf(row);
                const issues = responseIssues(survey, body);
                if (issues.length > 0) return {kind: "invalid", field: issues[0]!.path};
                const quota = hourly();
                if (!quota.ok) return {kind: "rate_limited", retryAfterSeconds: quota.retryAfterSeconds};
                const response = body as {readonly answers: Readonly<Record<string, Answer>>; readonly environment?: Environment};
                q.insertResponse.run({
                    $id: row.id,
                    $response: identity.responseId,
                    $day: serverDayAt(now),
                    $answers: JSON.stringify(response.answers),
                    $environment: response.environment === undefined ? null : JSON.stringify(response.environment),
                });
                for (const [question, choice] of tallyKeys(survey, response.answers)) q.addTally.run({$id: row.id, $question: question, $choice: choice});
                q.countDelta.run({$id: row.id, $delta: 1});
                return {kind: "accepted", countQuota: quota.commit};
            }),

        /** 删除一份答卷（site.feedback 输出 14）：汇总与整份的份数一起减去它。 */
        removeResponse: (id: string, responseId: string): Rejection | {readonly kind: "removed"} =>
            immediate(() => {
                const row = q.byId.get({$id: id});
                if (row === null) return {kind: "not_found"};
                const response = q.responseById.get({$id: id, $response: responseId});
                if (response === null) return {kind: "not_found"};
                q.deleteResponse.run({$id: id, $response: responseId});
                const answers = JSON.parse(response.answers) as Record<string, Answer>;
                for (const [question, choice] of tallyKeys(surveyOf(row), answers)) q.subtractTally.run({$id: id, $question: question, $choice: choice});
                q.countDelta.run({$id: id, $delta: -1});
                return {kind: "removed"};
            }),

        /** 汇总（site.feedback 输出 7）：每道题按问卷里的顺序；选项与分数没人选的也给 0，文字题没有 `counts` 的键。 */
        tally: (row: SurveyRow): QuestionTally[] => {
            const rows = q.tallyRows.all({$id: row.id});
            const counted = new Map(rows.map((entry) => [`${entry.question_id}\u0000${entry.choice}`, entry.count]));
            const count = (question: string, choice: string): number => counted.get(`${question}\u0000${choice}`) ?? 0;
            return contentOf(row).questions.map((question: Question) => {
                const choices = question.kind === "single" || question.kind === "multi" ? question.options.map((option) => option.id) : question.kind === "rating" ? ["1", "2", "3", "4", "5"] : [];
                return {id: question.id, answered: count(question.id, "*"), counts: Object.fromEntries(choices.map((choice) => [choice, count(question.id, choice)]))};
            });
        },

        responsesPage: (id: string, anchorDay: number, page: number, pageSize: number): {readonly rows: ResponseRow[]; readonly total: number} => ({
            rows: q.responsesPage.all({$id: id, $anchor: anchorDay, $limit: pageSize, $offset: (page - 1) * pageSize}),
            total: q.responsesTotal.get({$id: id, $anchor: anchorDay})!.count,
        }),

        /** 逐份答卷到期了、还没删完的问卷（site.feedback 输出 9）。 */
        expired: (now: number, retentionDays: number): SurveyRow[] =>
            q.purgeCandidates.all().filter((row) => {
                const ended = endedAt(row, now);
                return ended !== null && ended + retentionDays * DAY_MS <= now;
            }),

        /** 删一批（自己是一个事务）；回删掉的行数。 */
        purgeBatch: (id: string, limit: number): number => q.purgeBatch.run({$id: id, $limit: limit}).changes,

        markResponsesDeleted: (id: string, now: number): void => void q.markResponsesDeleted.run({$id: id, $now: now}),
    };
}

export type FeedbackStore = ReturnType<typeof createFeedbackStore>;
