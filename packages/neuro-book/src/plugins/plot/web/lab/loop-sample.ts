/**
 * 写前简报与章节体检的样本（docs/specs/plot/brief.md、checks.md）：接着《雾港》第 2 章。发现每一类各有一条，形状同 `recordFindings` 给的。
 */
import {computed, defineComponent, h, ref, toRef, watch} from "vue";
import type {PropType} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {CheckFinding, CheckRecord, PlotChecksOutputs} from "../../shared/checks";
import {ZERO_USAGE} from "../../shared/checks";
import {CHECK_DIAGNOSTIC_IDS, DECISION_DIAGNOSTIC_IDS, FS_DIAGNOSTIC_IDS} from "../../shared/declarations";
import type {BriefOutput, PlotAuthorClient} from "../author";
import {briefView, useChapterLoop} from "../beats/chapter-loop";
import type {CheckReport} from "../beats/chapter-loop";
import ChapterBriefCard from "../components/beats/ChapterBriefCard.vue";
import ChapterLoop from "../components/beats/ChapterLoop.vue";

/** 单独看这两块时的外层：替“本章剧情”拿着读取与运行的状态，换章时收起简报。 */
export const LoopHost = defineComponent({
    name: "ChapterLoopHost",
    props: {reads: {type: Object as PropType<CanonReads>, required: true}, client: {type: Object as PropType<PlotAuthorClient>, required: true}, chapterId: {type: String, required: true}, outline: {type: Array as PropType<readonly string[]>, required: true}, onOpenModels: {type: Function as PropType<() => void>, required: true}},
    setup: (props) => {
        const state = useChapterLoop({reads: props.reads, client: props.client, chapterId: toRef(props, "chapterId"), derivedOutline: computed(() => props.outline.join("\n")), nameOf: () => null});
        const open = ref(false);
        watch(() => props.chapterId, () => (open.value = false));
        return () => h("div", [
            h(ChapterBriefCard, {state: state.brief, open: open.value, "onUpdate:open": (next: boolean) => (open.value = next)}),
            h(ChapterLoop, {check: state.check, chapterId: props.chapterId, onOpenModels: props.onOpenModels}),
        ]);
    },
});

export const SAMPLE_OUTLINE = "浓雾封港，渡轮晚了三个钟头\n沈砚在舱底找到一只湿透的皮箱\n老周认出箱上的火漆";

const brief: BriefOutput = {
    version: 1,
    text: `## 写作指示
视角：沈砚，限知第三人称

## 细纲
第 1 场：舱底的皮箱
- 浓雾封港，渡轮晚了三个钟头
- 沈砚在舱底找到一只湿透的皮箱
  作者注释：先写雾里的声音，皮箱晚一点再出来
- 老周认出箱上的火漆

## 简报
### 通则
没列为知道的人一律当作不知道。
读者已知只是事实，不是要写出的效果。

### 这一场的秘密
信是陆停藏的
陆停：知道；沈砚：误信（寄信的人早就不在雾港了）；老周：怀疑
火漆的来历
只能写到：暗示

### 在场的人
沈砚
目标：找到皮箱的主人（箱子里的潮汐图画错了一处潮位）
对老周的态度：敬重，但觉得他有事瞒着

### 场景条件
雾没有散，十步外只看得见灯
傍晚六点到九点

### 伏笔
旧章火漆：埋下（指示：老周认得它，却不肯往下说）；不要点破

## 上一章末尾
他把信折好，放回了抽屉。
“雾散之前，谁也别下船。”

## 目标字数
3000`,
    common: [],
    parts: [],
    hints: [{code: "nbook.plot.brief.noPresentation", objects: [{kind: "entry", id: "k-seal"}]}],
    record: {inputDigest: "lab", instructionVersion: null, outlineDigest: "lab", targetWords: 3000, previousDigest: null, pluginVersion: "lab", omitted: []},
} as unknown as BriefOutput;

export const SAMPLE_BRIEF_VIEW = briefView(brief, () => "火漆十二年前就该销毁");

const finding = (diagnostic: string, label: string, params: CheckFinding["params"], quotes: string[], objects: CheckFinding["objects"] = [], level: CheckFinding["level"] = "pending"): CheckFinding => ({diagnostic, label, level, objects, params, quotes});
const letter = {kind: "entry", id: "k-letter", name: "信是陆停藏的"};
const FINDINGS: readonly CheckFinding[] = [
    finding(CHECK_DIAGNOSTIC_IDS.possibleSlip, "可能穿帮", {people: "老周"}, ["老周没有抬头：“那封信，陆先生收得好好的。”"], [letter]),
    finding(CHECK_DIAGNOSTIC_IDS.earlyReveal, "提前泄底", {guess: "藏信的人就在钟楼里"}, ["陆停把抽屉推了回去，推得比平时慢。"], [letter]),
    finding(CHECK_DIAGNOSTIC_IDS.instructionViolated, "违反写作指示", {rule: "写作指示说不写：沈砚的内心独白。正文有没有写了？"}, ["她想，这个人一定在骗我。"]),
    finding(DECISION_DIAGNOSTIC_IDS.constraintViolated, "违反约束", {rule: "作者定下的约束：阿芜不在第一卷露面。正文有没有违反？"}, ["阿芜站在雾里，手里端着一杯盐。"]),
    finding(CHECK_DIAGNOSTIC_IDS.unreportedInvention, "没记的新事", {text: "老周年轻时在档案馆做过学徒"}, ["“我在那儿扫过三年地。”"]),
    finding(CHECK_DIAGNOSTIC_IDS.forkSuspected, "疑似回溯", {}, ["钟又敲了三下，和刚才一模一样。"]),
    finding(FS_DIAGNOSTIC_IDS.objectTouchedInText, "正文里动了物件", {before: "舱底", after: "老周的柜子", who: "老周"}, ["他把皮箱锁进了柜子。"], [{kind: "entry", id: "f-box", name: "湿透的皮箱"}]),
    finding(CHECK_DIAGNOSTIC_IDS.unasked, "还有没问到的", {unasked: 2, unlisted: 0, uncast: 1, incomplete: ""}, [], [], "hint"),
    finding(CHECK_DIAGNOSTIC_IDS.badQuote, "引文对不上", {count: 1}, [], [], "hint"),
    {...finding(CHECK_DIAGNOSTIC_IDS.possibleSlip, "可能穿帮", {people: "沈砚"}, ["她早就知道。"], [letter]), handledBy: "d1"},
];
const total = {input: 18_420, output: 2_130, cacheRead: 0, cacheWrite: 0, cost: 0.0132};
export const SAMPLE_REPORT: CheckReport = {findings: FINDINGS, usage: {calls: 14, total}};

export type LoopSampleKind = "none" | "findings" | "stale" | "running" | "no-model" | "failed";

/** 作者客户端里简报与体检的两个方法；在 Lab 里点“体检本章”立刻得到同一批发现。 */
export function sampleLoop(kind: LoopSampleKind): Required<Pick<PlotAuthorClient, "brief" | "check">> {
    let state = kind;
    const record = {calls: [], usage: {narrow: 12, fixed: 1, trial: 1, judge: 0, reused: 0, total}} as unknown as CheckRecord;
    const answers: {readonly [M in "status" | "record" | "cancel" | "run"]: () => unknown} = {
        status: () => ({running: state === "running", lastFailure: state === "no-model" ? {code: "plot-check-unavailable", resolution: "role-unbound", usage: ZERO_USAGE} : null}) satisfies PlotChecksOutputs["status"],
        record: () => (state === "findings" ? {status: "valid", record, findings: [...FINDINGS]} : {status: state === "stale" ? "stale" : "none", record: state === "stale" ? record : null, findings: []}) satisfies PlotChecksOutputs["record"],
        cancel: () => {
            state = "none";
            return null;
        },
        run: () => {
            if (state !== "no-model") state = "findings";
            return {};
        },
    };
    return {
        brief: () => Promise.resolve(kind === "failed" ? {ok: false, failure: {code: "external-failed", detail: "世界服务还没启动"}} : {ok: true, value: brief}),
        check: (method) => Promise.resolve(kind === "failed" || !(method in answers) ? {ok: false, failure: {code: "external-failed", detail: "世界服务还没启动"}} : {ok: true, value: answers[method as keyof typeof answers]() as never}),
    };
}
