/**
 * 作品迁移 0001：世界日志从格式 2 换成格式 3（docs/specs/canon/conversion.md）。转换本身在 `convert-world/`，这里把它接到
 * 作品迁移的检查、预演与执行上。
 */

import {join} from "node:path";

import {convertWorld, ConvertFailure, inspectWorld} from "./convert-world";
import type {ConvertResult} from "./convert-world";
import {ProjectMigrationError} from "./migration";
import type {ProjectMigration, ProjectMigrationReport} from "./migration";

function described(root: string, result: ConvertResult): ProjectMigrationReport {
    if (result.state === "nothing-to-do") {
        const text = result.log === "empty" ? "没有世界日志，不用转换" : "世界已经是新格式，不用转换";
        return {changed: result.recovered, text: `${text}${result.recovered ? "（上一次转换停在收尾，这次收好了）" : ""}`, details: {state: result.state}, warnings: []};
    }
    const {report} = result;
    const review = Object.fromEntries(report.sections.filter((section) => section.review).map((section) => [section.id, section.items.length]));
    if (result.state === "dry-run") return {changed: true, text: result.text, details: {state: result.state, counts: report.counts, review}, warnings: []};
    const total = Object.values(review).reduce((sum, count) => sum + count, 0);
    const directory = join(root, result.directory);
    const backup = join(directory, "log");
    const written = join(directory, "report.md");
    const {counts} = report;
    return {
        changed: true,
        text: [
            `世界已转换：${String(counts.revisions)} 条改动记录，${String(counts.after.entries)} 个条目，${String(counts.after.changes)} 拍，${String(counts.after.labels)} 个标签`,
            `报告：${written}${total === 0 ? "" : `（${String(total)} 处要你核对）`}`,
            `原来的日志备份在：${backup}`,
            "NeuroBook 正开着这部作品的话，关掉它再重新打开",
        ].join("\n"),
        details: {state: result.state, backup, report: written, counts, review},
        warnings: result.leftover === null ? [] : [{code: "leftover", text: `世界已经转换好，但暂存文件没删干净（${result.leftover}）；再运行一次这个命令会接着收`}],
    };
}

async function converting(root: string, run: () => Promise<ConvertResult>): Promise<ProjectMigrationReport> {
    try {
        return described(root, await run());
    } catch (error) {
        if (error instanceof ConvertFailure) throw new ProjectMigrationError(error.code, error.message, error.fields, {cause: error});
        throw error;
    }
}

export const worldLogV3: ProjectMigration = {
    id: "0001-world-log-v3",
    title: "世界日志换成格式 3（0.13 到 0.20 写的世界）",
    async inspect(root) {
        const found = await inspectWorld(root);
        switch (found.state) {
            case "empty":
                return {state: "not-needed", detail: "没有世界日志"};
            case "current":
                return {state: "not-needed", detail: "世界日志已经是格式 3"};
            case "old":
                return {state: "needed", detail: "世界日志是格式 2"};
            case "unfinished":
                return {state: "needed", detail: "上一次转换没有收拾完"};
            case "unreadable":
                return {state: "blocked", code: found.code, detail: found.detail};
        }
    },
    async preview(root) {
        // 上一次停在换上期间时，转换的试运行会先还原旧日志，那是改动；预演只说明真正执行时会怎样。
        if ((await inspectWorld(root)).state === "unfinished") return {changed: true, text: "上一次转换没有收拾完：执行时会先收尾，或用备份还原后从头转换。收拾好以前给不出转换报告", details: {state: "unfinished"}, warnings: []};
        return converting(root, () => convertWorld(root, {dryRun: true}));
    },
    run: ({root, accept, begin}) => converting(root, () => convertWorld(root, {acceptUnrevertable: accept, beforeWrite: begin})),
};
