<script setup lang="ts">
/**
 * 一起开书（同名 .md）：铺满窗口的四幕。星海垫在最下面，从头到尾是同一片，换幕只移动镜头；上面是顶栏、星璃和这一幕要写的东西。
 */
import {AlertDialog, Button, ChoiceGroup, IconButton, Tooltip} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption, ChoiceGroupValue} from "@notnotype/nb-ui/components";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, watch} from "vue";

import type {OpeningProps} from "nbook/plugins/projects/shared/contracts";
import {usePageDark} from "nbook/ui/theme/use-page-dark";

import type {CosmosScene, SceneBond} from "../cosmos/scene";
import {isStarted, MAX_PEOPLE} from "../draft";
import type {Opening, SkyStar} from "../opening";
import {genreOf} from "../seeds/genres";
import {useBookOpeningText} from "../text";
import CastSheet from "./CastSheet.vue";
import CosmosStage from "./CosmosStage.vue";
import GeneBar from "./GeneBar.vue";
import GenreAtlas from "./GenreAtlas.vue";
import LyraDesk from "./LyraDesk.vue";
import ManualDesk from "./ManualDesk.vue";
import PactSheet from "./PactSheet.vue";
import WorldSheet from "./WorldSheet.vue";

defineOptions({name: "BookOpening"});

const props = defineProps<{
    opening: Opening;
    templates: OpeningProps["templates"];
    create: OpeningProps["create"];
}>();
const emit = defineEmits<{
    /** 回到书架；草稿留着。 */
    close: [];
    /** 新书已经落盘：打开它。 */
    open: [id: string];
}>();
const text = useBookOpeningText();
const dark = usePageDark();

const ACTS = [0, 1, 2, 3] as const;
/** 窄到这个宽度以下改成上下排；与样式里的容器查询一致。 */
const NARROW_WIDTH = 900;

const root = ref<HTMLElement | null>(null);
const stage = ref<InstanceType<typeof CosmosStage> | null>(null);
const cast = ref<InstanceType<typeof CastSheet> | null>(null);
const heading = ref<HTMLElement | null>(null);
const narrow = ref(false);
const collapsed = ref(false);
const atlas = ref(false);
const askSample = ref(false);
const askStartOver = ref(false);
const litRule = ref<string | null>(null);
const bonds = ref<readonly SceneBond[]>([]);

const draft = computed(() => props.opening.draft);
const manual = computed(() => draft.value.mode === "manual");
const act = computed(() => draft.value.act);
const mode = computed(() => draft.value.mode);
const modeOptions = computed<ChoiceGroupOption[]>(() => [
    {value: "cocreate", label: text("shell.cocreate"), testId: "opening-cocreate"},
    {value: "manual", label: text("shell.manual"), testId: "opening-manual"},
]);
function onMode(value: ChoiceGroupValue): void {
    if (value === "cocreate" || value === "manual") props.opening.setMode(value);
}
const started = computed(() => isStarted(draft.value));
/** 这一幕里作者亲手写过几处：这些字星璃不会改写。空格子不算。 */
const mine = computed(() => {
    const {fields, rules, places} = draft.value;
    if (act.value === 1) return Object.values(fields).filter((field) => field.by === "human" && field.text.trim() !== "").length;
    return [...rules, ...places].filter((item) => item.by === "human" && `${item.name}${item.text}`.trim() !== "").length;
});
const sky = computed(() => props.opening.stars(props.templates));
/** 选了口吻：合拍的题材亮着，别的退下去。示例书、插件的模板没有口吻，跟着退半步。 */
const stars = computed(() => sky.value.map((star) => {
    const {tone} = draft.value;
    if (tone === null) return {...star, glow: 1};
    const fits = star.genre !== null && genreOf(star.genre)?.tones.includes(tone) === true;
    return {...star, glow: fits ? 1 : 0.3};
}));
const genres = computed(() => sky.value.filter((star) => star.kind === "genre").length);
const sample = computed(() => sky.value.find((star) => star.kind === "sample") ?? null);

const scene = computed<Omit<CosmosScene, "stars" | "hovered">>(() => {
    const {star, devices, relation, tone, biome, rules} = draft.value;
    return {
        act: act.value,
        quiet: manual.value,
        dark: dark.value,
        selected: star,
        genes: {rebirth: devices.includes("rebirth"), crossing: devices.includes("crossing"), system: devices.includes("system"), infinite: devices.includes("infinite"), twin: relation === "two-heroines" || relation === "two-heroes"},
        tone,
        biome,
        rules: rules.map((rule) => rule.id),
        litRule: litRule.value,
        bonds: act.value === 3 && !manual.value ? bonds.value : [],
    };
});

let observer: ResizeObserver | null = null;
onMounted(() => {
    const element = root.value!;
    const measure = (): void => {
        const next = element.clientWidth < NARROW_WIDTH;
        if (next !== narrow.value) {
            narrow.value = next;
            collapsed.value = next && act.value > 0;
        }
    };
    measure();
    observer = new ResizeObserver(measure);
    observer.observe(element);
    element.focus({preventScroll: true});
});
onBeforeUnmount(() => observer?.disconnect());

watch(act, async (next) => {
    litRule.value = null;
    // 窄屏上内容要紧：离开星海后星璃先收成一行。
    if (narrow.value) collapsed.value = next > 0;
    await nextTick();
    if (next > 0 && !manual.value) heading.value?.focus({preventScroll: true});
});

function pick(star: SkyStar): void {
    if (star.kind === "sample") {
        askSample.value = true;
        return;
    }
    props.opening.choose(star);
}
function pickFromAtlas(star: SkyStar): void {
    atlas.value = false;
    if (star.kind === "sample" || act.value !== 0 || manual.value) {
        if (manual.value) props.opening.setMode("cocreate");
        pick(star);
    } else stage.value?.approach(star);
}
function blank(): void {
    atlas.value = false;
    props.opening.startBlank();
}
/** 没有主意的时候：从亮着的题材里随手挑一颗。 */
function any(): void {
    const pool = stars.value.filter((star) => star.genre !== null && star.glow === 1);
    const star = pool[Math.floor(Math.random() * pool.length)];
    if (star !== undefined) stage.value?.approach(star);
}
async function land(): Promise<void> {
    const id = await props.opening.land(props.templates, props.create);
    if (id !== null) emit("open", id);
}
async function landSample(): Promise<string | null> {
    const id = await props.opening.landSample(text("sky.sampleTitle"), props.create);
    if (id === null) return props.opening.refusal.value?.message ?? text("lyra.failed");
    emit("open", id);
    return null;
}
/** 书名没写就想成书：窄处没有顶栏里的书名，回到题名那一幕去写。 */
const needsTitle = computed(() => props.opening.refusal.value?.field === "title");
</script>

<template>
    <div ref="root" class="opening" role="dialog" aria-modal="true" tabindex="-1" :aria-label="text('shell.title')" :data-act="act" data-book-opening>
        <CosmosStage ref="stage" :scene="scene" :stars="stars" :interactive="act === 0 && !manual" :label="`${text('sky.label')} · ${text('sky.hint')}`" @pick="pick" @rest="(x, y) => opening.explore(x, y)" />
        <div class="veil" :class="{on: act > 0 && act < 3 && !manual}" aria-hidden="true"></div>

        <div class="titlebar" aria-hidden="true" data-desktop-titlebar="plain"></div>
        <header class="top">
            <div class="top-start">
                <IconButton size="md" icon-class="i-lucide-arrow-left" :title="text('shell.back')" data-opening-back @click="emit('close')" />
                <span class="brand">{{ text("shell.title") }}</span>
                <span v-if="draft.fields.title.text.trim() !== ''" class="book" :title="draft.fields.title.text" data-opening-title>{{ draft.fields.title.text }}</span>
            </div>
            <nav v-if="!manual" class="acts nb-surface-glass-elevated" :aria-label="text('shell.acts')">
                <button v-for="index in ACTS" :key="index" type="button" class="act nb-ui-focus-ring-offset" :aria-current="act === index ? 'step' : undefined" :aria-label="text(`shell.act${index}`)" :disabled="index > 0 && !started" :data-opening-act="index" @click="opening.goTo(index)">
                    <span class="dot" aria-hidden="true"></span><span class="act-name">{{ text(`shell.act${index}`) }}</span>
                </button>
            </nav>
            <div class="top-end">
                <IconButton v-if="started" size="md" icon-class="i-lucide-rotate-ccw" :title="text('shell.startOver')" data-opening-start-over @click="askStartOver = true" />
                <ChoiceGroup :model-value="mode" size="sm" class="flex-nowrap" :aria-label="text('shell.mode')" :options="modeOptions" data-opening-mode @update:model-value="onMode" />
            </div>
        </header>

        <main class="content">
            <ManualDesk v-if="manual" :opening="opening" @land="land" />

            <template v-else-if="act === 0">
                <GeneBar class="sky-genes" layout="strip" :draft="draft" @change="Object.assign(opening.draft, $event)" />
                <p v-if="opening.condensing.value || (opening.exhausted.value && opening.model.value !== 'ready')" class="sky-note" role="status" data-sky-note>
                    <template v-if="opening.condensing.value"><span class="glint" aria-hidden="true"></span>{{ text("sky.condensing") }}</template>
                    <template v-else>{{ text("sky.exhausted") }}<Button size="sm" variant="ghost" @click="opening.openModels()">{{ text("lyra.configure") }}</Button></template>
                </p>
            </template>

            <section v-else-if="act < 3" class="sheet" :aria-label="act === 1 ? text('pact.heading') : text('world.heading')" :data-sheet="act">
                <div class="sheet-head">
                    <h2 ref="heading" class="heading" tabindex="-1">{{ act === 1 ? text("pact.heading") : text("world.heading") }}</h2>
                    <span v-if="mine > 0" class="mine" data-sheet-mine><span class="i-lucide-feather" aria-hidden="true"></span>{{ text("field.mine") }} {{ mine }}</span>
                </div>
                <div class="scroll" tabindex="-1">
                    <PactSheet v-if="act === 1" :opening="opening" :templates="templates" />
                    <WorldSheet v-else :opening="opening" @light="litRule = $event" />
                </div>
                <footer class="sheet-foot">
                    <Button size="lg" variant="secondary" data-opening-previous @click="opening.goTo(act - 1)">{{ act === 1 ? text("pact.back") : text("world.back") }}</Button>
                    <Button size="lg" variant="primary" data-opening-next @click="opening.goTo(act + 1)">{{ act === 1 ? text("pact.next") : text("world.next") }}</Button>
                </footer>
            </section>

            <section v-else class="stage-cast" :aria-label="text('cast.heading')" data-sheet="3">
                <h2 ref="heading" class="heading" tabindex="-1">{{ text("cast.heading") }}</h2>
                <CastSheet ref="cast" class="cast" :opening="opening" :narrow="narrow" @bonds="bonds = $event" />
            </section>
        </main>

        <div v-if="!manual" class="corner" :class="{collapsed}">
            <LyraDesk v-model:collapsed="collapsed" :opening="opening" @any="any" />
        </div>

        <div v-if="!manual && act === 0" class="dock">
            <div class="tools" role="group" :aria-label="text('sky.tools')">
                <IconButton size="sm" icon-class="i-lucide-minus" :title="text('sky.zoomOut')" data-sky-out @click="stage?.zoom(0.8)" />
                <IconButton size="sm" icon-class="i-lucide-locate" :title="text('sky.center')" data-sky-center @click="stage?.recenter()" />
                <IconButton size="sm" icon-class="i-lucide-plus" :title="text('sky.zoomIn')" data-sky-in @click="stage?.zoom(1.25)" />
            </div>
            <div class="starts nb-surface-glass-elevated">
                <Button size="md" variant="ghost" data-start-manual @click="opening.setMode('manual')"><span class="long">{{ text("sky.manual") }}</span><span class="short">{{ text("sky.manualShort") }}</span></Button>
                <span class="sep" aria-hidden="true"></span>
                <Button size="md" variant="ghost" data-start-blank @click="blank">{{ text("sky.blank") }}</Button>
                <span v-if="sample !== null" class="sep" aria-hidden="true"></span>
                <Button v-if="sample !== null" size="md" variant="accent" data-start-sample @click="askSample = true"><span class="long"><span class="i-lucide-sparkle spark" aria-hidden="true"></span>{{ text("sky.samplePick") }}</span><span class="short">{{ text("sky.sampleShort") }}</span></Button>
                <span class="sep" aria-hidden="true"></span>
                <Button size="md" variant="ghost" data-start-atlas @click="atlas = true"><span class="long">{{ text("sky.atlas", {count: genres}) }}</span><span class="short">{{ text("sky.atlasShort") }}</span></Button>
            </div>
        </div>

        <div v-if="!manual && act === 3" class="finish">
            <p v-if="opening.refusal.value !== null" class="refusal nb-surface-glass-elevated" role="alert" data-opening-refusal>
                {{ opening.refusal.value.message }}
                <Button v-if="needsTitle" size="sm" variant="ghost" data-opening-fix-title @click="opening.goTo(1)">{{ text("pact.heading") }}</Button>
            </p>
            <div class="finish-row nb-surface-glass-elevated">
                <Button size="lg" variant="ghost" data-opening-previous @click="opening.goTo(2)">{{ text("cast.back") }}</Button>
                <Tooltip v-if="!narrow" :text="text('cast.add')">
                    <Button size="lg" variant="secondary" icon-class="i-lucide-user-plus" :aria-label="text('cast.add')" :disabled="draft.people.length >= MAX_PEOPLE" data-add-person @click="cast?.add()" />
                </Tooltip>
                <Button size="lg" variant="primary" :loading="opening.creating.value" data-opening-land @click="land">{{ opening.creating.value ? text("cast.landing") : text("cast.land") }}</Button>
            </div>
        </div>

        <GenreAtlas v-model:open="atlas" :stars="sky" @pick="pickFromAtlas" @blank="blank" />
        <AlertDialog v-model:open="askSample" tone="neutral" :title="text('sky.sampleConfirmTitle')" :description="text('sky.sampleConfirmText')" :confirm-label="text('sky.sampleConfirm')" :cancel-label="text('shell.cancel')" :run="landSample" />
        <AlertDialog v-model:open="askStartOver" :title="text('shell.startOverTitle')" :description="text('shell.startOverText')" :confirm-label="text('shell.startOverConfirm')" :cancel-label="text('shell.cancel')" @confirm="opening.startOver()" />
    </div>
</template>

<style scoped>
.opening {
    container: opening / inline-size;
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--bg-main);
    color: var(--text-main);
    outline: none;
    animation: arrive var(--motion-enter) var(--ease-spring);
}

.titlebar {
    flex: none;
    height: var(--nb-window-frame-height, 0px);
}

.top {
    position: relative;
    z-index: 2;
    display: grid;
    flex: none;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    gap: var(--space-6);
    align-items: center;
    height: 60px;
    padding: 0 20px;
    /* 顶栏没有底：星尘流到顶上时，靠这层渐隐把字托出来。 */
    background: linear-gradient(to bottom, color-mix(in srgb, var(--bg-main) 82%, transparent), transparent);
}

.top-start,
.top-end {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-4);
}

.top-end {
    grid-column: 3;
    justify-content: flex-end;
}

.brand {
    flex: none;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
}

.book {
    min-width: 0;
    overflow: hidden;
    padding-left: var(--space-5);
    border-left: 1px solid var(--divider);
    color: var(--text-secondary);
    font-family: var(--font-display);
    font-size: var(--text-md);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 四幕的浮岛：一层玻璃把它从星尘里托出来，幕与幕之间一小段线，读作先后而不是几个并列的选项。 */
.acts {
    display: flex;
    gap: 14px;
    padding: 3px;
    border-radius: var(--radius-pill);
    box-shadow: var(--glass-rim), 0 6px 18px -6px color-mix(in srgb, var(--shadow-color) 12%, transparent);
}

.act {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 13px;
    border: 1px solid transparent;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-spring), color var(--motion-fast) var(--ease-spring);
}

.act + .act::before {
    content: "";
    position: absolute;
    top: 50%;
    right: calc(100% + 3px);
    width: 10px;
    height: 1px;
    background: var(--border-color);
}

.act:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.act:disabled {
    cursor: default;
}

.act[aria-current="step"] {
    border-color: var(--border-accent);
    background: var(--accent-bg);
    color: var(--accent-text);
}

.dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: currentcolor;
    opacity: 0.45;
    transition: opacity var(--motion-fast) var(--ease-spring), transform var(--motion-base) var(--ease-spring);
}

.act[aria-current="step"] .dot {
    opacity: 1;
    transform: scale(1.25);
}

.content {
    position: relative;
    z-index: 1;
    flex: 1;
    min-height: 0;
    pointer-events: none;
}

.content > :deep(*) {
    pointer-events: auto;
}

.sky-genes {
    margin: 0 auto;
}

.sky-note {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
    margin: var(--space-4) auto 0;
    width: fit-content;
    max-width: calc(100% - 32px);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    text-shadow: 0 0 4px var(--bg-main), 0 0 8px var(--bg-main);
}

.glint {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent-main);
    animation: glint calc(var(--motion-layout) * 3) var(--ease-loop) infinite;
}

/* 面板没有框：靠一层往右渐实的底色把字从星尘里托出来。 */
.veil {
    position: absolute;
    inset: 0 0 0 auto;
    width: 640px;
    max-width: 100%;
    background: linear-gradient(to right, transparent, color-mix(in srgb, var(--bg-main) 88%, transparent) 26%, var(--bg-main) 60%);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-move) var(--ease-spring);
}

.veil.on {
    opacity: 1;
}

.sheet {
    position: absolute;
    inset: 0 0 0 auto;
    display: flex;
    flex-direction: column;
    width: 464px;
    padding: 8px 32px 20px 16px;
    animation: rise var(--motion-enter) var(--ease-spring);
}

.heading {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-xl);
    font-weight: var(--weight-strong);
    outline: none;
}

.sheet-head {
    display: flex;
    flex: none;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-5);
    margin-bottom: var(--space-6);
    padding-bottom: var(--space-5);
    border-bottom: 1px solid var(--divider);
}

.mine {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.scroll {
    flex: 1;
    min-height: 0;
    margin: 0 -12px;
    padding: 0 12px var(--space-6);
    overflow-y: auto;
    outline: none;
}

.sheet-foot {
    display: grid;
    flex: none;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-4);
    padding-top: var(--space-6);
    border-top: 1px solid var(--divider);
}

.stage-cast {
    position: absolute;
    /* 让出左下的星璃与右下的成书按钮。 */
    inset: 0 0 210px;
    animation: rise var(--motion-enter) var(--ease-spring);
}

.stage-cast .heading {
    position: absolute;
    top: 8px;
    left: 32px;
    z-index: 1;
}

.corner {
    position: absolute;
    bottom: 20px;
    left: 20px;
    z-index: 2;
    width: 400px;
    max-width: calc(100% - 40px);
}

.corner.collapsed {
    width: auto;
}

.dock {
    position: absolute;
    right: 20px;
    bottom: 20px;
    z-index: 2;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: var(--space-4);
}

.tools {
    display: flex;
    gap: var(--space-2);
}

.starts {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 6px;
    border-radius: var(--radius-dialog);
}

.sep {
    flex: none;
    width: 1px;
    height: 14px;
    background: var(--border-color);
}

.long {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.spark {
    font-size: 12px;
}

.short {
    display: none;
}

.finish {
    position: absolute;
    right: 24px;
    bottom: 24px;
    z-index: 2;
    display: grid;
    justify-items: end;
    gap: var(--space-4);
}

/* 底下是亮暗交错的星球，按钮要有自己的一层底才看得清。 */
.finish-row {
    display: flex;
    gap: var(--space-4);
    padding: 6px;
    border-radius: var(--radius-dialog);
}

.refusal {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    margin: 0;
    padding: var(--space-4) var(--space-5);
    border-radius: var(--radius-control-lg);
    color: var(--status-danger);
    font-size: var(--text-sm);
}

@container opening (max-width: 1239px) {
    .sky-genes {
        justify-content: flex-start;
    }
}

/* 英文的四个起点最长：再窄就会盖住左下的星璃，改用短写法。 */
@container opening (max-width: 1099px) {
    .long {
        display: none;
    }

    .short {
        display: inline;
    }
}

@container opening (max-width: 899px) {
    .top {
        grid-template-columns: auto minmax(0, 1fr) auto;
        gap: var(--space-4);
        height: 52px;
        padding: 0 8px;
    }

    .brand,
    .book {
        display: none;
    }

    .acts {
        justify-self: center;
        gap: 0;
    }

    .act {
        padding: 0 9px;
    }

    .act + .act::before,
    .sep {
        display: none;
    }

    .act:not([aria-current="step"]) .act-name {
        display: none;
    }

    .top-end {
        gap: 0;
    }

    .corner {
        right: 12px;
        bottom: 12px;
        left: 12px;
        width: auto;
        max-width: none;
    }

    .corner.collapsed {
        right: 12px;
    }

    .opening[data-act="0"] .corner,
    .opening[data-act="0"] .corner.collapsed {
        bottom: 72px;
    }

    .dock {
        right: 12px;
        bottom: 12px;
        left: 12px;
        align-items: stretch;
    }

    .tools {
        display: none;
    }

    .starts {
        justify-content: space-between;
        padding: 4px;
    }

    .veil {
        inset: 26% 0 0;
        width: auto;
        background: linear-gradient(to bottom, transparent, var(--bg-main) 18%);
    }

    .sheet,
    .stage-cast {
        inset: 30% 0 64px;
        width: auto;
        padding: 0 16px;
    }

    .stage-cast {
        display: flex;
        flex-direction: column;
        inset: 0 0 128px;
        padding: 8px 16px 0;
    }

    .stage-cast .heading {
        position: static;
        margin-bottom: var(--space-6);
    }

    .stage-cast .cast {
        flex: 1;
        min-height: 0;
        overflow: hidden auto;
    }

    .sheet-head {
        margin-bottom: var(--space-5);
    }

    .sheet-foot {
        padding: var(--space-5) 0;
    }

    .finish {
        right: 12px;
        bottom: 68px;
        left: 12px;
        justify-items: stretch;
    }

    .finish-row {
        justify-content: space-between;
    }
}

@keyframes arrive {
    from {
        opacity: 0;
    }
}

@keyframes rise {
    from {
        opacity: 0;
        transform: translateY(10px);
    }
}

@keyframes glint {
    50% {
        opacity: 0.25;
        transform: scale(0.7);
    }
}

@media (prefers-reduced-motion: reduce) {
    .opening,
    .sheet,
    .stage-cast,
    .glint {
        animation: none;
    }

    .veil,
    .act,
    .dot {
        transition: none;
    }
}
</style>
