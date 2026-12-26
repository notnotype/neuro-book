<script setup lang="ts">
/**
 * 第四步：连接 AI（同名 .md）。三种状态共用同一块区域、尺寸不变：三张方式卡片、填写自己密钥的六格加填写区、纯手搓时收起的一枚笔徽。
 * 文案不出现技术词（协议、中转、本地进程）；失败原因在外框的状态行，不在这里。
 */
import {computed, nextTick, ref, useId, watch} from "vue";

import {Button, Input, ModalDialog} from "@notnotype/nb-ui/components";

import type {ProviderId} from "../connect-ai";
import {PROVIDER_OPTIONS} from "../connect-ai";
import type {OnboardingView} from "../onboarding";
import {useOnboardingText} from "../text";

const props = defineProps<{view: Omit<OnboardingView, "message">}>();
const emit = defineEmits<{
    (event: "reveal"): void;
    (event: "enter"): void;
    (event: "choose", provider: ProviderId): void;
    (event: "leave"): void;
    (event: "set", field: "secret" | "name" | "address", value: string): void;
    (event: "connect"): void;
    (event: "bind-main"): void;
}>();

const text = useOnboardingText();
const guideOpen = ref(false);

const ai = computed(() => props.view.ai);
const collapsed = computed(() => props.view.aiAssist === "manual" && !props.view.aiRevealed);
const option = computed(() => PROVIDER_OPTIONS.find((item) => item.id === ai.value?.provider) ?? null);
const providerName = computed(() => (option.value === null ? "" : text(`ai.key.providers.${option.value.id}`)));
const working = computed(() => ai.value?.phase === "working");

/** 没填密钥就测：原因在外框的状态行，这里把焦点送进要填的那一格。 */
const secretId = useId();
const secretMissing = computed(() => ai.value?.failure === "key-required");
watch(secretMissing, (missing) => {
    if (missing) void nextTick(() => document.getElementById(secretId)?.focus());
});

const MONOGRAM: Readonly<Record<ProviderId, string>> = {deepseek: "D", openai: "O", anthropic: "C", google: "G", ollama: "", custom: ""};
const GLYPH: Readonly<Record<ProviderId, string>> = {deepseek: "", openai: "", anthropic: "", google: "", ollama: "i-lucide-server", custom: "i-lucide-plug"};

/** 六格的键盘同其它复合选择：方向键移动并选中，Tab 只停在选中的那格。 */
const ids = PROVIDER_OPTIONS.map((item) => item.id);
const tabStop = (id: ProviderId): number => (id === ai.value?.provider ? 0 : -1);
const onKeydown = (event: KeyboardEvent): void => {
    const current = Math.max(0, ids.indexOf(ai.value?.provider ?? ids[0]!));
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (current + 1) % ids.length
        : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (current - 1 + ids.length) % ids.length
            : event.key === "Home" ? 0 : event.key === "End" ? ids.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    emit("choose", ids[next]!);
    (event.currentTarget as HTMLElement | null)?.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
};
</script>

<template>
    <div class="step-ai" data-step-panel="ai">
        <!-- 纯手搓：先收起，只留一枚笔徽，不催用户去连 -->
        <div v-if="collapsed" class="step-ai__manual" data-ai-manual>
            <span class="step-ai__pen i-lucide-pen-line" aria-hidden="true" />
            <h2 class="step-ai__title">{{ text("ai.manual.title") }}</h2>
            <p class="step-ai__lead">{{ text("ai.manual.detail") }}</p>
            <Button variant="secondary" data-ai-reveal @click="emit('reveal')">{{ text("ai.manual.action") }}</Button>
        </div>

        <p v-else-if="ai === null" class="step-ai__lead step-ai__lead--center" data-ai-unavailable>{{ text("ai.unavailable") }}</p>

        <template v-else-if="ai.mode === 'choose'">
            <h2 class="step-ai__title">{{ text("ai.heading") }}</h2>
            <p class="step-ai__hint">{{ text("ai.hint") }}</p>
            <div class="step-ai__cards">
                <!-- 两张还没开放的卡片是状态说明，不可点 -->
                <div class="step-ai__card is-soon" data-ai-card="free">
                    <svg class="step-ai__art" viewBox="0 0 72 52" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="8" y="14" width="56" height="30" rx="5" />
                        <path d="M8 24h56M26 14v30" />
                        <path d="M46 6l1.6 3.6L51 11l-3.4 1.4L46 16l-1.6-3.6L41 11l3.4-1.4z" class="step-ai__spark" />
                    </svg>
                    <span class="step-ai__card-title">{{ text("ai.choose.free.title") }}</span>
                    <span class="step-ai__card-detail">{{ text("ai.choose.free.detail") }}</span>
                    <span class="step-ai__card-meta">{{ text("ai.choose.free.meta") }}</span>
                    <span class="step-ai__badge">{{ text("ai.choose.free.badge") }}</span>
                </div>
                <button type="button" class="step-ai__card is-ready nb-ui-focus-ring" data-ai-card="key" @click="emit('enter')">
                    <svg class="step-ai__art" viewBox="0 0 72 52" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <circle cx="24" cy="26" r="11" />
                        <circle cx="24" cy="26" r="3.5" />
                        <path d="M35 26h28M52 26v8M60 26v6" />
                    </svg>
                    <span class="step-ai__card-title">{{ text("ai.choose.key.title") }}</span>
                    <span class="step-ai__card-detail">{{ text("ai.choose.key.detail") }}</span>
                    <span class="step-ai__card-meta">{{ text("ai.choose.key.meta") }}</span>
                    <span class="step-ai__badge is-accent">{{ text("ai.choose.key.badge") }}</span>
                </button>
                <div class="step-ai__card is-soon" data-ai-card="local">
                    <svg class="step-ai__art" viewBox="0 0 72 52" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="12" y="8" width="48" height="30" rx="4" />
                        <path d="M6 44h60" />
                        <path d="M24 20l6 5-6 5M34 30h10" />
                    </svg>
                    <span class="step-ai__card-title">{{ text("ai.choose.local.title") }}</span>
                    <span class="step-ai__card-detail">{{ text("ai.choose.local.detail") }}</span>
                    <span class="step-ai__card-meta">{{ text("ai.choose.local.meta") }}</span>
                    <span class="step-ai__badge">{{ text("ai.choose.local.badge") }}</span>
                </div>
            </div>
            <button type="button" class="step-ai__link nb-ui-focus-ring" data-ai-what-is-key @click="guideOpen = true">
                <span class="i-lucide-circle-help" aria-hidden="true" />{{ text("ai.choose.whatIsKey") }}
            </button>
        </template>

        <template v-else>
            <div class="step-ai__formhead">
                <Button variant="ghost" size="sm" icon-class="i-lucide-arrow-left" data-ai-leave @click="emit('leave')">{{ text("ai.key.change") }}</Button>
                <h2 class="step-ai__title step-ai__title--small">{{ text("ai.key.heading") }}</h2>
            </div>
            <p class="step-ai__hint step-ai__hint--left">{{ text("ai.key.pick") }}</p>
            <div class="step-ai__tiles" role="radiogroup" :aria-label="text('ai.key.heading')" @keydown="onKeydown">
                <button
                    v-for="item in PROVIDER_OPTIONS"
                    :key="item.id"
                    type="button"
                    role="radio"
                    class="step-ai__tile nb-ui-focus-ring"
                    :aria-checked="item.id === ai.provider"
                    :tabindex="tabStop(item.id)"
                    :disabled="working"
                    :data-ai-provider="item.id"
                    @click="emit('choose', item.id)"
                >
                    <span class="step-ai__mono" aria-hidden="true">
                        <template v-if="MONOGRAM[item.id] !== ''">{{ MONOGRAM[item.id] }}</template>
                        <span v-else :class="GLYPH[item.id]" />
                    </span>
                    <span class="step-ai__tile-name">{{ text(`ai.key.providers.${item.id}`) }}</span>
                </button>
            </div>

            <div v-if="option !== null" class="step-ai__fields">
                <template v-if="option.id === 'custom'">
                    <label class="step-ai__field">
                        <span class="step-ai__label">{{ text("ai.key.customName") }}</span>
                        <Input :model-value="ai.name" autocomplete="off" data-ai-name @update:model-value="(value) => emit('set', 'name', value)" />
                    </label>
                    <label class="step-ai__field">
                        <span class="step-ai__label">{{ text("ai.key.customAddress") }}</span>
                        <Input :model-value="ai.address" autocomplete="off" placeholder="https://" data-ai-address @update:model-value="(value) => emit('set', 'address', value)" />
                        <span class="step-ai__field-hint">{{ text("ai.key.customAddressHint") }}</span>
                    </label>
                </template>
                <label v-if="option.id === 'ollama'" class="step-ai__field">
                    <span class="step-ai__label">{{ text("ai.key.ollamaLabel") }}</span>
                    <Input :model-value="ai.address" autocomplete="off" data-ai-address @update:model-value="(value) => emit('set', 'address', value)" />
                    <span class="step-ai__field-hint">{{ text("ai.key.ollamaHint") }}</span>
                </label>
                <label v-if="!option.keyless" class="step-ai__field">
                    <span class="step-ai__label">{{ option.id === "custom" ? text("ai.key.secretLabelCustom") : text("ai.key.secretLabel", {name: providerName}) }}</span>
                    <Input :id="secretId" type="password" :invalid="secretMissing" :model-value="ai.secret" autocomplete="off" data-ai-secret @update:model-value="(value) => emit('set', 'secret', value)" />
                    <span class="step-ai__field-hint">{{ text("ai.key.secretHint") }}</span>
                </label>

                <div class="step-ai__actions">
                    <Button variant="primary" :loading="working" data-ai-test @click="emit('connect')">{{ text(working ? "ai.key.testing" : ai.phase === "idle" ? "ai.key.test" : "ai.key.retest") }}</Button>
                    <!-- 结果常驻一格，出现与消失不推动下面的教程入口 -->
                    <p class="step-ai__result" role="status" data-ai-result>
                        <template v-if="ai.phase === 'connected' && ai.connected !== null">
                            <span class="step-ai__ok i-lucide-circle-check" aria-hidden="true" />
                            {{ text("ai.key.connected", {ms: ai.connected.ms}) }}
                            <template v-if="ai.connected.bound"> · {{ text("ai.key.boundMain", {name: ai.connected.providerName}) }}</template>
                            <template v-else-if="ai.connected.keptMain"> · {{ text("ai.key.keptMain") }}</template>
                        </template>
                    </p>
                    <Button v-if="ai.phase === 'connected' && ai.connected !== null && !ai.connected.bound" variant="secondary" size="sm" data-ai-bind-main @click="emit('bind-main')">{{ text("ai.key.bindMain") }}</Button>
                </div>
            </div>

            <button type="button" class="step-ai__link nb-ui-focus-ring" data-ai-tutorial @click="guideOpen = true">
                <span class="i-lucide-book-open" aria-hidden="true" />{{ text("ai.key.tutorial") }}
            </button>
        </template>

        <!-- 挡页面：只看，三步说明看一眼就关，关掉后回到进行中的这一步 -->
        <ModalDialog
            :open="guideOpen"
            size="md"
            :title="text('ai.guide.title')"
            :dirty="false"
            :confirm-label="text('ai.guide.close')"
            data-ai-guide
            @update:open="(value) => (guideOpen = value)"
            @confirm="guideOpen = false"
        >
            <div class="step-ai__guide">
                <p class="step-ai__lead">{{ text("ai.guide.lead") }}</p>
                <ol class="step-ai__steps">
                    <li v-for="(key, index) in (['one', 'two', 'three'] as const)" :key="key">
                        <span class="step-ai__step-no" aria-hidden="true">{{ index + 1 }}</span>
                        <span class="step-ai__step-text">
                            <strong>{{ text(`ai.guide.steps.${key}.title`) }}</strong>
                            <span>{{ text(`ai.guide.steps.${key}.detail`) }}</span>
                        </span>
                    </li>
                </ol>
                <p class="step-ai__safe">{{ text("ai.guide.safe") }}</p>
            </div>
        </ModalDialog>
    </div>
</template>

<style scoped>
.step-ai {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
}

.step-ai__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.35;
    text-align: center;
    color: var(--text-main);
}

.step-ai__title--small {
    font-size: var(--text-xl);
    text-align: left;
}

.step-ai__lead {
    max-width: 30em;
    margin: 0;
    font-size: var(--text-md);
    line-height: 1.6;
    text-align: center;
    color: var(--text-muted);
}

.step-ai__lead--center {
    margin-block: auto;
}

.step-ai__hint {
    margin: calc(var(--space-2) * -1) 0 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.step-ai__hint--left {
    align-self: flex-start;
    margin: 0;
}

.step-ai__manual {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
}

.step-ai__pen {
    width: 44px;
    height: 44px;
    padding: 10px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-muted);
    box-sizing: content-box;
}

.step-ai__cards {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-3);
    width: 100%;
}

.step-ai__card {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-4);
    border: 1px solid color-mix(in srgb, var(--text-main) 14%, transparent);
    border-radius: var(--radius-panel);
    background: transparent;
    font: inherit;
    text-align: left;
    color: var(--text-main);
}

.step-ai__card.is-ready {
    cursor: pointer;
    border-color: color-mix(in srgb, var(--accent-main) 50%, transparent);
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.step-ai__card.is-ready:hover {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 6%, transparent);
}

.step-ai__card.is-soon {
    color: var(--text-muted);
}

.step-ai__art {
    width: 72px;
    height: 52px;
    color: var(--text-muted);
}

.step-ai__card.is-ready .step-ai__art {
    color: var(--accent-main);
}

.step-ai__spark {
    fill: currentColor;
    stroke: none;
}

.step-ai__card-title {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--text-main);
}

.step-ai__card.is-soon .step-ai__card-title {
    color: var(--text-muted);
}

.step-ai__card-detail,
.step-ai__card-meta {
    font-size: var(--text-xs);
    line-height: 1.5;
    color: var(--text-muted);
}

.step-ai__card-meta {
    margin-top: auto;
}

.step-ai__badge {
    padding: 1px 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.step-ai__badge.is-accent {
    background: color-mix(in srgb, var(--accent-main) 16%, transparent);
    color: var(--accent-main);
}

.step-ai__link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
    border: 0;
    border-radius: var(--radius-inline);
    background: none;
    font: inherit;
    font-size: var(--text-sm);
    color: var(--accent-main);
    cursor: pointer;
}

.step-ai__link:hover {
    text-decoration: underline;
}

.step-ai__formhead {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
}

.step-ai__tiles {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: var(--space-2);
    width: 100%;
}

.step-ai__tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    padding: var(--space-2);
    border: 1px solid color-mix(in srgb, var(--text-main) 14%, transparent);
    border-radius: var(--radius-panel);
    background: transparent;
    font: inherit;
    font-size: var(--text-xs);
    color: var(--text-main);
    cursor: pointer;
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.step-ai__tile[aria-checked="true"] {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 8%, transparent);
    font-weight: 600;
}

.step-ai__tile:disabled {
    cursor: default;
    opacity: 0.6;
}

.step-ai__mono {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: 600;
}

.step-ai__mono > span {
    width: 18px;
    height: 18px;
}

.step-ai__tile-name {
    max-width: 100%;
    overflow-wrap: anywhere;
    text-align: center;
}

.step-ai__fields {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    width: 100%;
}

.step-ai__field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

.step-ai__label {
    font-size: var(--text-sm);
    font-weight: 500;
}

.step-ai__field-hint {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.step-ai__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.step-ai__result {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    min-height: 1.5em;
    margin: 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.step-ai__ok {
    flex: none;
    width: 16px;
    height: 16px;
    color: var(--status-success);
}

.step-ai__guide {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.step-ai__guide .step-ai__lead {
    text-align: left;
}

.step-ai__steps {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
}

.step-ai__steps li {
    display: flex;
    gap: var(--space-3);
}

.step-ai__step-no {
    display: grid;
    flex: none;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background: var(--accent-main);
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-inverse);
}

.step-ai__step-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: var(--text-sm);
    line-height: 1.5;
    color: var(--text-muted);
}

.step-ai__step-text strong {
    color: var(--text-main);
}

.step-ai__safe {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.6;
    color: var(--text-muted);
}

@container (max-width: 480px) {
    .step-ai__cards {
        grid-template-columns: minmax(0, 1fr);
    }

    .step-ai__tiles {
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
}
</style>
