<script setup lang="ts">
/** 评论面板的内容区：段评时先引一句被评论的那一段，下面是宿主经 `comments` 插槽给的评论内容。 */
defineProps<{
    readonly kind: "paragraph" | "chapter";
    /** 被评论段落的文字摘录；章评或没有摘录时不画引文。 */
    readonly excerpt: string;
}>();
</script>

<template>
    <div class="nbr-comments-body" data-reader-comments-body>
        <blockquote v-if="kind === 'paragraph' && excerpt" class="nbr-comments-body__excerpt">{{ excerpt }}</blockquote>
        <slot />
    </div>
</template>

<style scoped>
.nbr-comments-body {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
}

.nbr-comments-body__excerpt {
    margin: 0;
    padding: var(--space-4) var(--space-5);
    border-left: 2px solid var(--page-rule);
    background-color: color-mix(in srgb, var(--bg-subtle) 65%, transparent);
    border-radius: 0 var(--radius-control) var(--radius-control) 0;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
    user-select: text;
}
</style>
