<script setup lang="ts">
/**
 * 人物分页的展示层（同名 .md，docs/specs/canon/author-ui.md 输出 49、52），也是组织、地点、物品、物种的资料卡（输出 59，给 `image`）：
 * 本模块的图、短资料、现在的状态与几段文字。人物的立绘在页头的藏书票上（`Bookplate`），这里不画。只收属性、发事件；就地改的编辑器、来历与细节由绑定层经插槽放进来（`CharacterView.vue`）。
 */
import {ref, shallowRef} from "vue";

import {Button, DropdownMenu, IconButton, Input, Popover} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";
import "../../sheet-tone.css";
import CanonImage from "./CanonImage.vue";
import FieldCitations from "./FieldCitations.vue";
import type {CardAddable, CardFact, CardOwnImage, CardPassage} from "./character-card";

const props = withDefaults(defineProps<{
    facts: readonly CardFact[];
    condition?: CardPassage | null;
    passages?: readonly CardPassage[];
    /** 写不了的原因：值按钮不可用、悬停写它；可以写时为空。 */
    editReason?: string;
    /** 值按钮的 `data-edit` 写完整路径（`<命名空间>.<字段>`），宿主保存或放弃以后按它把焦点还回来；缺省只写字段名。 */
    namespace?: string;
    /** 现在的状态的细节展开着。 */
    conditionOpen?: boolean;
    /** 能自己加一项（类型允许实例字段）。 */
    canAdd?: boolean;
    presets?: readonly CardAddable[];
    removed?: readonly CardAddable[];
    /** 添加一项被拒的原因，写在自己写名字那一栏下面。 */
    addError?: string;
    adding?: boolean;
    /** “添加一项资料”的浮层开着。 */
    addOpen?: boolean;
    /** 本模块里的图（组织、地点、物品、物种）：点了发 `edit`，原地改。 */
    image?: CardOwnImage | null;
    /** 本模块的图的比例：方形（徽记、物品）或横版（地点）。 */
    imageShape?: "square" | "wide";
    /** 人物的卡还是组织、地点、物品、物种的资料卡：资料卡根上不写 `data-character-card`。 */
    variant?: "person" | "facts";
}>(), {variant: "person", condition: null, passages: () => [], editReason: "", namespace: "", conditionOpen: false, canAdd: false, presets: () => [], removed: () => [], addError: "", adding: false, addOpen: false, image: null, imageShape: "square"});

const emit = defineEmits<{
    /** 点了一个值：就地改它；`anchor` 是值按钮（浮层贴着它）。 */
    (event: "edit", id: string, anchor: HTMLElement): void;
    /** 点了“第 N 章改过”：看来历。 */
    (event: "origins", id: string, anchor: HTMLElement): void;
    (event: "toggle-condition"): void;
    (event: "add-preset", id: string): void;
    (event: "restore", id: string): void;
    (event: "add-own", label: string): void;
    (event: "rename", id: string): void;
    (event: "remove", id: string): void;
    (event: "update:addOpen", value: boolean): void;
}>();

defineSlots<{
    /** 每个值旁边：就地改的编辑器（浮层，锚在 `anchor`）。 */
    editor?(props: {id: string; anchor: HTMLElement | null}): unknown;
    /** 每段文字与现在的状态的位置上：就地改的编辑器，`anchor` 是原文按钮（编辑浮层锚在它下方）。 */
    "passage-editor"?(props: {id: string; anchor: HTMLElement | null}): unknown;
    /** 现在的状态展开时下面的细节。 */
    "condition-detail"?(props: {id: string}): unknown;
}>();

const text = useCanonText();
const anchors = shallowRef<Record<string, HTMLElement | null>>({});
const keep = (id: string) => (element: unknown) => {
    const next = element as HTMLElement | null;
    if (anchors.value[id] === next) return;
    anchors.value = {...anchors.value, [id]: next};
};
const own = ref("");
const blocked = (): boolean => props.editReason !== "";
const editKey = (id: string): string => (props.namespace === "" ? id : `${props.namespace}.${id}`);
const pick = (event: MouseEvent, id: string): void => emit("edit", id, event.currentTarget as HTMLElement);
/** 值按钮的读屏名带上是哪一项：一个刚建的人物有六七个“填写”。 */
const valueLabel = (label: string, shown: string | null): string => text("card.valueLabel", {label, value: shown ?? text("card.fill")});
const submitOwn = (): void => {
    const label = own.value.trim();
    if (label === "") return;
    emit("add-own", label);
};
defineExpose({clearOwn: () => (own.value = "")});
</script>

<template>
    <div class="character-card" :data-character-card="props.variant === 'facts' ? undefined : ''" :data-facts-card="props.namespace || undefined">
        <div class="character-card__top">
            <Transition name="character-card-fade">
                <div v-if="props.image?.status === 'image'" class="character-card__portrait-slot">
                    <button
                        :ref="keep(props.image.field)"
                        type="button"
                        class="character-card__portrait nb-ui-focus-ring"
                        :class="`character-card__portrait--${props.imageShape}`"
                        :disabled="blocked()"
                        :title="props.editReason || undefined"
                        :aria-label="valueLabel(props.image.label, props.image.alt || props.image.path)"
                        :data-own-image="props.image.status"
                        :data-edit="editKey(props.image.field)"
                        @click="pick($event, props.image.field)"
                    >
                        <CanonImage :path="props.image.path" :alt="props.image.alt" :fit="props.imageShape === 'square' ? 'contain' : 'cover'" />
                        <span class="character-card__portrait-action"><span class="i-lucide-image-up size-3.5" aria-hidden="true" />{{ text("card.changeImage") }}</span>
                    </button>
                    <slot name="editor" :id="props.image.field" :anchor="anchors[props.image.field] ?? null" />
                    <button v-if="props.image.mark !== undefined" type="button" class="character-card__mark character-card__mark--button character-card__mark--under nb-ui-focus-ring self-start" :title="props.image.mark" :data-origins="props.image.field" @click="emit('origins', props.image!.field, $event.currentTarget as HTMLElement)">{{ props.image.mark }}</button>
                </div>
            </Transition>
            <div class="character-card__main min-w-0 flex-1">
                <TransitionGroup tag="dl" name="character-card-row" class="character-card__facts">
                    <div v-for="fact in props.facts" :key="fact.id" class="character-card__fact" :data-fact="fact.id">
                        <dt>{{ fact.label }}</dt>
                        <dd>
                            <button
                                :ref="keep(fact.id)"
                                type="button"
                                class="character-card__value nb-ui-focus-ring"
                                :class="{'character-card__value--link': fact.link === true && fact.text !== null, 'character-card__value--empty': fact.text === null}"
                                :disabled="blocked()"
                                :title="props.editReason || fact.text || undefined"
                                :aria-label="valueLabel(fact.label, fact.text)"
                                :data-edit="editKey(fact.id)"
                                @click="pick($event, fact.id)"
                            >
                                <Transition name="nb-ui-switch" mode="out-in"><span :key="fact.text ?? ''">{{ fact.text ?? text("card.fill") }}</span></Transition>
                            </button>
                            <slot name="editor" :id="fact.id" :anchor="anchors[fact.id] ?? null" />
                            <FieldCitations compact :path="editKey(fact.id)" />
                            <button v-if="fact.mark !== undefined && fact.text !== null" type="button" class="character-card__mark character-card__mark--button nb-ui-focus-ring" :title="fact.mark" :data-origins="fact.id" @click="emit('origins', fact.id, $event.currentTarget as HTMLElement)">{{ fact.mark }}</button>
                            <DropdownMenu
                                v-if="fact.own === true"
                                :items="[{id: 'rename', label: text('card.rename')}, {id: 'remove', label: text('card.remove'), tone: 'danger'}]"
                                :disabled="blocked()"
                                root-class="character-card__more"
                                @select="(action: string) => (action === 'rename' ? emit('rename', fact.id) : emit('remove', fact.id))"
                            >
                                <IconButton size="sm" icon-class="i-lucide-ellipsis" :aria-label="text('card.more', {label: fact.label})" :data-more="fact.id" />
                            </DropdownMenu>
                        </dd>
                    </div>
                </TransitionGroup>
                <div v-if="props.canAdd || props.image?.status === 'empty'" class="character-card__actions">
                <Popover v-if="props.canAdd" :open="props.addOpen" side="bottom" align="start" content-class="canon-sheet-tone w-[19rem]" @update:open="(next: boolean) => emit('update:addOpen', next)">
                    <template #trigger>
                        <Button size="sm" variant="ghost" :disabled="blocked()" data-add-field><span class="i-lucide-plus size-3.5" aria-hidden="true" />{{ text("card.addField") }}</Button>
                    </template>
                    <div class="flex flex-col gap-2" data-add-field-panel>
                        <ul v-if="props.presets.length + props.removed.length > 0" class="m-0 max-h-56 list-none overflow-y-auto p-0">
                            <li v-for="preset in props.presets" :key="preset.id"><button type="button" class="nb-ui-menu-item w-full" :disabled="props.adding" :data-preset="preset.id" @click="emit('add-preset', preset.id)">{{ preset.label }}</button></li>
                            <li v-for="item in props.removed" :key="item.id"><button type="button" class="nb-ui-menu-item w-full" :disabled="props.adding" :data-restore="item.id" @click="emit('restore', item.id)"><span class="i-lucide-rotate-ccw size-3.5 text-[var(--text-secondary)]" aria-hidden="true" />{{ text("card.restore", {name: item.label}) }}</button></li>
                        </ul>
                        <form class="character-card__own" @submit.prevent="submitOwn">
                            <Input v-model="own" class="min-w-0 flex-1" size="sm" :placeholder="text('card.ownPlaceholder')" :aria-label="text('card.ownLabel')" :invalid="props.addError !== ''" />
                            <Button size="sm" variant="secondary" type="submit" :disabled="props.adding || own.trim() === ''">{{ text("card.add") }}</Button>
                        </form>
                        <p v-if="props.addError !== ''" role="alert" class="text-[length:var(--text-xs)] text-[var(--status-danger)]">{{ props.addError }}</p>
                    </div>
                </Popover>
                <!-- 没有图时不占左边那一大格（多数地点与物品一直没有图），只在这里留一个入口。 -->
                <template v-if="props.image?.status === 'empty'">
                    <!-- 外面包一层取锚点：nb-ui 的按钮经 ref 拿到的是组件，不是元素；编辑浮层锚在这一层上。 -->
                    <span :ref="keep(props.image.field)" class="inline-flex">
                        <Button
                            size="sm"
                            variant="ghost"
                            :disabled="blocked()"
                            :title="props.editReason || undefined"
                            data-add-image
                            data-own-image="empty"
                            :data-edit="editKey(props.image.field)"
                            @click="pick($event, props.image!.field)"
                        ><span class="i-lucide-image-plus size-3.5" aria-hidden="true" />{{ text("card.addImage") }}</Button>
                    </span>
                    <slot name="editor" :id="props.image.field" :anchor="anchors[props.image.field] ?? null" />
                </template>
                </div>

                <div v-if="props.condition !== null" class="character-card__condition">
                    <span class="character-card__label">{{ props.condition.label }}</span>
                    <div class="min-w-0">
                        <button :ref="keep(props.condition.id)" type="button" class="character-card__value character-card__value--wrap nb-ui-focus-ring" :class="{'character-card__value--empty': props.condition.text === null}" :aria-expanded="props.conditionOpen" :aria-label="valueLabel(props.condition.label, props.condition.text)" :data-condition="props.condition.id" @click="emit('toggle-condition')">
                            <Transition name="nb-ui-switch" mode="out-in"><span :key="props.condition.text ?? ''">{{ props.condition.text ?? props.condition.hint }}</span></Transition>
                        </button>
                        <FieldCitations :path="editKey(props.condition.id)" />
                        <slot name="passage-editor" :id="props.condition.id" :anchor="anchors[props.condition.id] ?? null" />
                    </div>
                    <!-- 语义档的来历就在它的细节里（起点与之后记下的各句）：“第 N 章改过”展开细节。 -->
                    <button v-if="props.condition.mark !== undefined && props.condition.text !== null" type="button" class="character-card__mark character-card__mark--button character-card__mark--aside nb-ui-focus-ring" :title="props.condition.mark" :aria-expanded="props.conditionOpen" :data-origins="props.condition.id" @click="emit('toggle-condition')">{{ props.condition.mark }}</button>
                    <Transition name="character-card-lift">
                        <div v-if="props.conditionOpen" class="character-card__detail" data-condition-detail>
                            <slot name="condition-detail" :id="props.condition.id" />
                        </div>
                    </Transition>
                </div>
            </div>
        </div>

        <section v-for="passage in props.passages" :key="passage.id" class="character-card__section" :data-passage="passage.id">
            <header>
                <h3>{{ passage.label }}</h3>
                <button v-if="passage.mark !== undefined && passage.text !== null" type="button" class="character-card__mark character-card__mark--button nb-ui-focus-ring" :title="passage.mark" :data-origins="passage.id" @click="emit('origins', passage.id, $event.currentTarget as HTMLElement)">{{ passage.mark }}</button>
            </header>
            <button
                :ref="keep(passage.id)"
                type="button"
                class="character-card__passage nb-ui-focus-ring"
                :class="{'character-card__passage--empty': passage.text === null}"
                :disabled="blocked()"
                :title="props.editReason || undefined"
                :aria-label="valueLabel(passage.label, passage.text)"
                :data-edit="editKey(passage.id)"
                @click="pick($event, passage.id)"
            >
                <Transition name="nb-ui-switch" mode="out-in"><span :key="passage.text ?? ''">{{ passage.text ?? passage.hint }}</span></Transition>
            </button>
            <FieldCitations :path="editKey(passage.id)" />
            <slot name="passage-editor" :id="passage.id" :anchor="anchors[passage.id] ?? null" />
        </section>
    </div>
</template>

<style scoped>
.character-card {
    container-type: inline-size;
    min-width: 0;
    font-size: var(--text-sm);
    color: var(--text-main);
}
.character-card__top {
    display: flex;
    gap: 1.75rem;
    align-items: flex-start;
}
.character-card__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
    margin-top: 0.5rem;
}
.character-card-fade-enter-active,
.character-card-fade-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}
.character-card-fade-enter-from,
.character-card-fade-leave-to {
    opacity: 0;
}
/* 本模块的图：宽度固定，宽窗口里不随窗口变大。 */
.character-card__portrait {
    position: relative;
    flex-shrink: 0;
    width: 11rem;
    aspect-ratio: 3 / 4;
    overflow: hidden;
    border-radius: var(--radius-panel);
    background: var(--bg-input);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--text-main) 12%, transparent), 0 8px 24px -12px color-mix(in srgb, var(--text-main) 35%, transparent);
}
.character-card__portrait--square {
    width: 9rem;
    aspect-ratio: 1;
}
.character-card__portrait--wide {
    width: 14rem;
    aspect-ratio: 4 / 3;
}
.character-card__portrait-action {
    position: absolute;
    right: 0.5rem;
    bottom: 0.5rem;
    display: inline-flex;
    align-items: center;
    gap: 0.125rem;
    padding: 0.125rem 0.5rem;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--bg-panel) 88%, transparent);
    font-size: var(--text-xs);
    color: var(--text-secondary);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.character-card__portrait:hover .character-card__portrait-action,
.character-card__portrait:focus-visible .character-card__portrait-action {
    opacity: 1;
}
/* 短资料排几列看右边这一栏有多宽（图占去一块以后），不看整张卡：条目页两侧栏都开着时这一栏只有三百多像素。 */
.character-card__main {
    container-type: inline-size;
}
.character-card__facts {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0 1.5rem;
    margin: 0;
}
/* 一项一行、行高固定：换成“填写”、多出“第 N 章改过”或行尾的按钮都不改变行的高度。 */
.character-card__fact {
    display: grid;
    grid-template-columns: 4.5rem minmax(0, 1fr);
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
    min-height: 2.25rem;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 85%, transparent);
}
.character-card__fact dt {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}
.character-card__label {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: 600;
}
.character-card__label::before {
    content: "";
    width: 6px;
    height: 6px;
    flex-shrink: 0;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
}
.character-card__fact dd {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
    margin: 0;
}
.character-card__value {
    min-width: 0;
    padding: 0.125rem 0.25rem;
    margin-left: -0.25rem;
    border-radius: var(--radius-control);
    font-weight: var(--weight-medium);
    text-align: left;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.character-card__value:not(:disabled):hover,
.character-card__value[aria-expanded="true"] {
    background: var(--bg-hover);
}
.character-card__value--wrap {
    white-space: normal;
    line-height: 1.65;
}
.character-card__value--link {
    color: var(--accent-text);
}
.character-card__value--empty {
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}
.character-card__portrait-slot {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: 0.375rem;
}
/* 标记可以是“「一句话」改过”（一句话最多 16 字），在 390 宽的条目页放不下：它比值、标题更愿意让出宽度（flex-shrink 大），放不下时单行截断，全文在悬停提示与按钮读屏名里。 */
.character-card__mark {
    flex: 0 100 auto;
    min-width: 3rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}
/* 值先拿够自己的宽度，标记只占剩下的：两个一起按比例收缩时，值哪怕只少零点几像素也会出省略号，“女”就成了“女…”。 */
.character-card__fact .character-card__mark {
    flex: 1 1 0;
    max-width: max-content;
    text-align: left;
}
/* 图下面的标记：宽度跟图（0 宽进内容宽度的计算、再撑满），不能把图这一栏撑宽。 */
.character-card__mark--under {
    width: 0;
    min-width: 100%;
    text-align: left;
}
/* 语义档行尾那一格是 auto 列，标记的内容宽度会撑大这一列：封顶让它收缩。 */
.character-card__mark--aside {
    max-width: 45cqw;
}
.character-card__mark--button {
    padding: 1px 0.4375rem;
    border-radius: var(--radius-pill);
    background: var(--canon-inset-bg);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.character-card__mark--button:hover {
    background: var(--accent-bg);
    color: var(--accent-text);
}
.character-card__condition .character-card__mark--button {
    background: var(--canon-folio-bg);
}
.character-card__condition .character-card__mark--button:hover {
    background: var(--accent-bg);
}
/* 自己加的项行尾的“更多”：常显、低对比度。 */
:deep(.character-card__more) {
    flex-shrink: 0;
    margin-left: auto;
    opacity: 0.55;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.character-card__fact:hover :deep(.character-card__more),
:deep(.character-card__more:focus-within) {
    opacity: 1;
}
.character-card__own {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--divider);
}
/* 语义档状态块（现在的状态 / 现状）：温和微凹纸笺底色 + 圆点指示，零左边框色条。 */
.character-card__condition {
    position: relative;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 0.75rem;
    margin-top: 0.875rem;
    padding: 0.625rem 0.75rem;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-control-lg);
    background: var(--canon-inset-bg);
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}
.character-card__condition:hover {
    border-color: var(--border-color);
}
.character-card__condition:has([aria-expanded="true"]) {
    border-color: var(--border-accent);
}
/* 细节挂在这一行的下面、浮着，后面的内容不动。 */
.character-card__detail {
    position: absolute;
    z-index: 1;
    top: calc(100% + 0.375rem);
    right: 0;
    left: 0;
    padding: 0.75rem;
    border-radius: var(--radius-panel);
    background: var(--canon-folio-bg);
    box-shadow: var(--elevation-raised), 0 0 0 1px var(--canon-folio-border);
}
.character-card__section {
    margin-top: 1.25rem;
    padding-top: 1rem;
    border-top: 1px solid color-mix(in srgb, var(--divider) 85%, transparent);
}
.character-card__section > header {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 0.25rem;
    padding: 0 0.5rem;
}
.character-card__section h3 {
    flex: 1;
    margin: 0;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-secondary);
}
/* 悬停的底色比文字宽出一点：内边距在按钮里，不用负的外边距（会越出这一栏）。标题同样缩进，与文字对齐。 */
.character-card__passage {
    display: block;
    width: 100%;
    padding: 0.25rem 0.5rem;
    border-radius: var(--radius-control);
    text-align: left;
    font-family: var(--font-prose);
    font-size: 0.9375rem;
    line-height: 1.78;
    white-space: pre-wrap;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.character-card__passage:not(:disabled):hover {
    background: var(--bg-hover);
}
.character-card__passage--empty {
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    line-height: 1.75rem;
    color: var(--text-muted);
}
.character-card-lift-enter-active,
.character-card-lift-leave-active,
.character-card-row-enter-active,
.character-card-row-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
}
.character-card-lift-enter-from,
.character-card-lift-leave-to,
.character-card-row-enter-from,
.character-card-row-leave-to {
    opacity: 0;
    transform: translateY(-4px);
}
.character-card-row-move {
    transition: transform var(--motion-move) var(--ease-layout);
}
/* 窄处图放到上面、缩小。资料这一栏要撑满整行：竖排时它按内容定宽，而它是尺寸容器、内容宽度算作 0，会被挤成一字宽。 */
@container (max-width: 520px) {
    .character-card__top {
        flex-direction: column;
        align-items: stretch;
        gap: 1rem;
    }
    .character-card__portrait {
        width: 8rem;
    }
    .character-card__portrait--wide {
        width: 100%;
        max-width: 20rem;
    }
}
/* 资料这一栏放不下两列（每列要给值留出地方：标签 4.5rem、值至少约 7rem，后面还有引处与“第 N 章改过”）时排成一列。 */
@container (max-width: 38rem) {
    .character-card__facts {
        grid-template-columns: minmax(0, 1fr);
    }
}
@media (prefers-reduced-motion: reduce) {
    .character-card-fade-enter-active,
    .character-card-fade-leave-active,
    .character-card-lift-enter-active,
    .character-card-lift-leave-active,
    .character-card-row-enter-active,
    .character-card-row-leave-active,
    .character-card-row-move {
        transition: none;
    }
}
</style>
