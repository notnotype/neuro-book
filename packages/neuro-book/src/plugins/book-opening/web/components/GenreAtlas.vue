<script setup lang="ts">
/** 题材星图（同名 .md）：星海里全部能选的起点排成一份能搜的单子；不想在星海里找的人从这里直接挑。 */
import {Input, ModalDialog} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import type {SkyStar} from "../opening";
import {useBookOpeningText} from "../text";

defineOptions({name: "GenreAtlas"});

const props = defineProps<{open: boolean; stars: ReadonlyArray<SkyStar>}>();
const emit = defineEmits<{"update:open": [open: boolean]; pick: [star: SkyStar]; blank: []}>();
const text = useBookOpeningText();
const query = ref("");
watch(() => props.open, (open) => {
    if (open) query.value = "";
});

const matches = (star: SkyStar): boolean => {
    const needle = query.value.trim().toLowerCase();
    return needle === "" || `${star.genreName} ${star.title} ${star.seed}`.toLowerCase().includes(needle);
};
const genres = computed(() => props.stars.filter((star) => star.kind === "genre" && matches(star)));
const samples = computed(() => props.stars.filter((star) => star.kind === "sample" && matches(star)));
const extensions = computed(() => props.stars.filter((star) => star.kind === "template" && matches(star)));
const blank = computed(() => query.value.trim() === "" || text("sky.blank").toLowerCase().includes(query.value.trim().toLowerCase()));
const nothing = computed(() => !blank.value && genres.value.length + samples.value.length + extensions.value.length === 0);
</script>

<template>
    <!-- 挡页面：只看，星图目录挑一颗就关回星河；里面只有一格搜索，没有要保存的东西，所以 dirty 为 false -->
    <ModalDialog :open="open" :title="text('sky.atlasTitle')" :width="860" closable :show-footer="false" :dirty="false" :close-label="text('sky.close')" initial-focus="input" @update:open="emit('update:open', $event)">
        <div class="atlas" data-atlas>
            <Input v-model="query" icon-class="i-lucide-search" clearable :placeholder="text('sky.atlasSearch')" :clear-label="text('sky.atlasClear')" :aria-label="text('sky.atlasSearch')" />
            <div class="lists">
                <p v-if="nothing" class="nothing">{{ text("sky.atlasEmpty") }}</p>
                <section v-if="blank || samples.length > 0">
                    <h3 class="heading">{{ text("sky.special") }}</h3>
                    <div class="grid">
                        <button v-if="blank" type="button" class="entry nb-ui-focus-ring-inset" data-atlas-blank @click="emit('blank')"><span class="genre">{{ text("sky.blank") }}</span></button>
                        <button v-for="star in samples" :key="star.id" type="button" class="entry nb-ui-focus-ring-inset" :data-atlas-star="star.id" @click="emit('pick', star)"><span class="genre">{{ text("sky.samplePick") }}</span><span class="seed">{{ star.seed }}</span></button>
                    </div>
                </section>
                <section v-if="genres.length > 0">
                    <h3 v-if="blank || samples.length > 0" class="heading">{{ text("field.genre") }}</h3>
                    <div class="grid">
                        <button v-for="star in genres" :key="star.id" type="button" class="entry nb-ui-focus-ring-inset" :data-atlas-star="star.id" @click="emit('pick', star)"><span class="genre">{{ star.genreName }}</span><span class="seed"><b class="star-name">{{ star.title }}</b>{{ star.seed }}</span></button>
                    </div>
                </section>
                <section v-if="extensions.length > 0">
                    <h3 class="heading">{{ text("sky.extensions") }}</h3>
                    <div class="grid">
                        <button v-for="star in extensions" :key="star.id" type="button" class="entry nb-ui-focus-ring-inset" :data-atlas-star="star.id" @click="emit('pick', star)"><span class="genre">{{ star.title }}</span><span class="seed">{{ star.seed }}</span></button>
                    </div>
                </section>
            </div>
        </div>
    </ModalDialog>
</template>

<style scoped>
.atlas {
    container-type: inline-size;
    display: grid;
    gap: var(--space-6);
}

.lists {
    display: grid;
    gap: var(--space-7);
    /* 筛到很少几条时框不跟着缩：搜索框在手底下不挪地方。 */
    min-height: min(420px, 50vh);
    align-content: start;
}

.heading {
    margin: 0 0 var(--space-4);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
}

.grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0 var(--space-6);
}

.entry {
    display: grid;
    align-content: start;
    gap: 2px;
    margin: 0 -8px;
    padding: 10px 8px;
    border: 0;
    border-radius: var(--radius-control-lg);
    background: none;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-spring);
}

.entry:hover {
    background: var(--bg-hover);
}

.genre {
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-md);
}

.seed {
    display: -webkit-box;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.6;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}

.star-name {
    margin-right: var(--space-4);
    color: var(--accent-text);
    font-weight: var(--weight-normal);
}

.nothing {
    margin: var(--space-7) 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-align: center;
}

@container (max-width: 560px) {
    .grid {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
