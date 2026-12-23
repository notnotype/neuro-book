<script setup lang="ts">
/**
 * 伏笔弦上一颗珠子的样子（docs/specs/plot/author-ui.md 输出 10）：角色定形状与颜色，打算写的画虚线边，由悬念答案派生的右上角带一点。
 * 只画，不接指针；点按区、位置与章号由放它的那一行给。脉络轴与章节编排的跨章伏笔共用。
 */
import type {Role} from "../../core/foreshadowing";

withDefaults(defineProps<{
    role: Role;
    written: boolean;
    derived?: boolean;
    /** 这条伏笔放弃了：退成灰。 */
    dropped?: boolean;
}>(), {
    derived: false,
    dropped: false,
});
</script>

<template>
    <span class="fs-bead" :class="[`fs-bead--${role}`, {'fs-bead--planned': !written, 'fs-bead--dropped': dropped}]" aria-hidden="true">
        <span v-if="role === 'payoff'" class="i-lucide-check size-2.5" />
        <span v-if="derived" class="fs-bead-derived" />
    </span>
</template>

<style scoped>
.fs-bead {
    position: relative;
    display: inline-flex;
    width: 12px;
    height: 12px;
    align-items: center;
    justify-content: center;
    border: 2px solid var(--accent-main);
    border-radius: var(--radius-pill);
    background: var(--panel-surface);
    color: var(--text-inverse);
    transition:
        transform var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.fs-bead--plant {
    background: var(--accent-main);
}
.fs-bead--mislead {
    width: 10px;
    height: 10px;
    border-color: var(--status-warning);
    border-radius: 2px;
    background: var(--status-warning);
    transform: rotate(45deg);
}
.fs-bead--partial {
    background: linear-gradient(90deg, var(--accent-main) 50%, var(--panel-surface) 50%);
}
.fs-bead--payoff {
    width: 14px;
    height: 14px;
    border-color: var(--status-success);
    background: var(--status-success);
}
.fs-bead--planned {
    border-style: dashed;
    background: var(--panel-surface);
}
.fs-bead--planned.fs-bead--payoff {
    color: var(--status-success);
}
.fs-bead--planned.fs-bead--mislead {
    background: var(--panel-surface);
}
.fs-bead-derived {
    position: absolute;
    top: -5px;
    right: -5px;
    width: 5px;
    height: 5px;
    border-radius: var(--radius-pill);
    background: var(--status-info);
    box-shadow: 0 0 0 1.5px var(--panel-surface);
}
.fs-bead--dropped {
    border-color: var(--text-muted);
    background: var(--panel-surface);
}
.fs-bead--dropped.fs-bead--plant {
    background: var(--text-muted);
}
</style>
