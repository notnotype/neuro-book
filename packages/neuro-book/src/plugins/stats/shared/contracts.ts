/**
 * `nbook.stats` 的公开合同（docs/specs/stats/local.md）：指标的贡献点与声明形状、记数服务与只读服务的键、远程合同
 * `nbook.stats/record`、`nbook.stats/read` 与 `nbook.stats/admin`，以及记数取值的校验。前后端共用，不引 Node 与 DOM。
 *
 * 记数的取值按同一份规则核对：每个运行位置的记数门面，与送数端经远程送来的批（合同的 schema 加服务端的逐条核对）。不合格的
 * 记数被丢弃、计数，不进累加：一个 NaN 或乱写的日期累加进当天的记录，会让整条记录写不进去（JSON 编不出来、资源 id 指向不存在的日子）。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {ContributionDeclarations, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import {conventionCompleter} from "nbook/shared/convention-keys";
import {TextRefSchema} from "nbook/shared/text";

export const STATS_PLUGIN = "nbook.stats";
/** 指标的贡献点：贡献 id 就是指标 id，以声明者的插件 id 加点开头。 */
export const METRICS_POINT = "nbook.stats.metrics";
/** 统计插件自己声明的指标：观察到的错误级诊断按“拥有者:错误码”计数（stats/local.md 输出 10）。 */
export const ERROR_CODES_METRIC = "nbook.stats.error-codes";

/** 列表模式的标签至多列出几个；开放标签每个本机日至多收几个不同的取值（stats/local.md 输入、输出 2）。 */
export const MAX_LISTED_LABELS = 50;
export const MAX_OPEN_LABELS_PER_DAY = 50;
/** 列表模式下没列出的标签记到这里。 */
export const OTHER_LABEL = "other";
/** 开放标签当天取值超过上限后，新出现的取值记到这里；调用方不能自己用这个标签。 */
export const OVERFLOW_LABEL = "$overflow";
/** 不带标签的计数与每日数值在记录里的标签。 */
export const UNLABELED = "";

/** 增量的上限；累加的结果封顶在 `Number.MAX_SAFE_INTEGER`。 */
export const MAX_INCREMENT = 1_000_000_000;
export const MAX_LABEL_LENGTH = 128;
/** 每日数值可以交的日期范围：今天前 400 天到今天后 1 天（后 1 天容下时区与午夜的抖动）。 */
export const DAILY_DAYS_BEFORE = 400;
export const DAILY_DAYS_AFTER = 1;

/** 本机日 `YYYY-MM-DD`（stats/local.md 的“本机日”）；按本机时区算，见 `nbook/shared/local-date`。 */
export type LocalDay = string;
export const LOCAL_DAY_PATTERN = "^[0-9]{4}-[0-9]{2}-[0-9]{2}$";
const LOCAL_DAY = new RegExp(LOCAL_DAY_PATTERN, "u");

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 本机日在日历上的序号（1970-01-01 为 0）；不是真实存在的日期（`2026-13-40`、`2026-02-30`）时为 null。按 UTC 算日期之间的
 * 差：只比日历日，跨夏令时的那天不会差出一天。
 */
export function dayNumber(day: string): number | null {
    if (!LOCAL_DAY.test(day)) return null;
    const [year, month, date] = day.split("-").map(Number) as [number, number, number];
    const at = Date.UTC(year, month - 1, date);
    const back = new Date(at);
    if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== date) return null;
    return Math.round(at / DAY_MS);
}

/** `dayNumber` 的反函数。 */
export function dayOfNumber(value: number): LocalDay {
    return new Date(value * DAY_MS).toISOString().slice(0, 10);
}

/** 增量合格：1 到十亿的安全整数。 */
export function isIncrement(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= MAX_INCREMENT;
}

/** 每日数值合格：安全整数，可以为负（删得比写得多的那天净增为负），绝对值因此不超过 `Number.MAX_SAFE_INTEGER`。 */
export function isDailyValue(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value);
}

/** 调用方给的标签合格：1 到 128 个字符，不是保留的 `$overflow`。 */
export function isLabel(value: unknown): value is string {
    return typeof value === "string" && value.length >= 1 && value.length <= MAX_LABEL_LENGTH && value !== OVERFLOW_LABEL;
}

/** 每日数值的日期合格：真实存在，落在“今天前 400 天”到“今天后 1 天”之间。`today` 是记数这一刻的本机日。 */
export function isDailyDay(day: unknown, today: LocalDay): day is LocalDay {
    if (typeof day !== "string") return false;
    const value = dayNumber(day);
    const now = dayNumber(today);
    if (value === null || now === null) return false;
    return value >= now - DAILY_DAYS_BEFORE && value <= now + DAILY_DAYS_AFTER;
}

/**
 * 开放标签的指标在已有的取值 `existing` 里放下 `label` 时落在哪个标签：已有的、或当天不同取值还没到上限的照原样，否则记到
 * `$overflow`（stats/local.md 输出 2）。服务端内存里攒批、合并进记录与送数端本地攒批都用它；合并时看的是记录里已有的取值，所以
 * 重启之后上限照样成立。
 */
export function openLabel(existing: ReadonlyMap<string, unknown> | ReadonlySet<string> | Readonly<Record<string, unknown>>, label: string): string {
    const collection = existing instanceof Map || existing instanceof Set ? existing : null;
    const has = collection !== null ? (key: string) => collection.has(key) : (key: string) => Object.hasOwn(existing, key);
    if (label === OVERFLOW_LABEL || has(label)) return label;
    const size = collection !== null ? collection.size : Object.keys(existing).length;
    const distinct = size - (has(OVERFLOW_LABEL) ? 1 : 0);
    return distinct < MAX_OPEN_LABELS_PER_DAY ? label : OVERFLOW_LABEL;
}

// ---------- 指标声明 ----------

const LabelSchema = Type.String({minLength: 1, maxLength: MAX_LABEL_LENGTH});

/**
 * `nbook.stats.metrics` 的声明（stats/local.md 输入）。写在插件描述的顶层 `contributions` 上：只有顶层声明服务端、项目与
 * 窗口三处都登记（`plugin-platform/shared/definitions.ts` 的 `definitionAt`），写在入口上的服务端看不到。
 *
 * - `kind`：`counter` 计数；`labeled` 带标签的计数；`daily` 每日数值（一天一个值，可以按标签分）。
 * - `labels`：`labeled` 必写，`daily` 可写，`counter` 不写。列出的取值至多 50 个；写 `"open"` 是开放标签（取值事先列不全）。
 * - `local`：标签是本机标识（项目的内部 id、服务商与模型名），以后的上报清单不收这类指标；只有带标签的指标能写。
 */
export const MetricDeclarationSchema = Type.Object({
    kind: Type.Union([Type.Literal("counter"), Type.Literal("labeled"), Type.Literal("daily")]),
    title: TextRefSchema,
    description: TextRefSchema,
    labels: Type.Optional(Type.Union([Type.Array(LabelSchema, {minItems: 1}), Type.Literal("open")])),
    local: Type.Optional(Type.Literal(true)),
    unit: Type.Optional(Type.Union([Type.Literal("count"), Type.Literal("tokens"), Type.Literal("micro-usd"), Type.Literal("words")])),
}, {additionalProperties: false});
export type MetricDeclaration = Static<typeof MetricDeclarationSchema>;

/** 一条声明的问题（schema 之外的规则）；合格为 null。 */
export function metricDeclarationProblem(declaration: MetricDeclaration): string | null {
    if (declaration.kind === "counter" && declaration.labels !== undefined) return "counter metrics take no labels";
    if (declaration.kind === "labeled" && declaration.labels === undefined) return "labeled metrics must list their labels or declare them open";
    if (Array.isArray(declaration.labels)) {
        if (declaration.labels.length > MAX_LISTED_LABELS) return `at most ${String(MAX_LISTED_LABELS)} labels can be listed`;
        if (new Set(declaration.labels).size !== declaration.labels.length) return "listed labels must be unique";
        if (declaration.labels.includes(OVERFLOW_LABEL)) return `${OVERFLOW_LABEL} is reserved`;
    }
    if (declaration.local === true && declaration.labels === undefined) return "only labeled metrics can be marked local";
    return null;
}

/** 指标已接受的声明与声明者；没有（没声明、声明被拒、声明者不在清单里）为 null。现查的还是快照的，看构造它的一方。 */
export type MetricLookup = (metric: string) => {readonly plugin: string; readonly declaration: MetricDeclaration} | null;

/** 此刻现查的指标声明：服务端收远程批、读接口核对指标时用。 */
export function liveMetrics(declarations: ContributionDeclarations): MetricLookup {
    return (metric) => {
        const found = declarations.get<MetricDeclaration>(METRICS_POINT, metric);
        return found === null ? null : {plugin: found.plugin, declaration: found.declaration};
    };
}

/**
 * 调用方 `plugin` 自己的指标声明，在给它生成记数门面时拍下的快照；门面与送数端在门面的寿命内按它核对是否声明、种类与标签。
 *
 * 为什么不现查：调用方插件一开始停止，内核就查不到它的顶层声明（声明查询只认存活的登记），而插件在自己的收口里记数（例如项目
 * 关闭时交当天，stats/local.md 输出 8）正是要支持的路径；现查会把这些记数当作“未声明”丢掉。
 *
 * 快照成立的前提：顶层声明随插件的登记而定，门面不比调用方这一代入口活得久。声明者被停用（输入“声明者被停用”）照样不再收：它的
 * 入口随之停止、门面释放。快照看不到的只有门面生成之后别的插件登记了同一个指标 id、内核把两条都拒掉的情况（id 要以各自的插件 id
 * 开头，只有插件 id 互为前缀时才会撞上）：项目与窗口送来的批到服务端仍按现查的声明核对，照样丢弃；服务端本进程里的门面会照收。
 */
export function declaredBy(declarations: ContributionDeclarations, plugin: string | null): MetricLookup {
    if (plugin === null) return () => null;
    const own = new Map<string, MetricDeclaration>();
    for (const found of declarations.list<MetricDeclaration>(METRICS_POINT)) {
        if (found.plugin === plugin) own.set(found.id, found.declaration);
    }
    return (metric) => {
        const declaration = own.get(metric);
        return declaration === undefined ? null : {plugin, declaration};
    };
}

/**
 * 一次记数按指标的声明落在哪个标签（stats/local.md 输入的取值、输出 2）；该丢弃时为 null。没声明标签的不能带标签，落在
 * `UNLABELED`；列表模式下没列出的落在 `other`；开放标签原样交回，由调用方按当天的上限放（`openLabel`）。
 *
 * `overflow` 为 true 时开放标签收保留的 `$overflow`：只用于送数端送来的条目，那是送数端本地按上限放下的结果（见
 * `client/sender.ts`）；调用方自己给的 `$overflow` 照样丢弃。
 */
export function labelFor(declaration: MetricDeclaration, label: unknown, overflow: boolean): {readonly label: string; readonly open: boolean} | null {
    const labels = declaration.labels;
    if (labels === undefined) return label === undefined ? {label: UNLABELED, open: false} : null;
    if (overflow && labels === "open" && label === OVERFLOW_LABEL) return {label, open: true};
    if (!isLabel(label)) return null;
    return {label: labels === "open" || labels.includes(label) ? label : OTHER_LABEL, open: labels === "open"};
}

/**
 * 指标的贡献点：只有顶层声明（`implementation: "none"`），id 以声明者的插件 id 加点开头（`idPrefix`），同一个 id 出现两次时内核把
 * 两条都拒掉（runtime/plugins.md 输出 15）。没写命名空间的文字引用补上声明者的插件 id（`conventionCompleter(null)`，不补约定键）。
 */
export const metricsPoint: ContributionPointDefinition<MetricDeclaration> = {
    id: METRICS_POINT,
    implementation: "none",
    idPrefix: "plugin",
    schema: MetricDeclarationSchema,
    complete: conventionCompleter(null),
    validate: ({declaration}) => metricDeclarationProblem(declaration),
};

// ---------- 服务 ----------

/**
 * 记数服务（stats/local.md 输入）：按调用方提供，门面带着调用方的插件 id，只能记自己声明的指标。三个方法同步返回、从不抛错；
 * 没声明、不是声明者、取值不合格的记数被丢弃，只计进只读服务 `status()` 的丢弃数。
 */
export interface StatsService {
    /** `counter` 指标加 `by`（缺省 1）。 */
    count(metric: string, by?: number): void;
    /** `labeled` 指标的 `label` 加 `by`（缺省 1）；列表模式下没列出的标签记到 `other`。 */
    countLabeled(metric: string, label: string, by?: number): void;
    /** `daily` 指标交出 `day` 那天的值，同一天同一标签留最后一次；声明了标签的必须带标签，没声明的不能带。 */
    daily(metric: string, day: LocalDay, value: number, label?: string): void;
}

/** 每日数值的取值：安全整数，可以为负（stats/local.md 输入）。 */
export const DailyValueSchema = Type.Integer({minimum: -Number.MAX_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER});

/** 一个本机日的数：指标 id → 标签 → 值；不带标签的标签是空串。计数与每日数值在一起，每日数值可以为负。 */
export const StatsDaySchema = Type.Object({
    day: Type.String({pattern: LOCAL_DAY_PATTERN}),
    metrics: Type.Record(Type.String(), Type.Record(Type.String(), DailyValueSchema)),
}, {additionalProperties: false});
export type StatsDay = Static<typeof StatsDaySchema>;

/**
 * 统计的可用状态（stats/local.md 输出 11）：`degraded` 是最近一次写入失败（下一次写入成功回到 `available`）。`dropped` 是被丢弃的
 * 记数调用（没声明、不是声明者、取值不合格、超限、清除时还在攒的），`undercounted` 是写入失败时随那一批丢掉的记数调用；两者
 * 含项目子进程与窗口的送数端随下一批报来的本地计数，只在这次运行里累计。`clearedAt` 是上一次清除的时刻（毫秒），从没清除过为 null；
 * 它只是记录，不拦送来的批（清除屏障只在内存里，见 `nbook.stats/record`）。
 */
export const StatsStatusSchema = Type.Object({
    state: Type.Union([Type.Literal("available"), Type.Literal("degraded")]),
    dropped: Type.Integer({minimum: 0}),
    undercounted: Type.Integer({minimum: 0}),
    clearedAt: Type.Union([Type.Integer({minimum: 0}), Type.Null()]),
}, {additionalProperties: false});
export type StatsStatus = Static<typeof StatsStatusSchema>;

/** 只读接口的失败（stats/local.md“失败与恢复”）。 */
export type StatsReadFailure =
    | {readonly ok: false; readonly code: "metric_unknown"; readonly metric: string}
    | {readonly ok: false; readonly code: "invalid_day"; readonly detail: string}
    | {readonly ok: false; readonly code: "stats_unavailable"; readonly detail: string};
export type StatsReadResult<T> = {readonly ok: true; readonly value: T} | StatsReadFailure;

/**
 * 只读服务（stats/local.md 输入、输出 16）：读的是已经落到本机的数，正在攒的一小批可能还没出现；读与写排在同一条队列上，
 * 所以读到的是排在它前面的写入完成之后的样子。日期写错（不是真实存在的 `YYYY-MM-DD`，或 `from` 晚于 `to`）是 `invalid_day`。
 */
export interface StatsReadService {
    /** `from` 到 `to`（含两端）之间有数的日子，按日期先后；没有数的日子不列出（缺测）。`metrics` 给了时只留这些指标，有一个没声明就是 `metric_unknown`。 */
    range(from: LocalDay, to: LocalDay, metrics?: ReadonlyArray<string>): Promise<StatsReadResult<StatsDay[]>>;
    /** 某一天的全部指标；没有数的日子 `metrics` 为空对象。 */
    day(day: LocalDay): Promise<{readonly ok: true; readonly value: StatsDay} | Extract<StatsReadFailure, {readonly code: "invalid_day" | "stats_unavailable"}>>;
    status(): StatsStatus;
}

export const statsKey: ServiceKey<StatsService> = defineServiceKey<StatsService>("nbook.stats/stats");
export const statsReadKey: ServiceKey<StatsReadService> = defineServiceKey<StatsReadService>("nbook.stats/reader");

// ---------- 远程合同 ----------

const Unavailable = Type.Object({detail: Type.String()}, {additionalProperties: false});
/** 格式对、日期不存在（`2026-02-30`），或 `from` 晚于 `to`：schema 挡不住，由提供方报。 */
const InvalidDay = Type.Object({detail: Type.String()}, {additionalProperties: false});
const DayInput = Type.String({pattern: LOCAL_DAY_PATTERN});

/** 统计视图读数（stats/local.md 输出 13、16）：与只读服务同一份语义。 */
export const statsReadContract = defineRemoteService({
    id: "nbook.stats/read",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        range: {
            input: Type.Object({from: DayInput, to: DayInput, metrics: Type.Optional(Type.Array(Type.String()))}, {additionalProperties: false}),
            output: Type.Array(StatsDaySchema),
            effect: "read",
            errors: {metric_unknown: Type.Object({metric: Type.String()}, {additionalProperties: false}), invalid_day: InvalidDay, stats_unavailable: Unavailable},
        },
        day: {input: Type.Object({day: DayInput}, {additionalProperties: false}), output: StatsDaySchema, effect: "read", errors: {invalid_day: InvalidDay, stats_unavailable: Unavailable}},
        status: {input: Type.Object({}, {additionalProperties: false}), output: StatsStatusSchema, effect: "read"},
    },
    events: {
        /** 每日数值（字数）写下了新的一批，或统计被清除：状态栏的“今日”与开着的统计页据此重读（stats/local.md 输出 18）。计数类不推。 */
        dailyChanged: {filter: Type.Object({}, {additionalProperties: false}), payload: Type.Object({}, {additionalProperties: false})},
    },
});

/**
 * 一批至多几条记数。送数端在本地按“种类、指标、日、标签”合并，同一个键只占一条；合并后仍超过它时切成几批送
 * （`client/sender.ts`），所以送数端送出的批不会因为它被拒。
 */
export const MAX_PUSH_ITEMS = 1000;
/** 指标 id 的长度上限：只为让合同的 schema 有界，声明的 id 远短于它。 */
export const MAX_METRIC_ID_LENGTH = 256;

const MetricId = Type.String({minLength: 1, maxLength: MAX_METRIC_ID_LENGTH});
const Increment = Type.Integer({minimum: 1, maximum: MAX_INCREMENT});
/** 一条里合并了几次记数调用：服务端丢弃或少计这一条时按它计（stats/local.md 输出 11 的次数是记数调用的次数）。 */
const Calls = Type.Integer({minimum: 1, maximum: Number.MAX_SAFE_INTEGER});
const Tally = Type.Integer({minimum: 0, maximum: Number.MAX_SAFE_INTEGER});

/**
 * 送数端送来的一条记数：方法与 `StatsService` 一一对应，同一个键的几次记数合并成一条（计数相加，每日数值留最后一次）。
 * `day` 是记数发生时的本机日（stats/local.md 输出 3），计数也带着它，服务端不按送达的时间归日。计数相加后超过增量上限时，
 * 送数端把加满的一条封起来、余下的另起一条，所以同一个键可以有几条。
 *
 * schema 只挡得住格式与范围；日期是否真实存在、是否在“今天前 400 天到今天后 1 天”之间、标签合不合声明，由服务端按与记数门面
 * 相同的规则逐条核对（`labelFor`），不合格的那一条被丢弃。开放标签的 `$overflow` 只能由送数端送来（它在本地按当天的上限放下）。
 */
export const StatsItemSchema = Type.Union([
    Type.Object({kind: Type.Literal("counter"), metric: MetricId, day: DayInput, value: Increment, calls: Calls}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("labeled"), metric: MetricId, day: DayInput, label: LabelSchema, value: Increment, calls: Calls}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("daily"), metric: MetricId, day: DayInput, label: Type.Optional(LabelSchema), value: DailyValueSchema, calls: Calls}, {additionalProperties: false}),
]);
export type StatsItem = Static<typeof StatsItemSchema>;

/**
 * 一批记数。`startedAt` 是送数端开始攒这一批的时刻（毫秒），切成几批送时几批相同：早于本进程里最近一次清除的整批被拒收
 * （stats/local.md“状态与转换”的清除）。`dropped`、`undercounted` 是送数端上一次送成功以来在本地丢弃（取值不合格、不是声明者的）
 * 与少计（送失败的批）的记数调用，服务端计入 `status()`（输出 11）。不带插件 id：服务端从内核填的调用方身份取。
 */
export const StatsBatchSchema = Type.Object({
    startedAt: Type.Integer({minimum: 0}),
    dropped: Tally,
    undercounted: Tally,
    items: Type.Array(StatsItemSchema, {minItems: 1, maxItems: MAX_PUSH_ITEMS}),
}, {additionalProperties: false});
export type StatsBatch = Static<typeof StatsBatchSchema>;

/**
 * 项目子进程与窗口的送数端把攒下的一批交给服务端（stats/local.md 输入的“记数服务”、输出 3、12）。只收经统计插件代理的调用：
 * 送数端以原调用方的身份调（`context.remote.on(调用方)`），服务端看到的 `consumer.plugin` 是记数的插件、`via` 是 `nbook.stats`；
 * 别的调用方（不经代理直接调的插件）整批拒收、计入丢弃。例外是统计插件自己不经代理送的批（项目与窗口里的错误码，输出 10）：
 * 它只能含 `nbook.stats` 自己声明的指标，混进别的插件的指标时整批拒收。拒收、丢弃都不报失败：记数的调用没有失败码。
 */
export const statsRecordContract = defineRemoteService({
    id: "nbook.stats/record",
    version: 1,
    provider: "server",
    callers: ["project", "browser"],
    methods: {
        push: {input: StatsBatchSchema, output: Type.Null(), effect: "write"},
    },
});

/**
 * 清除全部统计数据（stats/local.md 输出 14、“状态与转换”的清除）：成功交回清除的时刻；中途失败为 `stats_unavailable`，可以重跑。
 */
export const statsAdminContract = defineRemoteService({
    id: "nbook.stats/admin",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        clear: {
            input: Type.Object({}, {additionalProperties: false}),
            output: Type.Object({clearedAt: Type.Integer({minimum: 0})}, {additionalProperties: false}),
            effect: "write",
            errors: {stats_unavailable: Unavailable},
        },
    },
});

/** 公开状态键：今天有没有字数读数，与今天全部作品的净增（声明在 `web/plugin.ts`）。没有统计插件时读不到。 */
export const STATS_HAS_TODAY_STATE = "nbook.stats/hasToday";
export const STATS_TODAY_ADDED_STATE = "nbook.stats/todayAdded";
