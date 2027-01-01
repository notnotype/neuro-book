<script setup lang="ts">
import {referenceOf, splitReference} from "@notnotype/nb-models/config";
import type {RoleConfig} from "@notnotype/nb-models/config";
import type {ModelRow, SnapshotRole} from "@notnotype/nb-models/contract";
import {Button, DropdownMenu, IconButton, Input, SearchSelect, Select, Tooltip} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch, watchEffect} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {ROLE_ICON_KEYS, ROLE_ICONS, roleIconClass} from "nbook/ui/role-icons";
import {usePageChrome} from "nbook/ui/settings/page-chrome";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {requestEffort} from "nbook/plugins/models/shared/contracts";

import {ROLES_SECTION} from "../../shared/settings";
import type {ModelsFailure, ModelsStore} from "../models-store";
import {hasRoleAttention} from "../provider-status";
import {failureDetail, failureReason, roleDescription, roleName, useModelsText} from "../text";

/**
 * “默认模型”子视图（docs/specs/models/settings-pages.md 输出 13 到 18）：顶部一行规则说明，下面按“按轻重分”与“专门用途”
 * 列出默认模型，每行选一个模型与默认思考档（立即写）；非主力没单独选的显示“跟主力”并浅色写出主力当前模型，不标红。
 * 只有主力没选时在主力处给一处温和提醒；显式选的模型不可用时标红并写原因。一家服务商都没有时同样画出全部内置项。
 */
const props = withDefaults(defineProps<{
    store: ModelsStore;
    /** 当前标签那一层能不能写（页面上下文的 `writable`）。 */
    writable: boolean;
    /** 写失败交给窗口通知（页面上下文的 `reportWriteFailure`）。 */
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    /** 打开设置时要定位到的东西（页面上下文的 `focus`，settings-pages.md 输出 18）；数据到了再经 `takeFocus` 取走。 */
    focus?: string | null;
    /** 取走 `focus` 并清空（页面上下文的 `takeFocus`）。写成函数类型，避免开发模式下运行时校验报类型不符。 */
    takeFocus?: () => string | null;
}>(), {focus: null, takeFocus: () => null});

const text = useModelsText();
const port = useText();
const chrome = usePageChrome();
const snapshot = props.store.snapshot;
const disabled = computed(() => !props.store.available.value || !props.writable);

// 停在“默认模型”页改选时即时更新左栏对应项的红点提醒。
watchEffect(() => {
    const alert = snapshot.value !== null && hasRoleAttention(snapshot.value, props.store.checks) ? text("roles.attentionAlert") : null;
    chrome?.setSectionAlert(ROLES_SECTION, alert);
});

onMounted(() => void props.store.start());

const selection = props.store.selection;
// 选用数据是懒的：角色页订阅了它才开始读（`rows`、`lookup` 是 shallowRef，下面的计算属性读 `.value` 就跟着变）。
const stopSelection = selection.subscribe(() => undefined);
onBeforeUnmount(stopSelection);

/** 可选的模型：启用、可用（不缺字段、不在目录漂移里）的；没有密钥的照样列出，角色状态会写明。 */
const available = computed(() => {
    const names = new Map((snapshot.value?.providers ?? []).map((provider) => [provider.id, provider.name] as const));
    return selection.rows.value.filter((row) => row.status === "ok").map((row) => ({value: referenceOf(row.provider, row.id), label: row.name, description: names.get(row.provider) ?? row.provider}));
});

/** 绑定下拉的搜索：本地过滤，最多给 100 项（几百个模型的服务商不能整份塞进下拉）。 */
const MENU_LIMIT = 100;
const searching = ref("");
const filtered = computed(() => {
    const needle = searching.value.trim().toLowerCase();
    const list = needle === "" ? available.value : available.value.filter((option) => option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle) || option.description.toLowerCase().includes(needle));
    return list.slice(0, MENU_LIMIT);
});

/** 清空主力模型的哨兵值；非主力角色清空时使用 `FOLLOW_MAIN` 回到“跟主力”。 */
const CLEAR_MODEL = "__clear__";
const FOLLOW_MAIN = "__follow_main__";

const mainRole = computed(() => (snapshot.value?.roles ?? []).find((role) => role.id === "main") ?? null);
const mainModelName = computed(() => {
    const ref = mainRole.value?.model ?? null;
    if (ref === null) return "";
    return modelsByRef.value.get(ref)?.name ?? ref;
});
const isFollowingMain = (role: SnapshotRole): boolean => role.id !== "main" && role.model === null;
const isBroken = (role: SnapshotRole): boolean => role.model !== null && role.status !== "ok";
const modelValueFor = (role: SnapshotRole): string => (isFollowingMain(role) ? FOLLOW_MAIN : role.model ?? "");
const selectedLabelFor = (role: SnapshotRole): string => {
    if (isFollowingMain(role)) return text("roles.followMain");
    return role.model === null ? "" : modelsByRef.value.get(role.model)?.name ?? role.model;
};
const selectedHintFor = (role: SnapshotRole): string | undefined => (isFollowingMain(role) && mainModelName.value !== "" ? mainModelName.value : undefined);

/** 一行的选项：非主力角色首项为“跟主力”（可随时从已选模型改回）；主力已选时首项为“不选模型”；已选但不在前 100 项里时补上该项。 */
function optionsFor(role: SnapshotRole) {
    const needle = searching.value.trim().toLowerCase();
    const followOption = {value: FOLLOW_MAIN, label: text("roles.followMain"), ...(mainModelName.value === "" ? {} : {description: mainModelName.value})};
    const showFollow = role.id !== "main" && (needle === "" || followOption.label.toLowerCase().includes(needle) || mainModelName.value.toLowerCase().includes(needle));
    const base = role.id !== "main"
        ? [...(showFollow ? [followOption] : []), ...filtered.value]
        : role.model === null
            ? [...filtered.value]
            : [{value: CLEAR_MODEL, label: text("roles.none")}, ...filtered.value];
    if (role.model === null || base.some((option) => option.value === role.model)) return base;
    const known = modelsByRef.value.get(role.model);
    // 还没取到（`undefined`）时只显示引用，不先说它不可用。
    const usable = known === undefined || (known !== null && known.enabled && known.status === "ok");
    return [...base, {value: role.model, label: known?.name ?? role.model, ...(usable ? {} : {description: text("roles.unavailable"), disabled: true})}];
}

/** 绑定的模型（含没启用的）：名字与角色的思考档选项取自按引用取到的行。 */
const modelsByRef = computed(() => selection.lookup.value);
watch(() => snapshot.value?.roles, (list) => selection.want((list ?? []).flatMap((role) => (role.model === null ? [] : [role.model]))), {immediate: true});

const LEVEL_LABELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
const levelLabel = (level: string): string => ((LEVEL_LABELS as readonly string[]).includes(level) ? text(`roles.effort.levels.${level as (typeof LEVEL_LABELS)[number]}`) : level);

type RoleEffort = NonNullable<RoleConfig["effort"]>;
/** “跟随模型”这一项的值：下拉的选项值不能是空串（空串是“没选”，显示占位）。 */
const FOLLOW = "__follow__";
type EffortControl = {options: {value: string; label: string; description?: string; disabled?: boolean}[]; value: string; disabled: boolean; placeholder: string; clearable: boolean};

function followMainEffortLabel(): string {
    const main = mainRole.value;
    if (main === null || main.model === null || main.effort === null) return text("roles.effort.followMain");
    const mainModel = modelsByRef.value.get(main.model) ?? undefined;
    const reasoning = mainModel?.thinking;
    if (reasoning === undefined || reasoning.kind !== "levels") return text("roles.effort.followMain");
    const actual = requestEffort(null, {info: {id: "", contextWindow: 0, capabilities: {vision: false, thinking: true}, efforts: reasoning.levels, reasoning}, defaultEffort: main.effort}).effective;
    return actual === null ? text("roles.effort.followMain") : text("roles.effort.followMainLevel", {level: levelLabel(actual)});
}

function effortControl(role: SnapshotRole): EffortControl {
    const follow = {value: FOLLOW, label: text("roles.effort.follow")};
    if (isFollowingMain(role)) {
        return {options: [follow], value: "", disabled: true, placeholder: followMainEffortLabel(), clearable: false};
    }
    const stored = role.effort ?? "";
    const model: ModelRow | undefined = role.model === null ? undefined : modelsByRef.value.get(role.model) ?? undefined;
    const reasoning = model?.thinking;
    const reason = role.model === null ? text("roles.effort.unbound") : model === undefined ? text("roles.unavailable") : reasoning?.kind === "none" ? text("roles.effort.none") : reasoning?.kind === "fixed" ? text("roles.effort.fixed") : "";
    if (reasoning === undefined || reasoning.kind !== "levels") return {options: [follow], value: "", disabled: true, placeholder: stored === "" ? reason : text("roles.effort.storedWhy", {level: levelLabel(stored), reason}), clearable: stored !== ""};
    const keys = [...(reasoning.off === "disable" ? ["off"] : []), ...reasoning.levels];
    const options: EffortControl["options"] = [follow, ...keys.map((key) => ({value: key, label: levelLabel(key), ...(reasoning.verified ? {} : {description: text("roles.effort.unverified")})}))];
    if (stored !== "" && !keys.includes(stored)) {
        const actual = requestEffort(null, {info: {id: "", contextWindow: 0, capabilities: {vision: false, thinking: true}, efforts: reasoning.levels, reasoning}, defaultEffort: stored}).effective;
        options.push({value: stored, label: levelLabel(stored), description: text("roles.effort.notOffered", {actual: actual === null ? "—" : levelLabel(actual)}), disabled: true});
    }
    return {options, value: stored === "" ? FOLLOW : stored, disabled: false, placeholder: "", clearable: false};
}

const efforts = computed(() => new Map((snapshot.value?.roles ?? []).map((role) => [role.id, effortControl(role)] as const)));

async function setEffort(role: SnapshotRole, value: string): Promise<void> {
    if (disabled.value) return;
    const next = value === FOLLOW || value === "" ? null : value;
    if (next === (role.effort ?? null)) return;
    const result = await props.store.call("setRole", {id: role.id, effort: next as RoleEffort | null});
    if (!result.ok) report(role, result.failure);
}

async function setIcon(role: SnapshotRole, key: string): Promise<void> {
    if (disabled.value) return;
    const result = await props.store.call("setRole", {id: role.id, icon: key});
    if (!result.ok) report(role, result.failure);
}
function iconItemsFor(role: SnapshotRole) {
    const current = role.icon ?? null;
    return ROLE_ICON_KEYS.map((key) => ({id: key, type: "radio" as const, group: "icon", label: text(`roles.icons.${key}`), iconClass: ROLE_ICONS[key], checked: current === key}));
}

const gradientRoles = computed(() => (snapshot.value?.roles ?? []).filter((role) => role.axis === "gradient"));
const specialistRoles = computed(() => (snapshot.value?.roles ?? []).filter((role) => role.axis === "specialist"));

/** 与内置用途同名的名称集合：出现重名时在两行分别标出“内置”和“自建”，不改名也不删除用户自建项。 */
const collidingNames = computed(() => {
    const roles = snapshot.value?.roles ?? [];
    const builtin = new Set(roles.filter((role) => role.builtin).map((role) => roleName(text, role).trim()).filter((name) => name !== ""));
    const colliding = new Set<string>();
    for (const role of roles) {
        if (role.builtin) continue;
        const name = (drafts.value.get(role.id)?.name ?? role.name).trim();
        if (name !== "" && builtin.has(name)) colliding.add(name);
    }
    return colliding;
});
const isColliding = (role: SnapshotRole): boolean => {
    const name = role.builtin ? roleName(text, role).trim() : (drafts.value.get(role.id)?.name ?? role.name).trim();
    return name !== "" && collidingNames.value.has(name);
};

function report(role: SnapshotRole, failure: ModelsFailure): void {
    props.reportWriteFailure(text("subject.role", {name: roleName(text, role)}), {reason: failureReason(port, failure), ...failureDetail(failure), uncertain: failure.code === "unknown-outcome"});
}

async function bind(role: SnapshotRole, model: string): Promise<void> {
    if (disabled.value) return;
    const next = model === "" || model === CLEAR_MODEL || model === FOLLOW_MAIN ? null : model;
    if (next === role.model) return;
    const result = await props.store.call("setRole", {id: role.id, model: next});
    if (!result.ok) report(role, result.failure);
}

// ---- 自建角色的名字与说明：草稿，失焦或回车时写 ----
const drafts = ref(new Map<string, {name: string; description: string}>());
let editing: string | null = null;
const lastSent = new Map<string, string>();
function syncDrafts(): void {
    const roles = (snapshot.value?.roles ?? []).filter((role) => !role.builtin);
    const next = new Map(roles.map((role) => [role.id, role.id === editing ? drafts.value.get(role.id) ?? {name: role.name, description: role.description} : {name: role.name, description: role.description}]));
    for (const role of roles) if (lastSent.get(role.id) === `${role.name}\n${role.description}`) lastSent.delete(role.id);
    drafts.value = next;
}
watch(() => snapshot.value?.roles, syncDrafts, {immediate: true});

function startEditing(role: SnapshotRole): void {
    editing = role.id;
}

async function finishEditing(role: SnapshotRole): Promise<void> {
    await rename(role);
    if (editing === role.id) editing = null;
    syncDrafts();
}

async function rename(role: SnapshotRole): Promise<void> {
    const draft = drafts.value.get(role.id);
    if (draft === undefined) return;
    if (disabled.value) {
        Object.assign(draft, {name: role.name, description: role.description});
        return;
    }
    const name = draft.name.trim();
    if (name === "") {
        draft.name = role.name;
        return;
    }
    if (name === role.name && draft.description === role.description) return;
    const sent = `${name}\n${draft.description}`;
    if (lastSent.get(role.id) === sent) return;
    lastSent.set(role.id, sent);
    const result = await props.store.call("updateRole", {id: role.id, name, description: draft.description});
    if (!result.ok) lastSent.delete(role.id);
    if (result.ok) return;
    report(role, result.failure);
    Object.assign(draft, {name: role.name, description: role.description});
}

const page = ref<HTMLElement | null>(null);
const idPrefix = useId();
const problemId = (role: SnapshotRole): string => `${idPrefix}-problem-${role.id}`;

watch([() => props.focus, () => snapshot.value?.roles], async ([focus, list]) => {
    if (focus === null || list === undefined) return;
    const id = props.takeFocus();
    if (id === null || !list.some((role) => role.id === id)) return;
    await nextTick();
    const row = [...(page.value?.querySelectorAll<HTMLElement>("[data-role-row]") ?? [])].find((element) => element.dataset.roleRow === id);
    row?.scrollIntoView({block: "nearest"});
    row?.querySelector<HTMLElement>("[data-role-model] button, [data-role-model] input")?.focus({preventScroll: true});
}, {immediate: true});

async function addRole(): Promise<void> {
    if (disabled.value) return;
    const result = await props.store.call("addRole", {name: text("roles.newName"), description: ""});
    if (!result.ok) {
        props.reportWriteFailure(text("subject.role", {name: text("roles.newName")}), {reason: failureReason(port, result.failure), ...failureDetail(result.failure), uncertain: result.failure.code === "unknown-outcome"});
        return;
    }
    const id = result.value.id;
    if (!(snapshot.value?.roles ?? []).some((role) => role.id === id)) {
        await new Promise<void>((resolve) => {
            const stop = watch(() => snapshot.value?.roles, (roles) => {
                if (!(roles ?? []).some((role) => role.id === id)) return;
                stop();
                resolve();
            });
        });
    }
    await nextTick();
    const input = page.value?.querySelector<HTMLInputElement>(`[data-role-row="${CSS.escape(id)}"] input`);
    input?.focus();
    input?.select();
}

async function removeRole(role: SnapshotRole): Promise<void> {
    if (disabled.value) return;
    const result = await props.store.call("removeRole", {id: role.id});
    if (!result.ok) report(role, result.failure);
}

function problem(role: SnapshotRole): string {
    // 跟随主力的角色不重复报主力的错：问题只在主力那一行写一次。
    if (role.model === null) return "";
    if (role.status === "unknown-model") return text("roles.status.unknown-model", {model: role.model});
    if (role.status === "no-credentials") {
        const provider = splitReference(role.model)?.provider;
        const signIn = snapshot.value?.providers.find((item) => item.id === provider)?.key.kind === "login";
        return text(signIn ? "roles.status.no-login" : "roles.status.no-credentials", {model: role.model});
    }
    return "";
}

function shortProblem(role: SnapshotRole): string {
    if (role.model === null) return "";
    if (role.status === "unknown-model") return text("roles.statusShort.unknown-model");
    if (role.status === "no-credentials") {
        const provider = splitReference(role.model)?.provider;
        const signIn = snapshot.value?.providers.find((item) => item.id === provider)?.key.kind === "login";
        return text(signIn ? "roles.statusShort.no-login" : "roles.statusShort.no-credentials");
    }
    return "";
}
</script>

<template>
    <div ref="page" class="roles-page" data-models-roles-page>
        <p v-if="!store.available.value" class="roles-page__notice" role="status">{{ text("readOnly") }}</p>
        <template v-if="snapshot !== null">
            <p class="roles-page__rule" data-roles-rule>{{ text("roles.rule") }}</p>

            <SettingsGroup v-if="gradientRoles.length > 0" :title="text('roles.gradient')">
                <div v-for="role in gradientRoles" :key="role.id" class="roles-page__item">
                    <div class="roles-page__row" role="group" :aria-label="roleName(text, role)" :data-role-row="role.id">
                        <span class="roles-page__tile" aria-hidden="true"><span :class="roleIconClass(role.id, role.icon)" /></span>
                        <div class="roles-page__label">
                            <span class="roles-page__name">
                                {{ roleName(text, role) }}
                                <span v-if="isColliding(role)" class="roles-page__origin" data-role-origin="builtin">{{ text("roles.builtinTag") }}</span>
                                <span v-if="role.id === 'main' && role.model === null" class="roles-page__unbound" data-role-unbound>{{ text("roles.unbound") }}</span>
                            </span>
                            <Tooltip v-if="problem(role) !== ''" :text="problem(role)">
                                <span class="roles-page__sub roles-page__problem nb-ui-focus-ring" tabindex="0" :aria-label="problem(role)" data-role-problem>{{ shortProblem(role) }}</span>
                            </Tooltip>
                            <span v-else class="roles-page__sub roles-page__muted" :title="roleDescription(text, role)">{{ roleDescription(text, role) }}</span>
                        </div>
                        <div class="roles-page__controls">
                            <div class="roles-page__model" data-role-model>
                                <span v-if="problem(role) !== ''" :id="problemId(role)" class="sr-only">{{ problem(role) }}</span>
                                <SearchSelect
                                    :model-value="modelValueFor(role)"
                                    :options="optionsFor(role)"
                                    size="sm"
                                    :placeholder="text('roles.choose')"
                                    :empty-text="text('manage.noMatch')"
                                    :invalid="isBroken(role)"
                                    :disabled="disabled"
                                    :aria-label="roleName(text, role)"
                                    :aria-describedby="problem(role) !== '' ? problemId(role) : undefined"
                                    :filter="false"
                                    :selected-label="selectedLabelFor(role)"
                                    :selected-hint="selectedHintFor(role)"
                                    :selected-muted="isFollowingMain(role)"
                                    @search="(query: string) => (searching = query)"
                                    @update:model-value="(value: string) => bind(role, value)"
                                />
                            </div>
                            <div class="roles-page__effort" data-role-effort>
                                <Select
                                    :model-value="efforts.get(role.id)!.value"
                                    :options="efforts.get(role.id)!.options"
                                    size="sm"
                                    :placeholder="efforts.get(role.id)!.placeholder"
                                    :disabled="disabled || efforts.get(role.id)!.disabled"
                                    :aria-label="text('roles.effort.of', {name: roleName(text, role)})"
                                    @update:model-value="(value: string) => setEffort(role, value)"
                                />
                                <Tooltip v-if="efforts.get(role.id)!.clearable" :text="text('roles.effort.clear', {name: roleName(text, role)})">
                                    <IconButton size="xs" icon-class="i-lucide-x" :aria-label="text('roles.effort.clear', {name: roleName(text, role)})" :disabled="disabled" data-role-effort-clear @click="setEffort(role, '')" />
                                </Tooltip>
                            </div>
                        </div>
                    </div>
                </div>
            </SettingsGroup>

            <SettingsGroup :title="text('roles.specialist')">
                <template #actions>
                    <Button size="sm" variant="secondary" icon-class="i-lucide-plus" :disabled="disabled" data-role-add @click="addRole">{{ text("roles.add") }}</Button>
                </template>
                <div v-for="role in specialistRoles" :key="role.id" class="roles-page__item">
                    <div class="roles-page__row" role="group" :aria-label="roleName(text, role)" :data-role-row="role.id">
                        <span v-if="role.builtin" class="roles-page__tile" aria-hidden="true"><span :class="roleIconClass(role.id, role.icon)" /></span>
                        <DropdownMenu v-else :items="iconItemsFor(role)" :disabled="disabled" @select="(key: string) => setIcon(role, key)">
                            <button type="button" class="roles-page__tile roles-page__tile--button nb-ui-focus-ring" :aria-label="text('roles.effort.iconOf', {name: role.name})" :title="text('roles.effort.pickIcon')" :disabled="disabled" data-role-icon><span :class="roleIconClass(role.id, role.icon)" aria-hidden="true" /></button>
                        </DropdownMenu>
                        <div class="roles-page__label">
                            <template v-if="role.builtin">
                                <span class="roles-page__name">
                                    {{ roleName(text, role) }}
                                    <span v-if="isColliding(role)" class="roles-page__origin" data-role-origin="builtin">{{ text("roles.builtinTag") }}</span>
                                </span>
                                <Tooltip v-if="problem(role) !== ''" :text="problem(role)">
                                    <span class="roles-page__sub roles-page__problem nb-ui-focus-ring" tabindex="0" :aria-label="problem(role)" data-role-problem>{{ shortProblem(role) }}</span>
                                </Tooltip>
                                <span v-else class="roles-page__sub roles-page__muted" :title="roleDescription(text, role)">{{ roleDescription(text, role) }}</span>
                            </template>
                            <template v-else-if="drafts.get(role.id) !== undefined">
                                <span class="roles-page__name roles-page__name--custom">
                                    <Input v-model="drafts.get(role.id)!.name" class="roles-page__custom-name" size="sm" :aria-label="text('roles.nameOf', {name: role.name})" :disabled="disabled" @focusin="startEditing(role)" @focusout="finishEditing(role)" @keydown.enter="rename(role)" />
                                    <span v-if="isColliding(role)" class="roles-page__origin" data-role-origin="custom">{{ text("roles.customTag") }}</span>
                                    <Tooltip v-if="problem(role) !== ''" :text="problem(role)">
                                        <span class="roles-page__problem-icon nb-ui-focus-ring" tabindex="0" :aria-label="problem(role)" data-role-problem><span class="i-lucide-circle-alert" aria-hidden="true" /></span>
                                    </Tooltip>
                                    <Tooltip :text="text('roles.remove', {name: role.name})">
                                        <IconButton size="xs" icon-class="i-lucide-trash-2" :aria-label="text('roles.remove', {name: role.name})" :disabled="disabled" @click="removeRole(role)" />
                                    </Tooltip>
                                </span>
                                <Input v-model="drafts.get(role.id)!.description" size="sm" :aria-label="text('roles.descriptionOf', {name: role.name})" :placeholder="text('roles.description')" :disabled="disabled" @focusin="startEditing(role)" @focusout="finishEditing(role)" @keydown.enter="rename(role)" />
                            </template>
                        </div>
                        <div class="roles-page__controls">
                            <div class="roles-page__model" data-role-model>
                                <span v-if="problem(role) !== ''" :id="problemId(role)" class="sr-only">{{ problem(role) }}</span>
                                <SearchSelect
                                    :model-value="modelValueFor(role)"
                                    :options="optionsFor(role)"
                                    size="sm"
                                    :placeholder="text('roles.choose')"
                                    :empty-text="text('manage.noMatch')"
                                    :invalid="isBroken(role)"
                                    :disabled="disabled"
                                    :aria-label="roleName(text, role)"
                                    :aria-describedby="problem(role) !== '' ? problemId(role) : undefined"
                                    :filter="false"
                                    :selected-label="selectedLabelFor(role)"
                                    :selected-hint="selectedHintFor(role)"
                                    :selected-muted="isFollowingMain(role)"
                                    @search="(query: string) => (searching = query)"
                                    @update:model-value="(value: string) => bind(role, value)"
                                />
                            </div>
                            <div class="roles-page__effort" data-role-effort>
                                <Select
                                    :model-value="efforts.get(role.id)!.value"
                                    :options="efforts.get(role.id)!.options"
                                    size="sm"
                                    :placeholder="efforts.get(role.id)!.placeholder"
                                    :disabled="disabled || efforts.get(role.id)!.disabled"
                                    :aria-label="text('roles.effort.of', {name: roleName(text, role)})"
                                    @update:model-value="(value: string) => setEffort(role, value)"
                                />
                                <Tooltip v-if="efforts.get(role.id)!.clearable" :text="text('roles.effort.clear', {name: roleName(text, role)})">
                                    <IconButton size="xs" icon-class="i-lucide-x" :aria-label="text('roles.effort.clear', {name: roleName(text, role)})" :disabled="disabled" data-role-effort-clear @click="setEffort(role, '')" />
                                </Tooltip>
                            </div>
                        </div>
                    </div>
                </div>
            </SettingsGroup>
        </template>
    </div>
</template>

<style scoped>
.roles-page {
    min-width: 0;
}

.roles-page__notice {
    margin: 0 0 var(--space-4);
    font-size: var(--text-xs);
    color: var(--status-warning);
}

.roles-page__rule {
    margin: 0 0 var(--space-5);
    font-size: var(--text-xs);
    line-height: 20px;
    color: var(--text-secondary);
}

/* 内置行说明与出错短原因共用固定单行高度（18px），正常/跟主力/未选/不可用与窄窗下所有内置行严格同高不跳。 */
.roles-page__sub {
    display: block;
    min-width: 0;
    max-width: 100%;
    height: 18px;
    overflow: hidden;
    font-size: var(--text-xs);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.roles-page__muted {
    color: var(--text-muted);
}

.roles-page__row {
    display: flex;
    min-height: 56px;
    align-items: center;
    gap: 12px;
    padding-block: 12px;
}

.roles-page__tile {
    display: grid;
    width: 30px;
    height: 30px;
    flex: none;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
    font-size: 16px;
    color: var(--accent-text);
}

.roles-page__tile--button {
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.roles-page__tile--button:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
}

.roles-page__tile--button:disabled {
    cursor: default;
}

.roles-page__label {
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
    gap: var(--space-1);
}

.roles-page__name {
    display: flex;
    min-width: 0;
    height: 20px;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    white-space: nowrap;
}

.roles-page__name--custom {
    height: auto;
    gap: 6px;
}

/* 自建行名字输入框保底宽度：即便同时展示出错感叹号与删除按钮也不被挤扁。 */
.roles-page__custom-name {
    width: auto;
    min-width: 88px;
    flex: 1 1 88px;
}

.roles-page__unbound {
    flex-shrink: 0;
    padding: 0 7px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--status-warning) 14%, transparent);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    color: var(--status-warning);
    user-select: none;
}

.roles-page__origin {
    flex-shrink: 0;
    padding: 0 7px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-muted) 12%, transparent);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    color: var(--text-secondary);
    user-select: none;
}

.roles-page__problem {
    border-radius: var(--radius-inline);
    color: var(--status-danger);
    cursor: default;
}

.roles-page__problem-icon {
    display: inline-grid;
    width: 16px;
    height: 16px;
    flex: none;
    place-items: center;
    border-radius: var(--radius-inline);
    font-size: 14px;
    color: var(--status-danger);
    cursor: default;
}

.roles-page__controls {
    display: flex;
    flex: none;
    align-items: center;
    gap: 8px;
}

/* 给“跟主力 + 浅色主力模型名”留足展示宽度，同时 1440px 桌面保持单行不折。 */
.roles-page__model {
    width: 224px;
}

/* 1440px 卡片宽约 588px 时保持每项单行排布；152px 足以完整显示“思考：按模型默认”“不支持思考”。 */
.roles-page__effort {
    display: flex;
    width: 152px;
    align-items: center;
    gap: var(--space-1);
}

.roles-page__effort > :first-child {
    min-width: 0;
    flex: 1;
}

/* 低于 520px 才折两行并去掉 42px 左缩进，把整行宽度交还给模型下拉。 */
@container (max-width: 520px) {
    .roles-page__row {
        flex-wrap: wrap;
        row-gap: 8px;
    }

    .roles-page__label {
        flex-basis: calc(100% - 30px - 12px);
    }

    .roles-page__controls {
        width: 100%;
        padding-left: 0;
    }

    .roles-page__model {
        width: auto;
        min-width: 0;
        flex: 1;
    }

    .roles-page__effort {
        width: 152px;
    }
}

/* 700px 视口右栏（约 326px）与 390px 窄窗下两个下拉上下叠放并拉满整行，模型名与思考档均完整可读且两端齐平。 */
@container (max-width: 420px) {
    .roles-page__controls {
        flex-direction: column;
        align-items: stretch;
        gap: 6px;
    }

    .roles-page__model,
    .roles-page__effort {
        width: 100%;
        flex: none;
    }
}
</style>
