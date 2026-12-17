<script setup lang="ts">
import {computed, reactive, ref, watch} from "vue";

import {Button, Input, ModalDialog} from "@notnotype/nb-ui/components";

import {RouteMissingError} from "../api/http";
import type {CosmosServices, OnboardingRunLog, OnboardingStage1} from "../api/services";
import {useCosmosText} from "../text";
import type {CosmosTextKey} from "../text";

const props = defineProps<{
    open: boolean;
    services: CosmosServices;
}>();

const emit = defineEmits<{
    close: [];
    finished: [];
    /** 对话框关掉之后试跑才做完：首页内容可能变了。 */
    changed: [];
}>();

const text = useCosmosText();

const DOMAINS: ReadonlyArray<CosmosTextKey> = ["onboarding.domainAi", "onboarding.domainSystems", "onboarding.domainLocal", "onboarding.domainWeb", "onboarding.domainSecurity", "onboarding.domainHardware"];
// 提交用 `rss`、`qq`、`vocab`，状态接口回的是 `PROFILE.md` 里的显示名。
const SAVED_NAMES = {rss: ["rss", "RSS 订阅"], qq: ["qq", "QQ 群"], vocab: ["vocab", "每日词汇"]} as const;
const saved = (values: ReadonlyArray<string>, key: keyof typeof SAVED_NAMES): boolean => SAVED_NAMES[key].some((name) => values.includes(name));

const step = ref<1 | 2>(1);
const unavailable = ref(false);
const busy = ref<"" | "saving" | "running">("");
const failure = ref("");
const dirty = ref(false);
const log = ref<OnboardingRunLog | null>(null);
// 模型密钥已经存过：留空表示沿用，想改成无需密钥要明说。
const savedKey = ref(false);
// 每次开关对话框换一代；上一代在途的请求回来后不许改这一代的表单。
let generation = 0;
const form = reactive({domains: [] as string[], rss: true, qq: false, vocab: true, baseUrl: "", modelId: "", apiKey: "", keyless: false, llbotUrl: "", llbotToken: ""});

// 以前存过、不在推荐里的领域也要画出来，否则取消不掉
const choices = computed(() => [...new Set([...DOMAINS.map((key) => text.t(key)), ...form.domains])]);
const canSave = computed(() => !unavailable.value && busy.value === "" && form.domains.length > 0 && (form.rss || form.qq));

function reasonOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

async function prefill(): Promise<void> {
    const mine = generation;
    try {
        const status = await props.services.onboardingStatus();
        if (mine !== generation) return;
        savedKey.value = status.credentials.model.hasKey;
        if (dirty.value) return;
        form.domains = [...status.profile.domains];
        if (status.profile.sourceTypes.length > 0) {
            form.rss = saved(status.profile.sourceTypes, "rss");
            form.qq = saved(status.profile.sourceTypes, "qq");
            form.vocab = saved(status.profile.microApps, "vocab");
        }
    } catch (error) {
        if (mine !== generation) return;
        if (error instanceof RouteMissingError) unavailable.value = true;
        else failure.value = reasonOf(error);
    }
}

watch(() => props.open, (open) => {
    generation += 1;
    if (!open) {
        // 密钥不在页面上过夜
        form.apiKey = "";
        form.llbotToken = "";
        return;
    }
    busy.value = "";
    savedKey.value = false;
    step.value = 1;
    unavailable.value = false;
    failure.value = "";
    dirty.value = false;
    log.value = null;
    Object.assign(form, {domains: [], rss: true, qq: false, vocab: true, baseUrl: "", modelId: "", apiKey: "", keyless: false, llbotUrl: "", llbotToken: ""});
    void prefill();
}, {immediate: true});

function toggleDomain(domain: string): void {
    form.domains = form.domains.includes(domain) ? form.domains.filter((entry) => entry !== domain) : [...form.domains, domain];
    dirty.value = true;
}

function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]): void {
    form[key] = value;
    dirty.value = true;
}

function stage1(): OnboardingStage1 {
    const trimmed = {baseUrl: form.baseUrl.trim(), modelId: form.modelId.trim(), apiKey: form.apiKey.trim(), llbotUrl: form.llbotUrl.trim(), llbotToken: form.llbotToken.trim()};
    return {
        profile: {domains: form.domains, sourceTypes: [...(form.rss ? ["rss" as const] : []), ...(form.qq ? ["qq" as const] : [])], microApps: form.vocab ? ["vocab"] : []},
        ...(trimmed.baseUrl !== "" && trimmed.modelId !== ""
            // 两个都不给，后端保留原来的密钥
            ? {model: {baseUrl: trimmed.baseUrl, modelId: trimmed.modelId, ...(trimmed.apiKey !== "" ? {apiKey: trimmed.apiKey} : form.keyless || !savedKey.value ? {keyless: true} : {})}}
            : {}),
        ...(trimmed.llbotUrl !== "" || trimmed.llbotToken !== ""
            ? {qq: {...(trimmed.llbotUrl === "" ? {} : {baseUrl: trimmed.llbotUrl}), ...(trimmed.llbotToken === "" ? {} : {token: trimmed.llbotToken})}}
            : {}),
    };
}

async function saveAndRun(): Promise<void> {
    if (!canSave.value) return;
    const mine = generation;
    const current = (): boolean => mine === generation;
    const input = stage1();
    failure.value = "";
    try {
        busy.value = "saving";
        await props.services.onboardingSave(input);
        if (current()) {
            // 密钥已经交给后端，页面上不再留着
            form.apiKey = "";
            form.llbotToken = "";
            dirty.value = false;
            step.value = 2;
            busy.value = "running";
        }
        const result = await props.services.onboardingRun();
        if (current()) log.value = result;
        else emit("changed");
    } catch (error) {
        if (!current()) return;
        if (error instanceof RouteMissingError) unavailable.value = true;
        else failure.value = reasonOf(error);
    } finally {
        if (current()) busy.value = "";
    }
}

const STATUS = {ok: {label: "onboarding.ok", icon: "i-lucide-check", color: "var(--status-success)"}, skipped: {label: "onboarding.skipped", icon: "i-lucide-minus", color: "var(--text-muted)"}, failed: {label: "onboarding.stepFailed", icon: "i-lucide-triangle-alert", color: "var(--cosmos-clay)"}} as const;

function onUpdateOpen(value: boolean): void {
    if (value) return;
    // 试跑过了再关，和点“进入今日头版”一样要刷新首页
    if (log.value !== null) emit("finished");
    else emit("close");
}
</script>

<template>
    <!-- 挡页面：例外，定稿原型里的两步开箱向导；首次使用时首页还没有内容可看 -->
    <ModalDialog :open="props.open" :title="text.t('onboarding.title')" :dirty="dirty" :show-footer="false" closable size="md" :close-on-overlay="false" data-cosmos-onboarding @update:open="onUpdateOpen">
        <ol class="mb-4 flex gap-2">
            <li v-for="(key, index) in (['onboarding.stepProfile', 'onboarding.stepRun'] as const)" :key="key" class="cosmos-pill transition-colors duration-[var(--motion-base)]" :class="step === index + 1 ? 'cosmos-pill-pine font-semibold' : ''" :aria-current="step === index + 1 ? 'step' : undefined">
                {{ index + 1 }} · {{ text.t(key) }}
            </li>
        </ol>

        <p v-if="unavailable" role="status" class="rounded-[var(--radius-panel)] p-3 text-sm" style="background: var(--cosmos-clay-bg); color: var(--cosmos-clay);" data-cosmos-onboarding-unavailable>{{ text.t("onboarding.unavailable") }}</p>

        <div v-else class="overflow-hidden">
            <div class="flex w-[200%] items-start transition-transform duration-[var(--motion-layout)] ease-[var(--ease-layout)] motion-reduce:transition-none" :style="{transform: step === 1 ? 'translateX(0)' : 'translateX(-50%)'}">
                <form class="flex w-1/2 flex-col gap-4 px-1" :inert="step !== 1" data-cosmos-onboarding-step="1" @submit.prevent="saveAndRun">
                    <fieldset class="flex flex-col gap-2">
                        <legend class="mb-2 text-xs font-semibold">{{ text.t("onboarding.domains") }}</legend>
                        <div class="flex flex-wrap gap-1.5">
                            <Button v-for="domain in choices" :key="domain" size="sm" :variant="form.domains.includes(domain) ? 'primary' : 'subtle'" :aria-pressed="form.domains.includes(domain)" data-cosmos-domain @click="toggleDomain(domain)">{{ domain }}</Button>
                        </div>
                    </fieldset>
                    <fieldset class="flex flex-col gap-2">
                        <legend class="mb-2 text-xs font-semibold">{{ text.t("onboarding.sources") }}</legend>
                        <div class="flex flex-wrap gap-1.5">
                            <Button size="sm" icon-class="i-lucide-rss" :variant="form.rss ? 'primary' : 'subtle'" :aria-pressed="form.rss" data-cosmos-source-rss @click="set('rss', !form.rss)">{{ text.t("onboarding.rss") }}</Button>
                            <Button size="sm" icon-class="i-lucide-messages-square" :variant="form.qq ? 'primary' : 'subtle'" :aria-pressed="form.qq" data-cosmos-source-qq @click="set('qq', !form.qq)">{{ text.t("onboarding.qq") }}</Button>
                            <Button size="sm" icon-class="i-lucide-graduation-cap" :variant="form.vocab ? 'primary' : 'subtle'" :aria-pressed="form.vocab" data-cosmos-source-vocab @click="set('vocab', !form.vocab)">{{ text.t("onboarding.vocab") }}</Button>
                        </div>
                    </fieldset>
                    <fieldset class="flex flex-col gap-2">
                        <legend class="mb-2 text-xs font-semibold">{{ text.t("onboarding.model") }}</legend>
                        <Input :model-value="form.baseUrl" :placeholder="text.t('onboarding.baseUrl')" :aria-label="text.t('onboarding.baseUrl')" autocomplete="off" @update:model-value="(value: string) => set('baseUrl', value)" />
                        <div class="grid grid-cols-2 gap-2">
                            <Input :model-value="form.modelId" :placeholder="text.t('onboarding.modelId')" :aria-label="text.t('onboarding.modelId')" autocomplete="off" @update:model-value="(value: string) => set('modelId', value)" />
                            <Input :model-value="form.apiKey" type="password" :placeholder="text.t(savedKey ? 'onboarding.keySaved' : 'onboarding.apiKey')" :aria-label="text.t('onboarding.apiKey')" autocomplete="off" @update:model-value="(value: string) => set('apiKey', value)" />
                        </div>
                        <div v-if="savedKey">
                            <Button size="xs" :variant="form.keyless ? 'primary' : 'subtle'" :aria-pressed="form.keyless" data-cosmos-model-keyless @click="set('keyless', !form.keyless)">{{ text.t("onboarding.keyless") }}</Button>
                        </div>
                    </fieldset>
                    <fieldset v-if="form.qq" class="flex flex-col gap-2">
                        <legend class="mb-2 text-xs font-semibold">{{ text.t("onboarding.llbot") }}</legend>
                        <div class="grid grid-cols-2 gap-2">
                            <Input :model-value="form.llbotUrl" :placeholder="text.t('onboarding.llbotUrl')" :aria-label="text.t('onboarding.llbotUrl')" autocomplete="off" @update:model-value="(value: string) => set('llbotUrl', value)" />
                            <Input :model-value="form.llbotToken" type="password" :placeholder="text.t('onboarding.llbotToken')" :aria-label="text.t('onboarding.llbotToken')" autocomplete="off" @update:model-value="(value: string) => set('llbotToken', value)" />
                        </div>
                    </fieldset>
                    <p v-if="failure !== ''" role="alert" class="text-xs" style="color: var(--status-danger);">{{ text.t("onboarding.failed", {reason: failure}) }}</p>
                    <div class="flex justify-end">
                        <Button type="submit" variant="primary" :disabled="!canSave" :loading="busy === 'saving'" data-cosmos-onboarding-next>{{ text.t("onboarding.next") }}</Button>
                    </div>
                </form>

                <div class="flex w-1/2 flex-col gap-3 px-1" :inert="step !== 2" data-cosmos-onboarding-step="2">
                    <p v-if="busy === 'running'" role="status" class="flex items-center gap-2 py-6 text-sm" style="color: var(--text-secondary);">
                        <span class="i-lucide-loader-circle size-4 animate-spin motion-reduce:animate-none" />{{ text.t("onboarding.running") }}
                    </p>
                    <ul v-if="log !== null" class="flex flex-col gap-2">
                        <li v-for="(entry, index) in log.steps" :key="entry.id" class="cosmos-enter flex items-start gap-2.5 rounded-[var(--radius-panel)] p-3" style="background: var(--bg-subtle);" :style="{'--cosmos-stagger': index}" data-cosmos-onboarding-result>
                            <span class="mt-0.5 size-4 shrink-0" :class="STATUS[entry.status].icon" :style="{color: STATUS[entry.status].color}" />
                            <div class="min-w-0 flex-1">
                                <p class="text-[13px] font-semibold">{{ entry.title }} <span class="ml-1 text-[length:var(--text-2xs)] font-normal" style="color: var(--text-muted);">{{ text.t(STATUS[entry.status].label) }}</span></p>
                                <p class="text-xs" style="color: var(--text-secondary);">{{ entry.detail }}</p>
                                <p v-for="item in entry.items" :key="item.label" class="truncate text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ item.label }} · {{ item.note }}</p>
                            </div>
                        </li>
                    </ul>
                    <p v-if="failure !== ''" role="alert" class="text-xs" style="color: var(--status-danger);">{{ text.t("onboarding.failed", {reason: failure}) }}</p>
                    <div class="flex justify-between">
                        <Button variant="ghost" :disabled="busy !== ''" @click="step = 1">{{ text.t("onboarding.back") }}</Button>
                        <Button variant="primary" :disabled="log === null" data-cosmos-onboarding-finish @click="emit('finished')">{{ text.t("onboarding.finish") }}</Button>
                    </div>
                </div>
            </div>
        </div>
    </ModalDialog>
</template>
