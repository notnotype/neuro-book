/**
 * 一条有效的检查记录现在报出的发现，给体检界面与 Agent 读（docs/specs/plot/checks.md 输出 7、8）。判定只有 `diagnostics.ts` 一份：
 * 待处理一次读一张视图（一条线），这里把本章讲的每条线都算一遍，按同一个稳定键合并。
 */

import {canonicalJson} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Finding, ObjectRef} from "@notnotype/nb-canon/schema";

import type {CheckFinding, CheckRecord} from "../../shared/checks";
import {PLOT_DIAGNOSTICS} from "../../shared/declarations";
import {isPositionFailure} from "../change-index";
import type {Digest} from "../guards";
import {Collector, validFindings} from "./diagnostics";

const DECLARED = new Map(PLOT_DIAGNOSTICS.map((item) => [item.id, item]));

/** 作者处理这条发现的已定决策：诊断、稳定键与版本都相同（canon.model 输出 35）。 */
function handledBy(view: CanonReadView, id: string, version: number, key: Finding["key"]): string | undefined {
    const wanted = canonicalJson(key);
    return view.decisions().find((decision) => decision.status === "decided" && decision.about.some((about) => about.kind === "diagnostic" && about.id === id && about.version === version && canonicalJson(about.key) === wanted))?.id;
}

function nameOf(view: CanonReadView, chapter: string, ref: ObjectRef): string {
    if (ref.kind === "decision") return view.decisions().find((decision) => decision.id === ref.id)?.text ?? ref.id;
    if (ref.kind !== "entry") return ref.id;
    const read = view.entry(ref.id, {kind: "chapter", chapter, edge: "end"}, "actual");
    return read === null || isPositionFailure(read) ? ref.id : read.name;
}

/** 调用方先判过记录有效。要处理的在前，提示在后；同级按检查问的先后。 */
export function recordFindings(main: CanonReadView, record: CheckRecord, digest: Digest): CheckFinding[] {
    const out = new Collector();
    for (const line of new Set(main.chapterLines(record.chapter).map((segment) => main.readingLine(segment.line)))) {
        const view = line === main.line ? main : main.onLine(line);
        if (!("code" in view)) validFindings(view, record, digest, out);
    }
    const findings = out.list().map(({id, finding, quotes}): CheckFinding => {
        const declared = DECLARED.get(id)!;
        const decision = handledBy(main, id, declared.version, finding.key);
        return {
            diagnostic: id,
            label: declared.label,
            level: declared.level,
            ...(typeof finding.key.line === "string" ? {line: finding.key.line} : {}),
            objects: finding.objects.map((ref) => ({kind: ref.kind, id: ref.id, name: nameOf(main, record.chapter, ref)})),
            params: {...finding.params},
            quotes: [...quotes],
            ...(decision === undefined ? {} : {handledBy: decision}),
        };
    });
    return [...findings.filter((item) => item.level === "pending"), ...findings.filter((item) => item.level === "hint")];
}
