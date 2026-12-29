<script setup lang="ts">
/** 星璃（同名 .md）：左下角的一张小案。问一句、听一句；没有模型时照样收话，只多一行去配置的入口。 */
import {Button, IconButton, Textarea} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, watch} from "vue";

import portrait from "../assets/lyra.webp";
import type {Opening} from "../opening";
import {useBookOpeningText} from "../text";

defineOptions({name: "LyraDesk"});

const props = defineProps<{opening: Opening; collapsed: boolean}>();
const emit = defineEmits<{"update:collapsed": [collapsed: boolean]; any: []}>();
const text = useBookOpeningText();

const words = ref("");
const history = ref(false);
const log = ref<HTMLElement | null>(null);
const talk = computed(() => props.opening.draft.talk);
/** 这一幕已经有内容了：问的是“换一版”，不是“先写几句”。 */
const written = computed(() => {
    const {act, fields, rules, places, people} = props.opening.draft;
    if (act === 1) return Object.values(fields).some((field) => field.text !== "");
    return act === 2 ? rules.length + places.length > 0 : people.length > 0;
});

function send(): void {
    if (words.value.trim() === "" || props.opening.thinking.value) return;
    props.opening.say(words.value);
    words.value = "";
}
function retry(): void {
    // 放回来的那句话没改过：再说一遍之后输入框就空了；改过的是新的一句，留着。
    if (words.value.trim() === props.opening.failed.value?.say) words.value = "";
    props.opening.retry();
}
// 她没听见的话放回输入框，作者可以改了再说；正在写的新一句不盖掉。
watch(() => props.opening.failed.value, (failed) => {
    if (failed !== null && failed.say !== "" && words.value.trim() === "") words.value = failed.say;
}, {immediate: true});
const FAILURES = {auth: "lyra.failure.auth", quota: "lyra.failure.quota", rate_limit: "lyra.failure.rateLimit", network: "lyra.failure.network", other: "lyra.failed"} as const;
/** 要去设置里才修得好的两种。 */
const fixable = computed(() => props.opening.failed.value?.reason === "auth" || props.opening.failed.value?.reason === "quota");
function onEnter(event: KeyboardEvent): void {
    // 输入法选词时的回车不是发送。
    if (event.isComposing || event.shiftKey) return;
    event.preventDefault();
    send();
}
watch([history, () => talk.value.length], () => void nextTick(() => {
    if (log.value !== null) log.value.scrollTop = log.value.scrollHeight;
}));
</script>

<template>
    <section v-if="!collapsed" class="desk nb-surface-glass-elevated" :aria-label="text('lyra.name')" data-lyra>
        <div class="who">
            <span class="medallion">
                <svg class="orbit" viewBox="0 0 64 64" fill="none" aria-hidden="true">
                    <ellipse cx="32" cy="32" rx="29" ry="24" transform="rotate(-22 32 32)" stroke="var(--border-accent)" stroke-width="0.9" />
                    <ellipse cx="32" cy="32" rx="26" ry="28" transform="rotate(34 32 32)" stroke="var(--border-accent)" stroke-width="0.7" stroke-dasharray="2 3" />
                    <circle cx="57" cy="24" r="1.8" fill="var(--accent-main)" />
                </svg>
                <img :src="portrait" alt="" class="portrait" draggable="false" />
            </span>
            <span class="name">{{ text("lyra.name") }}</span>
        </div>
        <div class="body">
            <div class="tools">
                <button v-if="talk.length > 0" type="button" class="earlier nb-ui-focus-ring-offset" :aria-expanded="history" @click="history = !history">
                    {{ text("lyra.history") }}<span :class="history ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" aria-hidden="true"></span>
                </button>
                <IconButton class="fold" size="xs" icon-class="i-lucide-chevron-down" :title="text('lyra.collapse')" @click="emit('update:collapsed', true)" />
            </div>
            <ol v-if="history && talk.length > 0" ref="log" class="log" tabindex="0">
                <li v-for="(line, index) in talk" :key="index" :class="line.who"><span class="speaker">{{ line.who === "lyra" ? text("lyra.name") : text("lyra.you") }}</span>{{ line.text }}</li>
            </ol>
            <div class="said" aria-live="polite">
                <p v-if="opening.thinking.value" class="thinking" data-lyra-thinking><span class="glint" aria-hidden="true"></span>{{ text("lyra.thinking") }}</p>
                <p v-else-if="opening.failed.value !== null" class="echo unheard" :data-lyra-failed="opening.failed.value.reason">{{ text(FAILURES[opening.failed.value.reason]) }}</p>
                <p v-else-if="opening.echo.value !== ''" class="echo" data-lyra-echo>{{ opening.echo.value }}</p>
                <p class="question" data-lyra-question>{{ opening.question.value }}</p>
            </div>
            <div class="offers">
                <Button v-if="opening.draft.act === 0" size="sm" variant="ghost" icon-class="i-lucide-sparkle" data-lyra-any @click="emit('any')">{{ text("lyra.any") }}</Button>
                <Button v-else-if="opening.failed.value !== null" size="sm" variant="ghost" icon-class="i-lucide-rotate-cw" data-lyra-retry @click="retry">{{ text("lyra.retry") }}</Button>
                <Button v-else size="sm" variant="ghost" icon-class="i-lucide-sparkle" :disabled="opening.thinking.value" data-lyra-redraft @click="opening.redraft()">{{ written ? text("lyra.redraft") : text("lyra.draft") }}</Button>
                <Button v-if="opening.failed.value !== null" size="sm" variant="ghost" icon-class="i-lucide-settings-2" data-lyra-fix @click="opening.openFailedProvider()">{{ text(fixable ? "lyra.fix" : "lyra.checkModels") }}</Button>
            </div>
            <form class="speak" @submit.prevent="send">
                <Textarea v-model="words" class="line" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="4" line-height="1.6" :maxlength="1000" :placeholder="text('lyra.placeholder')" :aria-label="text('lyra.send')" data-lyra-input @keydown.enter="onEnter" />
                <IconButton size="sm" variant="secondary" icon-class="i-lucide-arrow-up" :title="text('lyra.send')" :disabled="words.trim() === '' || opening.thinking.value" data-lyra-send @click="send" />
            </form>
            <p v-if="opening.model.value === 'missing'" class="missing" data-lyra-missing>
                {{ text("lyra.missing") }}
                <button type="button" class="configure nb-ui-focus-ring-offset" @click="opening.openModels()">{{ text("lyra.configure") }}</button>
            </p>
        </div>
    </section>
    <button v-else type="button" class="folded nb-surface-glass-elevated nb-ui-focus-ring-offset" :aria-label="text('lyra.expand')" data-lyra-folded @click="emit('update:collapsed', false)">
        <img :src="portrait" alt="" class="portrait small" draggable="false" />
        <span class="folded-text">{{ opening.thinking.value ? text("lyra.thinking") : opening.failed.value !== null ? text(FAILURES[opening.failed.value.reason]) : opening.question.value }}</span>
        <span class="i-lucide-chevron-up" aria-hidden="true"></span>
    </button>
</template>

<style scoped>
.desk {
    display: grid;
    grid-template-columns: 60px minmax(0, 1fr);
    gap: var(--space-6);
    width: 100%;
    padding: var(--space-6);
    border-radius: var(--radius-dialog);
}

.who {
    display: grid;
    align-content: start;
    justify-items: center;
    gap: var(--space-4);
    padding-top: var(--space-2);
}

.medallion {
    position: relative;
    display: grid;
    width: 54px;
    height: 54px;
    place-items: center;
}

/* 两道星轨斜着绕过头像，比头像大一圈，不占位置。 */
.orbit {
    position: absolute;
    inset: -5px;
    width: 64px;
    height: 64px;
    pointer-events: none;
}

.portrait {
    position: relative;
    display: block;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    object-fit: cover;
}

.portrait.small {
    width: 28px;
    height: 28px;
}

.name {
    padding: 1px 8px;
    border-radius: var(--radius-pill);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}

.body {
    display: grid;
    min-width: 0;
    gap: var(--space-2);
}

.tools {
    display: flex;
    align-items: center;
    min-height: 24px;
}

.fold {
    margin-left: auto;
}

.earlier {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
}

.earlier:hover {
    color: var(--text-main);
}

.log {
    display: grid;
    gap: var(--space-4);
    max-height: 180px;
    margin: 0 0 var(--space-4);
    padding: 0 0 var(--space-4);
    overflow-y: auto;
    border-bottom: 1px solid var(--divider);
    list-style: none;
}

.log li {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.6;
}

.speaker {
    margin-right: var(--space-4);
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.said p {
    margin: 0;
}

.echo,
.thinking {
    margin-bottom: 2px;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.6;
}

.thinking {
    display: flex;
    align-items: center;
    gap: var(--space-4);
}

.glint {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent-main);
    animation: glint calc(var(--motion-layout) * 3) var(--ease-loop) infinite;
}

.question {
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: 1.45;
}

.echo.unheard {
    color: var(--status-danger);
}

.offers {
    display: flex;
    flex-wrap: wrap;
    margin-left: -8px;
}

.speak {
    display: flex;
    align-items: flex-end;
    gap: var(--space-4);
    padding-top: var(--space-4);
    border-top: 1px solid var(--divider);
}

.speak :deep(textarea.line) {
    padding: 3px 0;
    font-size: var(--text-sm);
}

.missing {
    margin: var(--space-2) 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 24px;
}

.configure {
    min-height: 24px;
    padding: 0 2px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--accent-text);
    font: inherit;
    cursor: pointer;
}

.configure:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
}

.folded {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    max-width: 100%;
    height: 44px;
    padding: 0 var(--space-6) 0 var(--space-4);
    border-radius: var(--radius-pill);
    color: var(--text-main);
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
}

.folded-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

@keyframes glint {
    50% {
        opacity: 0.25;
        transform: scale(0.7);
    }
}

@media (prefers-reduced-motion: reduce) {
    .glint {
        animation: none;
    }
}
</style>
