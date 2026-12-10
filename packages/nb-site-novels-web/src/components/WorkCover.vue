<script setup lang="ts">
import {THEME_COLOR_PATTERN} from "@notnotype/nb-site-novels-contract/constants";
import {computed, ref, watch} from "vue";

const props = withDefaults(
    defineProps<{
        readonly title: string;
        readonly authorName: string;
        readonly coverUrl: string | null;
        readonly themeColor: string | null;
        /** `card` 是书目列表用的 100×150，窄屏收成与 `md` 一样的 88×132；`xs` 是首页“继续阅读”条用的 48×72，窄屏 44×66。 */
        readonly size?: "xs" | "sm" | "md" | "lg" | "card";
    }>(),
    {size: "md"},
);

const validThemeColor = computed(() =>
    props.themeColor && THEME_COLOR_PATTERN.test(props.themeColor) ? props.themeColor : null,
);

/** 封面图加载失败就退回素纸护封：列表里不留破图。 */
const imageFailed = ref(false);
watch(
    () => props.coverUrl,
    () => {
        imageFailed.value = false;
    },
);
const showImage = computed(() => Boolean(props.coverUrl) && !imageFailed.value);

const ruleStyle = computed(() => (validThemeColor.value ? {backgroundColor: validThemeColor.value} : undefined));
</script>

<template>
    <div class="work-cover" :class="`work-cover--${size}`">
        <img
            v-if="showImage"
            :src="coverUrl ?? undefined"
            :alt="`${title} 封面`"
            class="work-cover__img"
            loading="lazy"
            @error="imageFailed = true"
        >
        <div v-else class="work-cover__paper" aria-hidden="true">
            <div class="work-cover__frame">
                <div class="work-cover__title">{{ title || "未命名作品" }}</div>
                <div class="work-cover__rule" :style="ruleStyle" />
                <div class="work-cover__author">{{ authorName }}</div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.work-cover {
    position: relative;
    flex-shrink: 0;
    border-radius: 4px;
    overflow: hidden;
    border: 1px solid var(--border-color);
    background: var(--bg-subtle);
    container-type: inline-size;
}

.work-cover--xs {
    width: 48px;
    height: 72px;
}

.work-cover--sm {
    width: 56px;
    height: 84px;
}

.work-cover--md {
    width: 88px;
    height: 132px;
}

.work-cover--card {
    width: 100px;
    height: 150px;
}

.work-cover--lg {
    width: 156px;
    height: 234px;
    border-radius: 6px;
    box-shadow: var(--elevation-raised);
}

.work-cover__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

/* 素纸缺省护封（对齐 t05 R1 NovelsLibraryR1 / NovelsWorkDetailR1） */
.work-cover__paper {
    width: 100%;
    height: 100%;
    padding: 7px;
    background: var(--bg-subtle);
    display: flex;
}

.work-cover--sm .work-cover__paper,
.work-cover--xs .work-cover__paper {
    padding: 5px;
}

:where(.work-cover--lg) .work-cover__paper {
    padding: 12px;
}

.work-cover__frame {
    flex: 1;
    border: 1px solid var(--page-rule, var(--divider));
    padding: 8px 7px 6px;
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.work-cover--sm .work-cover__frame,
.work-cover--xs .work-cover__frame {
    padding: 5px 4px;
}

:where(.work-cover--lg) .work-cover__frame {
    padding: 14px 12px 10px;
}

.work-cover__title {
    font-family: var(--font-display);
    font-size: 13px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--text-main);
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
}

.work-cover--sm .work-cover__title,
.work-cover--xs .work-cover__title {
    font-size: 11px;
    line-height: 1.3;
}

:where(.work-cover--lg) .work-cover__title {
    font-size: 18px;
    line-height: 1.4;
}

.work-cover__rule {
    width: 18px;
    height: 1px;
    margin-top: 8px;
    background: var(--page-rule, var(--divider));
}

.work-cover--sm .work-cover__rule,
.work-cover--xs .work-cover__rule {
    width: 12px;
    margin-top: 5px;
}

:where(.work-cover--lg) .work-cover__rule {
    width: 24px;
    margin-top: 12px;
}

.work-cover__author {
    margin-top: auto;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

:where(.work-cover--lg) .work-cover__author {
    font-size: var(--text-xs);
}

@media (max-width: 720px) {
    .work-cover--xs {
        width: 44px;
        height: 66px;
    }

    .work-cover--card {
        width: 88px;
        height: 132px;
    }
}

@container (min-width: 68px) and (max-width: 112px) {
    .work-cover__paper {
        padding: 7px;
    }

    .work-cover__frame {
        padding: 8px 7px 6px;
    }

    .work-cover__title {
        font-size: 13px;
        line-height: 1.35;
    }

    .work-cover__rule {
        width: 18px;
        margin-top: 8px;
    }

    .work-cover__author {
        font-size: var(--text-2xs);
    }
}
</style>
