<script setup lang="ts">
const props = defineProps<{
    kind: "empty" | "failed";
    title: string;
    detail?: string;
}>();
</script>

<template>
    <section class="cosmos-enter flex flex-col items-center gap-3 px-6 py-24 text-center" :role="props.kind === 'failed' ? 'alert' : undefined" :data-cosmos-notice="props.kind">
        <span class="grid size-14 place-items-center rounded-[var(--radius-pill)]" style="background: var(--accent-bg); color: var(--accent-text);">
            <span class="size-6" :class="props.kind === 'empty' ? 'i-lucide-inbox' : 'i-lucide-cloud-off'" />
        </span>
        <h2 class="cosmos-serif text-xl">{{ props.title }}</h2>
        <p v-if="props.detail" class="max-w-md text-sm" style="color: var(--text-secondary);">{{ props.detail }}</p>
        <div class="mt-2 flex flex-wrap justify-center gap-2">
            <slot />
        </div>
    </section>
</template>
