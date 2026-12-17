<script setup lang="ts">
import {useCosmosText} from "../text";

const text = useCosmosText();
</script>

<template>
    <div class="flex flex-col gap-6" role="status" aria-busy="true" data-cosmos-skeleton>
        <p class="text-xs" style="color: var(--text-muted);">{{ text.t("state.loading") }}</p>
        <div class="grid gap-[22px] [grid-template-columns:minmax(0,1.63fr)_minmax(280px,1fr)] max-[960px]:grid-cols-1">
            <div class="cosmos-card cosmos-enter flex flex-col gap-4 p-7" style="--cosmos-stagger: 0;">
                <div class="cosmos-skeleton h-3 w-32" />
                <div class="cosmos-skeleton h-7 w-[86%]" />
                <div class="cosmos-skeleton h-7 w-[58%]" />
                <div class="cosmos-skeleton h-3 w-full" />
                <div class="cosmos-skeleton h-3 w-[92%]" />
                <div class="mt-3 grid grid-cols-3 gap-3">
                    <div v-for="index in 3" :key="index" class="cosmos-skeleton h-14" />
                </div>
            </div>
            <div class="flex flex-col gap-4">
                <div class="cosmos-card cosmos-enter flex flex-col gap-3 p-5" style="--cosmos-stagger: 1;">
                    <div class="cosmos-skeleton h-3 w-24" />
                    <div class="cosmos-skeleton h-24 w-full" />
                </div>
                <div class="cosmos-card cosmos-enter flex flex-col gap-3 p-5" style="--cosmos-stagger: 2;">
                    <div class="cosmos-skeleton h-3 w-full" />
                    <div class="cosmos-skeleton h-3 w-[80%]" />
                    <div class="cosmos-skeleton h-3 w-[88%]" />
                </div>
            </div>
        </div>
        <div class="grid grid-cols-2 gap-[22px] max-[960px]:grid-cols-1">
            <div v-for="index in 4" :key="index" class="cosmos-card cosmos-enter flex flex-col gap-3 p-6" :style="{'--cosmos-stagger': index + 2}">
                <div class="cosmos-skeleton h-3 w-28" />
                <div class="cosmos-skeleton h-5 w-[80%]" />
                <div class="cosmos-skeleton h-3 w-full" />
                <div class="cosmos-skeleton h-3 w-[70%]" />
            </div>
        </div>
    </div>
</template>
