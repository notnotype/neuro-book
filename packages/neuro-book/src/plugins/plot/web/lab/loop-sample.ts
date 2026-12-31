/**
 * 写前简报与章节体检的样本（docs/specs/plot/brief.md、checks.md）：接着《雾港》第 2 章。发现每一类各有一条，形状同 `recordFindings` 给的。
 */
import {computed, defineComponent, h, ref, toRef, watch} from "vue";
import type {PropType} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {CheckFinding, CheckRecord, PlotChecksOutputs} from "../../shared/checks";
import {ZERO_USAGE} from "../../shared/checks";
import {CHECK_DIAGNOSTIC_IDS, DECISION_DIAGNOSTIC_IDS, FS_DIAGNOSTIC_IDS} from "../../shared/declarations";
import type {BriefTold} from "../../core/brief/types";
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

type SampleItem = readonly [label: string, text: string, told?: BriefTold];
const section = (key: string, title: string, items: readonly SampleItem[]) => ({key, title, items: items.map(([label, text, told]) => ({label, text, ...(told === undefined ? {} : {told})}))});
const brief: BriefOutput = {
    version: 1,
    text: "# 写前简报\n\n## 这一场的秘密\n信是陆停藏的\n只能写到：暗示\n沈砚以为：寄信的人早就不在雾港了",
    common: [
        section("outline", "细纲", [["第 1 场", "第 1 场：舱底的皮箱"], ["第 1 场的作者注释", "作者注释：先写雾里的声音，皮箱晚一点再出来"]]),
        section("address", "称谓", [["沈砚", "沈砚 = 沈砚", {kind: "address", write: "沈砚", person: "沈砚"}], ["看门人", "看门人 = 老周", {kind: "address", write: "看门人", person: "老周"}]]),
        section("decisions", "决策", [["阿芜的年纪", "待定（到期）：阿芜到底几岁"]]),
        section("previous", "上一章末尾", [["上一章末尾", "他把信折好，放回了抽屉。\n\n“雾散之前，谁也别下船。”"]]),
    ],
    parts: [{
        label: null,
        sections: [
            section("secrets", "这一场的秘密", [
                ["信是陆停藏的", "信是陆停藏的\n真相：信是陆停藏的", {kind: "secret", point: "k-letter", name: "信是陆停藏的", truth: "信是陆停藏的", knowing: [{who: "陆停", degree: "knows"}, {who: "沈砚", degree: "misbelieves", believes: "寄信的人早就不在雾港了"}, {who: "老周", degree: "suspects"}], more: []}],
                ["火漆的来历", "火漆的来历\n真相：火漆十二年前就该销毁\n只能写到：暗示", {kind: "secret", point: "k-seal", name: "火漆的来历", truth: "火漆十二年前就该销毁", knowing: [], more: ["只能写到：暗示"]}],
            ]),
            section("people", "在场的人", [
                ["沈砚", "沈砚", {kind: "person", name: "沈砚", lines: ["目标：找到皮箱的主人（箱子里的潮汐图画错了一处潮位）", "对老周的态度：敬重，但觉得他有事瞒着"]}],
                ["老周", "老周", {kind: "person", name: "老周", lines: []}],
                ["船上的厨子", "船上的厨子", {kind: "person", name: "船上的厨子", lines: []}],
            ]),
            section("scene", "场景条件", [["雾", "雾没有散，十步外只看得见灯"], ["时间", "傍晚六点到九点"]]),
            section("foreshadow", "伏笔", [["旧章火漆", "旧章火漆\n埋下（指示：老周认得它，却不肯往下说）；不要点破", {kind: "foreshadow", name: "旧章火漆", steps: [{what: "埋下", detail: "老周认得它，却不肯往下说"}]}]]),
            section("reader", "读者已知", [
                ["信", "读者已经在怀疑：（见这一场的秘密：信是陆停藏的）", {kind: "reader", point: "k-letter", what: "信是陆停藏的", degree: "suspects"}],
                ["渡轮", "读者已经知道：渡轮晚了三个钟头", {kind: "reader", point: null, what: "渡轮晚了三个钟头", degree: "knows"}],
            ]),
        ],
    }],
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
