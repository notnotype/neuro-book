<script setup lang="ts">
/**
 * `/me/settings` 小说站设置：两张卡。
 *
 * - **阅读偏好**：直接内嵌阅读器包的 `ReaderSettings`，读写 `ctx.readerPrefs`，与阅读页是同一份存储，改了不用保存。
 *   阅读页的外观由站点说了算（存档里的 `theme` 不参与），这里同样：显示的是站点当前外观，选了主题就改站点外观，存档里的 `theme` 不动。
 * - **作者资料**：笔名与简介，保存时 `PATCH /me/author-profile`。没有“公开主页”开关：作者有公开作品时主页就存在，
 *   此时卡里给出只读的主页地址与链接（计数来自 `MePage` 取的 `MeSummaryStore`）；没有公开作品就整行不画。
 *   笔名没设时占位显示账号显示名，对外就取显示名。
 *
 * 作者资料卡等 `GET /me` 的 `author` 与计数都回来再画表单，免得主页地址那一行晚到时把保存行往下推。
 */
import {codePointLength, NOVELS_LIMITS} from "@notnotype/nb-site-novels-contract/constants";
import type {AuthorProfileResponse} from "@notnotype/nb-site-novels-contract/constants";
import {DEFAULT_READER_PREFS, type ReaderPrefs} from "@notnotype/nb-reader";
import {ReaderSettings} from "@notnotype/nb-reader/vue";
import {PageHeader, SectionCard} from "@notnotype/nb-site-shell/shell";
import {Button, EmptyState, Field, Input, Skeleton, Textarea} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, shallowRef, useId} from "vue";

import {useAppContext} from "../../app-context";
import {authorPath} from "../../author-path";
import {useNarrowViewport} from "../../components/discover/use-narrow-viewport";
import {useNovelsText} from "../../text";
import {useMeSummary} from "./me-summary";

const ctx = useAppContext();
const t = useNovelsText();
const summary = useMeSummary();
const narrow = useNarrowViewport();
const formId = useId();

// ---- 阅读偏好 ----

const storedPrefs = shallowRef<ReaderPrefs>(ctx.readerPrefs.read());
// 账号同步在页面打开之后才采用了别处的偏好时重读，否则下一次改动会把这里的旧值整份推回账号
const stopWatchingPrefs = ctx.readerPrefs.subscribe?.(() => {
    storedPrefs.value = ctx.readerPrefs.read();
});
onBeforeUnmount(() => stopWatchingPrefs?.());
const shownPrefs = computed<ReaderPrefs>(() => ({
    ...storedPrefs.value,
    theme: ctx.theme.appearance.value === "system" ? "follow" : ctx.theme.appearance.value,
}));

function onPrefs(next: ReaderPrefs): void {
    if (next.theme !== shownPrefs.value.theme) ctx.theme.setAppearance(next.theme === "follow" ? "system" : next.theme);
    const stored = {...next, theme: storedPrefs.value.theme};
    storedPrefs.value = stored;
    ctx.readerPrefs.write(stored);
}

// ---- 作者资料 ----

type AuthorLoad = {readonly kind: "loading"} | {readonly kind: "ready"} | {readonly kind: "failed"; readonly text: string};

const authorLoad = shallowRef<AuthorLoad>({kind: "loading"});
/** 服务端当前的那一份，“还原”与“有没有改动”都对着它。 */
const saved = shallowRef<{readonly penName: string; readonly bio: string}>({penName: "", bio: ""});
const penName = shallowRef("");
const bio = shallowRef("");
const saving = shallowRef(false);
const status = shallowRef<{readonly text: string; readonly tone: "neutral" | "success" | "danger"}>({text: "", tone: "neutral"});

const penNameTrimmed = computed(() => penName.value.trim());
const bioTrimmed = computed(() => bio.value.trim());
const penNameLength = computed(() => codePointLength(penNameTrimmed.value));
const bioLength = computed(() => codePointLength(bioTrimmed.value));
const penNameError = computed(() => (penNameLength.value > NOVELS_LIMITS.penNameMax ? t("me.settings.penNameTooLong", {max: NOVELS_LIMITS.penNameMax}) : ""));
const bioError = computed(() => (bioLength.value > NOVELS_LIMITS.authorBioMax ? t("me.settings.bioTooLong", {max: NOVELS_LIMITS.authorBioMax}) : ""));
const dirty = computed(() => penNameTrimmed.value !== saved.value.penName || bioTrimmed.value !== saved.value.bio);
const canSave = computed(() => dirty.value && penNameError.value === "" && bioError.value === "" && !saving.value);

const username = computed(() => ctx.user.value?.username ?? "");
const homepagePath = computed(() => authorPath(username.value));
const hasPublicWorks = computed(() => summary.state.value.kind === "ready" && summary.state.value.value.publicWorkCount > 0);
const authorReady = computed(() => authorLoad.value.kind === "ready" && summary.state.value.kind !== "loading");

function adopt(author: AuthorProfileResponse): void {
    saved.value = {penName: author.penName ?? "", bio: author.bio};
    penName.value = saved.value.penName;
    bio.value = saved.value.bio;
}

async function loadAuthor(): Promise<void> {
    authorLoad.value = {kind: "loading"};
    const res = await ctx.api.me();
    if (!res.ok) {
        authorLoad.value = {kind: "failed", text: ctx.formatFailure(res.failure)};
        return;
    }
    adopt(res.value.author);
    authorLoad.value = {kind: "ready"};
}

function revert(): void {
    penName.value = saved.value.penName;
    bio.value = saved.value.bio;
    status.value = {text: "", tone: "neutral"};
}

async function save(): Promise<void> {
    if (!canSave.value) return;
    saving.value = true;
    status.value = {text: "", tone: "neutral"};
    const res = await ctx.api.updateAuthorProfile({penName: penNameTrimmed.value === "" ? null : penNameTrimmed.value, bio: bioTrimmed.value});
    saving.value = false;
    if (!res.ok) {
        status.value = {text: ctx.formatFailure(res.failure), tone: "danger"};
        return;
    }
    adopt(res.value);
    status.value = {text: t("common.saved"), tone: "success"};
    void summary.reload();
}

onMounted(() => {
    void loadAuthor();
});

// 用于“恢复默认”：与阅读器外壳一致，恢复全部项。
const resetPrefs = (): void => onPrefs(DEFAULT_READER_PREFS);
</script>

<template>
    <div class="ms" data-me-section="settings">
        <PageHeader :title="t('me.nav.settings')" title-id="me-settings-title" />

        <div class="ms__stack">
            <SectionCard :title="t('me.settings.readingTitle')" data-me-reading-card>
                <div class="ms__reader">
                    <ReaderSettings :prefs="shownPrefs" :can-spread="!narrow" :is-mobile="narrow" @update:prefs="onPrefs" @reset="resetPrefs" />
                </div>
            </SectionCard>

            <SectionCard :title="t('me.settings.authorTitle')" data-me-author-card>
                <div v-if="authorLoad.kind === 'failed'" data-me-author-failed>
                    <EmptyState icon-class="i-lucide-circle-alert" :title="t('me.settings.authorLoadFailed')" :description="authorLoad.text">
                        <template #action>
                            <Button variant="secondary" data-me-author-retry @click="loadAuthor">{{ t("common.retry") }}</Button>
                        </template>
                    </EmptyState>
                </div>
                <div v-else-if="!authorReady" class="ms__skeleton" aria-busy="true" data-me-author-loading>
                    <Skeleton height="32px" />
                    <Skeleton shape="block" height="80px" />
                </div>
                <form v-else :id="formId" class="ms__form" novalidate data-me-author-form @submit.prevent="save">
                    <Field
                        layout="inline"
                        label-width="72px"
                        :label="t('me.settings.penName')"
                        :description="penNameError || t('me.settings.count', {count: penNameLength, max: NOVELS_LIMITS.penNameMax})"
                        :error="penNameError"
                    >
                        <Input v-model="penName" :placeholder="ctx.user.value?.displayName ?? ''" data-me-pen-name />
                    </Field>
                    <Field
                        layout="inline"
                        label-width="72px"
                        :label="t('me.settings.bio')"
                        :description="bioError || t('me.settings.count', {count: bioLength, max: NOVELS_LIMITS.authorBioMax})"
                        :error="bioError"
                    >
                        <Textarea v-model="bio" :rows="3" :placeholder="t('me.settings.bioPlaceholder')" data-me-bio />
                    </Field>
                    <div v-if="hasPublicWorks" class="ms__homepage" data-me-homepage>
                        <span class="ms__homepage-label">{{ t("me.settings.homepage") }}</span>
                        <span class="ms__homepage-path" data-me-homepage-path>{{ homepagePath }}</span>
                        <RouterLink :to="homepagePath" class="ms__homepage-link nb-ui-focus-ring" data-me-homepage-link>{{ t("me.settings.viewHomepage") }}</RouterLink>
                    </div>
                </form>
                <template v-if="authorReady" #actions>
                    <Button variant="primary" type="submit" :form="formId" :disabled="!canSave" :loading="saving" data-me-save>{{ t("common.save") }}</Button>
                    <Button variant="ghost" :disabled="!dirty || saving" data-me-revert @click="revert">{{ t("me.settings.revert") }}</Button>
                    <span class="ms__status" :class="`ms__status--${status.tone}`" role="status" aria-live="polite" data-me-status>{{ status.text }}</span>
                </template>
            </SectionCard>
        </div>
    </div>
</template>

<style scoped>
.ms {
    display: flex;
    flex-direction: column;
    gap: 20px;
    max-width: 720px;
}

.ms__stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-7);
}

.ms__reader {
    max-width: 440px;
}

.ms__skeleton,
.ms__form {
    display: flex;
    flex-direction: column;
    gap: 20px;
}

.ms__homepage {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 12px;
}

.ms__homepage-label {
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.ms__homepage-path {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ms__homepage-link {
    border-radius: var(--radius-inline);
    color: var(--accent-text);
    text-decoration: none;
    white-space: nowrap;
}

.ms__homepage-link:hover {
    text-decoration: underline;
}

/* 状态槽常驻在操作行末尾：没有文字时不占高，出现文字时在按钮右边，不推动按钮。 */
.ms__status {
    flex: 1 1 0;
    min-width: 96px;
    font-size: var(--text-xs);
}

.ms__status--neutral {
    color: var(--text-muted);
}

.ms__status--success {
    color: var(--status-success);
}

.ms__status--danger {
    color: var(--status-danger);
}

@media (max-width: 720px) {
    .ms__homepage {
        grid-template-columns: minmax(0, 1fr) auto;
    }

    .ms__homepage-label {
        grid-column: 1 / -1;
    }
}
</style>
