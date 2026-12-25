<script setup lang="ts">
/**
 * 第 24 轮因果网图的悬停预览（w00039 t54 第六段）：悬停引用节点的一条时给对方那一拍的完整样子，悬停一条线时给两头与“为什么”。
 * 只显示、不可操作；外框由宿主的 `AnchoredPopover` 给（不抢焦点、开关由宿主定）。内容由宿主算好给进来。
 */
import {bt} from "../../beats/beat-text";
export interface BeatPeekBeat {
    readonly text: string;
    readonly description?: string;
    /** 一行：场、地点、时间、写没写、讲了几次（宿主拼好）。 */
    readonly meta: string;
    readonly participants: readonly string[];
    readonly tags: readonly {readonly name: string; readonly hue: string}[];
}

export interface BeatPeekData {
    /** 和这一头的关系：“前因 · 隔 18 列”“在「主线」（祖先线）”“回溯到「…」”。 */
    readonly relation?: string;
    readonly beat?: BeatPeekBeat;
    /** 悬停一条线：前因与后果各一句话。 */
    readonly pair?: {readonly from: string; readonly to: string; readonly fromMeta: string; readonly toMeta: string};
    readonly note?: string;
}

const props = defineProps<{data: BeatPeekData}>();
</script>

<template>
    <div class="bnp" data-bn-peek>
        <div v-if="props.data.relation" class="bnp-relation">{{ props.data.relation }}</div>
        <template v-if="props.data.beat">
            <div class="bnp-text">{{ props.data.beat.text }}</div>
            <div v-if="props.data.beat.meta" class="bnp-meta">{{ props.data.beat.meta }}</div>
            <p v-if="props.data.beat.description" class="bnp-desc">{{ props.data.beat.description }}</p>
            <div v-if="props.data.beat.participants.length > 0 || props.data.beat.tags.length > 0" class="bnp-chips">
                <span v-for="p in props.data.beat.participants" :key="`p${p}`" class="bnp-person"><span class="i-lucide-user bnp-ico" aria-hidden="true" />{{ p }}</span>
                <span v-for="t in props.data.beat.tags" :key="`t${t.name}`" class="bnp-tag"><span class="bnp-dot" :style="{background: t.hue}" aria-hidden="true" />{{ t.name }}</span>
            </div>
        </template>
        <div v-if="props.data.pair" class="bnp-pair">
            <div class="bnp-end">
                <span class="bnp-end-role">{{ bt("cause") }}</span>
                <span class="bnp-end-text">{{ props.data.pair.from }}</span>
                <span class="bnp-end-meta">{{ props.data.pair.fromMeta }}</span>
            </div>
            <div class="bnp-end">
                <span class="bnp-end-role">{{ bt("effect") }}</span>
                <span class="bnp-end-text">{{ props.data.pair.to }}</span>
                <span class="bnp-end-meta">{{ props.data.pair.toMeta }}</span>
            </div>
        </div>
        <div v-if="props.data.note" class="bnp-why">
            <span class="bnp-why-label">{{ bt("why2") }}</span>
            <span>{{ props.data.note }}</span>
        </div>
    </div>
</template>

<style scoped>
.bnp {
    display: flex;
    flex-direction: column;
    gap: 5px;
    width: 280px;
    max-width: calc(100vw - 32px);
    padding: 10px 12px 11px;
    color: var(--text-main);
}

.bnp-relation {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.bnp-text {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 1.45;
}

.bnp-meta {
    font-size: var(--text-2xs);
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
}

.bnp-desc {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-secondary);
    display: -webkit-box;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.bnp-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    font-size: var(--text-2xs);
    color: var(--text-secondary);
}

.bnp-person,
.bnp-tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

.bnp-ico {
    width: 10px;
    height: 10px;
    color: var(--text-muted);
}

.bnp-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
}

.bnp-pair {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.bnp-end {
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: 8px;
    align-items: baseline;
}

.bnp-end-role {
    grid-row: span 2;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.bnp-end-text {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 1.45;
}

.bnp-end-meta {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.bnp-why {
    display: flex;
    gap: 8px;
    padding-top: 6px;
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    line-height: 1.55;
    color: var(--text-main);
}

.bnp-why-label {
    flex: none;
    font-size: var(--text-2xs);
    line-height: 1.9;
    color: var(--text-muted);
}
</style>
