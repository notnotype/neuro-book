<script setup lang="ts">
import type {RedactedComment} from "@notnotype/nb-radar/contracts";

import {useRadarText} from "../text";

defineOptions({name: "RadarCommentCard"});

defineProps<{
    comment: RedactedComment;
    /** `liked` 高赞、`disputed` 回复多、`plain` 章评与书评。 */
    kind: "liked" | "disputed" | "plain";
}>();

const t = useRadarText();
</script>

<template>
    <article class="radar-card px-3 py-2.5">
        <header class="mb-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[length:var(--text-2xs)] select-none">
            <span v-if="kind === 'liked'" class="rounded-[var(--radius-tag)] bg-[var(--status-success-bg)] px-1.5 leading-[18px] font-semibold text-[var(--status-success)]">
                {{ t("dossier.badgeLiked") }}
            </span>
            <span v-else-if="kind === 'disputed'" class="rounded-[var(--radius-tag)] bg-[var(--status-warning-bg)] px-1.5 leading-[18px] font-semibold text-[var(--status-warning)]">
                {{ t("dossier.badgeDisputed") }}
            </span>
            <span v-if="comment.ratingRaw !== null && comment.ratingScale !== null" class="font-semibold tabular-nums text-[var(--text-main)]">
                {{ comment.ratingRaw }}/{{ comment.ratingScale }}
            </span>
            <span v-if="comment.isAuthorReply" class="rounded-[var(--radius-tag)] bg-[var(--accent-bg)] px-1.5 leading-[18px] text-[var(--accent-text)]">
                {{ t("dossier.authorRepliedBadge") }}
            </span>
            <span v-if="comment.sourceScope === 'platform_featured'" class="rounded-[var(--radius-tag)] border border-[var(--border-color)] px-1.5 leading-4 text-[var(--text-muted)]">
                {{ t("dossier.featuredScopeBadge") }}
            </span>
            <span v-if="comment.readerProgressChapters !== null" class="text-[var(--text-secondary)]">
                {{ t("dossier.reviewReaderProgress", {chapters: comment.readerProgressChapters}) }}
            </span>
            <span class="ml-auto tabular-nums text-[var(--text-muted)]">
                <span>{{ t("dossier.commentLikes", {count: comment.likeCount.toLocaleString("en-US")}) }}</span>
                · <span>{{ t("dossier.commentReplies", {count: comment.replyCount.toLocaleString("en-US")}) }}</span>
                <template v-if="comment.createdAtBucket"> · {{ comment.createdAtBucket }}</template>
            </span>
        </header>
        <p class="radar-comment-kaiti text-[length:var(--text-md)] leading-[1.65] text-[var(--text-main)] select-text">
            {{ comment.textRedacted }}
        </p>
    </article>
</template>

<style scoped>
.radar-card {
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--bg-input) 45%, var(--bg-panel));
}

.radar-comment-kaiti {
    font-family: var(--font-emphasis, var(--font-display));
    font-style: normal;
}
</style>
