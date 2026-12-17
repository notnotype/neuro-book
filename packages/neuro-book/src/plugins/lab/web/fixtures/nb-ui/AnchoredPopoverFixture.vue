<script setup lang="ts">
import {AnchoredPopover, IconButton} from "@notnotype/nb-ui/components";
import {useTemplateRef} from "vue";

import type {LabFixtureProps} from "../../lab-subject";

const props = defineProps<LabFixtureProps>();
/** 锚点与边界不是可序列化的场景输入：这里的一段文字扮演选区；`boundary` 场景把虚线框当 `collisionBoundary`、文字贴着它的上沿。 */
const anchor = useTemplateRef<HTMLElement>("anchor");
const limit = useTemplateRef<HTMLElement>("limit");
</script>

<template>
    <div class="flex h-full w-full flex-col items-center justify-center p-4" data-lab-subject>
        <div ref="limit" :class="props.scene === 'boundary' ? 'h-[160px] w-[320px] border border-dashed border-[var(--control-outline)] px-2' : ''">
            <p class="text-sm text-[var(--text-main)]">天色将晚，<span ref="anchor" class="bg-[color-mix(in_srgb,var(--accent-main)_24%,transparent)]">渡口只剩一条船</span>。</p>
        </div>
        <AnchoredPopover :open="true" :anchor="anchor" :collision-boundary="props.scene === 'boundary' ? limit : null">
            <div role="toolbar" aria-orientation="horizontal" aria-label="选区格式" class="flex w-auto min-w-0 flex-row items-center gap-0.5 p-1">
                <IconButton title="粗体" icon-class="i-lucide-bold" size="sm" />
                <IconButton title="斜体" icon-class="i-lucide-italic" size="sm" />
            </div>
        </AnchoredPopover>
    </div>
</template>
