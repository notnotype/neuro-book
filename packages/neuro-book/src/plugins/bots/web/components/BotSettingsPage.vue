<script setup lang="ts">
/** 设置窗口里的“Bot”页（同名 .md）：按页面模型摆左列、身份与主对话两组，绑定作品的窗口里再加人设与记忆一组；新建与删除。 */
import {AlertDialog, Button, Select, Spinner} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, shallowRef} from "vue";

import type {BotItem} from "../../shared/contracts";
import {CROP_VIEWFINDER, exportAvatar, prepareAvatarSource} from "../avatar-crop";
import type {AvatarSource, CropView} from "../avatar-crop";
import {failureText, loadFailedText, reasonText} from "../failure-text";
import type {BotMemoryActions} from "../memory-actions";
import type {BotSettingsModel} from "../settings-page";
import {useBotsPageText} from "../text";
import AvatarCropDialog from "./AvatarCropDialog.vue";
import BotIdentity from "./BotIdentity.vue";
import BotMainGroup from "./BotMainGroup.vue";
import BotMemoryGroup from "./BotMemoryGroup.vue";
import BotRail from "./BotRail.vue";
import NewBotDialog from "./NewBotDialog.vue";

const props = defineProps<{
    model: BotSettingsModel;
    avatarSource: (bot: BotItem) => string | null;
    reportWriteFailure: (subject: string, failure: {readonly reason: string; readonly uncertain?: boolean}) => void;
    /** 解码选中的图片（`avatar-image.ts` 的 `loadAvatarSource`）；解不出时 null。 */
    loadImage: (file: Blob) => Promise<AvatarSource | null>;
    /** “人设与记忆”一组的两个动作；没有绑定作品的窗口（书房）里不传，这一组不画（bots.md 输出 18）。 */
    memory?: BotMemoryActions;
    /** 一个预设的头像地址（新建对话框用，bots.md 输出 20 的预设头像路由）。 */
    presetAvatar: (presetId: string) => string | null;
}>();

const emit = defineEmits<{
    (event: "open-profile", key: string): void;
}>();

const t = useBotsPageText();
const page = ref<HTMLElement | null>(null);
const identity = ref<InstanceType<typeof BotIdentity> | null>(null);

const rail = computed(() => props.model.bots.value.map((bot) => ({id: bot.id, name: bot.name, avatar: props.avatarSource(bot)})));
const pickerOptions = computed(() => props.model.bots.value.map((bot) => ({value: bot.id, label: bot.name})));
const error = computed(() => (props.model.failure.value === null ? null : failureText(props.model.failure.value, t)));
const reportApproval = (_subject: string, failure: {readonly reason: string; readonly uncertain?: boolean}): void => props.reportWriteFailure(t("main.approvalSubject"), failure);

// ---- 换头像：选文件、调整、导出 ----
const fileInput = ref<HTMLInputElement | null>(null);
/** 正在调整的图：对话框关掉（`closed`）之后才放掉，退场动画里还要显示它。 */
const crop = shallowRef<AvatarSource | null>(null);
/** 换头像给哪个 bot：选文件那一刻选中的。解码要时间，这期间换了选中，头像也不写到后选的那个上。 */
let cropBot: string | null = null;
const cropOpen = ref(false);

function chooseFile(): void {
    fileInput.value?.click();
}

async function onFileChosen(): Promise<void> {
    const input = fileInput.value;
    const file = input?.files?.[0];
    // 清掉选择：再选同一个文件也要发 change。
    if (input) input.value = "";
    const botId = props.model.current.value?.id;
    if (file === undefined || botId === undefined) return;
    const prepared = await prepareAvatarSource(file, () => props.loadImage(file));
    if (!prepared.ok) {
        props.model.avatarRejected(botId, {code: prepared.code});
        return;
    }
    crop.value?.release();
    crop.value = prepared.source;
    cropBot = botId;
    cropOpen.value = true;
}

/** “使用”：先画（同步取完像素），再关对话框；编码与上传在关的同时进行，焦点在 `closed` 里回到头像按钮。 */
function onCropUse(view: CropView): void {
    const source = crop.value;
    const botId = cropBot;
    if (source === null || botId === null) return;
    const encoded = exportAvatar(source, CROP_VIEWFINDER, view);
    cropOpen.value = false;
    void encoded.then((image) => (image === null ? props.model.avatarRejected(botId, {code: "encode-failed"}) : props.model.uploadAvatar(botId, image)));
}

function onCropClosed(): void {
    crop.value?.release();
    crop.value = null;
    cropBot = null;
    identity.value?.focusAvatar();
}

// ---- 焦点（bots.md 输出 26）：建完、删完落到左列的某一行；窄布局里左列藏起来时落到顶上的下拉 ----
function focusBot(botId: string): void {
    const row = page.value?.querySelector<HTMLElement>(`[data-bot-rail-item="${CSS.escape(botId)}"]`) ?? null;
    const rail = row?.closest<HTMLElement>("[data-bot-rail]") ?? null;
    if (row !== null && rail !== null && getComputedStyle(rail).display !== "none") {
        row.focus();
        return;
    }
    page.value?.querySelector<HTMLElement>("[data-bot-picker]")?.focus();
}

// ---- 新建 ----
const createOpen = ref(false);
const creating = ref(false);
const createStatus = ref("");
/** 建成后等列表跟上的那一步：对话框关完（焦点释放）之后再把焦点放到新 bot 那一行。 */
let created: Promise<string | null> | null = null;

function openCreate(): void {
    createStatus.value = "";
    created = null;
    createOpen.value = true;
    props.model.loadPresets();
}

async function onCreate(preset: string, name: string): Promise<void> {
    if (creating.value) return;
    creating.value = true;
    createStatus.value = "";
    const outcome = await props.model.create(preset, name);
    creating.value = false;
    if (!outcome.ok) {
        createStatus.value = reasonText(outcome.failure, t);
        return;
    }
    created = outcome.settled;
    createOpen.value = false;
}

async function onCreateClosed(): Promise<void> {
    const pending = created;
    created = null;
    if (pending === null) return;
    const botId = await pending;
    if (botId === null) return;
    await nextTick();
    focusBot(botId);
}

// ---- 删除 ----
/** 要删的 bot 在确认框打开时定下；`origin` 是打开它的地方，取消或没删成时焦点回到那里。 */
const removeTarget = shallowRef<{readonly id: string; readonly name: string; readonly origin: "rail" | "button"} | null>(null);
const removeOpen = ref(false);
/** 确认之后的删除：确认框关闭的动画可能先结束，移焦点要等它，否则焦点落在马上要消失的那一行上。 */
let removal: Promise<string | null> | null = null;

function openRemove(botId: string, origin: "rail" | "button"): void {
    const bot = props.model.bots.value.find((item) => item.id === botId);
    if (bot === undefined || !props.model.canRemove.value) return;
    removeTarget.value = {id: bot.id, name: bot.name, origin};
    removal = null;
    removeOpen.value = true;
}

function confirmRemove(): void {
    if (removeTarget.value !== null) removal = props.model.remove(removeTarget.value.id);
}

/** 确认框关完：删掉了，焦点到模型交回的那一行；取消或没删成，回到打开它的地方（右键的那一行或删除按钮）。 */
async function onRemoveClosed(): Promise<void> {
    const target = removeTarget.value;
    const pending = removal;
    removal = null;
    if (target === null) return;
    const next = pending === null ? null : await pending;
    await nextTick();
    if (next !== null) focusBot(next);
    else if (target.origin === "rail" && props.model.bots.value.some((bot) => bot.id === target.id)) focusBot(target.id);
    else page.value?.querySelector<HTMLElement>("[data-bot-remove]")?.focus();
}

function openProfile(): void {
    const bot = props.model.current.value;
    if (bot !== null) emit("open-profile", bot.profile);
}

function openPersona(): void {
    const bot = props.model.current.value;
    if (bot !== null) void props.memory?.openPersona(bot.id);
}

function revealMemory(): void {
    const bot = props.model.current.value;
    if (bot !== null) void props.memory?.revealMemory(bot.id);
}
</script>

<template>
    <div ref="page" class="bot-page" :data-state="model.state.value" data-bot-settings>
        <div v-if="model.state.value === 'loading'" class="bot-page__state" role="status" aria-busy="true">
            <Spinner />
            <p>{{ t("page.loading") }}</p>
        </div>
        <div v-else-if="model.state.value === 'failed'" class="bot-page__state" role="alert">
            <span class="i-lucide-circle-alert bot-page__state-icon" aria-hidden="true" />
            <p>{{ loadFailedText(model.failedCode.value ?? "", t) }}</p>
            <Button size="sm" variant="secondary" data-bot-settings-retry @click="model.retry()">{{ t("page.retry") }}</Button>
        </div>
        <div v-else-if="model.state.value === 'empty' || model.current.value === null" class="bot-page__state">
            <p>{{ t("page.empty") }}</p>
            <Button size="sm" variant="primary" icon-class="i-lucide-plus" data-bot-create="empty" @click="openCreate">{{ t("page.create") }}</Button>
        </div>
        <div v-else class="bot-page__split">
            <BotRail
                class="bot-page__rail"
                :items="rail"
                :current="model.current.value.id"
                :removable="model.canRemove.value"
                @select="model.select"
                @create="openCreate"
                @remove="(id: string) => openRemove(id, 'rail')"
            />
            <div class="bot-page__main">
                <div class="bot-page__picker">
                    <Select class="bot-page__picker-select" :model-value="model.current.value.id" :options="pickerOptions" size="sm" :aria-label="t('page.rail')" data-bot-picker @update:model-value="model.select" />
                    <Button size="sm" variant="secondary" icon-class="i-lucide-plus" :aria-label="t('page.create')" data-bot-create="picker" @click="openCreate">{{ t("page.createShort") }}</Button>
                </div>
                <div class="bot-page__detail">
                    <BotIdentity
                        ref="identity"
                        :name="model.name.value"
                        :stored-name="model.current.value.name"
                        :avatar="avatarSource(model.current.value)"
                        :avatar-state="model.avatarState.value"
                        :can-reset="model.current.value.avatar.custom"
                        :error="error"
                        :removable="model.canRemove.value"
                        :removing="model.removing.value"
                        @name-focus="model.nameFocus()"
                        @name-input="model.nameInput"
                        @name-blur="model.nameBlur()"
                        @name-enter="model.nameEnter()"
                        @name-cancel="model.nameCancel()"
                        @upload="chooseFile"
                        @reset="void model.resetAvatar()"
                        @remove="openRemove(model.current.value.id, 'button')"
                    />
                    <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" class="bot-page__file" tabindex="-1" aria-hidden="true" data-bot-avatar-file @change="onFileChosen" />
                    <AvatarCropDialog v-model:open="cropOpen" :source="crop" @use="onCropUse" @closed="onCropClosed" />
                    <!-- 删除进行中这个 bot 的详情不能编辑（输出 26）：主对话与人设两组整块 inert、淡下去，直到回执与列表跟上。 -->
                    <div class="bot-page__groups" :class="{'is-removing': model.removing.value}" :inert="model.removing.value" :aria-busy="model.removing.value ? 'true' : undefined" data-bot-groups>
                        <BotMainGroup :profile-label="model.profileLabel.value" :main="model.main.value" :control="model.approvalControl.value ?? undefined" :report="reportApproval" @open-profile="openProfile" @retry="model.retryMain()" />
                        <BotMemoryGroup v-if="memory !== undefined" @open-persona="openPersona" @reveal-memory="revealMemory" />
                    </div>
                </div>
            </div>
        </div>
        <NewBotDialog
            v-model:open="createOpen"
            :presets="model.presets.value"
            :preset-avatar="presetAvatar"
            :busy="creating"
            :status="createStatus"
            @create="onCreate"
            @retry="model.loadPresets()"
            @edit="createStatus = ''"
            @closed="onCreateClosed"
        />
        <AlertDialog
            v-if="removeTarget !== null"
            v-model:open="removeOpen"
            tone="danger"
            :title="t('remove.title', {name: removeTarget.name})"
            :description="t('remove.description')"
            :confirm-label="t('remove.confirm')"
            data-bot-remove-dialog
            @confirm="confirmRemove"
            @closed="onRemoveClosed"
        />
    </div>
</template>

<style scoped>
.bot-page {
    height: 100%;
    min-height: 0;
    container-type: inline-size;
}

.bot-page__state {
    display: flex;
    height: 100%;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.bot-page__state p {
    margin: 0;
}

.bot-page__state-icon {
    width: 20px;
    height: 20px;
    color: var(--status-danger);
}

.bot-page__split {
    display: flex;
    height: 100%;
    min-height: 0;
    gap: var(--space-5);
}

/* 自己滚动的区域会裁掉贴边控件的焦点环：四周留一点内边距（头像外圈与焦点环更宽，顶上多留一些）。 */
.bot-page__main {
    min-width: 0;
    flex: 1;
    overflow-y: auto;
    padding: var(--space-3) var(--space-2) var(--space-5);
}

.bot-page__detail,
.bot-page__groups {
    display: flex;
    max-width: 720px;
    flex-direction: column;
    gap: var(--space-7);
}

.bot-page__groups {
    transition: opacity var(--motion-fast) var(--ease-standard);
}

.bot-page__groups.is-removing {
    opacity: 0.5;
}

.bot-page__picker-select {
    min-width: 0;
    flex: 1;
}

.bot-page__picker {
    display: none;
}

/* 选文件框只经头像菜单打开，输入框本身不显示也不进 Tab 序。 */
.bot-page__file {
    display: none;
}

/* 页面不到 600px：左列收成顶上的下拉（输出 14，同 Profile 页）。 */
@container (max-width: 600px) {
    .bot-page__rail {
        display: none;
    }

    .bot-page__picker {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        margin-bottom: var(--space-5);
    }
}
</style>
