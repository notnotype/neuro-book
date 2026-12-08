<script setup lang="ts">
import {
    Badge,
    Button,
    Checkbox,
    Dialog,
    EmptyState,
    Input,
    RadioGroup,
    Select,
    TagInput,
    Textarea,
} from "@notnotype/nb-ui/components";
import {
    AI_DISCLOSURES,
    AUTHOR_VISIBILITIES,
    NOVELS_LIMITS,
    novelsPagePath,
    SERIAL_STATUSES,
    type AiDisclosure,
    type AuthorVisibility,
    type SerialStatus,
    type WorkSummary,
} from "@notnotype/nb-site-novels-contract/constants";
import {computed, onMounted, ref, watch} from "vue";
import {useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import AppShell from "../components/AppShell.vue";
import WorkCover from "../components/WorkCover.vue";
import {useNovelsText} from "../text";

const ctx = useAppContext();
const t = useNovelsText();
const router = useRouter();

const works = ref<WorkSummary[]>([]);
const total = ref(0);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const errorMsg = ref("");
const createOpen = ref(false);
const creating = ref(false);
const createError = ref("");
const formTitle = ref("");
const formSubtitle = ref("");
const formSynopsis = ref("");
const formAi = ref<AiDisclosure>("human");
const formSerialStatus = ref<SerialStatus>("ongoing");
const formVisibility = ref<AuthorVisibility>("draft");
const formCommentsEnabled = ref(true);
const formTags = ref<string[]>([]);
const formThemeColor = ref("");

const aiOptions = computed(() =>
    AI_DISCLOSURES.map((a) => ({value: a, label: t(`aiDisclosure.${a}` as const)})),
);

const statusOptions = computed(() =>
    SERIAL_STATUSES.map((s) => ({value: s, label: t(`serialStatus.${s}` as const)})),
);

const visibilityOptions = computed(() =>
    AUTHOR_VISIBILITIES.map((v) => ({value: v, label: t(`visibility.${v}` as const)})),
);

async function loadWorks(append = false): Promise<void> {
    if (append) {
        if (!nextCursor.value) return;
        loadingMore.value = true;
    } else {
        loading.value = true;
        errorMsg.value = "";
    }
    const res = await ctx.api.listStudioWorks(append && nextCursor.value ? {cursor: nextCursor.value} : undefined);
    loading.value = false;
    loadingMore.value = false;
    if (!res.ok) {
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    nextCursor.value = res.value.nextCursor;
    works.value = append ? [...works.value, ...res.value.items] : [...res.value.items];
    total.value = res.value.total;
}

function openCreate(): void {
    formTitle.value = "";
    formSubtitle.value = "";
    formSynopsis.value = "";
    formAi.value = "human";
    formSerialStatus.value = "ongoing";
    formVisibility.value = "draft";
    formCommentsEnabled.value = true;
    formTags.value = [];
    formThemeColor.value = "";
    createError.value = "";
    createOpen.value = true;
}

async function submitCreate(): Promise<void> {
    if (formTitle.value.trim() === "") {
        createError.value = "请填写作品标题。";
        return;
    }
    creating.value = true;
    createError.value = "";
    const res = await ctx.api.createWork({
        title: formTitle.value.trim(),
        subtitle: formSubtitle.value.trim() || undefined,
        synopsis: formSynopsis.value.trim() || undefined,
        aiDisclosure: formAi.value,
        serialStatus: formSerialStatus.value,
        visibility: formVisibility.value,
        commentsEnabled: formCommentsEnabled.value,
        tags: formTags.value.slice(0, NOVELS_LIMITS.workTagsMax),
        themeColor: formThemeColor.value.trim() || null,
    });
    creating.value = false;
    if (!res.ok) {
        createError.value = ctx.formatFailure(res.failure);
        return;
    }
    createOpen.value = false;
    await router.push(`/studio/works/${encodeURIComponent(res.value.id)}`);
}

watch(
    () => ctx.sessionState.value,
    (state) => {
        if (state === "authenticated" && works.value.length === 0) {
            void loadWorks(false);
        }
    },
);

onMounted(() => {
    void loadWorks(false);
});
</script>

<template>
    <AppShell>
        <section class="studio-home">
            <header class="studio-home__head">
                <div>
                    <h1 class="studio-home__title">{{ t("studio.title") }}</h1>
                    <p class="studio-home__sub tabular-nums">共 {{ total }} 部作品</p>
                </div>
                <Button
                    v-if="ctx.sessionState.value === 'authenticated'"
                    variant="primary"
                    data-studio-new-work
                    @click="openCreate"
                >
                    {{ t("studio.newWork") }}
                </Button>
            </header>

            <EmptyState
                v-if="ctx.sessionState.value === 'anonymous'"
                :title="t('session.loginRequired')"
                description="登录后即可创建作品、编辑章节与管理读者评论。"
            >
                <template #action>
                    <Button variant="primary" @click="ctx.navigateExternal(ctx.loginUrl('/studio'))">
                        {{ t("brand.login") }}
                    </Button>
                </template>
            </EmptyState>

            <p v-else-if="loading" class="studio-home__state">{{ t("common.loading") }}</p>

            <EmptyState
                v-else-if="errorMsg"
                :title="errorMsg"
            >
                <template #action>
                    <Button variant="secondary" @click="loadWorks(false)">{{ t("common.retry") }}</Button>
                </template>
            </EmptyState>

            <EmptyState
                v-else-if="works.length === 0"
                title="还没有作品"
                description="新建第一部作品，或把 NeuroBook 桌面端的 Markdown 稿件批量导入。"
            >
                <template #action>
                    <Button variant="primary" @click="openCreate">{{ t("studio.newWork") }}</Button>
                </template>
            </EmptyState>

            <div v-else class="studio-grid">
                <article v-for="w in works" :key="w.id" class="studio-card" :data-studio-work="w.id">
                    <WorkCover
                        :title="w.title"
                        :author-name="w.author.displayName"
                        :cover-url="w.coverUrl"
                        :theme-color="w.themeColor"
                        size="sm"
                    />
                    <div class="studio-card__body">
                        <div class="studio-card__head">
                            <h2 class="studio-card__title">{{ w.title }}</h2>
                            <Badge
                                :tone="w.visibility === 'public' ? 'success' : w.visibility === 'removed' ? 'danger' : 'neutral'"
                                size="sm"
                            >
                                {{ t(`visibility.${w.visibility}` as const) }}
                            </Badge>
                        </div>
                        <div class="studio-card__meta tabular-nums">
                            <span>{{ t(`serialStatus.${w.serialStatus}` as const) }}</span>
                            <span>·</span>
                            <span>{{ t(`aiDisclosure.${w.aiDisclosure}` as const) }}</span>
                            <span>·</span>
                            <span>{{ w.wordCount }} 字</span>
                            <span>·</span>
                            <span>已发布 {{ w.publishedChapterCount }} 章</span>
                        </div>
                        <div class="studio-card__actions">
                            <Button
                                variant="primary"
                                size="sm"
                                @click="router.push(`/studio/works/${encodeURIComponent(w.id)}`)"
                            >
                                进入工作台
                            </Button>
                            <Button
                                v-if="w.visibility === 'public'"
                                variant="ghost"
                                size="sm"
                                @click="router.push(novelsPagePath.work(w.id))"
                            >
                                查看公开页
                            </Button>
                        </div>
                    </div>
                </article>
            </div>
            <div v-if="nextCursor" class="studio-more">
                <Button variant="secondary" :disabled="loadingMore" @click="loadWorks(true)">
                    {{ loadingMore ? t("common.loading") : t("common.loadMore") }}
                </Button>
            </div>

            <Dialog
                :open="createOpen"
                size="md"
                :title="t('studio.createWorkTitle')"
                :busy="creating"
                @update:open="createOpen = $event"
            >
                <div class="create-form">
                    <label class="form-field">
                        <span>{{ t("studio.workTitleLabel") }}</span>
                        <Input v-model="formTitle" data-create-work-title />
                    </label>
                    <label class="form-field">
                        <span>{{ t("studio.subtitleLabel") }}</span>
                        <Input v-model="formSubtitle" />
                    </label>
                    <label class="form-field">
                        <span>{{ t("studio.synopsisLabel") }}</span>
                        <Textarea v-model="formSynopsis" :rows="3" />
                    </label>
                    <div class="form-field">
                        <span>{{ t("studio.aiDisclosureLabel") }}</span>
                        <RadioGroup v-model="formAi" :options="aiOptions" variant="tile" :columns="2" />
                    </div>
                    <div class="form-row-2">
                        <label class="form-field">
                            <span>{{ t("studio.serialStatusLabel") }}</span>
                            <Select v-model="formSerialStatus" :options="statusOptions" />
                        </label>
                        <label class="form-field">
                            <span>{{ t("studio.visibilityLabel") }}</span>
                            <Select v-model="formVisibility" :options="visibilityOptions" />
                        </label>
                    </div>
                    <div class="form-field">
                        <span>{{ t("studio.tagsLabel") }}</span>
                        <TagInput v-model="formTags" />
                    </div>
                    <label class="form-field">
                        <span>{{ t("studio.themeColorLabel") }}</span>
                        <Input v-model="formThemeColor" placeholder="#4a6b5d" />
                    </label>
                    <Checkbox v-model="formCommentsEnabled" :label="t('studio.commentsEnabledLabel')" />
                    <p v-if="createError" class="form-error">{{ createError }}</p>
                </div>
                <template #footer="{cancel}">
                    <Button variant="ghost" @click="cancel">{{ t("common.cancel") }}</Button>
                    <Button variant="primary" :disabled="creating" data-create-work-submit @click="submitCreate">
                        {{ t("common.confirm") }}
                    </Button>
                </template>
            </Dialog>
        </section>
    </AppShell>
</template>

<style scoped>
.studio-home {
    max-width: 1040px;
    width: 100%;
    margin: 0 auto;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 18px;
}

.studio-home__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.studio-home__title {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
}

.studio-home__sub {
    margin: 2px 0 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.studio-home__state {
    color: var(--text-secondary);
}

.studio-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
}

@media (max-width: 768px) {
    .studio-grid {
        grid-template-columns: minmax(0, 1fr);
    }
}

.studio-card {
    display: flex;
    gap: 14px;
    padding: 14px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-card, 8px);
    background: var(--bg-panel);
}

.studio-card__body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.studio-card__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.studio-card__title {
    margin: 0;
    font-size: var(--text-base, 15px);
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.studio-card__meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.studio-card__actions {
    margin-top: auto;
    padding-top: 6px;
    display: flex;
    gap: 8px;
}

.studio-more {
    display: flex;
    justify-content: center;
    padding: 8px 0;
}

.create-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.form-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.form-row-2 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
}

.form-error {
    margin: 0;
    color: var(--status-danger);
    font-size: var(--text-xs);
}

.tabular-nums {
    font-variant-numeric: tabular-nums;
}
</style>
