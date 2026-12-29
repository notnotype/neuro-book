/** 时间轴的场景登记（docs/specs/plot/timeline-worldlines-ui.md）。各部件只收 `desk`，场景靠 `timeline-fixtures.ts` 建好的那一份分。 */
import {h} from "vue";
import type {VNodeChild} from "vue";

import {defineLabFixture} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixture} from "nbook/plugins/lab/web/scene-kit";

import type ForkWindow from "../components/timeline/ForkWindow.vue";
import type TimelineBeatPanel from "../components/timeline/TimelineBeatPanel.vue";
import type TimelineCanvas from "../components/timeline/TimelineCanvas.vue";
import type TimelineDay from "../components/timeline/TimelineDay.vue";
import type TimelineLedger from "../components/timeline/TimelineLedger.vue";
import type TimelinePage from "../components/timeline/TimelinePage.vue";
import type TimelineSide from "../components/timeline/TimelineSide.vue";
import type TimelineToolbar from "../components/timeline/TimelineToolbar.vue";
import type TimelineWhen from "../components/timeline/TimelineWhen.vue";
import type WorldlineRail from "../components/timeline/WorldlineRail.vue";
import type {TimelineDesk} from "../timeline/desk";
import type {BeatPartOf} from "./beat-fixtures";
import {REWIND_LINE} from "./beat-sample";

const NO_INPUT = "数据全在 `desk` 里，由夹具从样本建";
const subject = {"data-lab-subject": ""};
const kit = () => import("./timeline-fixtures");
const whenOf = (desk: TimelineDesk, beat: string, index = 0) => desk.whenOf(beat)[index] ?? null;

export const timelineFixtures: LabFixture[] = [
    defineLabFixture<BeatPartOf<typeof TimelinePage, "reads" | "client" | "beatsStore" | "state" | "jumps" | "activeDocument" | "ask" | "lead" | "calendar">>({
        component: "TimelinePage",
        defaultHeight: 740,
        noInput: "读取、共享 store 与页面状态由夹具给",
        scenes: [
            {id: "ready", label: "按日：画布、没落格的拍、世界线"},
            {id: "fork-rollback", label: "在完整时间轴上建回溯分叉（ForkWindow）"},
            {id: "fork-if", label: "在完整时间轴上建 IF 分叉（ForkWindow）"},
            {id: "fork-dream", label: "在完整时间轴上建梦境分叉（ForkWindow）"},
            {id: "fork-branch-edit", label: "在完整时间轴上改分支分叉（ForkWindow）"},
            {id: "month", label: "按月"},
            {id: "ages", label: "标出两个人几岁，有一个没写出生"},
            {id: "rewind", label: "看回溯出来的线：抹掉的拍划掉留在原位"},
            {id: "hours", label: "一天展开成钟点"},
            {id: "empty", label: "一拍都没有"},
            {id: "loading", label: "还在读"},
            {id: "failed", label: "读不到：原因与重试"},
            {id: "offline", label: "断线：只读"},
            {id: "no-project", label: "窗口没打开作品"},
            {id: "ready-english", label: "英文界面"},
            {id: "fork-rollback-english", label: "英文界面：在时间轴上建回溯分叉"},
        ],
        load: async () => (await kit()).timelinePage((await import("../components/timeline/TimelinePage.vue")).default),
    }),
    defineLabFixture<BeatPartOf<typeof TimelineToolbar, "desk" | "narrow" | "sideOpen" | "sideBelow" | "lead">>({
        component: "TimelineToolbar",
        noInput: NO_INPUT,
        scenes: [
            {id: "wide", label: "宽：刻度下拉与按故事第 N 天开关"},
            {id: "narrow", label: "窄：按钮收成图标"},
            {id: "no-day-one", label: "未设故事起始日：按故事第 N 天开关停用"},
            {id: "wide-english", label: "英文界面"},
        ],
        load: async () => {
            const component = (await import("../components/timeline/TimelineToolbar.vue")).default;
            return (await kit()).timelinePart((desk, scene, width) => h(component, {...subject, desk, narrow: scene === "narrow" || width < 760, sideOpen: true}), {"no-day-one": {noDayOne: true}});
        },
    }),
    defineLabFixture<BeatPartOf<typeof TimelineCanvas, "desk" | "narrow">>({
        component: "TimelineCanvas",
        noInput: NO_INPUT,
        scenes: [{id: "day", label: "按日，选中一拍"}, {id: "year", label: "按年"}, {id: "n", label: "写成第 N 天"}, {id: "ghost", label: "回溯线：抹掉的拍"}, {id: "empty", label: "一拍都没有"}],
        load: async () => {
            const component = (await import("../components/timeline/TimelineCanvas.vue")).default;
            return (await kit()).timelinePart((desk) => h(component, {...subject, desk, narrow: false}), {day: {select: "b-fire"}, year: {state: {scale: "year"}}, n: {state: {naming: "n"}}, ghost: {line: REWIND_LINE}, empty: {kind: "empty"}});
        },
    }),
    defineLabFixture<BeatPartOf<typeof TimelineDay, "desk" | "narrow">>({
        component: "TimelineDay",
        noInput: NO_INPUT,
        scenes: [{id: "once", label: "只过了一遍"}, {id: "twice", label: "倒回来重过的一天：两遍并排"}],
        load: async () => {
            const component = (await import("../components/timeline/TimelineDay.vue")).default;
            return (await kit()).timelinePart((desk) => h(component, {...subject, desk, narrow: false}), {
                once: {state: {scale: "hour"}},
                twice: {line: REWIND_LINE, state: {scale: "hour"}, ready: (desk) => {
                    const back = desk.frame.value!.model.byId.get("b-return");
                    if (back !== undefined && "lo" in back) desk.openDay(desk.frame.value!.words.serialOf(back.lo));
                }},
            });
        },
    }),
    defineLabFixture<BeatPartOf<typeof TimelineSide, "desk" | "jumps">>({
        component: "TimelineSide",
        noInput: NO_INPUT,
        scenes: [
            {id: "beat", label: "主层：这一拍，顶栏带没落格与问题入口"},
            {id: "loose", label: "子层：没落格的拍，按原因分，可一键退回"},
            {id: "problems", label: "子层：对不上的地方，可一键退回"},
            {id: "beat-english", label: "英文界面：主层"},
            {id: "loose-english", label: "英文界面：没落格子层"},
        ],
        load: async () => {
            const component = (await import("../components/timeline/TimelineSide.vue")).default;
            return (await kit()).timelinePart((desk) => h(component, {...subject, desk, jumps: {}}), {beat: {state: {side: "beat"}, select: "b-fire"}, loose: {state: {side: "loose"}}, problems: {state: {side: "problems"}}}, {maxWidth: "340px", height: "540px"});
        },
    }),
    defineLabFixture<BeatPartOf<typeof TimelineBeatPanel, "desk" | "jumps">>({
        component: "TimelineBeatPanel",
        noInput: NO_INPUT,
        scenes: [{id: "lasting", label: "有持续的事"}, {id: "problem", label: "打着架"}, {id: "ages", label: "标出年龄"}, {id: "wiped", label: "这条线上没有发生过"}, {id: "none", label: "没选拍"}],
        load: async () => {
            const component = (await import("../components/timeline/TimelineBeatPanel.vue")).default;
            return (await kit()).timelinePart((desk) => h(component, {...subject, desk, jumps: {}}), {lasting: {select: "b-fire"}, problem: {select: "b-confess"}, ages: {select: "b-salt", state: {people: ["wu", "shen"]}}, wiped: {line: REWIND_LINE, select: "b-fire"}}, {maxWidth: "340px"});
        },
    }),
    defineLabFixture<BeatPartOf<typeof TimelineWhen, "desk" | "beat" | "from" | "gone">>({
        component: "TimelineWhen",
        noInput: NO_INPUT,
        scenes: [
            {id: "add", label: "加一条：一句话（ViewSwitch）"},
            {id: "change", label: "改一条带原话的"},
            {id: "form", label: "逐项填表单"},
            {id: "add-english", label: "英文界面"},
        ],
        load: async () => {
            const component = (await import("../components/timeline/TimelineWhen.vue")).default;
            const draw = (desk: TimelineDesk, scene: string): VNodeChild => {
                const base = scene.replace(/-english$/u, "");
                return base === "change" ? h(component, {...subject, desk, beat: "b-confess", from: whenOf(desk, "b-confess")}) : h(component, {...subject, desk, beat: "b-fog", from: base === "form" ? whenOf(desk, "b-fog") : null});
            };
            return (await kit()).timelinePart(draw, {}, {maxWidth: "340px"});
        },
    }),
    defineLabFixture<BeatPartOf<typeof TimelineLedger, "desk">>({
        component: "TimelineLedger",
        noInput: NO_INPUT,
        scenes: [{id: "conflict", label: "几句话打架：两把尺与改法"}, {id: "invalid", label: "历法里没有那一天"}, {id: "conflict-english", label: "英文界面"}],
        load: async () => {
            const component = (await import("../components/timeline/TimelineLedger.vue")).default;
            const {openProblem, timelinePart} = await kit();
            return timelinePart((desk) => h(component, {...subject, desk}), {conflict: {ready: openProblem("time-conflict")}, invalid: {ready: openProblem("time-invalid")}});
        },
    }),
    defineLabFixture<BeatPartOf<typeof WorldlineRail, "desk" | "narrow">>({
        component: "WorldlineRail",
        noInput: NO_INPUT,
        scenes: [{id: "main", label: "看着主线"}, {id: "rewind", label: "看着回溯出来的线，还没有章"}, {id: "shut", label: "收起"}],
        load: async () => {
            const component = (await import("../components/timeline/WorldlineRail.vue")).default;
            return (await kit()).timelinePart((desk) => h(component, {...subject, desk, narrow: false}), {rewind: {line: REWIND_LINE}, shut: {state: {railOpen: false}}});
        },
    }),
    defineLabFixture<BeatPartOf<typeof ForkWindow, "desk">>({
        component: "ForkWindow",
        defaultHeight: 640,
        noInput: NO_INPUT,
        scenes: [
            {id: "rollback", label: "建回溯：双栏轨迹预览、倒回多久与带着什么"},
            {id: "branch", label: "建分支：并行轨迹预览与未讲拍"},
            {id: "dream", label: "建梦境：幻景轨迹与边界说明"},
            {id: "if", label: "建 IF：假想分支与未讲拍"},
            {id: "edit", label: "改已有的回溯：含分叉去向 ChoiceGroup"},
            {id: "edit-branch", label: "改已有的分支：收束回到母线"},
            {id: "rollback-english", label: "英文界面：建回溯"},
            {id: "edit-english", label: "英文界面：改回溯与怎么收场"},
        ],
        load: async () => {
            const component = (await import("../components/timeline/ForkWindow.vue")).default;
            const {FORK_PRESETS, timelinePart} = await kit();
            return timelinePart((desk) => h(component, {...subject, desk}), {
                rollback: {ready: (desk) => (desk.fork.value = FORK_PRESETS.rollback!)},
                branch: {ready: (desk) => (desk.fork.value = FORK_PRESETS.branch!)},
                dream: {ready: (desk) => (desk.fork.value = FORK_PRESETS.dream!)},
                if: {ready: (desk) => (desk.fork.value = FORK_PRESETS.if!)},
                edit: {ready: (desk) => (desk.fork.value = FORK_PRESETS.edit!)},
                "edit-branch": {ready: (desk) => (desk.fork.value = FORK_PRESETS["edit-branch"]!)},
            });
        },
    }),
];
