<script setup lang="ts">
/**
 * 设置窗口“动手前先问”页（见同名 `.md`）：新对话的审批模式、几类事各自怎么做、写得更细的规则、讨论与计划时的写入。规则的读写由
 * 包装（`permission-page.ts`）给，这里只交出改好的整份。
 */
import {Button, DropdownMenu, FloatingWindow, Input, SegmentedControl, Select, Textarea} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {nbTarget} from "@notnotype/nb-page-agent/attrs";
import {computed, ref, shallowRef} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {settingWriter} from "nbook/ui/settings/setting-write";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import type {Rule, RuleAction} from "../../shared/permissions";
import {agentSettings} from "../../shared/settings";
import type {ApprovalMode} from "../../shared/settings";
import {APPROVAL_MODE_ORDER, canChoose, deedAction, DEEDS, lineRule, listedRules, modeAction, moveListed, withDeed, withListedRule} from "../permission-deeds";
import type {Deed, DeedId, LineKind} from "../permission-deeds";
import {emptyRuleForm, formToRule, ruleToForm} from "../permission-rules";
import type {RuleForm} from "../permission-rules";
import {useAgentPageText} from "../text";
import PermissionMatrix from "./PermissionMatrix.vue";
import PermissionRuleLine from "./PermissionRuleLine.vue";
import PermissionTalk from "./PermissionTalk.vue";

defineOptions({name: "PermissionRulesPage"});

const props = withDefaults(defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    rules: readonly Rule[];
    /** 这本书的规则。`null`：没有绑定作品。`"invalid"`：文件坏了。`"unavailable"`：请求没有成功。 */
    projectRules?: readonly Rule[] | "invalid" | "unavailable" | null;
    /** 有没有 Bot 页可去：每个 Bot 的审批模式在那里各自改。 */
    hasBots?: boolean;
    /** Lab 用：打开时就在编辑第几条。 */
    initialEdit?: number | "new" | null;
}>(), {projectRules: null, hasBots: false, initialEdit: null});

const emit = defineEmits<{change: [rules: Rule[]]; "open-bots": []; "open-project-rules": []}>();

const t = useAgentPageText();
const {approvalMode, modeWriteAction, permissionRules} = agentSettings.settings;

const writable = computed(() => props.context.writable.value);
const inBook = computed(() => props.context.layer.value === "project");
const projectTitle = computed(() => props.context.projectTitle.value ?? "");
const projectList = computed(() => (props.projectRules === null || typeof props.projectRules === "string" ? [] : props.projectRules));

/* ---------- 松紧与几类事 ---------- */

/** 线拖着、或刚松手还没写完时显示的那一档。 */
const draftMode = shallowRef<ApprovalMode | null>(null);
const mode = computed(() => draftMode.value ?? props.settings.get(approvalMode));
const modeOptions = computed(() => APPROVAL_MODE_ORDER.map((value) => ({value, label: t(`settings.approvalMode.choices.${value}.title`)})));
const {write} = settingWriter(props.context, props.settings, useText());

async function dropMode(value: ApprovalMode): Promise<void> {
    draftMode.value = value;
    if (value !== props.settings.get(approvalMode)) await write(approvalMode, value);
    if (draftMode.value === value) draftMode.value = null;
}

const selected = ref<DeedId>("edit");
const current = computed(() => DEEDS.find((deed) => deed.id === selected.value)!);
const currentAction = computed(() => deedAction(current.value, mode.value, props.rules, inBook.value ? projectList.value : []));
const note = computed(() => {
    if (inBook.value) return t("permissions.matrix.book", {title: projectTitle.value});
    if (mode.value === "auto") return t("permissions.matrix.auto");
    return mode.value === "yolo" ? t("permissions.matrix.yolo") : null;
});

/** 挑的就是这一档本来的做法时不留规则：以后换一档，这一类照样跟着变。 */
function choose(deed: Deed, action: RuleAction): void {
    emit("change", withDeed(props.rules, deed, action === modeAction(deed, mode.value) ? null : action));
}

/* ---------- 说死的规矩 ---------- */

const listed = computed(() => listedRules(props.rules));
/** 正在加、还没填内容的一条：填了才写进规则。 */
const adding = shallowRef<Rule | null>(null);
const addItems = computed<DropdownMenuItemData[]>(() => [
    {id: "command", label: t("permissions.line.command"), iconClass: "i-lucide-square-terminal"},
    {id: "path", label: t("permissions.line.path"), iconClass: "i-lucide-pen-line"},
    {id: "other", label: t("permissions.line.other"), iconClass: "i-lucide-pencil-ruler"},
]);
function add(id: string): void {
    if (id === "other") void startAdd();
    else adding.value = lineRule(id as LineKind, "", id === "command" ? "deny" : "ask");
}
function added(rule: Rule): void {
    adding.value = null;
    emit("change", withListedRule(props.rules, rule));
}
const replace = (index: number, rule: Rule): void => emit("change", props.rules.map((item, at) => (at === index ? rule : item)));
const remove = (index: number): void => emit("change", props.rules.filter((_, at) => at !== index));
const move = (index: number, delta: -1 | 1): void => emit("change", moveListed(props.rules, index, delta));

/* ---------- 编辑窗口 ---------- */

const editing = ref<number | "new" | null>(props.initialEdit);
const form = ref<RuleForm>(typeof props.initialEdit === "number" ? ruleToForm(props.rules[props.initialEdit]!) : emptyRuleForm());
const problem = ref<string | null>(null);
let openedRule = typeof props.initialEdit === "number" ? JSON.stringify(props.rules[props.initialEdit]) : "";
const editWindow = ref<{raise: () => void; confirmDiscard: () => Promise<boolean>} | null>(null);
/** 打开时的表单内容：与现在的表单不同就是有没保存的改动，关窗先问“放弃没保存的修改？”。 */
let openedForm = JSON.stringify(form.value);
const dirty = computed(() => JSON.stringify(form.value) !== openedForm);

/**
 * 窗口已开着时的再次打开（只用一个窗口编辑几条规则，FloatingWindow.md 的“一个对象一个窗口”）：先把窗口提到最上；
 * 同一条不换内容；换成别的前，表单有改动就先问“放弃没保存的修改？”，答“不换”就留着。
 */
async function mayReplace(target: number | "new"): Promise<boolean> {
    if (editing.value === null) return true;
    editWindow.value?.raise();
    if (editing.value === target) return false;
    return (await editWindow.value?.confirmDiscard()) ?? true;
}
async function startAdd(): Promise<void> {
    if (!(await mayReplace("new"))) return;
    form.value = emptyRuleForm();
    openedForm = JSON.stringify(form.value);
    problem.value = null;
    editing.value = "new";
}
async function startEdit(index: number): Promise<void> {
    if (!(await mayReplace(index))) return;
    openedRule = JSON.stringify(props.rules[index]);
    form.value = ruleToForm(props.rules[index]!);
    openedForm = JSON.stringify(form.value);
    problem.value = null;
    editing.value = index;
}
function save(): void {
    const result = formToRule(form.value);
    if (!result.ok) {
        problem.value = result.field;
        return;
    }
    // 窗口开着时列表可能被别处改了（别的窗口、设置文件）：按打开时那一条的内容找，找不到就当新的，不改到别的规则上。
    const at = typeof editing.value === "number" ? props.rules.findIndex((rule) => JSON.stringify(rule) === openedRule) : -1;
    if (at === -1) emit("change", withListedRule(props.rules, result.rule));
    else replace(at, result.rule);
    editing.value = null;
}

const KIND_OPTIONS = computed(() => (["none", "command", "path", "keywords", "subject", "json"] as const).map((value) => ({value, label: t(`permissions.kind.${value}`)})));
const ACTION_OPTIONS = computed(() => (["allow", "ask", "deny"] as const).map((value) => ({value, label: t(`permissions.action.${value}`)})));
const ACCESS_OPTIONS = computed(() => (["any", "read", "write"] as const).map((value) => ({value, label: t(`permissions.access.${value}`)})));
</script>

<template>
    <div class="permission-rules" data-permission-rules>
        <section class="permission-rules__pace">
            <SettingsFieldRow v-slot="row" :context="context" :settings="settings" :setting="approvalMode" variant="heading">
                <SegmentedControl
                    :model-value="mode"
                    :options="modeOptions"
                    :aria-label="row.label"
                    :describedby="row.describedby"
                    :disabled="row.disabled"
                    data-approval-mode
                    @update:model-value="(value) => dropMode(value as ApprovalMode)"
                />
            </SettingsFieldRow>
            <div class="permission-rules__pair">
                <div class="permission-rules__board">
                    <PermissionMatrix
                        :mode="mode"
                        :rules="rules"
                        :project-rules="inBook ? projectList : []"
                        :disabled="!writable || inBook"
                        :selected="selected"
                        @select="selected = $event"
                        @choose="choose"
                        @reset="(deed) => emit('change', withDeed(rules, deed, null))"
                        @drag="draftMode = $event"
                        @drop="dropMode"
                    />
                    <p v-if="note !== null" class="permission-rules__note" data-permission-note>{{ note }}</p>
                </div>
                <PermissionTalk :deed="selected" :action="currentAction" :can-allow="writable && !inBook && canChoose(current, mode, 'allow')" @always="choose(current, 'allow')" />
            </div>
        </section>

        <SettingsGroup v-if="hasBots" class="permission-rules__bots">
            <SettingsActionRow v-slot="{describedby}" :title="t('permissions.bots.title')">
                <Button size="sm" variant="subtle" icon-class="i-lucide-arrow-right" :aria-describedby="describedby" data-permission-bots @click="emit('open-bots')">{{ t("permissions.bots.open") }}</Button>
            </SettingsActionRow>
        </SettingsGroup>

        <SettingsGroup v-if="!inBook" :title="t('settings.permissionRules.title')" :data-settings-item="permissionRules.key" v-bind="nbTarget('settings.row', permissionRules.key)" data-permission-own>
            <template #actions>
                <DropdownMenu :items="addItems" :disabled="!writable" align="end" @select="add">
                    <Button size="sm" variant="subtle" icon-class="i-lucide-plus" :disabled="!writable" data-permission-add>{{ t("permissions.add") }}</Button>
                </DropdownMenu>
            </template>
            <PermissionRuleLine v-if="adding !== null" fresh :rule="adding" :disabled="!writable" @change="added" @remove="adding = null" />
            <PermissionRuleLine
                v-for="({rule, index}, at) in listed"
                :key="index"
                :rule="rule"
                :disabled="!writable"
                :first="at === 0"
                :last="at === listed.length - 1"
                @change="replace(index, $event)"
                @remove="remove(index)"
                @move="move(index, $event)"
                @edit="void startEdit(index)"
            />
            <p v-if="listed.length === 0 && adding === null" class="permission-rules__none" data-permission-none>{{ t("permissions.none") }}</p>
        </SettingsGroup>

        <SettingsGroup v-if="projectRules !== null && (typeof projectRules === 'string' || projectList.length > 0)" :title="t('permissions.project.title', {title: projectTitle})" data-permission-project>
            <template #actions>
                <Button v-if="projectRules !== 'unavailable'" size="sm" variant="subtle" icon-class="i-lucide-file-pen-line" data-permission-project-open @click="emit('open-project-rules')">{{ t("permissions.project.open") }}</Button>
            </template>
            <p v-if="projectRules === 'invalid' || projectRules === 'unavailable'" class="permission-rules__invalid" role="status">{{ t(`permissions.project.${projectRules}`) }}</p>
            <template v-else>
                <PermissionRuleLine v-for="(rule, index) in projectList" :key="index" readonly :rule="rule" />
            </template>
        </SettingsGroup>

        <SettingsGroup>
            <SettingsFieldRow :context="context" :settings="settings" :setting="modeWriteAction" />
        </SettingsGroup>

        <FloatingWindow
            ref="editWindow"
            :open="editing !== null"
            size="md"
            :title="editing === 'new' ? t('permissions.dialog.add') : t('permissions.dialog.edit')"
            show-footer
            show-cancel
            closable
            :confirm-label="t('permissions.dialog.save')"
            :cancel-label="t('permissions.dialog.cancel')"
            :dirty="dirty"
            data-permission-dialog
            @confirm="save"
            @update:open="(value: boolean) => { if (!value) editing = null; }"
        >
            <div class="permission-rules__form">
                <label class="permission-rules__field">
                    <span>{{ t("permissions.field.tool") }}</span>
                    <Input v-model="form.tool" size="sm" placeholder="shell、write、*.image-gen" :invalid="problem === 'tool'" data-permission-field="tool" />
                </label>
                <label class="permission-rules__field">
                    <span>{{ t("permissions.field.kind") }}</span>
                    <Select v-model="form.kind" :options="KIND_OPTIONS" size="sm" :aria-label="t('permissions.field.kind')" data-permission-field="kind" />
                </label>
                <label v-if="form.kind === 'keywords' || form.kind === 'subject'" class="permission-rules__field">
                    <span>{{ form.kind === "keywords" ? t("permissions.field.arg") : t("permissions.field.subjectKind") }}</span>
                    <Input v-model="form.field" size="sm" :placeholder="form.kind === 'keywords' ? 'prompt' : 'host'" :invalid="problem === 'field'" />
                </label>
                <label v-if="form.kind === 'command' || form.kind === 'path' || form.kind === 'keywords' || form.kind === 'subject'" class="permission-rules__field">
                    <span>{{ t(`permissions.field.value.${form.kind}`) }}</span>
                    <Input v-model="form.value" size="sm" :placeholder="t(`permissions.placeholder.${form.kind}`)" :invalid="problem === 'value'" data-permission-field="value" />
                </label>
                <div v-if="form.kind === 'path'" class="permission-rules__field">
                    <span>{{ t("permissions.field.access") }}</span>
                    <SegmentedControl v-model="form.access" :options="ACCESS_OPTIONS" size="sm" :aria-label="t('permissions.field.access')" />
                </div>
                <label v-if="form.kind === 'json'" class="permission-rules__field">
                    <span>{{ t("permissions.kind.json") }}</span>
                    <Textarea v-model="form.json" :rows="6" :invalid="problem === 'json'" />
                </label>
                <div class="permission-rules__field">
                    <span>{{ t("permissions.field.action") }}</span>
                    <SegmentedControl v-model="form.action" :options="ACTION_OPTIONS" size="sm" :aria-label="t('permissions.field.action')" data-permission-field="action" />
                </div>
                <label class="permission-rules__field">
                    <span>{{ t("permissions.field.reason") }}</span>
                    <Input v-model="form.reason" size="sm" :placeholder="t('permissions.placeholder.reason')" />
                </label>
            </div>
        </FloatingWindow>
    </div>
</template>

<style scoped>
.permission-rules > * + * {
    margin-top: 28px;
}

/* 每个 Bot 各自的档位说的还是上面这件事：离得近。 */
.permission-rules > .permission-rules__bots {
    margin-top: 12px;
}

/* 上下排的判据按这一页自己的宽：不写容器时查到的是整个设置窗口，左栏占掉的宽也算进去了。 */
.permission-rules__pace {
    container: permission-pace / inline-size;
}

.permission-rules__pair {
    display: grid;
    grid-template-columns: minmax(0, 478fr) minmax(0, 268fr);
    gap: 16px;
}

.permission-rules__board {
    container: permission-board / inline-size;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 9%, transparent);
}

.permission-rules__note {
    margin: 0;
    padding: 3px 16px 12px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.permission-rules__none,
.permission-rules__invalid {
    display: flex;
    min-height: 52px;
    align-items: center;
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.permission-rules__invalid {
    color: var(--status-danger);
}

.permission-rules__form {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.permission-rules__field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

@container permission-pace (max-width: 680px) {
    .permission-rules__pair {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
