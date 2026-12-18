/**
 * `test.canon-probe`：项目子进程的测试插件，`NBOOK_TEST_PLUGINS` 含它的 id 时由项目的测试入口加入。它像剧情插件那样
 * 声明一个标注种类、一个记录种类与一个诊断（顶层声明，走 `canon.marks`、`canon.records`、`canon.diagnostics`），项目入口经诊断的项目内接口登记计算：
 * 每条失联的讲述报一条发现。另登记两个标签（`canon.tags`）：合格的 `Gauge`，与过得了贡献点、建表时被拒的 `Broken`。用来在真实的
 * 项目子进程里核对这几个贡献点与诊断接口的接线。只由测试启动。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {CANON_DIAGNOSTICS_POINT, CANON_MARKS_POINT, CANON_RECORDS_POINT} from "../backend/points";
import type {DiagnosticContribution, MarkContribution, RecordContribution} from "../backend/points";
import {canonProjectKey} from "../shared/contracts";
import {CANON_TAGS_POINT, type TagContribution} from "../shared/tags";

export const CANON_PROBE_ID = "test.canon-probe";
export const PROBE_MARK = `${CANON_PROBE_ID}.reveal`;
export const PROBE_DIAGNOSTIC = `${CANON_PROBE_ID}.lost`;
export const PROBE_RECORD = `${CANON_PROBE_ID}.note`;

const mark: MarkContribution = {version: 1, label: "揭示", attachTo: ["telling"], schema: {type: "object", properties: {point: {type: "string"}}, required: ["point"], additionalProperties: false}, refs: [{path: "point"}]};
const note: RecordContribution = {version: 1, label: "笔记", schema: {type: "object", properties: {text: {type: "string"}}, required: ["text"], additionalProperties: false}};
const diagnostic: DiagnosticContribution = {version: 1, level: "pending", label: "讲述失联", key: ["telling"]};
export const PROBE_TAG = `${CANON_PROBE_ID}.Gauge`;
export const PROBE_BROKEN_TAG = `${CANON_PROBE_ID}.Broken`;
const gauge: TagContribution = {title: "仪表", attributes: {of: {label: "读数", kind: "address", required: true}}, usage: "把一个数画成仪表。", looks: "一个圆形仪表。", example: '<Gauge of="panel.魔力" />'};
/** 整数的下限大于上限：贡献点只查身份，放它进来；世界建表时拒收并写诊断（canon/tags.md 输出 1）。 */
const broken: TagContribution = {title: "坏的", attributes: {n: {label: "数", kind: "integer", min: 5, max: 1}}, usage: "坏的。", looks: "坏的。", example: "<Broken />"};

export function createCanonProbeProjectPlugin(): PluginDefinition {
    return {
        id: CANON_PROBE_ID,
        contributions: [
            {capability: CANON_MARKS_POINT, id: PROBE_MARK, declaration: mark},
            {capability: CANON_RECORDS_POINT, id: PROBE_RECORD, declaration: note},
            {capability: CANON_DIAGNOSTICS_POINT, id: PROBE_DIAGNOSTIC, declaration: diagnostic},
            {capability: CANON_TAGS_POINT, id: PROBE_TAG, declaration: gauge},
            {capability: CANON_TAGS_POINT, id: PROBE_BROKEN_TAG, declaration: broken},
        ],
        entries: [defineEntry({
            id: "project",
            location: "project",
            activationEvents: ["onStartup"],
            dependencies: [{key: canonProjectKey}],
            activate: (context) => {
                context.services.require(canonProjectKey).register({
                    dataVersion: "1",
                    compute: {
                        [PROBE_DIAGNOSTIC]: (view) => view.tellings({effective: false}).map((item) => ({key: {telling: item.telling.id}, objects: [item.owner], params: {}})),
                    },
                });
                return {};
            },
        })],
    };
}
