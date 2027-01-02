/**
 * `nbook.projects` 的项目入口 `stats`：在项目实例里统计本项目，提供远程服务 `nbook.projects/stats` 给服务端的书架，
 * 把快照写进 user 分区的记录 `projects.stats`（docs/specs/runtime/projects.md 输出第 16、17 条）。项目一打开就开始
 * 统计，书架问到时多半已经算完；项目目录经宿主能力 `currentProjectKey` 取（docs/adr/0026-plugin-definitions-as-constants.md）。
 *
 * 停止时的最后一次写入放在入口登记的资源释放里：依赖的 Storage 门面在这之后才释放（docs/specs/runtime/plugins.md 输出
 * 第 13 条），user 记录经项目实例到服务端的链路写入，项目停止期间链路保持。这时 Files 的订阅已经或正在结束，统计不再更新。
 *
 * 字数交给本机统计（docs/specs/stats/local.md 输出 8）：每天的净增与总字数，标签是项目 id。四个时机：打开时补交记录里那一天、
 * 字数变了、运行中换日、关闭时交当天；每日数值同一天留最后一次，重复交无害。`statsKey` 是可选依赖，统计插件不在时不交，项目统计照常。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {projectFilesContract} from "nbook/plugins/files/shared/contracts";
import {dialectTable, MARKDOWN_DIALECTS_POINT} from "nbook/plugins/markdown/shared/contracts";
import type {DialectDeclaration} from "nbook/plugins/markdown/shared/contracts";
import {statsKey} from "nbook/plugins/stats/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {clockKey} from "nbook/shared/host";
import {localDate} from "nbook/shared/local-date";
import {currentProjectKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {projectStatsRemoteContract} from "../shared/contracts";
import type {ProjectStatsSnapshot} from "../shared/contracts";
import {PROJECT_STATS_RECORD} from "../shared/stats-record";
import {WORD_METRICS} from "../shared/word-metrics";
import {createStatsTracker, isCurrentWordRulesScope} from "./stats-tracker";
import type {ClosedDay} from "./stats-tracker";
import {createStatsWriter} from "./stats-writer";

const ENTRY = "stats";
/** 字数接连变化时，两次交给统计之间至少隔这么久。 */
export const REPORT_INTERVAL_MS = 1000;

export const projectsProjectPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: ENTRY,
        location: "project",
        activationEvents: ["onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: clockKey}, {key: currentProjectKey}, {key: storageKey}, {key: statsKey, required: false}],
        remoteProvides: [projectStatsRemoteContract],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const clock = context.services.require(clockKey);
            const project = context.services.require(currentProjectKey);
            const storage = context.services.require(storageKey);
            const record = (input: Omit<DiagnosticInput, "source">): void => void diagnostics.record({...input, source: {plugin: descriptor.id, entry: ENTRY}});
            const files = context.remote.use(projectFilesContract);
            // 统计门面登记在 `context.scope` 上，它的释放会送出最后一批、之后再交的数丢失。同一作用域里没有依赖关系的资源同一波并行释放，
            // 而门面的资源句柄不交给调用方，统计资源没法声明依赖它；所以统计资源放在子作用域里：内核关闭作用域时先等子作用域
            // 收口、再释放自己的资源，关闭时交当天就一定在门面释放之前（真实子进程用例 `word-stats.test.ts` 锁住这条先后）。
            const stats = await context.services.resolve(statsKey);
            const report = (day: ClosedDay): void => {
                if (stats.status !== "resolved") return;
                stats.instance.daily(WORD_METRICS.added, day.date, day.added, project.id);
                stats.instance.daily(WORD_METRICS.total, day.date, day.total, project.id);
            };

            // 字数变了就把今天到此刻的数交给统计（stats/local.md 输出 8）：状态栏与章节目录的“今日”、统计页跟着落盘走。连着变时至多每
            // `REPORT_INTERVAL_MS` 交一次，隔得够久的那次立即交。
            let lastReport = Number.NEGATIVE_INFINITY;
            let cancelReport: (() => void) | null = null;
            const reportNow = (): void => {
                cancelReport = null;
                const snapshot = tracker.snapshot();
                if (snapshot === null) return;
                lastReport = clock.now();
                report(dayOf(snapshot));
            };
            const reportSoon = (): void => {
                if (cancelReport !== null) return;
                const wait = lastReport + REPORT_INTERVAL_MS - clock.now();
                if (wait <= 0) reportNow();
                else cancelReport = clock.schedule(reportNow, wait);
            };
            context.onStop(() => cancelReport?.());

            const writer = createStatsWriter({
                clock,
                open: () => storage.open(PROJECT_STATS_RECORD, project.id),
                snapshot: () => tracker.snapshot(),
                record,
            });
            // 先读记录再开始：首扫完成前对外给的是记录里的快照，今天的基线与最近编辑也从它接着算。读不出就从空开始。
            const initial = await writer.load();
            // 记录里的那一天不是今天：上次关闭时交的那一批可能没送到（进程崩溃、送数失败、隔天才重开），按记录补交那一天。
            // 同一天留最后一次，重复交无害。旧口径（全目录扫描，含参考资料等非正文文件）留下的记录不再补交。
            if (initial !== null && isCurrentWordRulesScope(initial.wordRules) && initial.today.date !== localDate(clock.now())) report(dayOf(initial));
            const tracker = createStatsTracker({
                root: project.root,
                clock,
                initial,
                dialects: dialectTable(context.declarations.list<DialectDeclaration>(MARKDOWN_DIALECTS_POINT)),
                subscribe: (listener, options) => files.events.changes.subscribe({}, listener, options),
                record,
                changed: () => {
                    writer.changed();
                    reportSoon();
                },
                onDayClosed: report,
            });
            context.scope.createChild(`${descriptor.id} ${ENTRY}`).register({
                kind: "project-stats",
                label: `${descriptor.id} ${ENTRY}`,
                value: tracker,
                release: async (value) => {
                    const final = await value.stop();
                    if (final === null) record({level: "info", event: "projects.stats.final-skipped", message: "整轮统计没有完成，停止时不写，保留旧记录"});
                    else report(dayOf(final));
                    await writer.finish(final);
                },
            });
            tracker.start();
            return {remote: [provideRemote(projectStatsRemoteContract, () => ({methods: {current: () => ({ok: true, value: tracker.current()})}}))]};
        },
    })],
};

/** 快照里“今天”那一天到快照时刻为止的值。 */
function dayOf(snapshot: ProjectStatsSnapshot): ClosedDay {
    return {date: snapshot.today.date, added: snapshot.words - snapshot.today.baseline, total: snapshot.words};
}
