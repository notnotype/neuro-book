<script setup lang="ts">
/**
 * NeuroBook 文档站首页的原型（同名 .md，w00056 t06 第 8 轮）：《入殿·俯案成界》的首屏与俯冲，接着是跟着一场戏走、自己连播的第一幕。
 *
 * 先后：
 * 1. 挂上就画场景（`SanctumScene` 演开场）与一台透明的真工作台；工作台排好版发 `ready`，场景才把桌子亮出来。
 *    挂着时在根上换成夜间配色（缺省；访客可以切回昼），卸载时还原：主题有一批变量在根上从配色派生，只改工作台那一棵子树跟不上。
 * 2. 滚动只给场景一个目标进度（滚过一屏为 1），场景自己平滑地追、写变换；落地时它发 `landed`，这时工作台才接指针。
 * 3. 第一幕不靠滚动：落地、舞台过半在视口里时，导演从第一拍连播到最后（`act-one.ts`，规则写在那里）；滚走一半或镜头拉回去时停下，
 *    回来接着演（访客动过手的除外：留着访客摆的样子，等访客按“继续演示”）。工作台上面是这一拍的眉题，下面是章节条（`ChapterRail`）：
 *    每一拍按标称时长估进度，说出结论那一刻补满。
 *    演示的拖动、双击、点菜单都是合成的指针事件，走产品真的手势（`demo-pointer.ts`），拖动是实时布局；被打断时没松开的那一下撤下。
 *    跳回前面、访客动过以后接着演，按记下的终态摆回去：能就地摆就走产品的布局动画，正文对不上才重新挂一台。
 * 4. 演示的“手”（金色指针与尾迹）画在传送到 body 下的一层里，压在工作台开出的一切浮层之上（选区菜单、拖动时跟手的卡片都传送到 body，
 *    第 7 轮指针画在舞台里，被选区菜单盖住）。那一层每次摆指针时对齐到舞台的矩形，里面照旧用舞台坐标。
 * 5. 第一幕后面舞台再钉一屏是第二幕（第 13 轮）：滚动位置只决定现在是哪一幕（分界带缓冲，见 `act`），越过分界才放换幕（`switchAct`）：
 *    进第二幕落印（`ActSeal`），回第一幕只压薄暮。两幕各一份连播（`staged-act.ts`），不在台上的那一幕按“离台”停住。
 *    每次换幕都按那一幕离开时记下的样子重新挂一台工作台：第一幕的终态把作品树搬到了右栏，和第二幕起头的样子对不上，不能就地摆。
 */
import {applyColorwayVars, NB_UI_COLORWAY_HOST_CLASS} from "@notnotype/nb-ui";
import nbookTheme from "@notnotype/nb-ui/themes/nbook";
import {computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch} from "vue";

import NeuroBookMark from "nbook/ui/brand/NeuroBookMark.vue";
const INITIAL_EDITOR_PANEL = "g0";

import FILIGREE from "./assets/filigree.webp";
import LIBRARY from "./assets/library.webp";
import LYRA_PEEK from "./assets/lyra-toukan.webp";
import VELVET from "./assets/velvet.webp";
import WALNUT_DUSK from "./assets/walnut-dusk.webp";
import ActSeal from "./ActSeal.vue";
import ArtifactFinale from "./ArtifactFinale.vue";
import ShowcaseAgent from "./ShowcaseAgent.vue";
import ShowcaseCanon from "./ShowcaseCanon.vue";
import ShowcaseFaq from "./ShowcaseFaq.vue";
import ShowcaseTwoTrees from "./ShowcaseTwoTrees.vue";
import ShowcasePlugins from "./ShowcasePlugins.vue";
import type {PluginStageState} from "./ShowcasePlugins.vue";
import ShowcaseSovereignty from "./ShowcaseSovereignty.vue";
import ChapterRail from "./ChapterRail.vue";
import DeskFacade from "./DeskFacade.vue";
import type HomepageDeskComponent from "./HomepageDesk.vue";
import {ACT_CURATED, ACT_FOUR, ACT_ONE, ACT_TWO, BEATS, BEATS_CURATED, BEATS_FOUR, BEATS_TWO, HANDOFF, HEADLINES, KNOCK_ECHOES, KNOCK_NOTE, LEDE, TAGLINE} from "./copy";
import type {BeatCopy} from "./copy";
import type {DemoPointer} from "./demo-pointer";
import {centerOf} from "./desk";
import {createDeskBlobs} from "./desk-blobs";
import DeskPlaybill from "./DeskPlaybill.vue";
import type {PlaybillId} from "./DeskPlaybill.vue";
import {
    ACT_FOUR_APPEND,
    ACT_FOUR_APPROVAL_PENDING,
    ACT_FOUR_APPROVE_ASK,
    ACT_FOUR_APPROVE_REPLY,
    ACT_FOUR_COMPACTION_MSG,
    ACT_FOUR_COMPANION_ASK,
    ACT_FOUR_COMPANION_REPLY,
    ACT_FOUR_EDIT_INV,
    ACT_FOUR_HISTORY,
    ACT_FOUR_PLAN_APPROVED_REPLY,
    ACT_FOUR_PLAN_ASK,
    ACT_FOUR_PLAN_PENDING,
    ACT_FOUR_RESEARCH_ASK,
    ACT_FOUR_RESEARCH_REPLY,
    ACT_FOUR_START_STATE,
    ACT_FOUR_SUBAGENT_INV,
    ACT_FOUR_USAGE_AFTER_COMPACT,
    ACT_FOUR_USAGE_PEAK,
    ACT_FOUR_WEB_INV,
    editToolMessage,
    researchSubagentTree,
    researchToolsMessage,
} from "./desk-lyra";
import type {DeskSnapshot, DeskTarget, Point} from "./desk";
import DeskSpotlight from "./DeskSpotlight.vue";
import type {SpotMark, SpotRect} from "./DeskSpotlight.vue";
import GildedMarks from "./GildedMarks.vue";
import type {GildedMark} from "./GildedMarks.vue";
import GiltButton from "./GiltButton.vue";
import {glidePath, glideTime} from "./glide";
const HomepageDesk = defineAsyncComponent(() => import("./HomepageDesk.vue"));
import {CARRY, frames, Interrupted, prefersReducedMotion, timeScale, tween, wait} from "./motion";
import {engravingPng} from "./engraving";
import {ACT_TWO_SCRIPT, actTwoFiles, CHAPTER_FIVE_PATH, GRAY_TOWER_PATH, KNOCK_ASK, KNOCK_LEAD, KNOCK_READ, KNOCK_REPLY, KNOCK_REPLY_ID, KNOCK_TYPED, knockReply, PROJECT_FILES} from "./sample";
import type {OpenFile} from "./sample";
import {deskBox, EYEBROW_BAND, SANCTUM_MIN_WIDTH} from "./sanctum";
import SanctumScene from "./SanctumScene.vue";
import {useStagedAct} from "./staged-act";
import type {StagedAct, StagedBeat} from "./staged-act";
import {createTrail} from "./trail";
import type {Trail} from "./trail";
import {SITE_LINKS, SITE_STAGE, SITE_VERSION, stageLabel} from "./site-links";
type ActId = PlaybillId;
const ACT_META: Readonly<Record<ActId, {readonly number: string; readonly numeral: string; readonly title: string}>> = {
    "curated": ACT_CURATED,
    "act-one": ACT_ONE,
    "act-two": ACT_TWO,
    "act-four": ACT_FOUR,
};

const props = withDefaults(defineProps<{
    /** `top` 从首屏俯冲进高光导览；`curated` / `act-one` / `act-two` / `act-four` 直接落在活书桌并切到对应剧目。 */
    start?: "top" | "curated" | "act-one" | "act-two" | "act-four";
    headline?: string;
    /** 一开始是夜还是昼（访客之后可以切换）；缺省夜（开发者第 4 轮定）。 */
    appearance?: "night" | "day";
}>(), {start: "top", headline: "e3", appearance: "night"});

const emit = defineEmits<{
    (event: "update:appearance", value: "night" | "day"): void;
    (event: "navigate", path: string): void;
}>();
const headlineParts = computed(() => (HEADLINES[props.headline] ?? HEADLINES.e3 ?? "").split(/(?<=，)/u));

// ── 尺寸与滚动：自己是滚动容器 ──

const page = useTemplateRef<HTMLElement>("page");
const stage = useTemplateRef<HTMLElement>("stage");
const afterDesk = useTemplateRef<HTMLElement>("afterDesk");
const uniTrack = useTemplateRef<HTMLElement>("uniTrack");
const secPlugins = useTemplateRef<HTMLElement>("secPlugins");
const secSovereignty = useTemplateRef<HTMLElement>("secSovereignty");
const secFaq = useTemplateRef<HTMLElement>("secFaq");
const secR20Finale = useTemplateRef<HTMLElement>("secR20Finale");
const size = shallowRef({width: 1440, height: 900});
const wide = computed(() => size.value.width >= SANCTUM_MIN_WIDTH);
const reduced = prefersReducedMotion();
const box = computed(() => deskBox(size.value));

/** 镜头的目标进度：滚过一屏走完。直接落在某一剧目时一开始就是落地的。 */
const dive = ref(props.start === "top" ? 0 : 1);

/**
 * 第 18 轮（方案 A）：主滚动路径不再强制串联四幕工作台；活书桌只钉一幕（默认「高光导览」），
 * 完整版一/二/四幕收进台内黄铜剧目签按需原地切换。向下滚动平滑滑出书桌进入 4 段器物叙事，无强制锁滚。
 */
const initialAct: ActId = props.start === "act-four" ? "act-four" : props.start === "act-two" ? "act-two" : props.start === "act-one" ? "act-one" : "curated";
const act = ref<ActId>(initialAct);
/** 章节条与眉题此刻对应哪一部剧目：换剧目时在薄暮下切好再放亮。 */
const shownAct = ref<ActId>(initialAct);

/** 窄屏或少动效时，离案影院自动折叠为单屏定格帧，避免手机端无尽空划。 */
const staticArtifacts = computed(() => reduced || !wide.value);
/** 单舞台（宽屏）将首屏活书桌与专有智能三幕合并进同一全屏 Sticky 视口，彻底消灭背景截断。 */
const useMasterStage = computed(() => !staticArtifacts.value);
const uniProgress = ref(staticArtifacts.value ? 0.5 : 0);
const deskExit = ref(0);
const masterScreens = ref(0);
const pluginsProgress = ref(staticArtifacts.value ? 0.62 : 0);
const sovereigntyProgress = ref(staticArtifacts.value ? 1 : 0.4);
const r20FinaleProgress = ref(staticArtifacts.value ? 1 : 0.45);

const artifactTargets = {uni: 0, plugins: 0.35, sovereignty: 0.4, r20Finale: 0.45};
let artifactDampFrame = 0;
let artifactDampAt = 0;

function stickyTrackProgress(el: HTMLElement | null): {readonly p: number; readonly visible: boolean} {
    if (staticArtifacts.value) return {p: 1, visible: true};
    const scroller = page.value;
    if (el === null || scroller === null) return {p: 0, visible: false};
    const hostRect = scroller.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const vh = Math.max(1, hostRect.height);
    const visible = rect.bottom > hostRect.top - vh * 0.25 && rect.top < hostRect.bottom + vh * 0.25;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 6;
    if (atBottom && rect.top < hostRect.bottom) return {p: 1, visible};
    const travel = Math.max(1, rect.height - vh);
    const p = Math.min(1, Math.max(0, (hostRect.top - rect.top) / travel));
    return {p, visible};
}

/** 流式区块的视口推进进度（0 = 刚从底边入画，1 = 完整居屏或即将离开顶边）。 */
function flowSectionProgress(el: HTMLElement | null): number {
    if (staticArtifacts.value) return 1;
    const scroller = page.value;
    if (el === null || scroller === null) return 0;
    const hostRect = scroller.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    const vh = Math.max(1, hostRect.height);
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 6;
    if (atBottom && rect.top < hostRect.bottom) return 1;
    const span = Math.max(1, vh * 0.72 + rect.height * 0.32);
    return Math.min(1, Math.max(0, (hostRect.bottom - rect.top) / span));
}

function stepArtifactDamp(now: number): void {
    artifactDampFrame = 0;
    if (staticArtifacts.value) {
        uniProgress.value = 0.5;
        pluginsProgress.value = 0.92;
        sovereigntyProgress.value = 1;
        r20FinaleProgress.value = 1;
        return;
    }
    const dt = artifactDampAt === 0 ? 16.7 : Math.min(120, Math.max(4, now - artifactDampAt));
    artifactDampAt = now;
    const alpha = 1 - Math.exp(-dt / 46);
    const eps = 0.0006;
    let active = false;
    const chase = (cur: number, target: number): number => {
        const diff = target - cur;
        if (Math.abs(diff) <= eps) return target;
        active = true;
        return cur + diff * alpha;
    };
    uniProgress.value = chase(uniProgress.value, artifactTargets.uni);
    pluginsProgress.value = chase(pluginsProgress.value, artifactTargets.plugins);
    sovereigntyProgress.value = chase(sovereigntyProgress.value, artifactTargets.sovereignty);
    r20FinaleProgress.value = chase(r20FinaleProgress.value, artifactTargets.r20Finale);
    if (active) artifactDampFrame = requestAnimationFrame(stepArtifactDamp);
    else artifactDampAt = 0;
}
const lowerActive = ref<"canon" | "trees" | "agent" | "plugins" | "sovereignty" | "faq" | null>(null);

function syncPostDeskProgress(snap = false): void {
    const uni = useMasterStage.value
        ? {p: uniClamp((masterScreens.value - MASTER_UNI_START) / Math.max(0.001, MASTER_TOTAL_TRAVEL - MASTER_UNI_START)), visible: true}
        : stickyTrackProgress(uniTrack.value);
    const plugP = staticArtifacts.value ? 0.62 : stickyTrackProgress(secPlugins.value).p;
    const sovP = flowSectionProgress(secSovereignty.value);
    const r20FinP = flowSectionProgress(secR20Finale.value);
    const scroller = page.value;
    if (scroller !== null) {
        const hostRect = scroller.getBoundingClientRect();
        const probeY = hostRect.top + hostRect.height * 0.38;
        const faqRect = secFaq.value?.getBoundingClientRect() ?? null;
        const sovRect = secSovereignty.value?.getBoundingClientRect() ?? null;
        const plugRect = secPlugins.value?.getBoundingClientRect() ?? null;
        if (faqRect !== null && faqRect.top <= probeY) lowerActive.value = "faq";
        else if (sovRect !== null && sovRect.top <= probeY) lowerActive.value = "sovereignty";
        else if (plugRect !== null && plugRect.top <= probeY) lowerActive.value = "plugins";
        else if (!useMasterStage.value) {
            const agentRect = scroller.querySelector<HTMLElement>("[data-uni-layer='agent']")?.getBoundingClientRect() ?? null;
            const treesRect = scroller.querySelector<HTMLElement>("[data-uni-layer='trees']")?.getBoundingClientRect() ?? null;
            const canonRect = scroller.querySelector<HTMLElement>("[data-uni-layer='canon']")?.getBoundingClientRect() ?? null;
            if (agentRect !== null && agentRect.top <= probeY) lowerActive.value = "agent";
            else if (treesRect !== null && treesRect.top <= probeY) lowerActive.value = "trees";
            else if (canonRect !== null && canonRect.top <= probeY) lowerActive.value = "canon";
            else lowerActive.value = null;
        } else {
            lowerActive.value = null;
        }
    }
    artifactTargets.uni = uni.p;
    artifactTargets.plugins = plugP;
    artifactTargets.sovereignty = sovP;
    artifactTargets.r20Finale = r20FinP;
    if (snap || staticArtifacts.value) {
        if (artifactDampFrame !== 0) {
            cancelAnimationFrame(artifactDampFrame);
            artifactDampFrame = 0;
        }
        artifactDampAt = 0;
        uniProgress.value = staticArtifacts.value ? 0.5 : uni.p;
        pluginsProgress.value = staticArtifacts.value ? 0.92 : plugP;
        sovereigntyProgress.value = staticArtifacts.value ? 1 : sovP;
        r20FinaleProgress.value = staticArtifacts.value ? 1 : r20FinP;
        return;
    }
    if (artifactDampFrame === 0) {
        artifactDampAt = performance.now();
        artifactDampFrame = requestAnimationFrame(stepArtifactDamp);
    }
}

/**
 * ── Step 2 收敛后的「全统一单一 Sticky 影院」时间线（单位：视口屏高，总程收敛至约 12–13 屏） ──
 * - 0.00..1.10  首屏俯冲落入活书桌
 * - 1.10..1.90  活书桌稳态驻留（完全清晰可交互）
 * - 1.90..2.32  活书桌前景优雅微缩淡出
 * - 2.18..2.46  01 活设定干脆对焦入画
 * - 2.46..4.76  01 活设定三章平台（2.3 屏，配合 560ms 墨迹状态机快滚零丢帧）
 * - 4.76..5.16  01 → 02 Z 轴交叠推镜
 * - 5.16..6.86  02 两棵树演绎平台（1.7 屏）
 * - 6.86..7.26  02 → 03 Z 轴交叠推镜
 * - 7.26..8.76  03 星璃递笺落印平台（1.5 屏）
 */
const DIVE_SCREENS = 1.0;
const ACT_HOLD_SCREENS = 0.65;
const MASTER_UNI_START = 1.85;
const MASTER_TOTAL_TRAVEL = 7.25;
const uniClamp = (v: number): number => Math.min(1, Math.max(0, v));
const uniSmooth = (a: number, b: number, x: number): number => {
    const t = uniClamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
};

/** 活书桌层退场样式：仅改变全出血层透明度（不缩放背景外框，杜绝截边），微缩只作用于 SanctumScene 内的工作台前景。 */
const deskStageStyle = computed(() => {
    if (!useMasterStage.value || deskExit.value <= 0.002) return undefined;
    const op = Math.max(0, 1 - deskExit.value);
    if (op <= 0.004) {
        return {opacity: "0", visibility: "hidden" as const, pointerEvents: "none" as const};
    }
    return {
        opacity: op.toFixed(3),
        visibility: "visible" as const,
        pointerEvents: (deskExit.value < 0.25 ? "auto" : "none") as "auto" | "none",
    };
});
const deskLayerInert = computed(() => useMasterStage.value && deskExit.value >= 0.25);

/** 单舞台内部当前屏数位置（由阻尼后的 uniProgress 反算，丝滑跟手不抖动） */
const uniScreen = computed(() => MASTER_UNI_START + uniProgress.value * (MASTER_TOTAL_TRAVEL - MASTER_UNI_START));

/** 三幕各自的幕内演绎进度（0..1） */
const canonPlayP = computed(() => (staticArtifacts.value ? 0.92 : uniClamp((uniScreen.value - 2.18) / 1.9)));
const treesPlayP = computed(() => (staticArtifacts.value ? 0.9 : uniClamp((uniScreen.value - 4.46) / 1.35)));
const agentPlayP = computed(() => (staticArtifacts.value ? 0.94 : uniClamp((uniScreen.value - 6.1) / 1.15)));

/**
 * 按屏高区间计算单幕的 Apple 级 Z 轴交叠推镜样式：
 * - 极短柔焦入画（首幕最多 2.5px 并在入画前半段即完全清零，移除 filter 确保手绘线条 100% 锐利）；
 * - 离场轻度放大穿镜并淡出，与下一幕交叉约 0.2 屏避免黑场断档。
 */
function screenDollyStyle(
    enterA: number,
    enterB: number,
    exitA: number | null,
    exitB: number | null,
    opts: {readonly maxEnterBlur?: number; readonly enterScaleFrom?: number} = {},
) {
    if (staticArtifacts.value) return undefined;
    const s = uniScreen.value;
    const ein = uniSmooth(enterA, enterB, s);
    const eout = exitA !== null && exitB !== null ? uniSmooth(exitA, exitB, s) : 0;
    const opacity = ein * (1 - eout);
    if (opacity <= 0.004) {
        return {opacity: "0", visibility: "hidden" as const, pointerEvents: "none" as const};
    }
    const fromScale = opts.enterScaleFrom ?? 0.93;
    const scale = fromScale + (1 - fromScale) * ein + 0.095 * eout;
    const ty = (1 - ein) * 26 - eout * 24;
    const enterBlurMax = opts.maxEnterBlur ?? 4;
    const blurIn = enterBlurMax * (1 - uniSmooth(enterA, enterA + (enterB - enterA) * 0.52, s));
    const blurOut = eout * 5.5;
    const blur = blurIn + blurOut;
    return {
        opacity: opacity.toFixed(3),
        transform: `translate3d(0, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(4)})`,
        filter: blur > 0.12 ? `blur(${blur.toFixed(2)}px)` : "none",
        visibility: "visible" as const,
        pointerEvents: (opacity > 0.65 ? "auto" : "none") as "auto" | "none",
    };
}

const canonLayerStyle = computed(() => screenDollyStyle(1.92, 2.18, 4.08, 4.42, {maxEnterBlur: 2.5, enterScaleFrom: 1.025}));
const treesLayerStyle = computed(() => screenDollyStyle(4.22, 4.48, 5.82, 6.12, {maxEnterBlur: 3.5, enterScaleFrom: 0.93}));
const agentLayerStyle = computed(() => screenDollyStyle(5.92, 6.18, null, null, {maxEnterBlur: 3.5, enterScaleFrom: 0.93}));
const canonLayerInert = computed(() => useMasterStage.value && (canonLayerStyle.value?.pointerEvents !== "auto"));
const treesLayerInert = computed(() => useMasterStage.value && (treesLayerStyle.value?.pointerEvents !== "auto"));
const agentLayerInert = computed(() => useMasterStage.value && (agentLayerStyle.value?.pointerEvents !== "auto"));

/** 专有智能三幕底栏金丝何时显出（活书桌退场后柔现，离开 03 星璃进入 04 前柔隐） */
const uniDotsOpacity = computed(() => (useMasterStage.value ? uniSmooth(2.06, 2.3, uniScreen.value) * (1 - uniSmooth(6.95, 7.25, uniScreen.value)) : 0));
const uniDotsInert = computed(() => uniDotsOpacity.value <= 0.35);
/** 当前聚焦哪一幕（0 / 1 / 2），用于底部极简 3 枚进度细金杠。 */
const uniActiveAct = computed(() => (uniScreen.value < 4.22 ? 0 : uniScreen.value < 5.92 ? 1 : 2));

/** 唯一共享全景书房背景的连续缓慢推进与顶灯暖光微移 */
const uniBgStyle = computed(() => {
    const u = staticArtifacts.value ? 0.4 : uniProgress.value;
    return {transform: `scale(${(1 + u * 0.045).toFixed(4)})`};
});
const uniBeamStyle = computed(() => {
    const u = staticArtifacts.value ? 0.5 : uniProgress.value;
    const shiftX = Math.sin(u * Math.PI * 2) * -5;
    return {transform: `translate3d(${shiftX.toFixed(2)}%, 0, 0)`};
});
const uniGridOpacity = computed(() => {
    if (staticArtifacts.value) return 0;
    const s = uniScreen.value;
    return uniSmooth(4.18, 4.48, s) * (1 - uniSmooth(5.8, 6.12, s));
});

type NavSectionId = "desk" | "canon" | "trees" | "agent" | "plugins" | "sovereignty" | "faq";
const NAV_SECTIONS: readonly {readonly id: NavSectionId; readonly label: string}[] = [
    {id: "desk", label: "工作台"},
    {id: "canon", label: "活设定"},
    {id: "trees", label: "两棵树"},
    {id: "agent", label: "星璃"},
    {id: "plugins", label: "一切皆插件"},
    {id: "sovereignty", label: "创作主权"},
    {id: "faq", label: "常见问题"},
] as const;
const VALID_HASH_SECTIONS = new Set<string>(NAV_SECTIONS.map((item) => item.id));

const stickyNavShown = computed(() => masterScreens.value >= 0.45);
const mobileMenuOpen = ref(false);
watch(stickyNavShown, (shown) => {
    if (!shown) mobileMenuOpen.value = false;
});
watch(wide, (isWide) => {
    if (isWide) mobileMenuOpen.value = false;
});

const activeNavSection = computed<NavSectionId>(() => {
    if (lowerActive.value !== null) return lowerActive.value;
    if (!useMasterStage.value) return "desk";
    if (masterScreens.value < MASTER_UNI_START + 0.08) return "desk";
    if (uniScreen.value < 4.22) return "canon";
    if (uniScreen.value < 5.92) return "trees";
    return "agent";
});
const activeNavLabel = computed(() => NAV_SECTIONS.find((item) => item.id === activeNavSection.value)?.label ?? "工作台");

function syncUrlHash(hash: string): void {
    if (typeof window === "undefined") return;
    try {
        const next = hash === "" ? `${window.location.pathname}${window.location.search}` : `${window.location.pathname}${window.location.search}#${hash}`;
        if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== next) {
            window.history.replaceState(window.history.state, "", next);
        }
    } catch {
        // Lab iframe 或只读沙箱下忽略 history 修改限制
    }
}

/**
 * 统一站内跳转：跨幕顶栏导航与回顶立即干净落位（绝不拖曳闪过中间 3D 幕布或让活书桌残演），
 * 同一幕内的胶囊定位（`smooth = true`）则平滑过渡展示滚动动画。
 */
function scrollToOffset(top: number, smooth = false): void {
    const scroller = page.value;
    if (scroller === null) return;
    const clamped = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, top));
    const behavior: ScrollBehavior = reduced || !smooth ? "auto" : "smooth";
    scroller.scrollTo({top: clamped, behavior});
    onScroll();
}

/** 点击底部极简章节细杠或顶栏幕目，直达对应幕主戏。 */
function jumpUniAct(idx: 0 | 1 | 2): void {
    const scroller = page.value;
    if (scroller === null) return;
    const names = ["canon", "trees", "agent"] as const;
    mobileMenuOpen.value = false;
    deskEngaged.value = false;
    dismissDeskOverlays();
    syncUrlHash(names[idx]);
    if (!useMasterStage.value) {
        const node = scroller.querySelector<HTMLElement>(`[data-uni-layer='${names[idx]}']`);
        if (node !== null) {
            const top = node.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 48;
            scrollToOffset(top);
        }
        return;
    }
    const vh = Math.max(1, size.value.height);
    const targets = [2.6, 5.15, 6.75] as const;
    scrollToOffset(vh * targets[idx]);
}

/** 点击 04 胶囊时，将 04 Sticky 滚动轨道平滑推至对应状态位置。 */
function jumpPluginState(which: PluginStageState): void {
    const scroller = page.value;
    const track = secPlugins.value;
    if (scroller === null || track === null || staticArtifacts.value) return;
    const stops: Record<PluginStageState, number> = {core: 0.08, bare: 0.36, studio: 0.62, plugin: 0.92};
    const hostRect = scroller.getBoundingClientRect();
    const trackRect = track.getBoundingClientRect();
    const trackTop = trackRect.top - hostRect.top + scroller.scrollTop;
    const travel = Math.max(0, trackRect.height - hostRect.height);
    scrollToOffset(trackTop + travel * stops[which], true);
}
function jumpNavSection(id: NavSectionId): void {
    mobileMenuOpen.value = false;
    if (id === "desk") {
        returnToDesk();
        return;
    }
    if (id === "canon") {
        jumpUniAct(0);
        return;
    }
    if (id === "trees") {
        jumpUniAct(1);
        return;
    }
    if (id === "agent") {
        jumpUniAct(2);
        return;
    }
    scrollToLower(id);
}
watch(staticArtifacts, () => syncPostDeskProgress(true));

const deskEngaged = ref(false);

function onDeskPointerDown(event: PointerEvent): void {
    if (!event.isTrusted) return;
    const target = event.target as HTMLElement | null;
    deskEngaged.value = target?.closest(".hs-desk") !== null;
}

function canInnerScroll(start: HTMLElement, boundary: HTMLElement, dy: number): boolean {
    let el: HTMLElement | null = start;
    while (el !== null && el !== boundary) {
        const oy = getComputedStyle(el).overflowY;
        if ((oy === "auto" || oy === "scroll" || oy === "overlay") && el.scrollHeight > el.clientHeight + 1) {
            if (dy > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true;
            if (dy < 0 && el.scrollTop > 1) return true;
        }
        el = el.parentElement;
    }
    return false;
}

function onPageWheelCapture(event: WheelEvent): void {
    if (!wide.value || event.ctrlKey || event.metaKey || event.deltaY === 0) return;
    const target = event.target as HTMLElement | null;
    const deskEl = target?.closest<HTMLElement>(".hs-desk") ?? null;
    if (target === null || deskEl === null) return;
    const scroller = page.value;
    if (scroller === null) return;
    const dy = event.deltaMode === 1 ? event.deltaY * 40 : event.deltaMode === 2 ? event.deltaY * scroller.clientHeight : event.deltaY;
    if (deskEngaged.value && canInnerScroll(target, deskEl, dy)) return;
    event.preventDefault();
    scroller.scrollTop += dy;
}

let scrollFrame = 0;
function onScroll(): void {
    if (scrollFrame !== 0) return;
    scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        const scroller = page.value;
        if (scroller === null) return;
        const vh = Math.max(1, size.value.height);
        const screens = scroller.scrollTop / vh;
        masterScreens.value = screens;
        dive.value = Math.min(1, Math.max(0, screens / DIVE_SCREENS));
        if (wide.value && dive.value >= 0.22) activateDesk();
        deskExit.value = useMasterStage.value
            ? uniSmooth(DIVE_SCREENS + ACT_HOLD_SCREENS, DIVE_SCREENS + ACT_HOLD_SCREENS + 0.42, screens)
            : 0;
        if (deskEngaged.value && (screens < DIVE_SCREENS - 0.18 || screens > DIVE_SCREENS + ACT_HOLD_SCREENS + 0.12)) {
            deskEngaged.value = false;
        }
        syncPostDeskProgress();
        if (pointerShown.value) syncHand();
    });
}

const px = (value: number): string => `${Math.round(value * 10) / 10}px`;
const pageStyle = computed(() => ({"--hs-vh": px(size.value.height), "--hs-title": px(Math.round(Math.min(60, Math.max(32, size.value.width * 0.04))))}));
/** 章节条那一条：宽屏在工作台下面（交给访客时下面再展开一行邀请与按钮）；窄屏在首屏文字退场后空出来的上面，连同那一句字幕。 */
const captionStyle = computed(() => {
    const {left, top, width, height} = box.value;
    return wide.value ? {left: px(left), top: px(top + height + 10), width: px(width)} : {left: px(20), top: px(60), width: px(size.value.width - 40)};
});
/**
 * 眉题（宽屏）：工作台正上方、和它左边对齐，一行里是这一拍的短标题与那一句字幕（第 8 轮，开发者：字幕在正下方不显眼；
 * @designer：上叙事、下进度，视线从标题读到工作台，进度留在下面）。
 */
const eyebrowStyle = computed(() => {
    const {left, top, width} = box.value;
    return {left: px(left), top: px(top - EYEBROW_BAND), width: px(width), height: px(EYEBROW_BAND)};
});

// ── 夜间配色：缺省夜，写在根上；卸载时把原来的值放回去 ──

const night = ref(props.appearance === "night");
/**
 * 配色写在哪几层：根，加上页面往上每一个带配色宿主 class 的元素（Lab 的宿主在 html 与 body 上各套了一份，
 * 只改根的话 body 上那份昼的变量会盖住）。每一层记下原来的内联值与明暗，卸载时逐个放回。
 */
let savedHosts: Array<{readonly host: HTMLElement; readonly appearance: string | undefined; readonly vars: ReadonlyMap<string, string>}> = [];

function colorwayHosts(): HTMLElement[] {
    const hosts = new Set<HTMLElement>([document.documentElement]);
    for (let node = page.value?.parentElement ?? null; node !== null; node = node.parentElement) if (node.classList.contains(NB_UI_COLORWAY_HOST_CLASS)) hosts.add(node);
    return [...hosts];
}

function paintRoot(dark: boolean): void {
    const vars = nbookTheme.colorways?.[dark ? "nbook-dark" : "nbook-light"];
    if (vars === undefined) return;
    if (savedHosts.length === 0) savedHosts = colorwayHosts().map((host) => ({host, appearance: host.dataset.nbAppearance, vars: new Map(Object.keys(vars).map((key) => [key, host.style.getPropertyValue(key)]))}));
    for (const {host} of savedHosts) {
        if (host === document.documentElement || host.dataset.nbAppearance !== undefined) host.dataset.nbAppearance = dark ? "dark" : "light";
        applyColorwayVars(host, vars);
    }
}

function restoreRoot(): void {
    for (const {host, appearance, vars} of savedHosts) {
        for (const [key, value] of vars) {
            if (value === "") host.style.removeProperty(key);
            else host.style.setProperty(key, value);
        }
        if (appearance === undefined) delete host.dataset.nbAppearance;
        else host.dataset.nbAppearance = appearance;
    }
    savedHosts = [];
}

watch(() => props.appearance, (next) => {
    const wantNight = next === "night";
    if (night.value !== wantNight) night.value = wantNight;
});
watch(night, (dark) => {
    paintRoot(dark);
    trail?.tone(!dark);
    emit("update:appearance", dark ? "night" : "day");
});

// ── 舞台坐标：演示量到的是视口坐标；Lab 的画布可能有 CSS zoom，换算时除掉 ──

function stageFrame(): {readonly left: number; readonly top: number; readonly zoom: number} {
    const element = stage.value;
    if (element === null) return {left: 0, top: 0, zoom: 1};
    const rect = element.getBoundingClientRect();
    return {left: rect.left, top: rect.top, zoom: element.offsetWidth > 0 ? rect.width / element.offsetWidth : 1};
}
function toStage(point: Point): Point {
    const frame = stageFrame();
    return {x: (point.x - frame.left) / frame.zoom, y: (point.y - frame.top) / frame.zoom};
}
type StageRect = {readonly left: number; readonly top: number; readonly width: number; readonly height: number};
function rectToStage(rect: DOMRectReadOnly): StageRect {
    const frame = stageFrame();
    return {left: (rect.left - frame.left) / frame.zoom, top: (rect.top - frame.top) / frame.zoom, width: rect.width / frame.zoom, height: rect.height / frame.zoom};
}

// ── 工作台 ──

const desk = useTemplateRef<InstanceType<typeof HomepageDeskComponent>>("desk");
const deskKey = ref(0);
const deskMounted = ref(props.start !== "top");
const deskLiveReady = ref(false);
/** 贴进作品的图（第二幕“一张插图”）：存在页面这一份里，换幕、关灯重挂工作台都不丢；卸载时收回。 */
const blobs = createDeskBlobs();
const restore = shallowRef<DeskSnapshot | null>(null);
const initialDeskFiles = initialAct === "curated" ? actTwoFiles(PROJECT_FILES) : null;
const deskReady = ref(true);
const landed = ref(false);
let firstReady = true;
/** 工作台第一次挂好时存过盘的样子：第一幕从它开演，第二幕起头的样子也从它改出来。 */
let deskInitial: DeskSnapshot | null = null;
let resolveInitial: (snapshot: DeskSnapshot) => void = () => undefined;
const whenDeskInitial = new Promise<DeskSnapshot>((resolve) => {
    resolveInitial = resolve;
});
const readyWaiters: Array<() => void> = [];
const landWaiters: Array<() => void> = [];

function activateDesk(): void {
    if (!deskMounted.value) deskMounted.value = true;
}

function onDeskReady(): void {
    deskReady.value = true;
    deskLiveReady.value = true;
    for (const resolve of readyWaiters.splice(0)) resolve();
    if (!firstReady) return;
    firstReady = false;
    // 首屏的样子（存过盘的）交给导演，它才开始。
    void desk.value?.snapshotSaved().then((initial) => {
        deskInitial = initial;
        resolveInitial(initial);
        if (initialAct === "curated") actCurated.director.prime(initial);
        else if (initialAct === "act-one") actOne.director.prime(initial);
    });
}

function onLanded(next: boolean): void {
    landed.value = next;
    if (next) for (const resolve of landWaiters.splice(0)) resolve();
}

/** 镜头还在推时量出来的位置是斜的：演示先等落地。 */
function whenLanded(signal: AbortSignal): Promise<void> {
    if (landed.value) return Promise.resolve();
    return new Promise((resolve, reject) => {
        landWaiters.push(resolve);
        signal.addEventListener("abort", () => reject(new Interrupted()), {once: true});
    });
}

/** 换一台工作台（按记下的样子重新挂）：等它排好版再往下走。 */
function remount(snapshot: DeskSnapshot | null): Promise<void> {
    restore.value = snapshot;
    deskKey.value += 1;
    return new Promise((resolve) => readyWaiters.push(resolve));
}

/** 跳到书桌落地位置（可选同时切换剧目）。 */
function scrollToDesk(which?: ActId): void {
    activateDesk();
    const scroller = page.value;
    if (scroller === null) return;
    scroller.scrollTop = size.value.height * DIVE_SCREENS;
    masterScreens.value = DIVE_SCREENS;
    deskExit.value = 0;
    dive.value = 1;
    syncPostDeskProgress(true);
    if (which !== undefined && which !== act.value) act.value = which;
}

/** 跳过活书桌演示，平滑下览到离案区第一幕（活设定）。 */
function skipToArtifacts(): void {
    const scroller = page.value;
    if (scroller === null) return;
    mobileMenuOpen.value = false;
    deskEngaged.value = false;
    dismissDeskOverlays();
    syncUrlHash("canon");
    const vh = Math.max(1, size.value.height);
    if (useMasterStage.value) {
        scroller.scrollTo({top: vh * 2.42, behavior: reduced ? "auto" : "smooth"});
        onScroll();
        return;
    }
    const target = afterDesk.value;
    if (target === null) return;
    scroller.scrollTo({top: target.offsetTop - 48, behavior: reduced ? "auto" : "smooth"});
    onScroll();
}

/** 终幕或首屏「直接试写」：滚到落地活书桌，并暂停自动演播交由访客操作。 */
function returnToDesk(): void {
    activateDesk();
    mobileMenuOpen.value = false;
    deskEngaged.value = true;
    stagedAct.value.pause();
    syncUrlHash("desk");
    scrollToOffset(size.value.height * DIVE_SCREENS);
}

/** 退出活书桌滚轮试写模式，恢复页面上下自由滚动。 */
function leaveDeskTry(): void {
    deskEngaged.value = false;
    dismissDeskOverlays();
}

/** 顶栏品牌 / 顶部按钮回顶部。 */
function scrollToTop(): void {
    mobileMenuOpen.value = false;
    deskEngaged.value = false;
    dismissDeskOverlays();
    syncUrlHash("");
    scrollToOffset(0);
}

/** 顶栏轻量锚点直达下半程指定章节（一切皆插件 / 创作主权 / 常见问题）。 */
function scrollToLower(which: "plugins" | "sovereignty" | "faq"): void {
    const scroller = page.value;
    const target = which === "plugins" ? secPlugins.value : which === "sovereignty" ? secSovereignty.value : secFaq.value;
    if (scroller === null || target === null) return;
    mobileMenuOpen.value = false;
    deskEngaged.value = false;
    dismissDeskOverlays();
    syncUrlHash(which);
    const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - (which === "plugins" ? 0 : 48);
    scrollToOffset(top);
}
// ── 第一幕的“手”：一支金色的指针，拖着东西时身后一道短短的金色尾迹，按下处漾开一圈。按下、拖动、松开都真的发给工作台（`demo-pointer.ts`） ──

const handLayer = useTemplateRef<HTMLElement>("handLayer");
const trailCanvas = useTemplateRef<HTMLCanvasElement>("trailCanvas");
let trail: Trail | null = null;
const pointer = useTemplateRef<HTMLElement>("pointer");
const pointerShown = ref(false);
const pointerPressed = ref(false);
/** 拖着东西走：指针微微前倾（@designer 第 8 轮）。 */
const pointerCarrying = ref(false);
/**
 * 按快捷键的那一下（第 13 轮，@designer 第 12 轮：键帽提示放在编辑区右下角，避开章节条与状态栏）：几枚金边键帽在那里亮一会儿，
 * 按住的（Ctrl 点链接）一直亮到 `hideKeys`。画在手那一层里，跟指针一样压在浮层之上。
 */
const keycaps = shallowRef<{readonly id: number; readonly names: readonly string[]; readonly at: Point} | null>(null);
let keycapsTimer = 0;
let keycapsCount = 0;
let pointerAt: Point = {x: 0, y: 0};

/**
 * 手那一层（传送到 body 下、固定定位）对齐到舞台：平移到舞台左上角、按 Lab 画布的缩放一起缩放，里面就照旧用舞台坐标，
 * 也照旧只在舞台的框里看得见。舞台钉着时它不动；滚走、换大小时，下一次摆指针或滚动时跟上。
 */
function syncHand(): void {
    const layer = handLayer.value;
    const element = stage.value;
    if (layer === null || element === null) return;
    const rect = element.getBoundingClientRect();
    const zoom = element.offsetWidth > 0 ? rect.width / element.offsetWidth : 1;
    layer.style.width = px(element.offsetWidth);
    layer.style.height = px(element.offsetHeight);
    layer.style.transform = `translate3d(${px(rect.left)}, ${px(rect.top)}, 0) scale(${zoom})`;
}

function placePointer(point: Point): void {
    pointerAt = point;
    syncHand();
    const local = toStage(point);
    if (pointer.value !== null) pointer.value.style.transform = `translate3d(${px(local.x)}, ${px(local.y)}, 0)`;
}

/** 演示指针：工作台挂上以后才有。 */
const hand = (): DemoPointer | null => desk.value?.pointer() ?? null;

/** 指针从旁边滑到目标上（没显示时先在目标左下方现身）：走一道微拱的弧，一次缓入缓出（`glide.ts`）。 */
async function reach(target: Point, signal: AbortSignal): Promise<void> {
    if (!pointerShown.value) {
        placePointer({x: target.x - 140, y: target.y + 120});
        pointerShown.value = true;
        await wait(140, signal);
    }
    const path = glidePath(pointerAt, target);
    await tween(glideTime(path.length, "reach"), CARRY, (t) => placePointer(path.at(t)), signal);
}

function hidePointer(): void {
    pointerShown.value = false;
    pointerPressed.value = false;
    pointerCarrying.value = false;
    hideKeys();
}

/** 松开但不收起：拍与拍之间指针留在原处。 */
function releasePointer(): void {
    pointerPressed.value = false;
    pointerCarrying.value = false;
}

/** 亮出几枚键帽（`["Ctrl", "V"]`）：`ms` 以后收起，`null` 时亮到 `hideKeys`。量不到编辑区（窄屏、还没挂上）时不亮。 */
function showKeys(names: readonly string[], ms: number | null = 900): void {
    window.clearTimeout(keycapsTimer);
    keycapsTimer = 0;
    const body = desk.value?.target("first-editor-body") ?? null;
    if (body === null || !wide.value) return;
    syncHand();
    keycapsCount += 1;
    keycaps.value = {id: keycapsCount, names, at: toStage({x: body.right - 20, y: body.bottom - 20})};
    if (ms !== null) keycapsTimer = window.setTimeout(hideKeys, ms * timeScale());
}

function hideKeys(): void {
    window.clearTimeout(keycapsTimer);
    keycapsTimer = 0;
    keycaps.value = null;
}

/**
 * 演示时指针一直在（第 12 轮，开发者：演示的时候让鼠标一直显示）：每一拍开演时还没显示，就在工作台下半截的空处现身；
 * 之后几次动手之间停在上一次的位置。暂停（包括访客动了工作台、舞台滚走）与交给访客时才收起，见 `onPhase`。
 * 要在落地以后量：镜头还在推时量出来的位置是斜的。
 */
function parkPointer(): void {
    if (pointerShown.value || !wide.value) return;
    const body = desk.value?.target("first-editor-body") ?? null;
    if (body === null) return;
    placePointer({x: body.left + body.width * 0.62, y: body.bottom - Math.min(120, body.height * 0.22)});
    pointerShown.value = true;
}

/** 按下处漾一圈（按、点、松开都有）。 */
function ripple(point: Point): void {
    trail?.ripple(toStage(point));
}

/**
 * 一次真的拖动：指针滑到来源上、停一下；按下；沿一条带弧度的路拖到落点（实时布局一路排），全程一次缓入缓出、路点处不停；
 * 在落点上停一下再松手，之后是产品自己的落位动画。来源或落点量不到时返回 false，由调用方直接摆（拖到原地松手什么都不会发生，
 * 还会以为演完了）。被打断时没松开的那一下由 `tidy` 撤下（拖动取消，布局回到按下前）。`before` 在按下前一刻调用（收起照亮把手的聚光）。
 *
 * 落点都在起拖前量好就不再改：产品判定落点用的是拿起前的布局（预览只给渲染），预览一排开，再量的位置就对不上判定了
 * （第 6 轮第一次试时边走边量，第一组一收窄，指针跟着退回了它的中央）。
 *
 * 路点（`via`）是为实时布局的预览挑的走廊：同一个候选连续约 150ms 不变，预览才排开（nb-layout 的 `LIVE_SETTLE_MS`），
 * 指针在别的分区里待久了，布局会先排成那一边再换过来。所以路点选在不排布局的地方（标签条里、不收这个标签的面板上），
 * 拐角换成圆弧（`glide.ts` 的圆角折线，整条路仍贴着走廊），穿过别的分区那一段正赶上全程最快的时候。
 */
async function drag(from: DeskTarget | (() => DOMRectReadOnly | null), to: () => Point | null, signal: AbortSignal, options: {readonly hold?: number; readonly via?: () => readonly Point[]; readonly before?: () => void} = {}): Promise<boolean> {
    const source = typeof from === "function" ? from() : (desk.value?.target(from) ?? null);
    const fingers = hand();
    if (source === null || fingers === null) return false;
    const destination = to();
    if (destination === null) return false;
    const grab = centerOf(source);
    const path = glidePath(grab, destination, options.via?.() ?? []);
    await reach(grab, signal);
    // 几处停顿（第 12 轮）：第 7 轮是 300、150、560、500ms，开发者嫌慢；第 8 轮砍到 140、80、340、300，第 11 轮又嫌快，取中间。
    await wait(240, signal);
    options.before?.();
    pointerPressed.value = true;
    ripple(grab);
    if (fingers.down(grab) === null) {
        pointerPressed.value = false;
        return false;
    }
    await wait(140, signal);
    pointerCarrying.value = true;
    await tween(glideTime(path.length, "drag"), CARRY, (t) => {
        const at = path.at(t);
        placePointer(at);
        fingers.move(at);
        trail?.add(toStage(at));
    }, signal);
    await wait(options.hold ?? 480, signal);
    fingers.up(destination);
    pointerCarrying.value = false;
    pointerPressed.value = false;
    ripple(destination);
    await wait(400, signal);
    return true;
}

/**
 * 点一下（菜单上的按钮、批注的小符号）：指针滑过去，停一下，按下松开。滑过去的这段时间里浮层可能换了位置（选区菜单跟着选区重新贴），
 * 所以到了以后再量一次，按新的位置点；量不到了返回 false。
 */
async function tap(measure: () => DOMRectReadOnly | null, signal: AbortSignal): Promise<boolean> {
    const first = measure();
    if (first === null) return false;
    await reach(centerOf(first), signal);
    await wait(140, signal);
    const rect = measure();
    if (rect === null) return false;
    const point = centerOf(rect);
    placePointer(point);
    pointerPressed.value = true;
    ripple(point);
    hand()?.click(point);
    await wait(140, signal);
    pointerPressed.value = false;
    return true;
}

/** 双击某处：真的发两下与 `dblclick`，每下漾一圈。 */
async function doubleTap(name: DeskTarget, signal: AbortSignal): Promise<void> {
    const rect = desk.value?.target(name) ?? null;
    if (rect === null) return;
    const point = centerOf(rect);
    await reach(point, signal);
    await wait(160, signal);
    pointerPressed.value = true;
    ripple(point);
    await wait(110, signal);
    ripple(point);
    hand()?.doubleClick(point);
    pointerPressed.value = false;
    await wait(200, signal);
}

/** 等某样东西出现（菜单、卡片）：每 60ms 看一次，等不到返回 null。 */
async function until<T>(probe: () => T | null, ms: number, signal: AbortSignal): Promise<T | null> {
    for (let spent = 0; spent <= ms; spent += 60) {
        const found = probe();
        if (found !== null) return found;
        await wait(60, signal);
    }
    return null;
}

// ── 正文：打字、星璃、高亮与批注 ──

/**
 * 把光标放到第五章末尾并确认焦点落下了。编辑器是异步挂上的：句柄出来以后，正文可能还在读，这时聚焦是空的，
 * 所以每次放完都看一眼焦点在不在编辑器里，不在就再放。
 */
async function focusChapterFive(signal: AbortSignal): Promise<boolean> {
    for (let attempt = 0; attempt < 30; attempt += 1) {
        const placed = desk.value?.revealEnd("chapterFive") === true;
        await wait(placed ? 160 : 100, signal);
        if (placed && desk.value?.typing() === true) return true;
    }
    return false;
}

/** 第五章接着打那半句：一个字一个字，标点处停得久一些。 */
async function typeKnock(signal: AbortSignal): Promise<void> {
    if (desk.value?.shows(KNOCK_TYPED) === true) return;
    if (!(await focusChapterFive(signal))) return;
    // 指针挪到那半句末尾的右下方停着（不压在要打出来的字上），像有人点进去接着写。
    const lead = desk.value?.textRects(KNOCK_LEAD).at(-1) ?? null;
    if (lead !== null) await reach({x: lead.right + 64, y: lead.bottom + 30}, signal);
    await wait(300, signal);
    for (const char of KNOCK_TYPED) {
        if (desk.value?.type(char) !== true) return;
        await wait("，。".includes(char) ? 380 : 80 + Math.round(Math.random() * 70), signal);
    }
}

async function typeKnockNow(signal: AbortSignal): Promise<void> {
    if (desk.value?.shows(KNOCK_TYPED) === true) return;
    if (await focusChapterFive(signal)) desk.value?.type(KNOCK_TYPED);
}

/** 第一章翻到末尾（那段同样的敲门在最后）。分组刚换过，控件可能还没挂上，等一下再试。 */
async function revealChapterOneEnd(signal: AbortSignal): Promise<void> {
    for (let attempt = 0; attempt < 20 && desk.value?.revealEnd("chapterOne") !== true; attempt += 1) await wait(100, signal);
}

/** 星璃那一栏亮一圈金：她开口时把视线引过去。 */
const glow = shallowRef<StageRect | null>(null);
function glowLyra(on: boolean): void {
    const rect = on ? (desk.value?.target("lyra") ?? null) : null;
    glow.value = rect === null ? null : rectToStage(rect);
}

/** 作者在对话栏里问，星璃先读第一章（一条工具调用），再边打边答。 */
async function askLyra(signal: AbortSignal): Promise<void> {
    if (desk.value?.lyraHas(KNOCK_REPLY_ID) === true) return;
    // 指针先滑到对话栏底下的输入框上点一下，再发出问题（问题是直接贴进对话的，不真的打字）。
    const lyra = desk.value?.target("lyra") ?? null;
    if (lyra !== null) {
        const input = {x: lyra.left + lyra.width * 0.42, y: lyra.bottom - 46};
        await reach(input, signal);
        await wait(200, signal);
        ripple(input);
        await wait(300, signal);
    }
    desk.value?.lyraPost(KNOCK_ASK);
    await wait(1100, signal);
    glowLyra(true);
    desk.value?.lyraPost(KNOCK_READ);
    await wait(900, signal);
    for (let shown = 0; shown < KNOCK_REPLY.length; shown += 2) {
        desk.value?.lyraPost(knockReply(KNOCK_REPLY.slice(0, shown), true));
        await wait(55, signal);
    }
    desk.value?.lyraPost(knockReply(KNOCK_REPLY, false));
    await wait(900, signal);
    glowLyra(false);
}

function askLyraNow(): void {
    if (desk.value?.lyraHas(KNOCK_REPLY_ID) === true) return;
    desk.value?.lyraPost(KNOCK_ASK);
    desk.value?.lyraPost(KNOCK_READ);
    desk.value?.lyraPost(knockReply(KNOCK_REPLY, false));
}

/** 拖选一句：指针停在句首，扫到句尾（选区跟着一帧一帧加长），松开。这句不在桌上时返回 false。 */
async function sweepSelect(text: string, signal: AbortSignal): Promise<boolean> {
    const first = desk.value?.textRects(text)[0];
    if (first === undefined) return false;
    const start = {x: first.left + 1, y: first.top + first.height / 2};
    await reach(start, signal);
    await wait(160, signal);
    pointerPressed.value = true;
    ripple(start);
    await tween(480 + text.length * 26, CARRY, (t) => {
        const end = desk.value?.selectText(text, t) ?? null;
        if (end !== null) placePointer({x: end.right, y: end.top + end.height / 2});
    }, signal);
    pointerPressed.value = false;
    desk.value?.finishSelection();
    return true;
}

/** 涂高亮：拖选、点选区菜单上的高亮（颜色用菜单记着的上一次）；菜单没出来、没点上时直接执行同一个编辑动作。 */
async function highlight(file: OpenFile, text: string, signal: AbortSignal): Promise<void> {
    if (!(await sweepSelect(text, signal))) return;
    await until(() => desk.value?.menuButton("highlight") ?? null, 1400, signal);
    await wait(300, signal);
    await tap(() => desk.value?.menuButton("highlight") ?? null, signal);
    await wait(200, signal);
    if (desk.value?.marked(text, "highlight") !== true) desk.value?.markNow(file, text, {kind: "highlight", color: HIGHLIGHT_COLOR});
    await wait(120, signal);
    desk.value?.collapseSelection();
}

/**
 * 加批注：拖选、点选区菜单上的“批注”，在卡片里一个字一个字打，点保存；再点批注末尾的小符号，把卡片打开给人看。
 * 菜单或卡片没出来时直接执行同一个编辑动作（`comment`）。
 */
async function annotate(file: OpenFile, text: string, body: string, signal: AbortSignal): Promise<void> {
    if (!(await sweepSelect(text, signal))) return;
    await until(() => desk.value?.menuButton("comment") ?? null, 1400, signal);
    await wait(300, signal);
    if (!(await tap(() => desk.value?.menuButton("comment") ?? null, signal))) {
        desk.value?.markNow(file, text, {kind: "comment", body});
        return;
    }
    const opened = await until(() => (desk.value?.focusCommentField() === true ? true : null), 1400, signal);
    if (opened === null) {
        desk.value?.markNow(file, text, {kind: "comment", body});
        return;
    }
    await wait(420, signal);
    for (const char of body) {
        if (desk.value?.type(char, "field") !== true) break;
        await wait("，。：".includes(char) ? 320 : 75 + Math.round(Math.random() * 60), signal);
    }
    await wait(480, signal);
    await tap(() => desk.value?.commentSave() ?? null, signal);
    await wait(400, signal);
    // 保存后焦点回正文、选区还在，选区菜单会再出来：收起选区，只留批注的小符号。
    desk.value?.collapseSelection();
    if (desk.value?.marked(text, "comment") !== true) desk.value?.markNow(file, text, {kind: "comment", body});
    await wait(300, signal);
    await tap(() => desk.value?.commentMarker() ?? null, signal);
}

/** 不演：两处高亮、一条批注直接加上（正文的控件可能刚挂上，找不到那句就等一下再试）。 */
async function markNow(signal: AbortSignal): Promise<void> {
    const marks = [
        ["chapterFive", KNOCK_ECHOES[0], {kind: "highlight", color: HIGHLIGHT_COLOR}],
        ["chapterOne", KNOCK_ECHOES[1], {kind: "highlight", color: HIGHLIGHT_COLOR}],
        ["chapterFive", KNOCK_NOTE.on, {kind: "comment", body: KNOCK_NOTE.body}],
    ] as const;
    for (const [file, text, mark] of marks) {
        for (let attempt = 0; attempt < 15 && desk.value?.markNow(file, text, mark) !== true; attempt += 1) await wait(100, signal);
    }
    desk.value?.collapseSelection();
}

/**
 * 案头聚光（`DeskSpotlight`，第 8 轮，开发者：高亮不显眼，一个改法是加遮罩）：只用在几处要对照着看的时候（@designer：每一拍都开就像新手引导）——
 * 拖动起手时照亮把手与落点（一按下就收）、两处高亮刚涂好、人物浮窗与正文、专心写之前的标签条。
 * 每块亮处的标记（第 9 轮，开发者：金色高亮矩形有点丑）：元素标四角，文字按行标下划线（不再框住整句的外接矩形，没高亮的字也框进去），
 * 空的落点标落点槽。
 */
const spots = shallowRef<readonly SpotRect[]>([]);
const spotMarks = shallowRef<readonly SpotMark[]>([]);
type LitItems = ReadonlyArray<{readonly rect: DOMRectReadOnly | null; readonly mark?: SpotMark}>;
function light(items: LitItems): void {
    const shown = items.flatMap((item) => (item.rect === null ? [] : [{rect: item.rect, mark: item.mark ?? "none"}]));
    spots.value = shown.map((item) => rectToStage(item.rect));
    spotMarks.value = shown.map((item) => item.mark);
}
function illuminate(items: LitItems): void {
    stopFollowing();
    light(items);
}
function darken(): void {
    stopFollowing();
    spots.value = [];
    spotMarks.value = [];
}

/**
 * 亮处跟着东西走（第 13 轮：展开、收起的卡片，长出来的图，随查询变短的菜单）：每一帧量一次，变了才换，幕自己平滑地挪过去。
 * 有一块量不到的那一帧不换（菜单刚收、提示块还没画出来的一两帧）：块数一变，幕就要淡开再落光。到下一次照亮或 `darken` 为止。
 */
let following = 0;
function follow(measure: () => LitItems): void {
    stopFollowing();
    let last = "";
    const step = (): void => {
        const items = measure();
        const rects = items.map((item) => item.rect);
        if (rects.every((rect): rect is DOMRectReadOnly => rect !== null)) {
            const key = rects.map((rect) => [rect.left, rect.top, rect.width, rect.height].map(Math.round).join(",")).join("|");
            if (key !== last) {
                last = key;
                light(items);
            }
        }
        following = requestAnimationFrame(step);
    };
    step();
}
function stopFollowing(): void {
    if (following !== 0) cancelAnimationFrame(following);
    following = 0;
}
/** 一块的右半边：第一章拖过去以后长出新的一组的地方。 */
function rightHalf(rect: DOMRectReadOnly | null): DOMRectReadOnly | null {
    return rect === null ? null : new DOMRectReadOnly(rect.left + rect.width / 2, rect.top, rect.width / 2, rect.height);
}

/** 两章里那两声敲门同时描一道金：给读者一个对照的落点（只在第一拍的收尾亮一会儿，下一拍再真的涂上高亮）。 */
const marks = shallowRef<readonly StageRect[]>([]);
function markEchoes(): void {
    marks.value = KNOCK_ECHOES.flatMap((text) => desk.value?.textRects(text) ?? []).map(rectToStage);
}

/** 关灯：工作台上压一层夜色，中间一枚小猫标。 */
const lightsOut = ref(false);
/** 换一台工作台时的薄暮：压上、换、揭开（恢复时正文对不上，不能就地摆回去）。 */
const veil = ref(false);
/**
 * 换幕时的薄暮，同时工作台微微往后退（@designer 第 12 轮“沉幕”）。和 `veil` 分开：离台的那一幕停下时会收拾装饰（`tidy` 关掉 `veil`），
 * 那一下可能晚于换幕压上薄暮。
 */
const curtain = ref(false);

// ── 字幕：宽屏是工作台上面的眉题（这一拍的短标题与一句字幕）和下面的章节条，交给访客时章节条下面展开邀请与按钮；窄屏都在上面 ──

/** 眉题的短标题与那一句字幕。开演时是这一幕的名字。 */
const captionTitle = ref("");
const caption = ref("");
const ring = shallowRef<StageRect | null>(null);
const handoff = ref(false);
/** 眉题此刻写什么：交给访客时换成邀请（只有第一幕交给访客，见第二幕的 `rest`）。 */
const eyebrow = computed(() => (handoff.value ? {title: HANDOFF.title, line: HANDOFF.line} : {title: captionTitle.value, line: caption.value}));
/** 窄屏只有一行字幕（短标题已经在章节条上）；开演时那一行是这一幕的名字。 */
const narrowLine = computed(() => (Object.values(ACT_META).some((m) => m.number === captionTitle.value) ? `${captionTitle.value}\u3000${caption.value}` : caption.value));

function say(copy: BeatCopy, line: "opening" | "middle" | "closing"): void {
    captionTitle.value = copy.title;
    caption.value = copy[line] ?? copy.opening;
}

/** 这一拍说出结论：字幕换成收尾那句，章节条上这一段补满（之后还留着看一会儿，才换下一拍）。 */
function conclude(copy: BeatCopy): void {
    say(copy, "closing");
    stagedAct.value.concluded();
}

/**
 * 遮罩以外几处自己点题的鎏金标记（第 9 轮，`GildedMarks`；第 8 轮是金线框、金底与金环，开发者嫌“金色高亮矩形有点丑”）：
 * 星璃开口时她那一栏标四角，第一拍收尾两声敲门按行标下划线（同一批出现，一起掠光），交给访客时第一章的标签标小四角，漾两圈、隔一会儿往右挪。
 */
/** 第二幕各拍自己的标记（第 13 轮）：新标签与存下的文件上的小四角、连起图与文件的细线、原文里依次描金的几行。 */
const actMarks = shallowRef<readonly GildedMark[]>([]);
const pageMarks = computed<readonly GildedMark[]>(() => [
    ...actMarks.value,
    ...(glow.value === null ? [] : [{id: "lyra", kind: "corners" as const, rect: glow.value}]),
    ...marks.value.map((rect, index) => ({id: `echo-${index}`, kind: "underline" as const, rect})),
    ...(ring.value === null ? [] : [{id: "handoff", kind: "corners" as const, rect: ring.value, small: true, ripple: true, nudge: true}]),
]);

function markRing(name: DeskTarget): void {
    const rect = desk.value?.target(name) ?? null;
    ring.value = rect === null ? null : rectToStage(rect);
}

// ── 第一幕的六拍与交给访客 ──

/** 高亮的颜色：菜单没出来、直接执行时用（产品色板里的黄）。 */
const HIGHLIGHT_COLOR = "#fef9c3";

/** 第一章拖到第一组正文的右缘：实时布局在这里拆出右边一组。 */
const chapterOneDrop = (): Point | null => {
    const body = desk.value?.target("first-editor-body") ?? null;
    return body === null ? null : {x: body.right - Math.min(60, body.width * 0.12), y: body.top + body.height * 0.5};
};
/** 先沿标签条走到右端（条里只是换个次序），再从那里直着落进右缘：穿过上缘的那一小段走得快，布局不会先往上下拆。 */
const chapterOneVia = (): readonly Point[] => {
    const drop = chapterOneDrop();
    const tab = desk.value?.target("chapter-one-tab") ?? null;
    return drop === null || tab === null ? [] : [{x: drop.x, y: tab.top + tab.height / 2}];
};
/** 艾莉丝的标签拖到状态栏上松手：那里不在任何一块面板上，标签就浮出来，窗的左上角对着侧栏。 */
const floatDrop = (): Point | null => {
    const status = desk.value?.target("statusbar") ?? null;
    const landing = desk.value?.target("float-landing") ?? null;
    return status === null || landing === null ? null : {x: landing.left + 40, y: status.top + status.height / 2};
};
/** 先沿标签条往左，再越过缝进作品树（编辑器的标签放不进工具视图，那里不排布局），再落到状态栏上。 */
const floatVia = (): readonly Point[] => {
    const tab = desk.value?.target("alice-tab") ?? null;
    const editor = desk.value?.target("first-editor") ?? null;
    const landing = desk.value?.target("float-landing") ?? null;
    if (tab === null || editor === null || landing === null) return [];
    const strip = tab.top + tab.height / 2;
    return [{x: editor.left + 24, y: strip}, {x: landing.left + 40, y: strip + 140}];
};
/** 作品的入口拖到右轨上入口那一段的末尾（w00043 t19 起右栏的入口在右轨上），排在星璃后面。 */
const railDrop = (): Point | null => {
    const slot = desk.value?.target("auxiliary-rail") ?? null;
    return slot === null ? null : centerOf(slot);
};
/**
 * 路的后半段在右轨里由下往上走：右轨上入口带以外是拒收区，不排布局，缓入缓出末尾放慢的那一段就落在轨上；横穿星璃那一栏时正赶上全程最快。
 * 不走这条走廊时，往上拱的弧在终点前放慢，正好压在星璃那一栏的顶边上，停过约 150ms，预览先排成“在星璃上面拆一组”再换成搬到右栏
 * （第 9 轮并进 master 后整幕重演三遍里两遍；负载高、帧率低时指针一步跨过去，看不出来）。
 */
const railVia = (): readonly Point[] => {
    const slot = desk.value?.target("auxiliary-rail") ?? null;
    const region = desk.value?.target("auxiliarybar") ?? null;
    return slot === null || region === null ? [] : [{x: slot.left + slot.width / 2, y: region.bottom - 40}];
};

/** 艾莉丝的窗开在状态栏上方：拉右上角的手柄，收到作品树下面那一块。 */
async function shrinkAlice(signal: AbortSignal): Promise<void> {
    const landing = desk.value?.target("float-landing") ?? null;
    if (landing === null) return;
    const goal = {x: landing.right - 3, y: landing.top + 3};
    await drag(() => desk.value?.target("alice-float-corner") ?? null, () => goal, signal, {hold: 360});
}

async function whenReadyToPlay(signal: AbortSignal): Promise<void> {
    await whenLanded(signal);
    parkPointer();
}

/**
 * 第一幕的六拍与交给访客。标称时长量自第 7 轮在开发服务上连播的一遍（负载约 6，探针记下每一拍开演与补满的时刻），
 * 第 9 轮加长聚光的停留、第 12 轮放慢拖动并让指针先挪到打字处与对话输入框后，按加的时长补上。
 */
const BEAT_STEPS: readonly StagedBeat[] = [
    {
        copy: BEATS.knock,
        nominal: 22600,
        async play(signal) {
            await whenReadyToPlay(signal);
            captionTitle.value = ACT_ONE.number;
            caption.value = ACT_ONE.title;
            await wait(1600, signal);
            say(BEATS.knock, "opening");
            await wait(1000, signal);
            await typeKnock(signal);
            await wait(900, signal);
            await askLyra(signal);
            await wait(600, signal);
            say(BEATS.knock, "middle");
            await wait(900, signal);
            // 起手：照亮第一章的标签（把手）和它要去的右半边（落点），一按下就收。
            illuminate([{rect: desk.value?.target("chapter-one-tab") ?? null, mark: "corners"}, {rect: rightHalf(desk.value?.target("first-editor-body") ?? null)}]);
            // 聚光淡入要 0.42 秒，动手前再让它完整亮一秒上下：第 8 轮只留 0.6 秒，一闪而过，开发者看着像没有遮罩（第 9 轮）。
            await wait(1300, signal);
            if (!(await drag("chapter-one-tab", chapterOneDrop, signal, {via: chapterOneVia, before: darken}))) desk.value?.splitRight("chapterOne");
            darken();
            await wait(500, signal);
            await revealChapterOneEnd(signal);
            await wait(600, signal);
            markEchoes();
            conclude(BEATS.knock);
            await wait(2800, signal);
            marks.value = [];
        },
        async settle(signal) {
            await typeKnockNow(signal);
            askLyraNow();
            desk.value?.splitRight("chapterOne");
            await revealChapterOneEnd(signal);
        },
    },
    {
        copy: BEATS.mark,
        nominal: 21900,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS.mark, "opening");
            await wait(1200, signal);
            await highlight("chapterFive", KNOCK_ECHOES[0], signal);
            await wait(450, signal);
            await highlight("chapterOne", KNOCK_ECHOES[1], signal);
            await wait(300, signal);
            // 两处高亮刚涂好：照亮这两句，对照着看（@designer 第 8 轮）。按行留亮、按行标下划线，一句折成两行就是两块。
            illuminate(KNOCK_ECHOES.flatMap((text) => (desk.value?.textRects(text) ?? []).map((rect) => ({rect, mark: "underline" as const}))));
            await wait(1500, signal);
            darken();
            await wait(350, signal);
            say(BEATS.mark, "middle");
            await wait(1000, signal);
            await annotate("chapterFive", KNOCK_NOTE.on, KNOCK_NOTE.body, signal);
            await wait(500, signal);
            conclude(BEATS.mark);
            await wait(2600, signal);
        },
        settle: markNow,
    },
    {
        copy: BEATS.alice,
        nominal: 11400,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS.alice, "opening");
            await wait(1100, signal);
            if (!(await drag("alice-tab", floatDrop, signal, {hold: 420, via: floatVia}))) desk.value?.floatAlice();
            await wait(500, signal);
            say(BEATS.alice, "middle");
            await wait(1000, signal);
            await shrinkAlice(signal);
            await wait(400, signal);
            conclude(BEATS.alice);
            // 人物浮窗与正文：两块都亮着，窗描一道细金线。
            illuminate([{rect: desk.value?.target("alice-float") ?? null, mark: "corners"}, {rect: desk.value?.target("first-editor-body") ?? null}]);
            await wait(1700, signal);
            darken();
            await wait(500, signal);
        },
        settle: async () => void desk.value?.floatAlice(),
    },
    {
        copy: BEATS.move,
        nominal: 7700,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS.move, "opening");
            await wait(900, signal);
            illuminate([{rect: desk.value?.target("explorer-entry") ?? null, mark: "corners"}, {rect: desk.value?.target("auxiliary-rail") ?? null, mark: "slot"}]);
            await wait(1400, signal);
            if (!(await drag("explorer-entry", railDrop, signal, {before: darken, via: railVia}))) desk.value?.moveExplorer("auxiliarybar");
            darken();
            await wait(900, signal);
            conclude(BEATS.move);
            await wait(2000, signal);
        },
        settle: async () => void desk.value?.moveExplorer("auxiliarybar"),
    },
    {
        copy: BEATS.focus,
        nominal: 8000,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS.focus, "opening");
            await wait(900, signal);
            illuminate([{rect: desk.value?.target("first-editor-head") ?? null, mark: "corners"}]);
            await wait(1500, signal);
            darken();
            await doubleTap("editor-head-blank", signal);
            if (desk.value?.isMaximized() !== true) desk.value?.setMaximized(INITIAL_EDITOR_PANEL);
            await wait(400, signal);
            await wait(1900, signal);
            await doubleTap("editor-head-blank", signal);
            if (desk.value?.isMaximized() === true) desk.value.setMaximized(null);
            await wait(500, signal);
            conclude(BEATS.focus);
            await wait(1800, signal);
        },
        settle: async () => desk.value?.setMaximized(null),
    },
    {
        copy: BEATS.memory,
        nominal: 4000,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS.memory, "opening");
            await wait(1300, signal);
            lightsOut.value = true;
            await wait(900, signal);
            // 真的关掉再打开：存盘、记下此刻的样子，按它重新挂一台工作台（布局、标签、浮窗、打到一半的那句、批注、对话都从记下的来）。
            const saved = (await desk.value?.snapshotSaved()) ?? null;
            await remount(saved);
            await wait(700, signal);
            lightsOut.value = false;
            await wait(700, signal);
            conclude(BEATS.memory);
            await wait(2200, signal);
        },
        settle: async () => undefined,
    },
    {
        copy: null,
        nominal: 0,
        async play(signal) {
            await wait(300, signal);
        },
        settle: async () => undefined,
    },
];

/** 窄屏不演示，只换字幕：每一拍先说开头一句，隔这么久说结论。 */
const NARROW_MS = 2600;

/** 交给访客停住的样子：第一章的标签上一圈金环（隔一会儿往右挪一下，示意能拖），字幕那一行是邀请与按钮。 */
function settleHandoff(): void {
    if (wide.value) markRing("chapter-one-tab");
    handoff.value = true;
    releaseFocus();
}

/**
 * 交给访客时把焦点从工作台里拿出来：演示打过字，焦点还在正文里，访客按空格、方向键想翻页会打进正文（第 13 轮之后看出来的）。
 * 访客自己点进正文以后焦点照常。
 */
function releaseFocus(): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && page.value?.contains(active) === true) active.blur();
}

/** 一段被打断或走完后收拾演示的装饰；停住时该有的（交给访客的金环）由 `rest` 摆。 */
function tidy(): void {
    hand()?.cancel();
    trail?.clear();
    // 指针不在这里收：拍与拍之间它留着（`parkPointer`），收起由 `idle` 在暂停与交给访客时做。
    releasePointer();
    hideKeys();
    darken();
    marks.value = [];
    actMarks.value = [];
    glow.value = null;
    veil.value = false;
    lightsOut.value = false;
}

/** 窄屏的一拍：工作台只有一栏宽，分栏、浮窗摆上去挤成一字一行，所以不演示，只换字幕（先说开头一句，再说结论）。 */
async function narrowPlay(beats: readonly StagedBeat[], beat: number, signal: AbortSignal): Promise<void> {
    const copy = beats[beat]?.copy ?? null;
    if (copy === null) {
        await wait(300, signal);
        return;
    }
    say(copy, "opening");
    await wait(NARROW_MS, signal);
    conclude(copy);
    await wait(2200, signal);
}

/**
 * 摆回记下的样子。能就地摆就就地摆：布局走产品的布局动画，从此刻（访客摆的、演到一半的）样子走回去。
 * 正文或标签对不上（访客打过字、演示打到一半）时压一层薄暮，按记下的重新挂一台，再揭开。
 */
async function restoreDesk(state: DeskSnapshot, signal: AbortSignal): Promise<void> {
    tidy();
    handoff.value = false;
    ring.value = null;
    const live = desk.value;
    if (live !== null && (await live.restoreTo(state))) {
        await wait(480, signal);
        return;
    }
    veil.value = true;
    await wait(240, signal);
    await remount(state);
    veil.value = false;
    await wait(260, signal);
}

async function captureDesk(): Promise<DeskSnapshot> {
    const saved = await desk.value?.snapshotSaved();
    if (saved === undefined) throw new Error("工作台不在，记不下样子");
    return saved;
}

/** 舞台过半在视口里（滚走一半就算离开）。 */
const inView = ref(true);
/**
 * 活书桌此刻真正留在前景舞台上：统一 Sticky 舞台下 `.hs-stage` 在 01/02/03 幕全程钉在视口里（`inView` 恒为真），
 * 所以必须叠加 `deskExit < 0.04`，滚离活书桌的一瞬间立即判定离台——立刻停演并彻底收起 body 下所有 popover/菜单。
 */
const deskOnStage = computed(() => inView.value && (!useMasterStage.value || deskExit.value < 0.04));
/**
 * 哪一幕在台上、能演：0 是正在换幕（落印或回退走完之前两幕都停着）。滚动越过分界时，换幕的监听（`queueSwitch`）在同一次刷新里先置 0，
 * 换完才置成新的一幕。两幕的“在不在台上”只看它，不直接看 `act`：直接看的话，滚回去的那一下这一幕的监听可能先于换幕的监听跑，
 * 看到“幕对上了、还没开始换”，就在另一幕的工作台上抢先接着演了一下（第 13 轮探针看到的）。
 */
const live = ref<0 | ActId>(props.start === "act-two" || props.start === "act-four" ? 0 : initialAct);
const switching = computed(() => live.value === 0);
/** 眉题与章节条显不显：换剧目时先收起，落印或揭幕时换上新的再显出来。 */
const captionsReady = ref(props.start !== "act-two" && props.start !== "act-four");
/** 宽屏首落地是否完成落印：落完后当前活书桌剧目才开演。 */
const arrived = ref(false);

let dismissFrame = 0;
function dismissDeskOverlays(): void {
    hidePointer();
    tidy();
    desk.value?.dismissOverlays();
    if (dismissFrame !== 0) cancelAnimationFrame(dismissFrame);
    dismissFrame = requestAnimationFrame(() => {
        dismissFrame = 0;
        if (!deskOnStage.value || !arrived.value) {
            hidePointer();
            desk.value?.dismissOverlays();
        }
    });
}

watch([deskOnStage, arrived], ([on, ready]) => {
    if (!on || !ready) dismissDeskOverlays();
});
/** 第 18 轮（方案 A）：主滚动路径的单幕精剪「高光导览」（5 拍，~35–40 秒）。 */
const BEAT_STEPS_CURATED: readonly StagedBeat[] = [
    {
        copy: BEATS_CURATED.split,
        nominal: 7200,
        async play(signal) {
            await whenReadyToPlay(signal);
            captionTitle.value = ACT_CURATED.number;
            caption.value = ACT_CURATED.title;
            await wait(1100, signal);
            say(BEATS_CURATED.split, "opening");
            await typeKnockNow(signal);
            illuminate([{rect: desk.value?.target("chapter-one-tab") ?? null, mark: "corners"}, {rect: rightHalf(desk.value?.target("first-editor-body") ?? null)}]);
            await wait(800, signal);
            if (!(await drag("chapter-one-tab", chapterOneDrop, signal, {via: chapterOneVia, before: darken}))) desk.value?.splitRight("chapterOne");
            darken();
            await revealChapterOneEnd(signal);
            say(BEATS_CURATED.split, "middle");
            await markNow(signal);
            await wait(300, signal);
            await tap(() => desk.value?.commentMarker() ?? null, signal);
            illuminate(KNOCK_ECHOES.flatMap((text) => (desk.value?.textRects(text) ?? []).map((rect) => ({rect, mark: "underline" as const}))));
            conclude(BEATS_CURATED.split);
            await wait(1800, signal);
            darken();
        },
        async settle(signal) {
            await typeKnockNow(signal);
            desk.value?.splitRight("chapterOne");
            await revealChapterOneEnd(signal);
            await markNow(signal);
        },
    },
    {
        copy: BEATS_CURATED.chinese,
        nominal: 7800,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS_CURATED.chinese, "opening");
            desk.value?.setAuxiliaryHidden(true);
            desk.value?.openPath(CHAPTER_FIVE_PATH);
            await wait(500, signal);
            await calloutBySlash(signal);
            await wait(450, signal);
            say(BEATS_CURATED.chinese, "middle");
            await rubyBySelection(signal);
            conclude(BEATS_CURATED.chinese);
            illuminate([{rect: desk.value?.calloutRect() ?? null, mark: "corners"}, {rect: desk.value?.rubyRect(ACT_TWO_SCRIPT.ruby.base) ?? null, mark: "corners"}]);
            await wait(1600, signal);
            darken();
        },
        async settle(signal) {
            desk.value?.setAuxiliaryHidden(true);
            desk.value?.openPath(CHAPTER_FIVE_PATH);
            await calloutNow(signal);
            rubyNow();
        },
    },
    {
        copy: BEATS_CURATED.lore,
        nominal: 7600,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS_CURATED.lore, "opening");
            await pasteEngraving(true, signal);
            await wait(450, signal);
            await tap(() => desk.value?.explorerRow("插图") ?? null, signal);
            await until(imageFileRow, 1000, signal);
            linkNow();
            say(BEATS_CURATED.lore, "middle");
            await wait(450, signal);
            if (!(await drag("alice-tab", floatDrop, signal, {hold: 360, via: floatVia}))) desk.value?.floatAlice();
            await shrinkAlice(signal);
            conclude(BEATS_CURATED.lore);
            illuminate([{rect: desk.value?.target("alice-float") ?? null, mark: "corners"}, {rect: within(desk.value?.imageRect(), editorBody()), mark: "corners"}]);
            await wait(1600, signal);
            darken();
        },
        async settle(signal) {
            await pasteEngraving(false, signal);
            linkNow();
            desk.value?.floatAlice();
        },
    },
    {
        copy: BEATS_CURATED.source,
        nominal: 6800,
        async play(signal) {
            await whenReadyToPlay(signal);
            await desk.value?.closeAliceFloat();
            desk.value?.reopen("markdown");
            say(BEATS_CURATED.source, "opening");
            await wait(700, signal);
            await openSourceByTabMenu(signal);
            await wait(500, signal);
            illuminate([{rect: editorBody()}]);
            for (const [index, rect] of sourceLineRects().entries()) {
                actMarks.value = [...actMarks.value, {id: `curated-src-${String(index)}`, kind: "underline", rect: rectToStage(rect)}];
                await wait(240, signal);
            }
            conclude(BEATS_CURATED.source);
            await wait(1400, signal);
            actMarks.value = [];
            darken();
        },
        async settle(signal) {
            await desk.value?.closeAliceFloat();
            await openSource(signal);
        },
    },
    {
        copy: BEATS_CURATED.memory,
        nominal: 6200,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS_CURATED.memory, "opening");
            const wasNight = night.value;
            await wait(600, signal);
            night.value = !wasNight;
            await wait(1100, signal);
            night.value = wasNight;
            await wait(500, signal);
            lightsOut.value = true;
            await wait(700, signal);
            const saved = (await desk.value?.snapshotSaved()) ?? null;
            await remount(saved);
            await wait(500, signal);
            lightsOut.value = false;
            await wait(500, signal);
            conclude(BEATS_CURATED.memory);
            await wait(1400, signal);
            hidePointer();
        },
        settle: async () => undefined,
    },
];

const actCurated = useStagedAct<DeskSnapshot>({
    name: "高光导览",
    beats: BEAT_STEPS_CURATED,
    wide,
    reduced,
    narrowMs: NARROW_MS,
    onStage: () => live.value === "curated" && deskOnStage.value && (wide.value ? arrived.value : dive.value >= 0.3),
    hooks: {
        prepare: () => {
            handoff.value = false;
            ring.value = null;
        },
        rest: (beat, how, last) => {
            const copy = BEAT_STEPS_CURATED[beat]?.copy ?? null;
            if (copy !== null && how !== "played") say(copy, "closing");
            if (last) releaseFocus();
        },
        capture: captureDesk,
        restore: restoreDesk,
        tidy,
        idle: hidePointer,
        narrow: (beat, signal) => narrowPlay(BEAT_STEPS_CURATED, beat, signal),
    },
});

const actOne = useStagedAct<DeskSnapshot>({
    name: "第一幕",
    beats: BEAT_STEPS,
    wide,
    reduced,
    narrowMs: NARROW_MS,
    onStage: () => live.value === "act-one" && deskOnStage.value && (wide.value ? arrived.value : dive.value >= 0.3),
    hooks: {
        prepare: () => {
            handoff.value = false;
            ring.value = null;
        },
        rest: (beat, how, last) => {
            if (last) {
                settleHandoff();
                return;
            }
            const copy = BEAT_STEPS[beat]?.copy ?? null;
            if (copy !== null && how !== "played") say(copy, "closing");
        },
        capture: captureDesk,
        restore: restoreDesk,
        tidy,
        idle: hidePointer,
        narrow: (beat, signal) => narrowPlay(BEAT_STEPS, beat, signal),
    },
});
// ── 第二幕：为中文长篇做的编辑器（第 13 轮；现收纳在台内黄铜剧目签中按需原地切换） ──

/** 换幕的落印此刻的样子（`ActSeal`）。 */
const seal = ref<"off" | "drawing" | "docked">("off");
const sealAct = ref<ActId>(initialAct);
/** 正在放的初次落地落印（`landDesk`）：拉回首屏或换剧目时打断它。 */
let landingRun: AbortController | null = null;
/** 章节条重挂一遍（换 key）：落地或换剧目时依次浮上来。 */
const railKey = ref(0);
/** 灰塔的剖面版画画成的 PNG：第一次粘贴时才画，之后用同一份。 */
let engraving: Promise<Blob> | null = null;
const engravingImage = (): Promise<Blob> => (engraving ??= engravingPng());

/** 一个字一个字地打（正文或输入框里），标点处停得久一些。焦点跑了、打不进去就停，返回 false。 */
async function typeSlowly(text: string, where: "editor" | "field", signal: AbortSignal): Promise<boolean> {
    for (const char of text) {
        if (desk.value?.type(char, where) !== true) return false;
        await wait("，。：“”".includes(char) ? 320 : 80 + Math.round(Math.random() * 60), signal);
    }
    return true;
}

/** 光标放到这一句所在那一段的末尾（选中再收到末尾；编辑器在选中时就读过了选区）。这句不在桌上时返回 false。 */
function caretAfter(text: string): boolean {
    if (desk.value?.selectText(text) === null) return false;
    desk.value?.collapseSelection();
    return true;
}

/** 指针挪到这一句末尾的右下方停着（不压在要打的字上），像有人点进去接着写。 */
async function reachAfter(text: string, signal: AbortSignal): Promise<void> {
    const line = desk.value?.textRects(text).at(-1) ?? null;
    if (line !== null) await reach({x: line.right + 56, y: line.bottom + 26}, signal);
}

/** 第一个编辑组的正文那一块（第二幕只有一组）：键帽摆在它的右下角，亮处不出它。 */
const editorBody = (): DOMRectReadOnly | null => desk.value?.target("first-editor-body") ?? null;

/** 亮处不出编辑区：图比正文的视口高、还在往里滚时，只照看得见的那一截。完全在外面时为 null。 */
function within(rect: DOMRectReadOnly | null | undefined, bounds: DOMRectReadOnly | null): DOMRectReadOnly | null {
    if (rect === null || rect === undefined) return null;
    if (bounds === null) return rect;
    const left = Math.max(rect.left, bounds.left);
    const top = Math.max(rect.top, bounds.top);
    const right = Math.min(rect.right, bounds.right);
    const bottom = Math.min(rect.bottom, bounds.bottom);
    return right - left < 2 || bottom - top < 2 ? null : new DOMRectReadOnly(left, top, right - left, bottom - top);
}

/** 两块合成一块（新标签连同它下面那一页的正文）。 */
function union(a: DOMRectReadOnly | null, b: DOMRectReadOnly | null): DOMRectReadOnly | null {
    if (a === null) return b;
    if (b === null) return a;
    const left = Math.min(a.left, b.left);
    const top = Math.min(a.top, b.top);
    return new DOMRectReadOnly(left, top, Math.max(a.right, b.right) - left, Math.max(a.bottom, b.bottom) - top);
}

/** Ctrl 点一下（链接）：指针滑过去，编辑区右下角亮出按住的 Ctrl，再按下松开，松开后键帽收起。量不到了返回 false。 */
async function ctrlTap(measure: () => DOMRectReadOnly | null, signal: AbortSignal): Promise<boolean> {
    const first = measure();
    if (first === null) return false;
    await reach(centerOf(first), signal);
    showKeys(["Ctrl"], null);
    await wait(460, signal);
    const rect = measure();
    if (rect === null) {
        hideKeys();
        return false;
    }
    const point = centerOf(rect);
    placePointer(point);
    pointerPressed.value = true;
    ripple(point);
    hand()?.click(point, {ctrl: true});
    await wait(160, signal);
    pointerPressed.value = false;
    await wait(320, signal);
    hideKeys();
    return true;
}

/**
 * 提示块里那一句：三段依次打，进出中间那段各按一次 Ctrl+B（键帽亮一下）。`slowly` 为假时一段一段打（快进），也不亮键帽；
 * 快进时每一步之间也让编辑器过两帧：同步地连着按键、打字，粗体没落上（第 13 轮少动效连播实测）。
 */
async function typeCallout(slowly: boolean, signal: AbortSignal): Promise<void> {
    for (const [index, piece] of ACT_TWO_SCRIPT.callout.entries()) {
        if (index > 0) {
            if (slowly) showKeys(["Ctrl", "B"], 700);
            desk.value?.press("b", {ctrl: true});
            await (slowly ? wait(240, signal) : frames(2));
        }
        if (slowly) await typeSlowly(piece, "editor", signal);
        else {
            desk.value?.type(piece);
            await frames(2);
        }
    }
}

/** 不演：章名下面另起一段、直接插提示块、打那一句。 */
async function calloutNow(signal: AbortSignal): Promise<void> {
    if (desk.value?.shows(ACT_TWO_SCRIPT.callout[0]) === true) return;
    if (!caretAfter(ACT_TWO_SCRIPT.heading)) return;
    desk.value?.press("Enter");
    desk.value?.editNow("callout");
    await typeCallout(false, signal);
}

/**
 * 中文规矩的上半拍：章名下面另起一段，行首打顿号叫出斜杠菜单，按拼音首字母筛出“提示块”，回车插进去，在里面打一句。拼音库在第一次
 * 打开菜单时才加载：先停一会儿再打查询；筛不出（库还没好）就删掉查询改打中文名。菜单没出来时删掉顿号，直接插（同一个编辑动作）。
 * 菜单开着时照亮正在写的这一段与菜单，插进来以后两块亮处一起收紧到提示块上、标四角（@designer 第 12 轮）。
 */
async function calloutBySlash(signal: AbortSignal): Promise<void> {
    if (desk.value?.shows(ACT_TWO_SCRIPT.callout[0]) === true) return;
    await reachAfter(ACT_TWO_SCRIPT.heading, signal);
    if (!caretAfter(ACT_TWO_SCRIPT.heading)) return;
    await wait(300, signal);
    desk.value?.press("Enter");
    await wait(450, signal);
    desk.value?.type("、");
    if ((await until(() => desk.value?.slashActive() ?? null, 1200, signal)) === null) {
        desk.value?.press("Backspace");
        desk.value?.editNow("callout");
        await typeCallout(true, signal);
        return;
    }
    follow(() => [{rect: desk.value?.caretBlock() ?? null}, {rect: desk.value?.slashMenuRect() ?? null}]);
    await wait(1000, signal);
    await typeSlowly(ACT_TWO_SCRIPT.slashQuery, "editor", signal);
    const item = (): true | null => (desk.value?.slashActive() === ACT_TWO_SCRIPT.slashItem ? true : null);
    if ((await until(item, 1400, signal)) === null) {
        for (let index = 0; index < ACT_TWO_SCRIPT.slashQuery.length; index += 1) desk.value?.press("Backspace");
        await typeSlowly(ACT_TWO_SCRIPT.slashItem, "editor", signal);
        await until(item, 1000, signal);
    }
    await wait(500, signal);
    desk.value?.press("Enter");
    // 两块亮处一起挪到提示块上：块数不变，幕是收紧过去的，不是淡开再换一处落光。
    const callout = (): DOMRectReadOnly | null => desk.value?.calloutRect() ?? null;
    follow(() => [{rect: callout(), mark: "corners"}, {rect: callout()}]);
    await wait(600, signal);
    await typeCallout(true, signal);
}

/** 不演：选中“霜港”、直接注音。 */
function rubyNow(): void {
    const {base, text} = ACT_TWO_SCRIPT.ruby;
    if (desk.value?.rubied(base) === true || desk.value?.selectText(base) === null) return;
    desk.value?.editNow("ruby", {text});
    desk.value?.collapseSelection();
}

/**
 * 中文规矩的下半拍：拖选“霜港”，点选区菜单上的“注音”，在卡片里打读音、回车。菜单或卡片没出来时直接执行同一个编辑动作。
 * 菜单出来以后，亮处从提示块挪到这一段与菜单（之后是卡片）上。
 */
async function rubyBySelection(signal: AbortSignal): Promise<void> {
    const {base, text} = ACT_TWO_SCRIPT.ruby;
    if (desk.value?.rubied(base) === true) return;
    if (!(await sweepSelect(base, signal))) return;
    follow(() => [{rect: desk.value?.blockRect(base) ?? null}, {rect: desk.value?.promptRect() ?? desk.value?.selectionMenuRect() ?? null}]);
    await until(() => desk.value?.menuButton("ruby") ?? null, 1400, signal);
    await wait(300, signal);
    const opened = (await tap(() => desk.value?.menuButton("ruby") ?? null, signal)) && (await until(() => (desk.value?.promptOpen() === true ? true : null), 1400, signal)) !== null;
    if (opened) {
        await wait(380, signal);
        await typeSlowly(text, "field", signal);
        await wait(420, signal);
        desk.value?.press("Enter");
        await wait(300, signal);
    }
    desk.value?.collapseSelection();
    rubyNow();
}

/**
 * 插图：剖面图贴在“摊在桌上”那一段后面，另起一段贴（图自己占一段）。`animate` 为假时不挪指针（快进）。演的时候先照亮图要落的
 * 那一段，按 Ctrl+V；上传的那一会儿正文里是“正在上传 1 张图片”，之后长成整张图，亮处跟着它；图出来以后整张滚进视口。
 */
async function pasteEngraving(animate: boolean, signal: AbortSignal): Promise<void> {
    if (desk.value?.imageRect() != null) return;
    const image = await engravingImage();
    if (animate) await reachAfter(ACT_TWO_SCRIPT.imageAfter, signal);
    if (!caretAfter(ACT_TWO_SCRIPT.imageAfter)) return;
    if (animate) await wait(300, signal);
    desk.value?.press("Enter");
    if (animate) {
        await wait(160, signal);
        follow(() => [{rect: desk.value?.caretBlock() ?? null}]);
        await wait(700, signal);
        showKeys(["Ctrl", "V"]);
        pointerPressed.value = true;
        ripple(pointerAt);
    }
    desk.value?.pasteImage(image);
    if (animate) {
        await wait(160, signal);
        pointerPressed.value = false;
        follow(() => [{rect: within(desk.value?.uploadingRect() ?? desk.value?.imageRect(), editorBody())}]);
    }
    if ((await until(() => desk.value?.imageRect() ?? null, 4000, signal)) !== null && animate) desk.value?.revealImage();
}

/** 作品树里存下的那张图那一行（“插图”展开以后才有）。 */
function imageFileRow(): DOMRectReadOnly | null {
    const name = desk.value?.lastImageName() ?? null;
    return name === null ? null : (desk.value?.explorerRow(name) ?? null);
}

/** 图与作品树里存下的那个文件同时亮着，文件名上标小四角，中间一道细虚金线连着（@designer 第 12 轮）。 */
function lightImageAndFile(): void {
    const image = within(desk.value?.imageRect(), editorBody());
    const file = imageFileRow();
    illuminate([{rect: image, mark: "corners"}, {rect: file}]);
    actMarks.value = image === null || file === null ? [] : [
        {id: "image-file", kind: "corners", rect: rectToStage(file), small: true},
        {id: "image-thread", kind: "thread", rect: rectToStage(file), to: rectToStage(image)},
    ];
}

/**
 * 章节属性：展开面板，状态改成修改中，出场添上守门人，收起。`animate` 为假时不经指针（快进）；快进时回车以后也让面板过两帧
 * 再改下一项：同步地接着改，出场没添上（第 13 轮少动效连播实测）。
 */
async function editProperties(animate: boolean, signal: AbortSignal): Promise<void> {
    const {status, cast} = ACT_TWO_SCRIPT;
    if (animate) {
        await tap(() => desk.value?.propertiesToggle() ?? null, signal);
        await until(() => (desk.value?.propertiesOpen() === true ? true : null), 1000, signal);
        await wait(900, signal);
        say(BEATS_TWO.props, "middle");
        await wait(900, signal);
    }
    desk.value?.setPropertiesOpen(true);
    // 展开以后属性那几行下一次更新才画出来。
    await until(() => desk.value?.propertyField(status.name) ?? null, 1000, signal);
    for (const field of [status, cast]) {
        if (animate) await tap(() => desk.value?.propertyField(field.name) ?? null, signal);
        if (desk.value?.focusProperty(field.name) !== true) continue;
        if (animate) {
            await wait(300, signal);
            await typeSlowly(field.value, "field", signal);
            await wait(380, signal);
        } else desk.value?.type(field.value, "field");
        desk.value?.press("Enter");
        await (animate ? wait(600, signal) : frames(2));
    }
    if (animate) await tap(() => desk.value?.propertiesToggle() ?? null, signal);
    desk.value?.setPropertiesOpen(false);
}

/** 不演：选中“灰塔”、直接加链接。 */
function linkNow(): void {
    const {text, href} = ACT_TWO_SCRIPT.link;
    if (desk.value?.linkRect(text) != null || desk.value?.selectText(text) === null) return;
    desk.value?.editNow("link", {href});
    desk.value?.collapseSelection();
}

/**
 * 链到设定：拖选“灰塔”，按 Ctrl+K 叫出链接卡片，把地址贴进去、回车。产品的链接卡片新建时是空的，也不按名字搜作品里的文件
 * （markdown-editing.md 的“不做”：链接卡片只填地址），所以地址是贴进去的，一次到位，不逐字敲（@designer 第 12 轮：别演手敲路径，
 * 路径留到第五拍）。卡片没出来时直接执行同一个编辑动作。卡片开着时照亮这个词与卡片。
 */
async function linkBySelection(signal: AbortSignal): Promise<void> {
    const {text, href} = ACT_TWO_SCRIPT.link;
    if (desk.value?.linkRect(text) != null) return;
    if (!(await sweepSelect(text, signal))) return;
    await wait(400, signal);
    showKeys(["Ctrl", "K"]);
    desk.value?.press("k", {ctrl: true});
    if ((await until(() => (desk.value?.promptOpen() === true ? true : null), 1400, signal)) !== null) {
        follow(() => [{rect: desk.value?.textRects(text)[0] ?? null, mark: "underline"}, {rect: desk.value?.promptRect() ?? null}]);
        await wait(800, signal);
        showKeys(["Ctrl", "V"]);
        desk.value?.type(href, "field");
        await wait(1000, signal);
        desk.value?.press("Enter");
        await wait(300, signal);
    }
    desk.value?.collapseSelection();
    linkNow();
}

/** 用源码编辑器重新打开第五章（快进或兜底）。 */
async function openSource(signal: AbortSignal): Promise<void> {
    if (desk.value?.sourceReady() === true) return;
    desk.value?.openPath(CHAPTER_FIVE_PATH);
    desk.value?.reopen("source");
    await until(() => (desk.value?.sourceReady() === true ? true : null), 5000, signal);
}

/** 真实演一遍 t07 的标签右键菜单：右击第五章标签 → 点「用其它编辑器重新打开」→ 在真实 QuickPick 里点「源码编辑器」。 */
async function openSourceByTabMenu(signal: AbortSignal): Promise<void> {
    if (desk.value?.sourceReady() === true) return;
    desk.value?.openPath(CHAPTER_FIVE_PATH);
    const tab = desk.value?.tabRect("第五章 第四下") ?? null;
    if (tab !== null) {
        const pt = centerOf(tab);
        await reach(pt, signal);
        await wait(160, signal);
        pointerPressed.value = true;
        ripple(pt);
        hand()?.rightClick(pt);
        await wait(140, signal);
        pointerPressed.value = false;
        const menuItem = await until(() => desk.value?.contextMenuItem("用其它编辑器重新打开") ?? null, 1200, signal);
        if (menuItem !== null) {
            await wait(320, signal);
            await tap(() => desk.value?.contextMenuItem("用其它编辑器重新打开") ?? null, signal);
            const option = await until(() => desk.value?.quickPickOption("源码编辑器") ?? null, 1400, signal);
            if (option !== null) {
                await wait(360, signal);
                await tap(() => desk.value?.quickPickOption("源码编辑器") ?? null, signal);
            }
        }
    }
    await openSource(signal);
}
/**
 * 原文里要描金的几行：属性、提示块（标记那一行与写着伏笔的那一行）、链接、插图、注音。按这一行里一定有的字找：图与链接的地址
 * 在原文里可能被编码，找 `![` 与链接的方括号。
 */
const SOURCE_LINES = [`${ACT_TWO_SCRIPT.status.name}: ${ACT_TWO_SCRIPT.status.value}`, "[!NOTE]", "伏笔", `[${ACT_TWO_SCRIPT.link.text}](`, "![", ACT_TWO_SCRIPT.ruby.text];

/** 那几行此刻的位置，从上到下（Monaco 只画视口里的行，滚出去的不在）。 */
function sourceLineRects(): DOMRect[] {
    return SOURCE_LINES.flatMap((text) => desk.value?.sourceRects(text) ?? []).sort((a, b) => a.top - b.top);
}

/**
 * 第二幕的五拍与交给访客（第 13 轮，脚本照 @designer 第 12 轮）：都在第五章上，演示走产品自己的入口（`desk-editing.ts`），
 * 菜单或卡片没出来时直接执行同一个编辑动作，结果一样。每一拍照亮讲的那一块（四角、下划线、细线），快捷键在编辑区右下角亮键帽。
 * 标称时长量自第 13 轮在开发服务上连播的一遍（还是原文那一拍含源码编辑器第一次加载的约 4 秒，开发服务上慢）。
 */
const BEAT_STEPS_TWO: readonly StagedBeat[] = [
    {
        copy: BEATS_TWO.chinese,
        nominal: 17500,
        async play(signal) {
            await whenReadyToPlay(signal);
            captionTitle.value = ACT_TWO.number;
            caption.value = ACT_TWO.title;
            await wait(1600, signal);
            say(BEATS_TWO.chinese, "opening");
            await wait(1000, signal);
            await calloutBySlash(signal);
            await wait(700, signal);
            say(BEATS_TWO.chinese, "middle");
            await wait(900, signal);
            await rubyBySelection(signal);
            await wait(500, signal);
            conclude(BEATS_TWO.chinese);
            // 四角收紧到提示块与注了音的“霜港”上。
            illuminate([{rect: desk.value?.calloutRect() ?? null, mark: "corners"}, {rect: desk.value?.rubyRect(ACT_TWO_SCRIPT.ruby.base) ?? null, mark: "corners"}]);
            await wait(2400, signal);
            darken();
        },
        async settle(signal) {
            await calloutNow(signal);
            rubyNow();
        },
    },
    {
        copy: BEATS_TWO.image,
        nominal: 6000,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS_TWO.image, "opening");
            await wait(1200, signal);
            await pasteEngraving(true, signal);
            await wait(700, signal);
            // 作品树里多了“插图”：点开它，存下的那张图就在里面。
            await tap(() => desk.value?.explorerRow("插图") ?? null, signal);
            await until(imageFileRow, 1200, signal);
            await wait(300, signal);
            conclude(BEATS_TWO.image);
            lightImageAndFile();
            await wait(2600, signal);
            darken();
            actMarks.value = [];
        },
        settle: (signal) => pasteEngraving(false, signal),
    },
    {
        copy: BEATS_TWO.props,
        nominal: 10400,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS_TWO.props, "opening");
            desk.value?.revealProperties();
            // 亮处跟着属性面板：展开时四角拉开，收起时缩回那一行摘要。
            follow(() => [{rect: desk.value?.propertiesRect() ?? null, mark: "corners"}]);
            await wait(1100, signal);
            await editProperties(true, signal);
            await wait(500, signal);
            conclude(BEATS_TWO.props);
            await wait(2400, signal);
            darken();
        },
        settle: (signal) => editProperties(false, signal),
    },
    {
        copy: BEATS_TWO.link,
        nominal: 7500,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS_TWO.link, "opening");
            await wait(1100, signal);
            await linkBySelection(signal);
            darken();
            await wait(600, signal);
            // 按住 Ctrl 点链接，灰塔那一页在新标签里翻开：亮处扩到新标签连同那一页的正文，标签上标小四角。
            if (!(await ctrlTap(() => desk.value?.linkRect(ACT_TWO_SCRIPT.link.text) ?? null, signal))) desk.value?.openPath(GRAY_TOWER_PATH);
            const tab = await until(() => desk.value?.tabRect("灰塔.md") ?? null, 1500, signal);
            await wait(300, signal);
            conclude(BEATS_TWO.link);
            illuminate([{rect: union(tab, editorBody())}]);
            if (tab !== null) actMarks.value = [{id: "gray-tower-tab", kind: "corners", rect: rectToStage(tab), small: true}];
            await wait(2200, signal);
            darken();
            actMarks.value = [];
            // 看过一会儿切回第五章。
            await wait(300, signal);
            await tap(() => desk.value?.tabRect("第五章 第四下") ?? null, signal);
            await wait(500, signal);
        },
        async settle() {
            linkNow();
            desk.value?.openPath(GRAY_TOWER_PATH);
            desk.value?.openPath(CHAPTER_FIVE_PATH);
        },
    },
    {
        copy: BEATS_TWO.file,
        nominal: 8800,
        async play(signal) {
            await whenReadyToPlay(signal);
            // 被打断时可能停在原文里：从富文本起演。
            desk.value?.reopen("markdown");
            say(BEATS_TWO.file, "opening");
            await wait(800, signal);
            await openSourceByTabMenu(signal);
            await wait(600, signal);
            // 放开整片编辑区，原文里那几行自上而下依次描金，齐亮一会儿。
            illuminate([{rect: editorBody()}]);
            for (const [index, rect] of sourceLineRects().entries()) {
                actMarks.value = [...actMarks.value, {id: `source-${String(index)}`, kind: "underline", rect: rectToStage(rect)}];
                await wait(340, signal);
            }
            conclude(BEATS_TWO.file);
            await wait(1600, signal);
            actMarks.value = [];
            darken();
        },
        settle: openSource,
    },
];

const actTwo = useStagedAct<DeskSnapshot>({
    name: "第二幕",
    beats: BEAT_STEPS_TWO,
    wide,
    reduced,
    narrowMs: NARROW_MS,
    onStage: () => live.value === "act-two" && deskOnStage.value && (wide.value ? arrived.value : dive.value >= 0.3),
    hooks: {
        prepare: () => {
            ring.value = null;
        },
        // 第二幕不交给访客（第 13 轮的答复：“不要有用户做不出来的操作，最后那个你来做环节删掉”），演完停在最后一拍的结论上；
        // 焦点照样从工作台里拿出来（`releaseFocus`）。
        rest: (beat, how, last) => {
            const copy = BEAT_STEPS_TWO[beat]?.copy ?? null;
            if (copy !== null && how !== "played") say(copy, "closing");
            if (last) releaseFocus();
        },
        capture: captureDesk,
        restore: restoreDesk,
        tidy,
        idle: hidePointer,
        narrow: (beat, signal) => narrowPlay(BEAT_STEPS_TWO, beat, signal),
    },
});

// ── 第四幕：桌边懂分寸的搭档（第 17 轮，开发者在 v16 上定照脚本做原型） ──

/** 等星璃流排完再滚到底部：每推一条消息、卡片或分隔线都让最新内容稳稳留在视口里。 */
async function settleLyraBottom(): Promise<void> {
    await nextTick();
    desk.value?.lyraScrollBottom();
    await frames(2);
    desk.value?.lyraScrollBottom();
}

/** 把左栏第五章的新两句与右栏落定的 `edit` 行（含“放行：你批准的”或改动摘要）双亮并连一道从右指向左的细金线（拍 3 高光）。 */
function lightApprovedEdit(): void {
    const editCard = desk.value?.lyraToolCard(ACT_FOUR_EDIT_INV) ?? desk.value?.lyraToolCard("第五章") ?? desk.value?.lyraToolCard("改动了") ?? null;
    const lines = desk.value?.textRects(ACT_FOUR_APPEND) ?? [];
    const joined = lines.reduce<DOMRectReadOnly | null>((acc, rect) => union(acc, rect), null);
    illuminate([{rect: editCard}, {rect: joined}]);
    const marks: GildedMark[] = [];
    if (editCard !== null) marks.push({id: "a4-edit-card", kind: "corners", rect: rectToStage(editCard), small: true});
    for (const [index, line] of lines.entries()) marks.push({id: `a4-edit-line-${String(index)}`, kind: "underline", rect: rectToStage(line)});
    if (editCard !== null && joined !== null) marks.push({id: "a4-edit-thread", kind: "thread", rect: rectToStage(editCard), to: rectToStage(joined)});
    actMarks.value = marks;
}

const BEAT_STEPS_FOUR: readonly StagedBeat[] = [
    {
        copy: BEATS_FOUR.research,
        nominal: 8200,
        async play(signal) {
            await whenReadyToPlay(signal);
            captionTitle.value = ACT_FOUR.number;
            caption.value = ACT_FOUR.title;
            await wait(1400, signal);
            say(BEATS_FOUR.research, "opening");
            // 先用小四角点出底部的“讨论”模式（只读不改）。
            const modeRect = desk.value?.lyraModeButton() ?? null;
            illuminate([{rect: modeRect}]);
            actMarks.value = modeRect === null ? [] : [{id: "a4-mode-discuss", kind: "corners", rect: rectToStage(modeRect), small: true}];
            await wait(1400, signal);
            actMarks.value = [];
            // 发出查证请求，先派临时帮手子代理翻前五章（卡片实时跳动）。
            desk.value?.lyraSetState({
                ...ACT_FOUR_START_STATE,
                messages: [...ACT_FOUR_HISTORY, ACT_FOUR_RESEARCH_ASK, researchToolsMessage(false, "none")],
                subagents: researchSubagentTree("step1"),
                activeCalls: [ACT_FOUR_SUBAGENT_INV],
                runStatus: "running",
            });
            await settleLyraBottom();
            const subCard = await until(() => desk.value?.lyraSubagentCard() ?? null, 1400, signal);
            illuminate([{rect: subCard, mark: "corners"}]);
            await wait(1100, signal);
            // 子代理进到第三章，错开弹出网页搜索查石灯塔螺旋梯（避免双卡同时跳动）。
            say(BEATS_FOUR.research, "middle");
            desk.value?.lyraPatchState({
                messages: [...ACT_FOUR_HISTORY, ACT_FOUR_RESEARCH_ASK, researchToolsMessage(false, "running")],
                subagents: researchSubagentTree("step2"),
                activeCalls: [ACT_FOUR_SUBAGENT_INV, ACT_FOUR_WEB_INV],
            });
            await settleLyraBottom();
            await wait(1100, signal);
            // 两路齐齐落定，附总结回复。
            desk.value?.lyraPatchState({
                messages: [...ACT_FOUR_HISTORY, ACT_FOUR_RESEARCH_ASK, researchToolsMessage(true, "done"), ACT_FOUR_RESEARCH_REPLY],
                subagents: researchSubagentTree("done"),
                activeCalls: [ACT_FOUR_SUBAGENT_INV],
                runStatus: "idle",
            });
            await settleLyraBottom();
            // 逐层展开搜索链条（含网页搜索行，修第四幕第 5 类 bug），让子代理完成卡与网页搜索结果并立在眼前。
            await desk.value?.lyraExpandLatest("搜索");
            await settleLyraBottom();
            conclude(BEATS_FOUR.research);
            const doneSub = desk.value?.lyraSubagentCard() ?? null;
            const webCard = desk.value?.lyraToolCard(ACT_FOUR_WEB_INV) ?? desk.value?.lyraToolCard("石灯塔") ?? desk.value?.lyraToolCard("搜索") ?? null;
            const entry = desk.value?.lyraSubagentsEntry() ?? null;
            illuminate([{rect: union(doneSub, webCard), mark: "corners"}, {rect: entry}]);
            actMarks.value = entry === null ? [] : [{id: "a4-sa-entry", kind: "corners", rect: rectToStage(entry), small: true}];
            // 指针挪回安全留白处，不挡在触发器文字上（修第四幕第 5 类 bug）。
            const body = editorBody();
            if (body !== null) await reach({x: body.left + body.width * 0.55, y: body.bottom - 90}, signal);
            await wait(2400, signal);
            actMarks.value = [];
            darken();
        },
        async settle() {
            desk.value?.lyraSetState({
                ...ACT_FOUR_START_STATE,
                messages: [...ACT_FOUR_HISTORY, ACT_FOUR_RESEARCH_ASK, researchToolsMessage(true, "done"), ACT_FOUR_RESEARCH_REPLY],
                subagents: researchSubagentTree("done"),
                activeCalls: [ACT_FOUR_SUBAGENT_INV],
                runStatus: "idle",
            });
            await settleLyraBottom();
        },
    },
    {
        copy: BEATS_FOUR.plan,
        nominal: 9000,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS_FOUR.plan, "opening");
            const modeRect = desk.value?.lyraModeButton() ?? null;
            illuminate([{rect: modeRect}]);
            actMarks.value = modeRect === null ? [] : [{id: "a4-mode-switch", kind: "corners", rect: rectToStage(modeRect), small: true}];
            await wait(800, signal);
            // 指针点一次模式开关，直接切到“计划”避免讨论→普通→计划双点闪烁“普通”（修第四幕第 5 类 bug）。
            if (modeRect !== null) {
                await reach(centerOf(modeRect), signal);
                await wait(140, signal);
                pointerPressed.value = true;
                ripple(centerOf(modeRect));
                desk.value?.lyraPatchState({mode: "plan"});
                await wait(160, signal);
                pointerPressed.value = false;
            } else desk.value?.lyraPatchState({mode: "plan"});
            actMarks.value = [];
            darken();
            await wait(450, signal);
            // 发出拟提纲请求，星璃交出真实计划卡片（AgentModeSwitchWizard）。
            desk.value?.lyraPost(ACT_FOUR_PLAN_ASK);
            desk.value?.lyraPatchState({pendingInputs: [ACT_FOUR_PLAN_PENDING], runStatus: "waiting"});
            await settleLyraBottom();
            const dock = await until(() => desk.value?.lyraDock() ?? null, 1400, signal);
            illuminate([{rect: dock, mark: "corners"}]);
            await wait(1600, signal);
            // 真的点“批准并进入普通模式”按钮。
            await tap(() => desk.value?.lyraPlanApprove() ?? null, signal);
            await wait(350, signal);
            // 若指针落空则兜底推进同一份结果，确保结论一致。
            if (desk.value?.lyraModeValue() !== "normal" || desk.value?.lyraHas(ACT_FOUR_PLAN_APPROVED_REPLY.id) !== true) {
                desk.value?.lyraPatchState({pendingInputs: [], mode: "normal", runStatus: "idle"});
                desk.value?.lyraPost(ACT_FOUR_PLAN_APPROVED_REPLY);
            }
            await settleLyraBottom();
            conclude(BEATS_FOUR.plan);
            const normalBtn = desk.value?.lyraModeButton() ?? null;
            // 实测最新一条星璃回复气泡，彻底告别硬编码像素偏移（修第四幕第 2 类 bug）。
            const replyRect = desk.value?.lyraLastReply() ?? null;
            illuminate([{rect: replyRect, mark: "corners"}, {rect: normalBtn}]);
            actMarks.value = normalBtn === null ? [] : [{id: "a4-mode-normal", kind: "corners", rect: rectToStage(normalBtn), small: true}];
            await wait(2200, signal);
            actMarks.value = [];
            darken();
        },
        async settle() {
            desk.value?.lyraPatchState({mode: "normal", pendingInputs: [], runStatus: "idle"});
            desk.value?.lyraPost(ACT_FOUR_PLAN_ASK);
            desk.value?.lyraPost(ACT_FOUR_PLAN_APPROVED_REPLY);
            await settleLyraBottom();
        },
    },
    {
        copy: BEATS_FOUR.approve,
        nominal: 7800,
        async play(signal) {
            await whenReadyToPlay(signal);
            desk.value?.scrollEditorBottom();
            say(BEATS_FOUR.approve, "opening");
            await wait(800, signal);
            // 发起改稿，立刻被默认“每次询问”拦进停靠区展示原因与红绿 Diff。
            desk.value?.lyraPost(ACT_FOUR_APPROVE_ASK);
            desk.value?.lyraPost(editToolMessage(false));
            desk.value?.lyraPatchState({
                pendingInputs: [ACT_FOUR_APPROVAL_PENDING],
                activeCalls: [ACT_FOUR_SUBAGENT_INV, ACT_FOUR_EDIT_INV],
                usage: ACT_FOUR_USAGE_PEAK,
                runStatus: "waiting",
            });
            await settleLyraBottom();
            const dock = await until(() => desk.value?.lyraDock() ?? null, 1400, signal);
            // 压暗左屏，独亮右侧审批停靠区让红绿 Diff 看得清。
            illuminate([{rect: dock, mark: "corners"}]);
            await wait(1600, signal);
            // 点“批准”，经组件 @action 触发真实文件写入，左侧第五章正文立刻长出那两句。
            await tap(() => desk.value?.lyraApprovalAllow() ?? null, signal);
            await wait(300, signal);
            if (desk.value?.lyraHas(ACT_FOUR_APPROVE_REPLY.id) !== true) {
                desk.value?.lyraPatchState({pendingInputs: [], runStatus: "idle"});
                desk.value?.lyraPost(editToolMessage(true));
                desk.value?.lyraPost(ACT_FOUR_APPROVE_REPLY);
                await desk.value?.appendChapterFive(ACT_FOUR_APPEND);
            }
            await until(() => (desk.value?.shows(ACT_FOUR_APPEND) === true ? true : null), 2400, signal);
            desk.value?.scrollEditorBottom();
            await settleLyraBottom();
            // 逐层展开刚批准的 edit 详情露出“放行：你批准的”，再拉一道细金线连向左侧第五章新长出的两句。
            await desk.value?.lyraExpandLatest("第五章");
            await settleLyraBottom();
            await frames(2);
            conclude(BEATS_FOUR.approve);
            // 双亮：右栏 edit 行（含放行来源）+ 左栏新增两句，右到左拉一道细金线，停足 2.4s。
            lightApprovedEdit();
            await wait(2400, signal);
            actMarks.value = [];
            darken();
        },
        async settle() {
            desk.value?.lyraPatchState({
                pendingInputs: [],
                activeCalls: [ACT_FOUR_SUBAGENT_INV, ACT_FOUR_EDIT_INV],
                usage: ACT_FOUR_USAGE_PEAK,
                runStatus: "idle",
            });
            desk.value?.lyraPost(ACT_FOUR_APPROVE_ASK);
            desk.value?.lyraPost(editToolMessage(true));
            desk.value?.lyraPost(ACT_FOUR_APPROVE_REPLY);
            await desk.value?.appendChapterFive(ACT_FOUR_APPEND);
            desk.value?.scrollEditorBottom();
            await settleLyraBottom();
        },
    },
    {
        copy: BEATS_FOUR.memory,
        nominal: 7400,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS_FOUR.memory, "opening");
            desk.value?.lyraPatchState({usage: ACT_FOUR_USAGE_PEAK});
            await frames(2);
            const status = desk.value?.lyraStatusBar() ?? null;
            illuminate([{rect: status, mark: "corners"}]);
            await wait(1500, signal);
            // 承接前两天写稿前史自然触发上下文压缩，占用回落，出现“上下文已压缩”分隔线。
            desk.value?.lyraPost(ACT_FOUR_COMPACTION_MSG);
            desk.value?.lyraPatchState({usage: ACT_FOUR_USAGE_AFTER_COMPACT});
            await settleLyraBottom();
            await wait(500, signal);
            // 指针点开压缩分隔线展开详情。
            await tap(() => desk.value?.lyraCompactionToggle() ?? null, signal);
            await wait(260, signal);
            if (desk.value?.lyraCompactionOpen() !== true) desk.value?.lyraOpenCompaction();
            await until(() => desk.value?.lyraCompactionDetail() ?? null, 1200, signal);
            await settleLyraBottom();
            conclude(BEATS_FOUR.memory);
            const detail = desk.value?.lyraCompactionDetail() ?? null;
            const bar = desk.value?.lyraStatusBar() ?? null;
            illuminate([{rect: detail, mark: "corners"}, {rect: bar}]);
            // 对留住的三份文件名依次轻掠下划线。
            actMarks.value = [];
            for (const [index, targetRect] of (desk.value?.lyraCompactionTargets() ?? []).entries()) {
                actMarks.value = [...actMarks.value, {id: `a4-keep-${String(index)}`, kind: "underline", rect: rectToStage(targetRect)}];
                await wait(280, signal);
            }
            await wait(2600, signal);
            actMarks.value = [];
            darken();
        },
        async settle() {
            desk.value?.lyraPost(ACT_FOUR_COMPACTION_MSG);
            desk.value?.lyraPatchState({usage: ACT_FOUR_USAGE_AFTER_COMPACT});
            await settleLyraBottom();
            desk.value?.lyraOpenCompaction();
            await settleLyraBottom();
        },
    },
    {
        copy: BEATS_FOUR.companion,
        nominal: 7200,
        async play(signal) {
            await whenReadyToPlay(signal);
            say(BEATS_FOUR.companion, "opening");
            desk.value?.lyraPost(ACT_FOUR_COMPANION_ASK);
            await settleLyraBottom();
            await wait(550, signal);
            // 星璃回复带 120px 表情大图：表情出现即全亮、不压暗幕。
            desk.value?.lyraPost(ACT_FOUR_COMPANION_REPLY);
            await settleLyraBottom();
            await until(() => desk.value?.lyraSticker() ?? null, 1800, signal);
            await settleLyraBottom();
            darken();
            await wait(1600, signal);
            // 浮出独立 IM 浮窗：右下角先闪一帧落点槽，星璃浮出，正文铺回全宽。
            say(BEATS_FOUR.companion, "middle");
            const landing = desk.value?.target("lyra-float-landing") ?? null;
            if (landing !== null) {
                actMarks.value = [{id: "a4-float-slot", kind: "slot", rect: rectToStage(landing)}];
                await reach(centerOf(landing), signal);
                await wait(450, signal);
            }
            actMarks.value = [];
            desk.value?.floatLyra();
            await wait(700, signal);
            desk.value?.scrollEditorBottom();
            await settleLyraBottom();
            conclude(BEATS_FOUR.companion);
            // 全亮收静，仅对正文新增伏笔轻掠一次下划线，不留框线压戏。
            const lines = desk.value?.textRects(ACT_FOUR_APPEND) ?? [];
            actMarks.value = lines.map((line, index): GildedMark => ({id: `a4-final-${String(index)}`, kind: "underline", rect: rectToStage(line)}));
            await wait(1800, signal);
            actMarks.value = [];
            hidePointer();
        },
        async settle() {
            desk.value?.lyraPost(ACT_FOUR_COMPANION_ASK);
            desk.value?.lyraPost(ACT_FOUR_COMPANION_REPLY);
            desk.value?.floatLyra();
            await frames(3);
            desk.value?.scrollEditorBottom();
            await settleLyraBottom();
        },
    },
];

const actFour = useStagedAct<DeskSnapshot>({
    name: "第四幕",
    beats: BEAT_STEPS_FOUR,
    wide,
    reduced,
    narrowMs: NARROW_MS,
    onStage: () => live.value === "act-four" && deskOnStage.value && (wide.value ? arrived.value : dive.value >= 0.3),
    hooks: {
        prepare: () => {
            handoff.value = false;
            ring.value = null;
        },
        rest: (beat, how, last) => {
            const copy = BEAT_STEPS_FOUR[beat]?.copy ?? null;
            if (copy !== null && how !== "played") say(copy, "closing");
            if (last) releaseFocus();
        },
        capture: captureDesk,
        restore: restoreDesk,
        tidy,
        idle: hidePointer,
        narrow: (beat, signal) => narrowPlay(BEAT_STEPS_FOUR, beat, signal),
    },
});

/** 各剧目导演在做什么（给探针读：台下剧目停没停稳、有没有自己动起来）。 */
const phases = computed(() => `${actCurated.phase.value} | ${actOne.phase.value} | ${actTwo.phase.value} | ${actFour.phase.value}`);

/** 显示的是哪一部剧目的连播：章节条、它的按钮与探针读的数据属性跟着它。 */
const stagedOf = (id: ActId): StagedAct<DeskSnapshot> => (id === "act-four" ? actFour : id === "act-two" ? actTwo : id === "act-one" ? actOne : actCurated);
const stagedAct = computed(() => stagedOf(shownAct.value));
const rail = computed(() => {
    const staged = stagedAct.value;
    return {
        chapters: staged.chapters,
        current: staged.railCurrent.value,
        done: staged.railDone.value,
        progress: staged.railProgress.value,
        status: staged.railStatus.value,
        hold: staged.hold.value,
        beat: staged.current.value,
        phase: staged.phase.value,
    };
});

/** 字幕那一条：开演以后，落地（窄屏是首屏的字退开）时显出来；换剧目时收着。 */
const captionShown = computed(() => captionsReady.value && (shownAct.value !== initialAct || stagedAct.value.started.value) && (wide.value ? landed.value : dive.value >= 0.3));
/**
 * 访客自己动了工作台：演示让开，章节条尾换成“继续演示”。
 * 只有真正在“交给访客”那一拍停稳后（`staged.finished` 或第一幕专属的 `handoff`）才放过点击；
 * 第四幕拍 5 播放中途点工作台必须正常触发 `touch()` 让位（修第四幕第 6 类 bug）。
 */
function onVisitorTouch(): void {
    const staged = stagedAct.value;
    if (switching.value || !wide.value || !staged.started.value) return;
    if (staged.finished.value || handoff.value) {
        ring.value = null;
        return;
    }
    staged.touch();
}
// ── 换幕：进第二幕落印，回第一幕不落印 ──

interface CaptionState {
    readonly title: string;
    readonly line: string;
    readonly handoff: boolean;
}
interface LeftAct {
    readonly desk: DeskSnapshot;
    readonly caption: CaptionState;
}
/** 每一部剧目离开时桌上的样子与字幕：切回来时照它重挂一台，不重播落印并滚回对应内容底端（修第四幕第 7 类 bug）。 */
const left: Record<ActId, LeftAct | null> = {"curated": null, "act-one": null, "act-two": null, "act-four": null};
/** 直接从第二幕或第四幕场景起手时，第一次切换前不把未落地的初态存进旧剧目。 */
let initialJump = props.start === "act-two" || props.start === "act-four";
/** 每次切换请求递增代际号并中止上一个切换的 wait：中途又切别的剧目时，旧切换立即打断并把舞台交出，杜绝竞态串台与 pause 死锁（修第四幕第 1 类 bug）。 */
let switchGeneration = 0;
let switchController: AbortController | null = null;
async function leaveAct(staged: StagedAct<DeskSnapshot>): Promise<LeftAct> {
    const words: CaptionState = {title: captionTitle.value, line: caption.value, handoff: handoff.value};
    const shelved = staged.finished.value ? null : staged.director.shelve();
    return {desk: shelved ?? (await captureDesk()), caption: words};
}

function putCaption(state: CaptionState): void {
    captionTitle.value = state.title;
    caption.value = state.line;
    handoff.value = state.handoff;
}

const SWITCH_SIGNAL = new AbortController().signal;

function actCuratedStart(): DeskSnapshot {
    if (deskInitial === null) throw new Error("工作台还没挂好，高光导览没有起头的样子");
    return {...deskInitial, files: actTwoFiles(deskInitial.files ?? PROJECT_FILES), images: []};
}

function actTwoStart(): DeskSnapshot {
    if (deskInitial === null) throw new Error("工作台还没挂好，第二幕没有起头的样子");
    return {...deskInitial, files: actTwoFiles(deskInitial.files ?? PROJECT_FILES), images: []};
}

function actFourStart(): DeskSnapshot {
    if (deskInitial === null) throw new Error("工作台还没挂好，第四幕没有起头的样子");
    return {...deskInitial, files: actTwoFiles(deskInitial.files ?? PROJECT_FILES), images: [], lyraState: ACT_FOUR_START_STATE};
}

function lowerCurtain(): void {
    tidy();
    hidePointer();
    ring.value = null;
    curtain.value = true;
}

/** 剧目初态快照工厂：按剧目构造起头快照。 */
function startSnapshotFor(target: ActId): DeskSnapshot {
    if (target === "act-four") return actFourStart();
    if (target === "act-two") return actTwoStart();
    if (target === "curated") return actCuratedStart();
    if (deskInitial === null) throw new Error("工作台还没挂好");
    return {...deskInitial, files: PROJECT_FILES, images: []};
}

/**
 * 原地切换台内剧目（方案 A 黄铜剧目签）：
 * - 首次进入带沉幕落印（仅首次，重返已演过的剧目不重播落印，修第 7 类 bug）；
 * - 全程带 `gen` 代际校验：切 4 → 2 → 4 连点时，过时任务立即退出、绝不把旧剧目眉题写进新剧目或卡死 `paused`（修第 1 类 bug）；
 * - 重返第四幕时同时把左栏第五章与右栏星璃流滚到底部。
 */
async function switchToPlaybill(target: ActId, gen: number, signal: AbortSignal): Promise<void> {
    const stale = (): boolean => gen !== switchGeneration || signal.aborted;
    try {
        await whenDeskInitial;
        await nextTick();
        if (stale()) return;
        const from = shownAct.value;
        if (initialJump) initialJump = false;
        else if (from !== target) left[from] = await leaveAct(stagedOf(from));
        if (stale()) return;
        lowerCurtain();
        await wait(220, signal);
        if (stale()) return;
        const back = left[target];
        const meta = ACT_META[target];
        const firstEnter = back === null;
        putCaption(back?.caption ?? {title: meta.number, line: meta.title, handoff: false});
        await remount(back?.desk ?? startSnapshotFor(target));
        if (stale()) return;
        if (firstEnter && target === "act-four") {
            desk.value?.setSidebarHidden(true);
            desk.value?.setAuxiliaryHidden(true);
            desk.value?.setAuxiliaryShare(0.44);
            desk.value?.scrollEditorBottom();
            await settleLyraBottom();
        }
        if (firstEnter && (target === "act-two" || target === "act-four")) {
            sealAct.value = target;
            seal.value = "drawing";
            await wait(560, signal);
            if (stale()) return;
            measureDock();
            seal.value = "docked";
            curtain.value = false;
            if (target === "act-two") desk.value?.setAuxiliaryHidden(true);
            if (target === "act-four") desk.value?.setAuxiliaryHidden(false);
            await wait(300, signal);
            if (stale()) return;
            shownAct.value = target;
            railKey.value += 1;
            captionsReady.value = true;
            await wait(240, signal);
            if (stale()) return;
            if (target === "act-four") {
                desk.value?.scrollEditorBottom();
                await settleLyraBottom();
            }
            stagedOf(target).director.prime(await captureDesk());
            seal.value = "off";
            live.value = target;
            arrived.value = true;
            return;
        }
        if (firstEnter && target === "act-two") desk.value?.setAuxiliaryHidden(true);
        await frames(3);
        if (stale()) return;
        if (target === "act-four") {
            desk.value?.scrollEditorBottom();
            await settleLyraBottom();
        }
        if (target === "act-one" && back?.caption.handoff === true) settleHandoff();
        shownAct.value = target;
        railKey.value += 1;
        curtain.value = false;
        captionsReady.value = true;
        await wait(200, signal);
        if (stale()) return;
        if (firstEnter && !stagedOf(target).started.value) stagedOf(target).director.prime(await captureDesk());
        seal.value = "off";
        live.value = target;
        arrived.value = true;
    } catch (error) {
        if (error instanceof Interrupted) {
            seal.value = "off";
            return;
        }
        throw error;
    }
}

let switchChain: Promise<void> = Promise.resolve();
function queueSwitch(target: ActId = act.value): void {
    switchGeneration += 1;
    const gen = switchGeneration;
    switchController?.abort();
    const controller = new AbortController();
    switchController = controller;
    live.value = 0;
    captionsReady.value = false;
    landingRun?.abort();
    const run = (): Promise<void> => (gen === switchGeneration ? switchToPlaybill(target, gen, controller.signal) : Promise.resolve());
    switchChain = switchChain.then(run, run).catch((error: unknown) => console.error("[homepage] 换剧目", error));
}

function selectPlaybill(id: PlaybillId): void {
    if (id === act.value && shownAct.value === id && !switching.value) return;
    act.value = id;
    queueSwitch(id);
}

let firstDiveBreath = props.start === "top";
/** 俯冲初次落到书桌：工作台在首屏已预装 curated 文件，落地零 remount、零重排、零幕布闪烁，直接顺滑接手演播。 */
async function landDesk(): Promise<void> {
    if (wide.value) await whenDeskInitial;
    if (!stillLanding() || !wide.value) {
        settleLanding();
        return;
    }
    const controller = new AbortController();
    landingRun = controller;
    try {
        const meta = ACT_META[act.value];
        if (captionTitle.value === "") putCaption({title: meta.number, line: meta.title, handoff: false});
        if (firstDiveBreath) {
            firstDiveBreath = false;
            await wait(160, controller.signal);
            if (handoff.value) settleHandoff();
        } else {
            lowerCurtain();
            await wait(240, controller.signal);
            seal.value = "drawing";
            await wait(580, controller.signal);
            measureDock();
            seal.value = "docked";
            curtain.value = false;
            await wait(300, controller.signal);
            railKey.value += 1;
            if (handoff.value) settleHandoff();
        }
    } catch (error) {
        if (!(error instanceof Interrupted)) throw error;
    } finally {
        landingRun = null;
    }
    settleLanding();
    if (seal.value !== "docked") return;
    await wait(260, SWITCH_SIGNAL);
    seal.value = "off";
}

function stillLanding(): boolean {
    return landed.value && (act.value === "curated" || act.value === "act-one") && live.value === act.value;
}

function settleLanding(): void {
    if (seal.value === "drawing") seal.value = "off";
    if (live.value !== 0) {
        curtain.value = false;
        captionsReady.value = true;
    }
    arrived.value = landed.value;
}

function queueLanding(): void {
    captionsReady.value = false;
    switchChain = switchChain.then(landDesk, landDesk).catch((error: unknown) => console.error("[homepage] 落地", error));
}
watch(landed, (now) => {
    if (now) {
        queueLanding();
        return;
    }
    arrived.value = false;
    landingRun?.abort();
});
const sealStyle = computed(() => {
    const {left: x, top, width, height} = box.value;
    return {left: px(x), top: px(top), width: px(width), height: px(height)};
});
/** 印收进眉题时罗马数字落到哪里（`measureDock` 在收之前量）。 */
const sealDock = shallowRef({x: 0, y: -240, scale: 0.34});

/**
 * 印收进眉题：罗马数字落到眉题里这一幕名字的中心、缩到和它一样高。在收之前量：这时眉题已经换好这一幕的字（还收着，照样排版），
 * 罗马数字描在正中。量到的是视口坐标，除掉 Lab 画布的缩放。
 */
function measureDock(): void {
    const numeral = page.value?.querySelector<SVGElement>(".as__numeral") ?? null;
    const name = page.value?.querySelector<HTMLElement>(".hs-eyebrow__title") ?? null;
    if (numeral === null || name === null) return;
    const from = numeral.getBoundingClientRect();
    const to = name.getBoundingClientRect();
    if (from.height === 0 || to.height === 0) return;
    const {zoom} = stageFrame();
    sealDock.value = {
        x: Math.round((to.left + to.width / 2 - (from.left + from.width / 2)) / zoom),
        y: Math.round((to.top + to.height / 2 - (from.top + from.height / 2)) / zoom),
        scale: Math.min(0.5, Math.max(0.12, to.height / from.height)),
    };
}

/** 第一幕“交给访客”条里的次按钮：切换到中文长篇编辑完整版剧目。 */
function nextAct(event: MouseEvent): void {
    event.preventDefault();
    selectPlaybill("act-two");
}
// ── 生命周期 ──

let resize: ResizeObserver | null = null;
let visibility: IntersectionObserver | null = null;
/** 拖动的落点与拖影画在 body 下（产品的覆盖层自己传送），继承不到页面上的变量：挂着时在根上换成金色，卸载时还原。 */
const DROP_VARS = {
    "--drop-area-fill": "rgb(225 178 133 / 0.2)",
    "--drop-area-border": "#c08a3e",
    "--nb-layout-accent-main": "#a8762f",
    "--nb-layout-accent-text": "#6f4a17",
} as const;
const previousDropVars = new Map<string, string>();

onMounted(() => {
    paintRoot(night.value);
    const root = page.value;
    if (root !== null) {
        size.value = {width: root.clientWidth, height: root.clientHeight};
        resize = new ResizeObserver(() => {
            size.value = {width: root.clientWidth, height: root.clientHeight};
            trail?.resize(size.value.width, size.value.height);
            syncHand();
        });
        resize.observe(root);
        if (stage.value !== null) {
            visibility = new IntersectionObserver(([entry]) => {
                if (entry !== undefined) inView.value = entry.intersectionRatio >= 0.5;
            }, {root, threshold: [0.5]});
            visibility.observe(stage.value);
        }
    }
    if (trailCanvas.value !== null) {
        trail = createTrail(trailCanvas.value);
        trail.resize(size.value.width, size.value.height);
        trail.tone(!night.value);
    }
    syncHand();
    const style = document.documentElement.style;
    for (const [name, value] of Object.entries(DROP_VARS)) {
        previousDropVars.set(name, style.getPropertyValue(name));
        style.setProperty(name, value);
    }
    syncPostDeskProgress(true);
    let idleTimer = 0;
    if (wide.value && props.start === "top" && !deskMounted.value) {
        idleTimer = window.setTimeout(() => {
            const ric = (window as {requestIdleCallback?: (cb: () => void, opts?: {timeout: number}) => number}).requestIdleCallback;
            if (typeof ric === "function") ric(() => activateDesk(), {timeout: 1500});
            else activateDesk();
        }, 1800);
    }
    const rawHash = typeof window !== "undefined" ? window.location.hash.replace(/^#/, "") : "";
    if (props.start === "curated") scrollToDesk("curated");
    else if (props.start === "act-one") scrollToDesk("act-one");
    else if (props.start === "act-two") {
        scrollToDesk("act-two");
        queueSwitch("act-two");
    } else if (props.start === "act-four") {
        scrollToDesk("act-four");
        queueSwitch("act-four");
    } else if (rawHash !== "" && VALID_HASH_SECTIONS.has(rawHash)) {
        void nextTick(() => jumpNavSection(rawHash as NavSectionId));
    }
    deskIdleCleanup = () => {
        if (idleTimer !== 0) window.clearTimeout(idleTimer);
    };
});
let deskIdleCleanup: () => void = () => undefined;

onBeforeUnmount(() => {
    deskIdleCleanup();
    actCurated.dispose();
    actOne.dispose();
    actTwo.dispose();
    actFour.dispose();
    blobs.dispose();
    tidy();
    desk.value?.dismissOverlays();
    trail?.dispose();
    resize?.disconnect();
    visibility?.disconnect();
    if (scrollFrame !== 0) cancelAnimationFrame(scrollFrame);
    if (artifactDampFrame !== 0) cancelAnimationFrame(artifactDampFrame);
    if (dismissFrame !== 0) cancelAnimationFrame(dismissFrame);
    const style = document.documentElement.style;
    for (const [name, value] of previousDropVars) {
        if (value === "") style.removeProperty(name);
        else style.setProperty(name, value);
    }
    restoreRoot();
});
</script>

<template>
    <div ref="page" class="hs" :class="{'hs--narrow': !wide, 'hs--day': !night}" :style="pageStyle" :data-hs-act="act" :data-hs-shown-act="shownAct" :data-hs-switching="switching" :data-hs-beat="rail.beat" :data-hs-phase="rail.phase" :data-hs-phases="phases" :data-hs-landed="landed" :data-hs-night="night" :data-hs-nav-section="activeNavSection" @scroll.passive="onScroll" @wheel.capture="onPageWheelCapture" @pointerdown.capture="onDeskPointerDown">
        <!-- 全页唯一连续黏性书房底景（z=0）：01 活设定 → 02 两棵树 → 03 星璃 → 04 插件 → 05 主权 → 06 终幕全程共用同一份 1× 视口底图，物理杜绝截断与拉伸跳变 -->
        <div
            class="hs-backdrop-wrap"
            :class="{'hs-backdrop-wrap--day': !night}"
            :style="{
                '--hs-velvet': `url(${VELVET})`,
                '--hs-walnut': `url(${WALNUT_DUSK})`,
                '--hs-library': `url(${LIBRARY})`,
            }"
            aria-hidden="true"
        >
            <div class="hs-backdrop">
                <div class="hs-uni-bg__surface" :style="uniBgStyle"></div>
                <div class="hs-uni-bg__grid" :style="{opacity: uniGridOpacity.toFixed(3)}"></div>
                <div class="hs-uni-bg__beam" :style="uniBeamStyle"></div>
                <div class="hs-uni-bg__vignette"></div>
            </div>
        </div>
        <!-- 全站常驻极简吸顶导航（零高度占位不破坏滚动时间线；滚离首屏后柔现，实时高亮当前幕并随时可回顶） -->
        <div class="hs-sticky-wrap">
            <header
                class="hs-sticky-nav"
                :class="{'is-shown': stickyNavShown, 'hs-sticky-nav--day': !night}"
                :aria-hidden="!stickyNavShown"
                :inert="!stickyNavShown"
                aria-label="全局章节导航"
            >
                <a class="hs-sticky-nav__brand" href="#top" title="回到顶部" @click.prevent="scrollToTop">
                    <NeuroBookMark class="hs-sticky-nav__mark" aria-hidden="true" />
                    <span>NeuroBook</span>
                </a>
                <nav v-if="wide" class="hs-sticky-nav__tabs" aria-label="章节直达">
                    <button
                        v-for="item in NAV_SECTIONS"
                        :key="item.id"
                        type="button"
                        class="hs-sticky-nav__tab"
                        :class="{'is-now': activeNavSection === item.id}"
                        :aria-current="activeNavSection === item.id ? 'location' : undefined"
                        :data-hs-nav-btn="item.id"
                        @click="jumpNavSection(item.id)"
                    >
                        {{ item.label }}
                    </button>
                </nav>
                <button
                    v-else
                    type="button"
                    class="hs-sticky-nav__where-btn"
                    :aria-expanded="mobileMenuOpen"
                    aria-controls="hs-mobile-drawer"
                    data-hs-mobile-menu-toggle
                    @click="mobileMenuOpen = !mobileMenuOpen"
                >
                    <span>{{ activeNavLabel }}</span>
                    <span class="i-lucide-chevron-down hs-sticky-nav__chev" :class="{'is-open': mobileMenuOpen}" aria-hidden="true"></span>
                </button>
                <div class="hs-sticky-nav__ops">
                    <button
                        type="button"
                        class="hs-sticky-nav__icon"
                        :aria-pressed="night"
                        :aria-label="night ? '切换昼景' : '切换夜景'"
                        :title="night ? '切换昼景' : '切换夜景'"
                        @click="night = !night"
                    >
                        <span :class="night ? 'i-lucide-sun' : 'i-lucide-moon'" aria-hidden="true"></span>
                    </button>
                    <a
                        class="hs-sticky-nav__cta"
                        :href="SITE_LINKS.download"
                        @click.prevent="emit('navigate', SITE_LINKS.download)"
                    >
                        {{ wide ? "下载" : "获取" }}
                    </a>
                    <button
                        type="button"
                        class="hs-sticky-nav__top"
                        data-hs-back-top
                        aria-label="回到顶部"
                        title="回到顶部"
                        @click="scrollToTop"
                    >
                        <span class="i-lucide-arrow-up" aria-hidden="true"></span>
                        <span v-if="wide">顶部</span>
                    </button>
                </div>
            </header>
            <nav
                v-if="!wide && stickyNavShown && mobileMenuOpen"
                id="hs-mobile-drawer"
                class="hs-mobile-drawer"
                :class="{'hs-mobile-drawer--day': !night}"
                aria-label="移动端章节目录"
            >
                <button
                    v-for="item in NAV_SECTIONS"
                    :key="item.id"
                    type="button"
                    class="hs-mobile-drawer__item"
                    :class="{'is-now': activeNavSection === item.id}"
                    :data-hs-mobile-nav="item.id"
                    @click="jumpNavSection(item.id)"
                >
                    {{ item.label }}
                </button>
            </nav>
        </div>
        <main class="hs-main">
        <div class="hs-run" :class="{'hs-run--master': useMasterStage, 'hs-run--day': !night}">
            <div ref="stage" class="hs-stage">
                <!-- 首屏 + 活书桌前景层：退场时仅透明度全出血溶解 + 工作台前景轻度微缩 -->
                <div class="hs-desk-layer" :style="deskStageStyle" :inert="deskLayerInert">
                <SanctumScene :progress="dive" :intro="start === 'top'" :desk-ready="deskReady" :night="night" :exit="deskExit" @landed="onLanded">
                    <template #desk>
                        <DeskFacade v-if="!deskLiveReady" class="hs-desk-facade" :night="night" :loading="deskMounted" :narrow="!wide" @activate="activateDesk" />
                        <HomepageDesk v-if="deskMounted" :key="deskKey" ref="desk" class="hs-desk" :class="{'is-receded': curtain, 'is-live-pending': !deskLiveReady}" setup="knock" :initial-files="initialDeskFiles" :night="night" :restore="restore" :blobs="blobs" @ready="onDeskReady" @touch="onVisitorTouch" />
                        <Transition name="hs-dusk">
                            <div v-if="lightsOut" class="hs-lights-out" aria-hidden="true">
                                <NeuroBookMark decorative class="hs-lights-out__mark" />
                            </div>
                        </Transition>
                        <Transition name="hs-fade">
                            <div v-if="veil || curtain" class="hs-veil" aria-hidden="true"></div>
                        </Transition>
                    </template>
                    <template #hero="{lit, glint}">
                        <header class="hs-nav" :class="{'is-lit': lit}">
                            <a class="hs-nav__brand" href="#top" @click.prevent="scrollToTop">
                                <NeuroBookMark decorative class="hs-nav__mark" />
                                <span>NeuroBook</span>
                            </a>
                            <nav class="hs-nav__links" aria-label="站点">
                                <a href="#canon" class="hs-nav__extra" @click.prevent="skipToArtifacts">核心能力</a>
                                <a href="#plugins" class="hs-nav__extra" @click.prevent="scrollToLower('plugins')">插件</a>
                                <a href="#sovereignty" class="hs-nav__extra" @click.prevent="scrollToLower('sovereignty')">模型与开源</a>
                                <a href="#faq" class="hs-nav__extra" @click.prevent="scrollToLower('faq')">常见问题</a>
                                <a :href="SITE_LINKS.docs" target="_blank" rel="noopener noreferrer">文档</a>
                                <a :href="SITE_LINKS.github" target="_blank" rel="noopener noreferrer">GitHub</a>
                                <!-- 昼夜切换：首屏在导航的最右端，落地以后在字幕那一条的左端（两处是同一个开关）。 -->
                                <button type="button" class="hs-nav__daynight" :aria-pressed="night" :aria-label="night ? '换成白天' : '换成夜间'" :title="night ? '换成白天' : '换成夜间'" @click="night = !night">
                                    <span :class="night ? 'i-lucide-moon' : 'i-lucide-sun'" aria-hidden="true"></span>
                                </button>
                            </nav>
                        </header>
                        <section class="hs-hero" :class="{'is-lit': lit, 'is-glint': glint}">
                            <p class="hs-hero__tagline" lang="en">{{ TAGLINE }}</p>
                            <h1 class="hs-hero__title"><span v-for="part in headlineParts" :key="part" class="hs-hero__phrase">{{ part }}</span></h1>
                            <span class="hs-hero__flourish" :style="{'--hs-filigree': `url(${FILIGREE})`}">
                                <img :src="FILIGREE" alt="" />
                                <span v-if="glint" class="hs-hero__gleam" aria-hidden="true"></span>
                            </span>
                            <p class="hs-hero__lede">{{ LEDE }}</p>
                            <div class="hs-hero__actions">
                                <GiltButton
                                    primary
                                    :day="!night"
                                    :size="wide ? 'regular' : 'small'"
                                    :glint="glint"
                                    :href="SITE_LINKS.download"
                                    @click.prevent="emit('navigate', SITE_LINKS.download)"
                                >
                                    下载桌面端（v{{ SITE_VERSION }}）
                                </GiltButton>
                                <GiltButton
                                    :day="!night"
                                    :size="wide ? 'regular' : 'small'"
                                    :glint="glint"
                                    href="#desk"
                                    @click.prevent="returnToDesk"
                                >
                                    直接试写工作台
                                </GiltButton>
                            </div>
                            <p class="hs-hero__note">v{{ SITE_VERSION }} {{ stageLabel(SITE_STAGE) }} · Windows x64 / macOS (Apple Silicon) · AGPL-3.0 开源 · 本地 Markdown</p>
                        </section>
                    </template>
                </SanctumScene>

                <!-- 鎏金标记：星璃那一栏的四角、两声敲门的下划线、交给访客时标签的小四角（见上面的 `pageMarks`）。 -->
                <GildedMarks :marks="pageMarks" :day="!night" />

                <!-- 案头聚光：压在工作台上、眉题与章节条下面（DOM 顺序在它们前面）。 -->
                <DeskSpotlight :spots="spots" :marks="spotMarks" :width="size.width" :height="size.height" :night="night" />

                <!-- 换幕的落印（宽屏）：压在工作台正中，收进上面的眉题（见 `enterActTwo`）。 -->
                <div v-if="wide" class="hs-seal" :style="sealStyle">
                    <ActSeal :numeral="ACT_META[sealAct].numeral" :title="ACT_META[sealAct].title" :state="seal" :dock-x="sealDock.x" :dock-y="sealDock.y" :dock-scale="sealDock.scale" :day="!night" />
                </div>

                <!-- 眉题（宽屏）：工作台正上方，这一拍的短标题与一句字幕；换一句时旧的淡出、新的从下面浮上来。 -->
                <div v-if="wide" class="hs-eyebrow" :style="eyebrowStyle" :class="{'is-shown': captionShown}">
                    <!--
                        收着的时候换字用一个没有样式的过渡名（hs-cut）：换幕时工作台重挂、主线程忙，先出后进会拖到眉题显出来以后才走完，
                        先露出上一幕的那一行。没有样式时 Vue 过两帧就算走完；不能用 :css="false"：离场在同一次更新里同步走完，
                        out-in 在更新到一半时重渲染，第 13 轮实测抛错（parentNode 为 null）、整页卡住。
                    -->
                    <Transition :name="captionsReady ? 'hs-line' : 'hs-cut'" mode="out-in">
                        <p :key="`${eyebrow.title}|${eyebrow.line}`" class="hs-eyebrow__row">
                            <span class="hs-eyebrow__title">{{ eyebrow.title }}</span>
                            <span class="hs-eyebrow__line">{{ eyebrow.line }}</span>
                        </p>
                    </Transition>
                </div>

                <!-- 章节条与黄铜剧目签：宽屏在工作台下方，窄屏在工作台上方。 -->
                <div class="hs-caption" :style="captionStyle" :class="{'is-shown': captionShown}" :data-hs-rail-done="rail.done" :data-hs-hold="rail.hold ?? 'none'">
                    <ChapterRail :key="railKey" class="hs-rail" :label="`${ACT_META[shownAct].number}的章节`" :chapters="rail.chapters" :current="rail.current" :done="rail.done" :progress="rail.progress" :status="rail.status" @jump="(beat: number) => stagedAct.jumpTo(beat)" @pause="stagedAct.pause()" @resume="stagedAct.resume()" @replay="stagedAct.replay()" />
                    <DeskPlaybill v-if="wide" class="hs-playbill" :current="act" :day="!night" :switching="switching" @select="selectPlaybill" @skip="skipToArtifacts" />
                    <Transition :name="captionsReady ? 'hs-line' : 'hs-cut'" mode="out-in">
                        <div v-if="handoff" key="handoff" class="hs-caption__row">
                            <img class="hs-caption__peek" :src="LYRA_PEEK" alt="" />
                            <p v-if="!wide" class="hs-caption__line">{{ eyebrow.title }}：{{ eyebrow.line }}</p>
                            <GiltButton
                                primary
                                size="small"
                                :day="!night"
                                :href="SITE_LINKS.download"
                                @click.prevent="emit('navigate', SITE_LINKS.download)"
                            >
                                下载 NeuroBook
                            </GiltButton>
                            <GiltButton size="small" :day="!night" href="#act-two" @click="nextAct">接着看编辑器</GiltButton>
                        </div>
                        <div v-else-if="!wide" :key="narrowLine" class="hs-caption__row">
                            <p class="hs-caption__line">{{ narrowLine }}</p>
                        </div>
                    </Transition>
                </div>

                <!-- 昼夜切换：落地以后出现，在章节条那一行的左端。 -->
                <Transition name="hs-fade">
                    <div v-if="landed && wide" class="hs-desk-bar" :style="{left: px(box.left), top: px(box.top + box.height + 16)}">
                        <button type="button" class="hs-daynight" :aria-pressed="night" @click="night = !night">
                            <span :class="night ? 'i-lucide-moon' : 'i-lucide-sun'" class="hs-daynight__icon" aria-hidden="true"></span>
                            {{ night ? "夜" : "昼" }}
                        </button>
                        <span v-if="deskEngaged" class="hs-desk-pill" role="status" aria-live="polite">
                            <span>试写中（内存示例 · 不调在线模型）</span>
                            <button type="button" class="hs-desk-pill__exit" data-hs-exit-try @click="leaveDeskTry">退出试写</button>
                        </span>
                    </div>
                </Transition>
                </div>

                <!-- 专有智能三幕直接嵌进同一全屏 Sticky 舞台（z=3）：与活书桌零截断交叠过渡 -->
                <div
                    v-if="useMasterStage"
                    class="hs-uni-layers hs-uni-layers--master"
                    data-uni-track
                    :data-uni-progress="uniProgress.toFixed(3)"
                    :data-uni-act="uniActiveAct"
                >
                    <div class="hs-uni-layer" data-uni-layer="canon" :style="canonLayerStyle" :inert="canonLayerInert">
                        <ShowcaseCanon :progress="canonPlayP" :day="!night" :compact="false" :framed="false" />
                    </div>
                    <div class="hs-uni-layer" data-uni-layer="trees" :style="treesLayerStyle" :inert="treesLayerInert">
                        <ShowcaseTwoTrees :progress="treesPlayP" :day="!night" :compact="false" :framed="false" />
                    </div>
                    <div class="hs-uni-layer" data-uni-layer="agent" :style="agentLayerStyle" :inert="agentLayerInert">
                        <ShowcaseAgent :progress="agentPlayP" :day="!night" :compact="false" :framed="false" />
                    </div>
                </div>

                <nav
                    v-if="useMasterStage"
                    class="hs-uni-dots"
                    :style="{opacity: uniDotsOpacity.toFixed(3), pointerEvents: uniDotsOpacity > 0.35 ? 'auto' : 'none'}"
                    :aria-hidden="uniDotsInert"
                    :inert="uniDotsInert"
                    aria-label="专有智能三幕进度"
                >
                    <button
                        v-for="(lbl, idx) in ['活设定', '两棵树', '星璃搭档']"
                        :key="lbl"
                        type="button"
                        class="hs-uni-dot"
                        :class="{'is-now': uniActiveAct === idx}"
                        :aria-current="uniActiveAct === idx ? 'step' : undefined"
                        @click="jumpUniAct(idx as 0 | 1 | 2)"
                    >
                        <span class="hs-uni-dot__bar" aria-hidden="true"></span>
                        <span class="hs-uni-dot__label">{{ lbl }}</span>
                    </button>
                </nav>

                <!-- 演示的手：传送到 body 下，压在工作台开出的一切浮层之上；活书桌退场时自动淡隐，绝不遮盖活设定。 -->
                <Teleport to="body">
                    <div ref="handLayer" class="hs-hand" :class="{'hs-hand--day': !night}" :style="!deskOnStage ? {opacity: '0', visibility: 'hidden'} : deskExit > 0.02 ? {opacity: Math.max(0, 1 - deskExit * 3).toFixed(3)} : undefined" aria-hidden="true">
                        <canvas ref="trailCanvas" class="hs-trail"></canvas>
                        <div ref="pointer" class="hs-pointer" :class="{'is-shown': pointerShown, 'is-pressed': pointerPressed, 'is-carrying': pointerCarrying}">
                            <svg viewBox="0 0 24 30" width="28" height="35">
                                <defs>
                                    <linearGradient id="hs-pointer-gold" x1="0" y1="0" x2="1" y2="1">
                                        <stop offset="0" stop-color="#fff6da" />
                                        <stop offset="0.42" stop-color="#ecc77e" />
                                        <stop offset="1" stop-color="#a8762f" />
                                    </linearGradient>
                                </defs>
                                <path d="M1.5,1.5 L1.5,24 L7.2,18.6 L11.2,27.6 L15,26 L11.1,17.2 L19,17.2 Z" fill="url(#hs-pointer-gold)" stroke="#24130a" stroke-width="1.5" stroke-linejoin="round" />
                                <path d="M3.4,5.6 L3.4,19.2" stroke="#fffaf0" stroke-opacity="0.7" stroke-width="1" stroke-linecap="round" />
                            </svg>
                        </div>
                        <Transition name="hs-keys">
                            <div v-if="keycaps !== null" :key="keycaps.id" class="hs-keys" :style="{left: px(keycaps.at.x), top: px(keycaps.at.y)}">
                                <template v-for="(name, index) in keycaps.names" :key="name">
                                    <span v-if="index > 0" class="hs-keys__plus">+</span>
                                    <kbd class="hs-keys__cap">{{ name }}</kbd>
                                </template>
                            </div>
                        </Transition>
                    </div>
                </Teleport>
            </div>
            <!-- 滚动轨道（方案 A，总高 1.5 屏）：俯冲 1 屏 + 活书桌停驻 0.5 屏，滑过即平滑离开，绝不锁滚轮、无多余空白（修第 8 类 bug）。 -->
            <div class="hs-track">
                <div class="hs-track__dive" aria-hidden="true"></div>
                <section class="hs-track__act" aria-label="活书桌高光导览">
                    <ol class="hs-sr">
                        <li v-for="(beat, index) in BEAT_STEPS_CURATED" :key="index">{{ beat.copy === null ? "" : `${beat.copy.title}：${beat.copy.opening}${beat.copy.closing}` }}</li>
                    </ol>
                </section>
                <div v-if="useMasterStage" class="hs-track__showcase" aria-hidden="true"></div>
            </div>
        </div>

        <!-- 第 26 轮：宽屏下三幕已合入上方统一 Sticky 舞台；窄屏/少动效退回无缝纵向流；下方承接 04/05/06 -->
        <div
            ref="afterDesk"
            class="hs-uni"
            :class="{'hs-uni--day': !night, 'hs-uni--static': staticArtifacts, 'hs-uni--after-master': useMasterStage}"
        >
            <!-- 窄屏或少动效模式：同一全局连续背景下无缝纵向流呈现三幕 -->
            <div v-if="!useMasterStage" ref="uniTrack" class="hs-uni-track" data-uni-track :data-uni-progress="uniProgress.toFixed(3)" :data-uni-act="uniActiveAct">
                <div class="hs-uni-stage">
                    <div class="hs-uni-layers">
                        <div class="hs-uni-layer" data-uni-layer="canon">
                            <ShowcaseCanon :progress="canonPlayP" :day="!night" :compact="true" :framed="false" />
                        </div>
                        <div class="hs-uni-layer" data-uni-layer="trees">
                            <ShowcaseTwoTrees :progress="treesPlayP" :day="!night" :compact="true" :framed="false" />
                        </div>
                        <div class="hs-uni-layer" data-uni-layer="agent">
                            <ShowcaseAgent :progress="agentPlayP" :day="!night" :compact="true" :framed="false" />
                        </div>
                    </div>
                </div>
            </div>
            <!-- 下半程（透明叠放于全页唯一连续底景之上）：04 一切皆插件 → 05 创作主权 → 06 合卷终幕，0px 接缝 -->
            <div class="hs-lower" :class="{'hs-lower--day': !night}">
                <div
                    ref="secPlugins"
                    class="hs-lower__sec hs-plugin-track"
                    :class="{'hs-plugin-track--static': staticArtifacts}"
                    data-lower-sec="plugins"
                    :data-plugins-progress="pluginsProgress.toFixed(3)"
                >
                    <div class="hs-plugin-stage">
                        <ShowcasePlugins
                            :progress="staticArtifacts ? undefined : pluginsProgress"
                            initial-state="studio"
                            :day="!night"
                            :compact="staticArtifacts"
                            :framed="false"
                            @select-state="jumpPluginState"
                        />
                    </div>
                </div>

                <div ref="secSovereignty" class="hs-lower__sec" data-lower-sec="sovereignty">
                    <ShowcaseSovereignty :progress="sovereigntyProgress" :day="!night" :compact="staticArtifacts" :framed="false" />
                </div>

                <div ref="secFaq" class="hs-lower__sec" data-lower-sec="faq">
                    <ShowcaseFaq :day="!night" :framed="false" />
                </div>
            </div>
        </div>
        </main>

        <div ref="secR20Finale" class="hs-lower hs-lower__sec hs-lower__sec--finale" :class="{'hs-lower--day': !night}" data-lower-sec="finale">
            <ArtifactFinale :progress="r20FinaleProgress" :day="!night" :compact="staticArtifacts" @return-desk="returnToDesk" @navigate="emit('navigate', $event)" />
        </div>
    </div>
</template>

<style scoped>
/*
 * 页面自己的颜色：夜 #1c1418 做底，象牙 #f7f2ec 写字，金 #e1b285 与深金 #a8762f 做线、光与按钮的边，赤红 #871222 只给主按钮。
 * 按钮与字幕往“皇室”的方向走（开发者第 4 轮的意见）：双线金边、两端各一粒菱形、衬线字。场景里的材质在 `SanctumScene.vue`。
 */
.hs {
    --hs-ivory: #f7f2ec;
    --hs-gold: #e1b285;
    --hs-gold-light: #f0c987;
    --hs-gold-deep: #a8762f;
    --hs-crimson: #871222;
    --hs-ease: cubic-bezier(0.22, 1, 0.36, 1);
    --hs-serif: "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "STSong", serif;
    --hs-latin: "Fraunces", "NBHeadlineSerif", "Source Han Serif SC", "Noto Serif CJK SC", serif;
    --hs-gilt: linear-gradient(135deg, #fff1c8 0%, #e2b866 22%, #8a5c1c 48%, #f2d491 70%, #a8762f 100%);
    position: relative;
    width: 100%;
    height: 100%;
    overflow-x: hidden;
    overflow-y: auto;
    background: #120c10;
    color: var(--hs-ivory);
    font-family: var(--font-ui);
    scrollbar-color: rgb(247 242 236 / 0.2) transparent;
}

.hs-run {
    position: relative;
    z-index: 1;
}

/* 舞台钉在一屏里，自己不接指针；能点的东西各自打开。 */
.hs-stage {
    position: sticky;
    top: 0;
    z-index: 1;
    height: var(--hs-vh);
    /* clip：不让拿焦点的元素把舞台滚开（见 `SanctumScene.vue` 的 `.sx`）。 */
    overflow: clip;
    pointer-events: none;
}

/* ── 导航与首屏的字：随光依次显出 ── */

.hs-nav {
    position: absolute;
    inset: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 64px;
    padding-inline: 40px;
    opacity: 1;
    pointer-events: auto;
}

.hs-nav__brand {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    color: var(--hs-ivory);
    font-family: var(--hs-latin);
    font-size: 19px;
    font-weight: 560;
    letter-spacing: 0.01em;
    text-decoration: none;
}

.hs-nav__mark {
    width: 26px;
    height: 26px;
    color: var(--hs-gold);
}

.hs-nav__links {
    display: flex;
    align-items: center;
    gap: 28px;
}

.hs-nav__links a {
    color: rgb(247 242 236 / 0.62);
    font-size: 14px;
    text-decoration: none;
    transition: color 140ms ease;
}

.hs-nav__links a:hover {
    color: var(--hs-ivory);
}

.hs-hero {
    position: absolute;
    top: calc(var(--hs-vh) * 0.1);
    left: 50%;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: min(880px, 86%);
    text-align: center;
    transform: translateX(-50%);
}

/* 商业首屏 0ms 清晰可读可点：文字与主按钮首帧即实色呈现，仅把仪式感留给光束、书房底景与细金花饰展开。 */
.hs-hero > * {
    opacity: 1;
    filter: none;
    transform: none;
}

.hs-hero__tagline {
    margin: 0 0 10px;
    color: var(--hs-gold-light);
    font-family: var(--hs-latin);
    font-size: 21px;
    font-variation-settings: "SOFT" 100, "WONK" 1, "opsz" 72;
    font-weight: 380;
    letter-spacing: 0.04em;
}

.hs-hero__title {
    margin: 0;
    background: linear-gradient(180deg, #fffaf0 0%, #f6e3bf 55%, #e1b285 100%);
    background-clip: text;
    color: transparent;
    font-family: var(--hs-serif);
    font-size: var(--hs-title);
    font-weight: 600;
    letter-spacing: 0.08em;
    line-height: 1.32;
    filter: drop-shadow(0 2px 18px rgb(225 178 133 / 0.22));
}

.hs-hero__phrase {
    display: inline-block;
    white-space: nowrap;
}

/* 标题下一道金色花饰：保持极快展笔，不影响首屏阅读 */
.hs-hero__flourish {
    position: relative;
    display: block;
    width: min(360px, 70%);
    margin: 14px 0 0;
    clip-path: inset(0 0 0 0);
    transition: clip-path 650ms var(--hs-ease);
}

.hs-hero__flourish img {
    display: block;
    width: 100%;
    height: auto;
}

.hs-hero__gleam {
    position: absolute;
    inset: 0;
    background: radial-gradient(26% 160% at calc(50% + var(--sx-glint-x, 0) * 48%) 50%, rgb(255 248 224 / 0.95), rgb(255 230 170 / 0.3) 45%, transparent 75%);
    opacity: 0.6;
    mix-blend-mode: screen;
    pointer-events: none;
    mask: var(--hs-filigree) center / 100% 100% no-repeat;
}

.hs-hero__lede {
    max-width: 34em;
    margin: 14px 0 0;
    color: rgb(247 242 236 / 0.84);
    font-size: 16.5px;
    line-height: 1.8;
}

.hs-hero__actions {
    display: flex;
    gap: 18px;
    margin-top: 26px;
    pointer-events: auto;
}

.hs-hero__note {
    margin: 14px 0 0;
    color: rgb(247 242 236 / 0.68);
    font-size: 13px;
}

/* ── 第一幕：手（指针与尾迹）、描金、星璃那一栏的光、金环 ── */

/*
 * 手那一层传送到 body 下、固定定位，脚本把它平移、缩放到舞台的矩形上（`syncHand`）。层级写字面量：它代表访客的鼠标，
 * 要压在演示会开出的一切之上（选区菜单、拖动的卡片、浮窗、右键菜单都从 nb-ui 的层级登记表取，最高到命令面板的 9200），
 * 只让给 Lab 的检查框（9900）。
 */
.hs-hand {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 9800;
    overflow: hidden;
    transform-origin: 0 0;
    pointer-events: none;
}

.hs-trail {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
}

/* 指针比系统鼠标大一号、金身深边，加一圈淡金的光：在密的界面里一眼找得到（@designer 第 8 轮：截图里要找两秒）。 */
.hs-pointer {
    position: absolute;
    top: 0;
    left: 0;
    opacity: 0;
    filter: drop-shadow(0 3px 5px rgb(0 0 0 / 0.6)) drop-shadow(0 0 10px rgb(240 201 135 / 0.55));
    transition: opacity 220ms ease;
}

.hs-pointer.is-shown {
    opacity: 1;
}

/* 按下：缩一点、往下沉一点；拖着走：微微前倾；松开：带一点回弹地复原（@designer 第 8 轮）。 */
.hs-pointer svg {
    display: block;
    transform-origin: 2px 2px;
    transition: transform 260ms cubic-bezier(0.34, 1.56, 0.64, 1);
}

.hs-pointer.is-pressed svg {
    transform: translate3d(0, 1.5px, 0) scale(0.88);
    transition-duration: 110ms;
    transition-timing-function: ease-out;
}

.hs-pointer.is-pressed.is-carrying svg {
    transform: translate3d(0, 1.5px, 0) rotate(-6deg) scale(0.88);
    transition-duration: 180ms;
}

/*
 * 快捷键的键帽（第 13 轮）：编辑区右下角（右下角对在给的那一点上），金边深底、底下一道深色的键身，像按在一块小铜牌上；
 * 白天的工作台是浅的，深底照样浮得出来。出现时从下面浮上来，收起时淡掉。
 */
.hs-keys {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 5px;
    transform: translate(-100%, -100%);
}

.hs-keys__cap {
    min-width: 30px;
    padding: 3px 9px 4px;
    border: 1px solid #c08a3e;
    border-radius: 6px;
    background: linear-gradient(#2e1a0e, #1d1009);
    box-shadow:
        0 2px 0 #0b0604,
        0 0 14px rgb(240 201 135 / 0.35);
    color: #f6dca6;
    font: 600 13px/18px var(--hs-latin);
    letter-spacing: 0.03em;
    text-align: center;
}

.hs-keys__plus {
    color: #f0c987;
    font: 500 12px/1 var(--hs-latin);
    opacity: 0.8;
}

.hs-keys-enter-active {
    transition:
        opacity 160ms ease-out,
        translate 220ms cubic-bezier(0.22, 1, 0.36, 1);
}

.hs-keys-leave-active {
    transition: opacity 200ms ease-in;
}

.hs-keys-enter-from {
    opacity: 0;
    translate: 0 6px;
}

.hs-keys-leave-to {
    opacity: 0;
}

/* 关灯：工作台上压一层夜色，中间一枚小猫标。 */
.hs-lights-out {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    border-radius: 10px;
    background: radial-gradient(60% 60% at 50% 50%, #1c1418, #0b0709);
}

.hs-lights-out__mark {
    width: 64px;
    height: 64px;
    color: var(--hs-gold);
    opacity: 0.55;
}

.hs-dusk-enter-active {
    transition: opacity 800ms var(--hs-ease);
}

.hs-dusk-leave-active {
    transition: opacity 900ms var(--hs-ease);
}

.hs-dusk-enter-from,
.hs-dusk-leave-to {
    opacity: 0;
}

/* ── 字幕：宽屏是上面的眉题与下面的章节条；窄屏都在上面 ── */

/*
 * 眉题：短标题大一号、金色衬线，隔一道细竖线是那一句字幕；和工作台左边对齐，底边离工作台约 14px（第 8 轮）。
 * 藏起来时连同里面的字一起不接指针（visibility 在淡出走完以后才切），下面章节条那一条同理。
 */
.hs-eyebrow {
    position: absolute;
    display: flex;
    align-items: flex-end;
    padding-bottom: 14px;
    visibility: hidden;
    opacity: 0;
    transition:
        opacity 500ms var(--hs-ease),
        visibility 0s linear 500ms;
    pointer-events: none;
}

.hs-eyebrow.is-shown {
    visibility: visible;
    opacity: 1;
    transition:
        opacity 500ms var(--hs-ease),
        visibility 0s;
}

.hs-eyebrow__row {
    display: flex;
    align-items: baseline;
    gap: 16px;
    min-width: 0;
    margin: 0;
}

.hs-eyebrow__title {
    flex: none;
    color: var(--hs-gold-light);
    font-family: var(--hs-serif);
    font-size: 24px;
    font-weight: 600;
    letter-spacing: 0.14em;
    text-shadow: 0 0 18px rgb(240 201 135 / 0.35);
}

.hs-eyebrow__line {
    position: relative;
    min-width: 0;
    padding-left: 17px;
    color: #f1e9da;
    font-family: var(--hs-serif);
    font-size: 18px;
    letter-spacing: 0.05em;
    white-space: nowrap;
}

/* 标题与字幕之间一道细竖线：两头淡，像书页上的界栏。 */
.hs-eyebrow__line::before {
    position: absolute;
    top: 50%;
    left: 0;
    width: 1px;
    height: 20px;
    content: "";
    background: linear-gradient(transparent, var(--hs-gold), transparent);
    transform: translateY(-50%);
}

/* 章节条那一条：藏起来时连同章节条的按钮一起不接指针（visibility 在淡出走完以后才切）。 */
.hs-caption {
    position: absolute;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    text-align: center;
    visibility: hidden;
    opacity: 0;
    transition:
        opacity 500ms var(--hs-ease),
        visibility 0s linear 500ms;
}

.hs-caption.is-shown {
    visibility: visible;
    opacity: 1;
    transition:
        opacity 500ms var(--hs-ease),
        visibility 0s;
}

/*
 * 条尾挂在章节条右边、不占条的宽：两边各留出它（`--cr-tail`），字幕那一条窄时条跟着收窄；
 * 收到 360 以下时条尾自己挪到下一行（窄屏）。不这样留，舞台 900 到 1000 上下时让开以后的“继续演示”会伸出舞台。
 */
.hs-rail {
    width: max(min(660px, 100% - 2 * var(--cr-tail)), min(100%, 360px));
    pointer-events: auto;
}

.hs-caption__row {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 16px;
    min-height: 40px;
    pointer-events: auto;
}

.hs-caption__line {
    margin: 0;
    color: #ece4d4;
    font-family: var(--hs-serif);
    font-size: 17px;
    letter-spacing: 0.05em;
    line-height: 1.5;
}

.hs-caption__peek {
    width: 44px;
    height: 44px;
    margin-right: -6px;
}

.hs-line-enter-active,
.hs-line-leave-active {
    transition:
        opacity 300ms var(--hs-ease),
        filter 300ms var(--hs-ease),
        transform 360ms var(--hs-ease);
}

.hs-line-enter-from {
    opacity: 0;
    filter: blur(4px);
    transform: translate3d(0, 6px, 0);
}

.hs-line-leave-to {
    opacity: 0;
    filter: blur(4px);
    transform: translate3d(0, -4px, 0);
}

.hs-fade-enter-active,
.hs-fade-leave-active {
    transition: opacity 260ms ease;
}

.hs-fade-enter-from,
.hs-fade-leave-to {
    opacity: 0;
}

.hs-desk-bar {
    position: absolute;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    pointer-events: none;
}

.hs-daynight {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding-inline: 14px;
    border: 1px solid transparent;
    border-radius: 999px;
    background:
        linear-gradient(rgb(24 15 19 / 0.82), rgb(24 15 19 / 0.82)) padding-box,
        var(--hs-gilt) border-box;
    color: #f3e6cc;
    font-family: var(--hs-serif);
    font-size: 13px;
    letter-spacing: 0.12em;
    cursor: pointer;
    pointer-events: auto;
}

.hs-desk-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 30px;
    padding: 0 6px 0 12px;
    border-radius: 999px;
    border: 1px solid rgb(225 178 133 / 0.36);
    background: rgb(20 13 16 / 0.88);
    color: #f3e6cc;
    font-family: var(--hs-serif);
    font-size: 12px;
    pointer-events: auto;
}

.hs-desk-pill__exit {
    height: 22px;
    padding: 0 9px;
    border: 1px solid rgb(225 178 133 / 0.44);
    border-radius: 999px;
    background: rgb(225 178 133 / 0.14);
    color: #f6e0b3;
    font-family: inherit;
    font-size: 11.5px;
    cursor: pointer;
}

.hs--day:not(.hs--narrow) .hs-desk-pill {
    border-color: rgb(154 107 59 / 0.36);
    background: rgb(252 248 240 / 0.94);
    color: #362516;
}

.hs--day:not(.hs--narrow) .hs-desk-pill__exit {
    border-color: rgb(154 107 59 / 0.48);
    background: rgb(154 107 59 / 0.14);
    color: #5b3812;
}

.hs-daynight:focus-visible {
    outline: 2px solid var(--hs-gold-light);
    outline-offset: 3px;
}

.hs-daynight__icon {
    width: 14px;
    height: 14px;
    color: var(--hs-gold-light);
}

/* ── Step 2 紧凑物理滚动轨道：俯冲 1.0 屏 + 活书桌驻足 0.65 屏 + 专有智能三幕 5.6 屏 ── */

.hs-track__dive {
    height: calc(var(--hs-vh) * 1.0);
}

.hs-track__act {
    position: relative;
    height: calc(var(--hs-vh) * 0.65);
}

/* 宽屏统一单舞台的专有智能三幕滚道：活书桌退场 + 活设定(1.9) + 两棵树(1.35) + 星璃(1.15) + 交叠缓冲 */
.hs-track__showcase {
    height: calc(var(--hs-vh) * 5.6);
}

.hs-desk-layer {
    position: absolute;
    inset: 0;
    z-index: 2;
    will-change: opacity;
}

.hs-uni-layers--master {
    position: absolute;
    inset: 0;
    z-index: 3;
    pointer-events: none;
}
.hs-playbill {
    margin-top: 4px;
}

.hs-main {
    display: block;
}

.hs-desk-facade {
    position: absolute;
    inset: 0;
    z-index: 1;
}

.hs-desk.is-live-pending {
    opacity: 0;
    pointer-events: none;
}

/* ── 第 32 轮：全页唯一连续 Sticky 背景层（01–06 共用同一份 1× 视口底图，彻底根除截断与拉伸） ── */
.hs-backdrop-wrap {
    position: sticky;
    top: 0;
    height: 0;
    overflow: visible;
    z-index: 0;
    pointer-events: none;
}

.hs-backdrop {
    position: relative;
    width: 100%;
    height: var(--hs-vh);
    overflow: hidden;
    background: #120c10;
}

.hs-backdrop-wrap--day .hs-backdrop {
    background: #eee4d2;
}

.hs-uni {
    position: relative;
    z-index: 2;
    overflow-x: clip;
    background: transparent;
}

.hs-uni--day {
    background: transparent;
}

.hs-run--day .hs-uni-dot {
    color: rgb(88 64 42 / 0.56);
}

.hs-run--day .hs-uni-dot.is-now {
    color: #8f5c14;
}

.hs-uni-track {
    position: relative;
    z-index: 2;
    height: calc(var(--hs-vh) * 8.2);
    background: transparent;
}

.hs-uni--day .hs-uni-track {
    background: transparent;
}

.hs-uni-stage {
    position: sticky;
    top: 0;
    height: var(--hs-vh);
    overflow: clip;
    perspective: 1400px;
}

.hs-uni-bg__surface {
    position: absolute;
    inset: -3%;
    background:
        linear-gradient(180deg, rgb(18 11 15 / 0.74), rgb(15 9 13 / 0.54) 48%, rgb(12 7 10 / 0.8)),
        var(--hs-walnut) center / cover no-repeat;
    will-change: transform;
}

.hs-uni-bg__surface::after {
    content: "";
    position: absolute;
    inset: 0;
    background-image: var(--hs-velvet);
    background-size: 460px 460px;
    opacity: 0.2;
    mix-blend-mode: soft-light;
}

/* 昼景午后藏书阁：焦位与首屏 SanctumScene (center 35%) 像素对齐，通透明亮暖羊皮纸柔纱托住全部深墨与古铜排版 */
.hs-backdrop-wrap--day .hs-uni-bg__surface {
    background:
        linear-gradient(180deg, rgb(246 239 227 / 0.82), rgb(240 232 218 / 0.76) 50%, rgb(234 223 206 / 0.84)),
        var(--hs-library) center 35% / cover no-repeat;
}

.hs-backdrop-wrap--day .hs-uni-bg__surface::after {
    opacity: 0.05;
}

.hs-uni-bg__grid {
    position: absolute;
    inset: 0;
    background-image:
        linear-gradient(rgb(230 191 120 / 0.07) 1px, transparent 1px),
        linear-gradient(90deg, rgb(230 191 120 / 0.07) 1px, transparent 1px);
    background-size: 56px 56px;
    mask-image: radial-gradient(68% 66% at 50% 52%, #000 28%, transparent 86%);
    transition: opacity 160ms linear;
}

.hs-backdrop-wrap--day .hs-uni-bg__grid {
    background-image:
        linear-gradient(rgb(150 102 36 / 0.09) 1px, transparent 1px),
        linear-gradient(90deg, rgb(150 102 36 / 0.09) 1px, transparent 1px);
}

.hs-uni-bg__beam {
    position: absolute;
    inset: -12% -6% 0;
    background:
        radial-gradient(46% 78% at 50% 4%, rgb(252 214 148 / 0.24), rgb(224 166 86 / 0.07) 52%, transparent 78%),
        radial-gradient(50% 48% at 50% 58%, rgb(212 152 72 / 0.14), transparent 72%);
    will-change: transform;
}

.hs-backdrop-wrap--day .hs-uni-bg__beam {
    background:
        radial-gradient(56% 70% at 26% 0%, rgb(255 249 232 / 0.62), rgb(246 222 178 / 0.18) 52%, transparent 78%),
        radial-gradient(50% 50% at 52% 60%, rgb(255 250 238 / 0.36), transparent 72%);
}

.hs-uni-bg__vignette {
    position: absolute;
    inset: 0;
    background: radial-gradient(112% 96% at 50% 48%, transparent 52%, rgb(8 4 6 / 0.56) 100%);
}

.hs-backdrop-wrap--day .hs-uni-bg__vignette {
    background: radial-gradient(116% 100% at 50% 48%, transparent 62%, rgb(112 82 48 / 0.12) 100%);
}

.hs-uni-layers {
    position: relative;
    width: 100%;
    height: 100%;
    z-index: 2;
}

.hs-uni-layer {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    will-change: transform, opacity, filter;
}

.hs-uni-dots {
    position: absolute;
    left: 50%;
    bottom: 20px;
    transform: translateX(-50%);
    z-index: 5;
    display: flex;
    align-items: center;
    gap: 18px;
}

.hs-uni-dot {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    padding: 4px 6px;
    border: none;
    background: transparent;
    color: rgb(232 216 192 / 0.44);
    cursor: pointer;
    transition: color 180ms ease;
}

.hs-uni--day .hs-uni-dot {
    color: rgb(88 64 42 / 0.48);
}

.hs-uni-dot__bar {
    width: 24px;
    height: 2px;
    border-radius: 999px;
    background: currentColor;
    transition: width 220ms ease, background 220ms ease;
}

.hs-uni-dot__label {
    font-family: var(--hs-serif);
    font-size: 11px;
    letter-spacing: 0.12em;
}

.hs-uni-dot:hover,
.hs-uni-dot.is-now {
    color: var(--hs-gold-light);
}

.hs-uni--day .hs-uni-dot:hover,
.hs-uni--day .hs-uni-dot.is-now {
    color: #965d14;
}

.hs-uni-dot.is-now .hs-uni-dot__bar {
    width: 40px;
    background: currentColor;
}

.hs-uni-dot:focus-visible {
    outline: 2px solid var(--hs-gold);
    outline-offset: 2px;
    border-radius: 4px;
}

/* 窄屏 / 少动效：自动展开为同一全景背景下的无缝纵向流 */
.hs-uni--static {
    margin-top: 0;
    padding-top: 0;
}

.hs-uni--static::before {
    display: none;
}

.hs-uni--static .hs-uni-track {
    height: auto;
}

.hs-uni--static .hs-uni-stage {
    position: relative;
    height: auto;
    overflow: visible;
    perspective: none;
}

.hs-uni--static .hs-uni-layers {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.hs-uni--static .hs-uni-layer {
    position: relative;
    inset: auto;
}

.hs-lower {
    position: relative;
    z-index: 2;
    background: transparent;
    color: #f5ede1;
}

.hs-lower--day {
    background: transparent;
    color: #241911;
}

.hs-lower__sec {
    position: relative;
    z-index: 1;
}

.hs-plugin-track {
    height: calc(var(--hs-vh) * 1.9);
}

.hs-plugin-stage {
    position: sticky;
    top: 0;
    height: var(--hs-vh);
    display: flex;
    align-items: stretch;
}

.hs-plugin-track--static {
    height: auto;
}

.hs-plugin-track--static .hs-plugin-stage {
    position: relative;
    height: auto;
}

.hs-lower__sec--finale {
    padding-top: 12px;
    background: linear-gradient(180deg, transparent 0%, rgb(9 5 7 / 0.36) 28%, rgb(8 4 6 / 0.72) 100%);
}

.hs-lower--day .hs-lower__sec--finale {
    padding-top: 12px;
    background: transparent;
}

/* ── 全站常驻极简吸顶导航条（零高度占位 + 磨砂胡桃/羊皮纸玻璃） ── */
.hs-sticky-wrap {
    position: sticky;
    top: 0;
    height: 0;
    overflow: visible;
    z-index: 40;
    pointer-events: none;
}

.hs-sticky-nav {
    position: relative;
    height: 46px;
    padding: 0 28px;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    background: rgb(16 12 10 / 0.76);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    border-bottom: 1px solid rgb(200 164 107 / 0.16);
    color: #f5efe6;
    opacity: 0;
    transform: translate3d(0, -100%, 0);
    pointer-events: none;
    transition: opacity 220ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.hs-sticky-nav.is-shown {
    opacity: 1;
    transform: translate3d(0, 0, 0);
    pointer-events: auto;
}

.hs-sticky-nav--day {
    background: rgb(245 239 228 / 0.84);
    border-bottom-color: rgb(154 107 59 / 0.2);
    color: #1f1914;
}

.hs-sticky-nav__brand {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: inherit;
    font-family: var(--hs-latin);
    font-size: 15px;
    font-weight: 560;
    letter-spacing: 0.01em;
    text-decoration: none;
    flex: none;
}

.hs-sticky-nav__mark {
    width: 20px;
    height: 20px;
    color: #c8a46b;
}

.hs-sticky-nav--day .hs-sticky-nav__mark {
    color: #9a6b3b;
}

.hs-sticky-nav__tabs {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.hs-sticky-nav__tab {
    position: relative;
    height: 30px;
    padding: 0 11px;
    border: none;
    border-radius: 999px;
    background: transparent;
    color: rgb(245 239 230 / 0.56);
    font-family: var(--hs-serif);
    font-size: 12.5px;
    letter-spacing: 0.04em;
    white-space: nowrap;
    cursor: pointer;
    transition: color 160ms ease, background 160ms ease;
}

.hs-sticky-nav--day .hs-sticky-nav__tab {
    color: rgb(31 25 20 / 0.58);
}

.hs-sticky-nav__tab:hover {
    color: inherit;
}

.hs-sticky-nav__tab.is-now {
    color: #f3d79e;
    background: rgb(200 164 107 / 0.14);
}

.hs-sticky-nav--day .hs-sticky-nav__tab.is-now {
    color: #6b451a;
    background: rgb(154 107 59 / 0.14);
}

.hs-sticky-nav__where-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 10px;
    border: 1px solid rgb(200 164 107 / 0.28);
    border-radius: 999px;
    background: rgb(200 164 107 / 0.08);
    font-family: var(--hs-serif);
    font-size: 12.5px;
    letter-spacing: 0.04em;
    color: #f3d79e;
    white-space: nowrap;
    cursor: pointer;
}

.hs-sticky-nav--day .hs-sticky-nav__where-btn {
    border-color: rgb(154 107 59 / 0.3);
    background: rgb(154 107 59 / 0.08);
    color: #6b451a;
}

.hs-sticky-nav__chev {
    width: 13px;
    height: 13px;
    transition: transform 160ms ease;
}

.hs-sticky-nav__chev.is-open {
    transform: rotate(180deg);
}

.hs-mobile-drawer {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding: 12px 14px;
    background: rgb(18 13 12 / 0.96);
    border-bottom: 1px solid rgb(200 164 107 / 0.24);
    pointer-events: auto;
}

.hs-mobile-drawer--day {
    background: rgb(246 240 229 / 0.96);
    border-bottom-color: rgb(154 107 59 / 0.24);
}

.hs-mobile-drawer__item {
    height: 30px;
    padding: 0 12px;
    border-radius: 999px;
    border: 1px solid rgb(200 164 107 / 0.24);
    background: transparent;
    color: rgb(245 239 230 / 0.82);
    font-family: var(--hs-serif);
    font-size: 12.5px;
    cursor: pointer;
}

.hs-mobile-drawer__item.is-now {
    border-color: #d6b274;
    background: rgb(200 164 107 / 0.18);
    color: #f6e0b3;
}

.hs-mobile-drawer--day .hs-mobile-drawer__item {
    border-color: rgb(154 107 59 / 0.26);
    color: #362516;
}

.hs-mobile-drawer--day .hs-mobile-drawer__item.is-now {
    border-color: #8c5c26;
    background: rgb(154 107 59 / 0.14);
    color: #5b3812;
}

.hs-sticky-nav__ops {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex: none;
}

.hs-sticky-nav__icon {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 999px;
    border: 1px solid rgb(200 164 107 / 0.24);
    background: transparent;
    color: rgb(245 239 230 / 0.78);
    cursor: pointer;
    transition: border-color 160ms ease, color 160ms ease;
}

.hs-sticky-nav--day .hs-sticky-nav__icon {
    border-color: rgb(154 107 59 / 0.28);
    color: rgb(31 25 20 / 0.78);
}

.hs-sticky-nav__icon:hover {
    border-color: #c8a46b;
    color: #f3d79e;
}

.hs-sticky-nav--day .hs-sticky-nav__icon:hover {
    border-color: #9a6b3b;
    color: #6b451a;
}

.hs-sticky-nav__icon span {
    width: 14px;
    height: 14px;
}

.hs-sticky-nav__cta {
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 0 12px;
    border-radius: 999px;
    border: 1px solid rgb(200 164 107 / 0.56);
    background: rgb(200 164 107 / 0.16);
    color: #f6dfad;
    font-family: var(--hs-serif);
    font-size: 12px;
    letter-spacing: 0.06em;
    text-decoration: none;
    transition: background 160ms ease, border-color 160ms ease;
}

.hs-sticky-nav__cta:hover {
    background: rgb(200 164 107 / 0.28);
    border-color: #e6c280;
}

.hs-sticky-nav--day .hs-sticky-nav__cta {
    border-color: rgb(154 107 59 / 0.52);
    background: rgb(154 107 59 / 0.12);
    color: #5b3812;
}

.hs-sticky-nav__top {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 28px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1px solid rgb(200 164 107 / 0.24);
    background: transparent;
    color: rgb(245 239 230 / 0.76);
    font-family: var(--hs-serif);
    font-size: 12px;
    letter-spacing: 0.04em;
    cursor: pointer;
    transition: border-color 160ms ease, color 160ms ease;
}

.hs-sticky-nav--day .hs-sticky-nav__top {
    border-color: rgb(154 107 59 / 0.28);
    color: rgb(31 25 20 / 0.76);
}

.hs-sticky-nav__top:hover {
    border-color: #c8a46b;
    color: #f3d79e;
}

.hs-sticky-nav--day .hs-sticky-nav__top:hover {
    border-color: #9a6b3b;
    color: #6b451a;
}

.hs-sticky-nav__top .i-lucide-arrow-up {
    width: 13px;
    height: 13px;
}

.hs-sticky-nav__tab:focus-visible,
.hs-sticky-nav__icon:focus-visible,
.hs-sticky-nav__cta:focus-visible,
.hs-sticky-nav__top:focus-visible,
.hs-sticky-nav__brand:focus-visible {
    outline: 2px solid #c8a46b;
    outline-offset: 2px;
}

.hs--narrow .hs-sticky-nav {
    padding: 0 14px;
}
.hs-seal {
    position: absolute;
    pointer-events: none;
}

.hs-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: 0;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}
.hs-nav__daynight {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border: 1px solid transparent;
    border-radius: 999px;
    background:
        linear-gradient(rgb(24 15 19 / 0.7), rgb(24 15 19 / 0.7)) padding-box,
        var(--hs-gilt) border-box;
    color: var(--hs-gold-light);
    cursor: pointer;
    transition: box-shadow 200ms ease;
}

.hs-nav__daynight:hover {
    box-shadow: 0 0 14px rgb(240 201 135 / 0.35);
}

.hs-nav__daynight:focus-visible {
    outline: 2px solid var(--hs-gold-light);
    outline-offset: 3px;
}

.hs-nav__daynight span {
    width: 15px;
    height: 15px;
}

/* 换一台工作台时压上的薄暮（恢复时正文对不上，不能就地摆回去）。 */
.hs-veil {
    position: absolute;
    inset: 0;
    border-radius: 10px;
    background: rgb(18 12 16 / 0.72);
    pointer-events: none;
}

/* 换幕时工作台微微往后退，换好以后回来（新挂的一台一出来就是退着的，揭开时往前回到原处）。 */
.hs-desk {
    transition: transform 300ms var(--hs-ease);
}

.hs-desk.is-receded {
    transform: scale(0.985);
}

@media (prefers-reduced-motion: reduce) {
    .hs-desk {
        transition: none;
    }

    .hs-desk.is-receded {
        transform: none;
    }
}

/*
 * ── 昼 ──
 * 第 6 轮起白天的墙是亮的，字换成深墨。第 12 轮（开发者：首屏的上半部分还是米黄色）墙换成午后斜阳照着的虚焦胡桃木
 * （`SanctumScene.vue`，@designer 第 12 轮方案 A），首屏的字与导航、窄屏的字幕与章节条跟着回到夜里那套浅色，只是金更暖。
 * 按钮与昼夜开关照旧。
 */
.hs--day {
    --hs-gold: #dcae66;
    --hs-gold-light: #efc97f;
    background: #2e1a10;
}

/* 导航压在窗光最亮的左上角：顶上一道深暖的渐变托住浅色字。 */
.hs--day .hs-nav {
    background: linear-gradient(rgb(30 15 8 / 0.55), rgb(30 15 8 / 0.18) 70%, transparent);
}

.hs--day .hs-nav__links a {
    color: rgb(245 231 208 / 0.74);
}

.hs--day .hs-nav__brand,
.hs--day .hs-nav__links a:hover {
    color: #f5e7d0;
}

.hs--day .hs-nav__daynight,
.hs--day .hs-daynight {
    background:
        linear-gradient(rgb(250 244 232 / 0.86), rgb(250 244 232 / 0.86)) padding-box,
        var(--hs-gilt) border-box;
    color: #6f4a17;
}

.hs--day .hs-hero__title {
    background: linear-gradient(180deg, #fffaf0 0%, #fbf2e1 55%, #ecc68e 100%);
    background-clip: text;
    filter: drop-shadow(0 2px 16px rgb(24 11 5 / 0.6));
}

.hs--day .hs-hero__lede {
    color: #efe0c6;
}

.hs--day .hs-hero__note {
    color: rgb(242 225 198 / 0.8);
}

.hs-hand--day .hs-pointer {
    filter: drop-shadow(0 3px 6px rgb(64 38 18 / 0.5)) drop-shadow(0 0 8px rgb(255 244 214 / 0.9));
}

.hs--day .hs-veil {
    background: rgb(236 230 218 / 0.8);
}

/*
 * 白天活书桌的眉题、章节条与昼夜钮（推窗见光定稿）：
 * 宽屏落地后四周已融亮为午后羊皮纸书房，改深墨与古铜与吸顶顶栏及 01–06 幕浑然一体；窄屏仍压在首屏暖木上，用温润浅字与暖金。
 */
.hs--day .hs-eyebrow__line {
    color: rgb(250 240 222 / 0.94);
}

.hs--day .hs-eyebrow__title {
    color: #f3dc9e;
    text-shadow: 0 1px 10px rgb(40 20 8 / 0.45);
}

.hs--day .hs-eyebrow__line::before {
    background: linear-gradient(transparent, #d8b06a, transparent);
}

.hs--day .hs-rail {
    --cr-gold: #d8b06a;
    --cr-gold-light: #f3dc9e;
    --cr-dim: rgb(240 214 160 / 0.46);
    --cr-ink: rgb(250 238 214 / 0.8);
    --cr-glow: rgb(240 200 120 / 0.3);
    --cr-plate: rgb(58 36 20 / 0.62);
    --cr-tip-core: #fff3cf;
}

.hs--day:not(.hs--narrow) .hs-eyebrow__line {
    color: rgb(42 30 20 / 0.88);
}

.hs--day:not(.hs--narrow) .hs-eyebrow__title {
    color: #82511a;
    text-shadow: none;
}

.hs--day:not(.hs--narrow) .hs-eyebrow__line::before {
    background: linear-gradient(transparent, rgb(154 107 59 / 0.48), transparent);
}

.hs--day:not(.hs--narrow) .hs-rail {
    --cr-gold: #9a6b3b;
    --cr-gold-light: #6b4112;
    --cr-dim: rgb(132 98 60 / 0.34);
    --cr-ink: rgb(56 42 28 / 0.78);
    --cr-glow: rgb(154 107 59 / 0.16);
    --cr-plate: rgb(252 248 240 / 0.88);
    --cr-tip-core: #7c4b14;
}

.hs--day:not(.hs--narrow) .hs-daynight {
    background:
        linear-gradient(rgb(252 248 240 / 0.9), rgb(244 236 222 / 0.92)) padding-box,
        linear-gradient(135deg, #c99a52 0%, #8a5c1c 50%, #6f4a17 100%) border-box;
    color: #362516;
    box-shadow: 0 6px 16px rgb(68 46 22 / 0.1);
}

.hs--day:not(.hs--narrow) .hs-daynight__icon {
    color: #8a5a20;
}

.hs--day .hs-next {
    background: #2e1a10;
}
/* ── 窄屏：首屏文字在上，工作台平放在下面；字幕在首屏文字退场后的上方 ── */

.hs--narrow .hs-nav {
    height: 52px;
    padding-inline: 18px;
}

.hs--narrow .hs-nav__links {
    gap: 16px;
}

/* 390 宽放不下品牌、三个链接与昼夜开关：更新日志先收起来。 */
.hs--narrow .hs-nav__extra {
    display: none;
}

.hs--narrow .hs-hero {
    top: 62px;
    width: calc(100% - 36px);
}

.hs--narrow .hs-hero__tagline {
    margin-bottom: 6px;
    font-size: 17px;
}

.hs--narrow .hs-hero__flourish {
    width: 220px;
    margin-top: 8px;
}

.hs--narrow .hs-hero__lede {
    margin-top: 10px;
    font-size: 14.5px;
    line-height: 1.7;
}

.hs--narrow .hs-hero__actions {
    gap: 14px;
    margin-top: 16px;
}

.hs--narrow .hs-hero__actions {
    flex-wrap: wrap;
    justify-content: center;
}

.hs--narrow .hs-hero__note {
    display: none;
}

.hs--narrow .hs-caption__line {
    font-size: 15px;
}

.hs--narrow .hs-caption__row {
    flex-wrap: wrap;
}

@media (prefers-reduced-motion: reduce) {
    .hs-hero > *,
    .hs-nav {
        transition: none;
    }

    .hs-pointer svg,
    .hs-keys-enter-active,
    .hs-keys-leave-active {
        transition: none;
    }
}
</style>
