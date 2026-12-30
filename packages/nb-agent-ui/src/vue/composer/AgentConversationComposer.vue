<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, watch} from "vue";
import type {Component} from "vue";
import {AnchoredPopover, Button, DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {layoutEase, motionMs, playContentEnter} from "@notnotype/nb-ui/composables";
import type {
    PromptAttachmentKind,
    PromptEditorPortExpose,
    PromptMenu,
    PromptMenuContext,
    PromptToken,
} from "../../ports";
import type {AgentConversationContext, AgentConversationServices, ComposerHandoffChoice} from "../../types";
import {visibleEntries, type AgentViewRegistry, type ToolbarButtonEntry, type ToolbarPopoverProps} from "../../registry";
import {commandMenu, nextMode, resolveSubmission, sendBlockedReason} from "../../composer-actions";
import AgentIcon from "./AgentIcon.vue";
import AgentContextMeter from "./AgentContextMeter.vue";
import AgentModelPicker from "./AgentModelPicker.vue";
import AgentRoleModelPicker from "./AgentRoleModelPicker.vue";
import AgentQueuedMessages from "./AgentQueuedMessages.vue";
import AgentModelHandoff from "./AgentModelHandoff.vue";
import AgentNoticeCard from "./AgentNoticeCard.vue";
import {useAgentRenderers, useAgentText} from "../host";
import {useEditorHandle} from "./use-editor-handle";
import {tokenAction, type ViewAction} from "../view-action";

const props = withDefaults(defineProps<{
    ctx: AgentConversationContext;
    services: AgentConversationServices;
    registry: AgentViewRegistry;
    /** `stacked`：正文在上、工具栏在下（缺省）；`inline`：正文与控件同一行（见同名 .md 的“单行版式”）。 */
    layout?: "stacked" | "inline";
    /** 在追问一件派出去的活（标题）：上面一个标签、只发文字（同名 .md 的“追问”）。 */
    followUp?: {readonly title: string} | null;
}>(), {
    layout: "stacked",
    followUp: null,
});

const emit = defineEmits<{
    (e: "action", action: ViewAction): void;
    /** 编辑器里按了 Esc：补全菜单开着、输入法正在组字时编辑器自己处理，不发。 */
    (e: "escape"): void;
}>();

const {t, text, locale} = useAgentText();
const renderers = useAgentRenderers();

const {editorRef, withEditor} = useEditorHandle<PromptEditorPortExpose>();
const fileInputRef = ref<HTMLInputElement | null>(null);

const composer = computed(() => props.ctx.composer);
/** 在追问一件派出去的活：发出的字走 `work.followUp`，不按主对话的运行状态换停止、继续与排队。 */
const followingUp = computed(() => props.followUp !== null);
const running = computed(() => !followingUp.value && props.ctx.run.status !== "idle");
/** 模型用不了（`profile-unavailable`）时不锁死输入框：草稿与附件保留可改，只拦住发送并在输入框正上方悬停独立故障纸签。 */
const editableAvailability = computed(() => props.ctx.availability.status === "ready" || props.ctx.availability.status === "profile-unavailable");
const readonly = computed(() => !editableAvailability.value || !props.ctx.interaction.canSend);
const faultView = computed(() => (props.ctx.availability.status === "profile-unavailable" ? props.ctx.availability : composer.value.fault ?? null));
const faultTone = computed<"warning" | "danger" | null>(() => (faultView.value === null ? null : faultView.value.tone ?? "warning"));
const faultBlockedReason = computed(() => {
    if (faultView.value === null) return null;
    const reason = faultView.value.title ?? faultView.value.message;
    return reason !== "" ? reason : t("composer.model.unavailable");
});
// ─── 输入框上方的浮签 ───────────────────────────────────────────────────

const handoff = computed(() => composer.value.handoff ?? null);
const handoffBusy = computed(() => handoff.value?.step.kind === "moving" || handoff.value?.step.kind === "settling");
const queuedSwitch = computed(() => composer.value.handoffQueued ?? null);
/** 此刻画着什么；变了就把高度从旧的接到新的。 */
const slip = computed(() => (handoff.value !== null ? `handoff:${handoff.value.step.kind}` : queuedSwitch.value !== null ? "queued" : faultView.value !== null ? "fault" : null));
const slipRef = ref<HTMLElement | null>(null);
const handoffRef = ref<InstanceType<typeof AgentModelHandoff> | null>(null);
const frameRef = ref<HTMLElement | null>(null);
const rolePickerRef = ref<InstanceType<typeof AgentRoleModelPicker> | null>(null);

function chooseHandoff(choice: ComposerHandoffChoice): void {
    emit("action", {type: "model.handoff", choice});
}
/** “重选”“返回选单”回到选模型；回复中、等批准时的“先不换”只收起。“先去处理”的焦点由对话视图带到审批上。 */
function onHandoffChoice(choice: ComposerHandoffChoice): void {
    const reselect = choice === "back" && (handoff.value?.step.kind === "confirm" || handoff.value?.step.kind === "failed");
    if (reselect || choice === "review") focusTaken = true;
    chooseHandoff(choice);
    void nextTick(() => {
        focusTaken = false;
        if (reselect && handoff.value === null) rolePickerRef.value?.reopen();
    });
}
/** 另去选模型：这次还没定的就作罢。 */
function onPickerOpen(): void {
    if (handoff.value !== null && !handoffBusy.value) chooseHandoff("back");
}
let focusTaken = false;
watch(() => handoff.value?.step.kind ?? null, (now, before) => {
    // 刚出现时用户才点过模型，焦点跟过来；之后换步骤只在焦点还在签上时跟，用户可能已经在接着打字。
    const held = before === null || handoffRef.value?.hasFocus() === true;
    if (!held) return;
    const taken = focusTaken;
    void nextTick(() => {
        if (now !== null) handoffRef.value?.focusMain();
        else if (!taken) rolePickerRef.value?.focusTrigger();
    });
});
watch(slip, (now, before) => {
    const element = slipRef.value;
    if (now === null || before === null || element === null || typeof element.animate !== "function") return;
    const from = element.offsetHeight;
    void nextTick(() => {
        const duration = motionMs(element, "--motion-move");
        if (duration > 0 && element.offsetHeight !== from) element.animate([{height: `${String(from)}px`, overflow: "hidden"}, {height: `${String(element.offsetHeight)}px`, overflow: "hidden"}], {duration, easing: layoutEase(element)});
        // 换的是另一张签时整张淡入；同一张里换步骤由它自己淡入里面的字。
        if (now.split(":")[0] !== before.split(":")[0]) playContentEnter(element);
    });
});
/** 模型解析不了（`profile-unavailable`）时还得能在这里改模型，否则走不出来；别的不可用都不能改。 */
const runtimeDisabled = computed(() => !props.ctx.interaction.canChangeRuntime || !props.ctx.interaction.canSend || !editableAvailability.value);
const modeDisabled = computed(() => !(props.ctx.interaction.canChangeMode ?? props.ctx.interaction.canChangeRuntime) || !props.ctx.interaction.canSend || !editableAvailability.value);

// ─── 登记项 ─────────────────────────────────────────────────────────────

/** 登记的命令在前，宿主给的插件命令在后；与登记的命令同名的插件命令不列（不论登记的那条此刻显不显示）。 */
const commands = computed(() => {
    const registered = props.registry.list("commands");
    const taken = new Set(registered.map((entry) => entry.name));
    const plugin = (props.ctx.interaction.slashCommands ?? [])
        .filter((item) => !taken.has(item.name))
        .map((item) => ({id: `slash:${item.name}`, name: item.name, description: item.description, ...(item.argsHint === undefined ? {} : {argsHint: item.argsHint})}));
    return [...visibleEntries(registered, props.ctx), ...plugin];
});
const commandNames = computed(() => commands.value.map((entry) => entry.name));
// 没有 resolveTriggerMenu 时只剩 `/` 命令：别的触发字符没有菜单可开，不交给编辑器，免得打开空菜单。
// 追问一件活时只发文字：不开斜杠命令与引用的菜单（conversation.md 输出 83 的“追问”）。
const triggers = computed(() => (followingUp.value ? [] : visibleEntries(props.registry.list("triggers"), props.ctx))
    .map((entry) => entry.char)
    .filter((char) => char === "/" || props.services.resolveTriggerMenu !== undefined)
    .filter((char) => props.ctx.interaction.triggers === undefined || props.ctx.interaction.triggers.includes(char)));
const toolbarButtons = computed(() => visibleEntries(props.registry.list("toolbarButtons"), props.ctx));
// 单行版式没有 `+`：放在它后面的按钮并入前置按钮。
const leadingButtons = computed(() => toolbarButtons.value.filter((button) => button.placement === "leading" || (inline.value && button.placement === "after-add")));
const afterAddButtons = computed(() => (inline.value ? [] : toolbarButtons.value.filter((button) => button.placement === "after-add")));
const trailingButtons = computed(() => toolbarButtons.value.filter((button) => button.placement === undefined || button.placement === "trailing"));

/** `+` 菜单：把打字才找得到的入口（`@`、`/`）和选文件放在一处。单行版式没有它：那里没有附件，触发符也有自己的登记按钮。 */
const plusMenu = computed<DropdownMenuItemData[]>(() => {
    if (inline.value) return [];
    return [
        ...(acceptFiles.value
            ? [{id: "attach", label: t("composer.attach"), iconClass: "i-lucide-paperclip"}]
            : acceptImages.value
                ? [{id: "attach", label: t("composer.attachImage"), iconClass: "i-lucide-image-plus"}]
                : []),
        ...(triggers.value.includes("@") ? [{id: "@", label: t("composer.plusReference"), iconClass: "i-lucide-at-sign"}] : []),
        ...(triggers.value.includes("$") ? [{id: "$", label: t("composer.plusSkill"), iconClass: "i-lucide-sparkles"}] : []),
        ...(triggers.value.includes("/") ? [{id: "/", label: t("composer.plusCommand"), iconClass: "i-lucide-slash"}] : []),
    ];
});
function onPlusMenu(id: string): void {
    if (id === "attach") chooseFiles();
    else withEditor((editor) => editor.openTrigger(id));
}

/**
 * 带 `trigger` 的按钮往编辑器里插触发字符、打开它的菜单（编辑器负责聚焦与补空格）；带 `popover` 的开弹层（再点一下关上）；其余发出
 * 登记的 action。
 */
function onToolbarButton(button: ToolbarButtonEntry, event: MouseEvent): void {
    if (button.trigger !== undefined) {
        const trigger = button.trigger;
        withEditor((editor) => editor.openTrigger(trigger));
    }
    else if (button.popover !== undefined) void togglePopover(button, event.currentTarget as HTMLElement);
    else if (button.action !== undefined) emit("action", button.action);
}

/** 开着的弹层：哪个按钮的、锚在哪、里面是什么组件。同时只开一个。 */
const popover = shallowRef<{id: string; anchor: HTMLElement; component: Component<ToolbarPopoverProps>} | null>(null);
async function togglePopover(button: ToolbarButtonEntry, anchor: HTMLElement): Promise<void> {
    if (popover.value?.id === button.id) {
        closePopover();
        return;
    }
    const load = button.popover;
    if (load === undefined) return;
    try {
        popover.value = {id: button.id, anchor, component: await load()};
    } catch (error) {
        // 弹层的代码加载失败（部署换了版本、网络断了）：不开，宿主自己记诊断；这里只留一条开发者看的输出。
        console.error("nb-agent-ui: 工具栏按钮的弹层加载失败", error);
    }
}
/** 关上弹层；缺省焦点回编辑器、光标不动（`focus("keep")`），焦点已到别处时不抢。 */
function closePopover(options: {restoreFocus?: boolean} = {}): void {
    if (popover.value === null) return;
    popover.value = null;
    if (options.restoreFocus !== false) withEditor((editor) => editor.focus("keep"));
}
const popoverProps = computed<ToolbarPopoverProps>(() => ({
    insert: (text) => withEditor((editor) => editor.insertText(text)),
    close: closePopover,
}));
// 只读（运行中不能写、可用性变了）时弹层关上。
watch(() => readonly.value, (isReadonly) => {
    if (isReadonly) popover.value = null;
});

/**
 * 编辑器在函数身份变化时按当前查询重新取菜单：宿主换了 resolveTriggerMenu、登记的命令或界面语言变了，
 * 这里都会给出新函数。
 */
const resolveMenu = computed(() => {
    const resolve = props.services.resolveTriggerMenu;
    const list = commands.value.map((entry) => ({
        id: entry.id,
        name: entry.name,
        description: text(entry.description),
        argsHint: entry.argsHint === undefined ? null : text(entry.argsHint),
    }));
    const labels = {title: t("composer.commandMenu.title"), empty: t("composer.commandMenu.empty")};
    return (context: PromptMenuContext): PromptMenu => context.trigger === "/" && context.atStart
        ? commandMenu(list, context.query, labels)
        : resolve?.(context) ?? fallbackMenu(context);
});

/**
 * 宿主没有 resolveTriggerMenu 时编辑器只拿到 `/`；它在正文中间也会打开菜单（编辑器不区分位置），这时说明命令要写在开头，
 * 不给一个只写“无匹配”的空菜单。
 */
function fallbackMenu(context: PromptMenuContext): PromptMenu {
    return context.trigger === "/" ? {items: [], emptyText: t("composer.commandMenu.notAtStart")} : {items: []};
}

// ─── 正文与发送 ─────────────────────────────────────────────────────────

/**
 * 被拒收时的说明；手动关闭、发送或宿主换了草稿时消失。不跟着 change 消失：附件就绪时编辑器把标签写回文字也会发出 change，
 * 提示会在用户读到之前就没了。
 */
const rejectNotice = ref<string | null>(null);

/** 编辑器最新的文字；宿主换草稿版本时以草稿为准。只用来决定发送按钮是不是停止。 */
const currentText = ref(composer.value.draft.text);

watch(() => composer.value.draft.version, () => {
    currentText.value = composer.value.draft.text;
    rejectNotice.value = null;
});

/**
 * 编辑器发出过、还没移除的附件。没就绪的附件不在文字里，这时发送附件就丢了，所以有它们时不能发送；
 * 就绪后编辑器把标签写回文字，宿主随后可以把它从 attachments 里去掉，这里也就不再记它。
 */
const liveAttachments = ref(new Set<string>());

const attachmentStates = computed(() => new Map(composer.value.attachments.map((item) => [item.localId, item])));

watch(attachmentStates, (states) => {
    const ready = [...liveAttachments.value].filter((localId) => states.get(localId)?.state === "ready");
    if (ready.length > 0) {
        liveAttachments.value = new Set([...liveAttachments.value].filter((localId) => !ready.includes(localId)));
    }
});

/** 不依赖当前故障模型推理的内置命令：在模型故障眉区展示期间照常允许按回车或点发送键执行。 */
const FAULT_SAFE_COMMANDS = new Set(["model", "new", "clear", "reload", "fork", "rename", "mode"]);
function isFaultSafeCommand(submission: ReturnType<typeof resolve>): boolean {
    if (submission?.kind !== "command") return false;
    return FAULT_SAFE_COMMANDS.has(submission.name) || (submission.name === "plan" && submission.argsText === "");
}

const attachmentOrHostBlockedReason = computed(() => {
    switch (sendBlockedReason(liveAttachments.value, attachmentStates.value)) {
        case "failed": return t("composer.blockedFailed");
        case "uploading": return t("composer.blockedUploading");
        case null: return composer.value.sendBlockedReason === undefined ? null : text(composer.value.sendBlockedReason);
    }
});

const blockedReason = computed(() => {
    if (!isFaultSafeCommand(resolve(false)) && faultBlockedReason.value !== null) return faultBlockedReason.value;
    return attachmentOrHostBlockedReason.value;
});

const deliveries = computed(() => ({steer: props.ctx.interaction.canSteer, followup: props.ctx.interaction.canQueue}));

/** 按当前文字算出一次发送的结果；按钮按回车的规则发，所以 mod 为假。 */
function resolve(mod: boolean) {
    return resolveSubmission({text: currentText.value, mod, running: running.value, commands: commandNames.value, deliveries: deliveries.value});
}

const showStop = computed(() => running.value && currentText.value.trim() === "" && props.ctx.interaction.canStop);
// 运行中两种投递都不允许时能写不能发；登记的命令不受限制，所以按算出的结果判断，不只看开关。
/** 宿主正在继续：只挡发送，不让编辑器只读（输出 50 只要求发送键与“继续”不可用）。 */
const continuing = computed(() => props.ctx.interaction.continuing === true);
const sendDisabled = computed(() => readonly.value || continuing.value || blockedReason.value !== null || (resolve(false) === null && !resuming.value));
const showResume = computed(() => resuming.value && currentText.value.trim() === "");

const sendTitle = computed(() => {
    if (showStop.value) {
        return t("composer.stop");
    }
    if (blockedReason.value !== null) return blockedReason.value;
    if (showResume.value) return t("composer.resume");
    // 运行中也照常执行的命令：标题写“发送”，不写“运行结束后发送”。
    if (!running.value || resolve(false)?.kind === "command") return t("composer.send");
    if (deliveries.value.steer) return t("composer.sendRunning");
    return deliveries.value.followup ? t("composer.sendQueued") : t("composer.sendAfterRun");
});

/** 排队里有留着的话（ui/agent-conversation-view.md 的排队区）。 */
const hasHeld = computed(() => composer.value.queued.some((item) => item.held !== undefined));
/** 上次运行被中断，或空闲时有留着的话：空着也能发，发出去就是继续（docs/specs/agent/conversation.md 输出 9、50）。 */
const resuming = computed(() => !followingUp.value && (composer.value.resume != null || hasHeld.value) && !running.value);
/** 排队区头上的“继续”为什么不可用：不可用的原因、不能发送、停止中（ui/agent-conversation-view.md）。 */
const continueDisabled = computed(() => {
    if (props.ctx.run.status === "stopping") return t("status.stopping");
    if (continuing.value) return t("composer.continuing");
    if (faultBlockedReason.value !== null) return faultBlockedReason.value;
    if (props.ctx.availability.status !== "ready") return props.ctx.availability.title ?? props.ctx.availability.message;
    return props.ctx.interaction.canSend ? null : t("composer.sendAfterRun");
});
/** 停止键旁的下拉：缓冲区里有用户自己的话时给出；停止中不可用（保留焦点，aria-disabled）。 */
const stopClearing = computed(() => (showStop.value ? props.ctx.interaction.stopClearing ?? null : null));
const stopMenuOpen = ref(false);
const stopMenuItems = computed<DropdownMenuItemData[]>(() => (stopClearing.value === null ? [] : [{id: "clear", label: t("composer.stopClearing", {count: stopClearing.value.count}), iconClass: "i-lucide-list-x", tone: "danger"}]));
watch(stopClearing, (value) => {
    if (value === null) stopMenuOpen.value = false;
});
function onStopMenu(open: boolean): void {
    stopMenuOpen.value = open && props.ctx.run.status !== "stopping";
}
function onStopClearing(): void {
    stopMenuOpen.value = false;
    emit("action", {type: "composer.stop", clearQueue: true});
}
/**
 * 菜单关上时焦点回到编辑器：停止键随运行收口一起消失，焦点留在触发器上会掉到页面上（nb-ui 规范的“从编辑内容旁打开的菜单”）。
 * 点菜单外面关上的不抢：焦点随用户点的位置，交给原语的规则（规范同一节）。`interactOutside` 在 `closeAutoFocus` 之前发出。
 */
let closedOutside = false;
const stopMenuContentProps = {
    onInteractOutside: () => {
        closedOutside = true;
    },
    onCloseAutoFocus: (event: Event) => {
        if (closedOutside) {
            closedOutside = false;
            return;
        }
        event.preventDefault();
        withEditor((editor) => editor.focus("keep"));
    },
};
watch(stopMenuOpen, (open) => {
    if (open) closedOutside = false;
});
/** 头行的“继续”：与空着回车同一个动作，焦点交给编辑器（排队区随后可能整块卸载，按钮接不住焦点）。 */
function onContinue(): void {
    emit("action", {type: "run.continue"});
    withEditor((editor) => editor.focus("keep"));
}

/** 只读的不可用状态（如已归档、打开失败）原因优先于别的占位；模型故障态下输入框可编辑、原因已在顶部眉区写明，保留正常输入占位。 */
const placeholder = computed(() => {
    const availability = props.ctx.availability;
    const reason = editableAvailability.value ? "" : availability.title ?? availability.message;
    if (reason !== "") return reason;
    if (followingUp.value) return t("work.followUpPlaceholder");
    const resume = composer.value.resume ?? null;
    if (resuming.value && resume !== null) {
        // 出错的三档共用一句合起来的（窄场景，不再分处理方式）；单独出错时按处理方式分档。
        if (hasHeld.value) return t(resume === "interrupted" ? "composer.placeholderResumeHeld" : "composer.placeholderResumeHeldError");
        switch (resume) {
            case "interrupted": return t("composer.placeholderResume");
            case "error": return t("composer.placeholderResumeError");
            case "error-fix": return t("composer.placeholderResumeErrorFix");
            case "error-wait": return t("composer.placeholderResumeErrorWait");
        }
    }
    if (resuming.value) return t("composer.placeholderHeld");
    if (!running.value) return t("composer.placeholder");
    const {steer, followup} = deliveries.value;
    if (steer && followup) return t("composer.placeholderRunning");
    if (steer) return t("composer.placeholderRunningSteer");
    return followup ? t("composer.placeholderRunningQueue") : t("composer.placeholderRunningNone");
});

function onChange(value: string): void {
    currentText.value = value;
    emit("action", {type: "composer.draftChanged", text: value});
}

/** 发送后不清空：宿主受理后给出新版本的空草稿，发送失败时文字就不会丢。 */
function submit(mod: boolean): void {
    if (readonly.value || continuing.value) {
        return;
    }
    const result = followingUp.value ? null : resolve(mod && !(expanded.value && !deliveries.value.followup));
    // 模型故障时 `/model` 本地打开选模型浮层仍放行；`/new`、`/clear` 等不依赖当前故障模型推理的命令同样放行；其余发话与命令被故障拦下，草稿与附件不动。
    if (result?.kind === "command" && result.name === "model" && rolePickerRef.value !== null) {
        rejectNotice.value = null;
        rolePickerRef.value.openPicker(result.argsText);
        emit("action", {type: "composer.commandHandled"});
        return;
    }
    if ((!isFaultSafeCommand(result) && faultBlockedReason.value !== null) || attachmentOrHostBlockedReason.value !== null) {
        return;
    }
    if (followingUp.value) {
        const typed = currentText.value.trim();
        if (typed !== "") emit("action", {type: "work.followUp", text: typed});
        return;
    }
    // 展开时回车是换行，Ctrl/⌘+回车是唯一的键盘发送；不允许排队时它按回车的规则发（补充说明），否则只许补充说明的宿主没法用键盘发送。
    if (showResume.value) {
        emit("action", {type: "run.continue"});
        return;
    }
    if (result !== null) {
        rejectNotice.value = null;
    }
    if (result?.kind === "command") {
        emit("action", {type: "command.run", name: result.name, argsText: result.argsText});
    }
    else if (result?.kind === "message") {
        emit("action", {type: "composer.submit", text: result.text, delivery: result.delivery});
    }
}

function onPrimaryButton(): void {
    if (showStop.value) {
        emit("action", {type: "composer.stop"});
        return;
    }
    submit(false);
}

// ─── 运行设置 ───────────────────────────────────────────────────────────

const currentMode = computed(() => composer.value.modes.find((mode) => mode.key === composer.value.mode) ?? composer.value.modes[0] ?? null);
const modeIsDefault = computed(() => currentMode.value === null || currentMode.value.key === composer.value.modes[0]?.key);
/** 切换后读屏播报；刚挂载时不说。 */
const modeAnnouncement = ref("");
watch(() => composer.value.mode, () => {
    if (currentMode.value !== null) modeAnnouncement.value = t("composer.modeChanged", {mode: currentMode.value.label});
});

/** 切不了时不占 Shift+Tab：键盘用户还要靠它从输入框往回走。 */
const canCycleMode = computed(() => !modeDisabled.value && composer.value.modes.length >= 2);

function cycleMode(): void {
    if (modeDisabled.value) {
        return;
    }
    const next = nextMode(composer.value.modes, composer.value.mode);
    if (next !== null) {
        emit("action", {type: "mode.set", mode: next});
    }
}

const approvalMenu = computed<DropdownMenuItemData[]>(() => (composer.value.approval?.options ?? []).map((option) => ({
    id: option.key,
    label: text(option.label),
    title: text(option.description),
    iconClass: option.icon,
    type: "radio",
    group: "approval",
    checked: option.key === composer.value.approval?.value,
    ...(option.danger === true ? {tone: "danger" as const} : {}),
})));
const currentApproval = computed(() => composer.value.approval?.options.find((option) => option.key === composer.value.approval?.value) ?? null);
/** 模式不是默认时审批模式还没起作用：淡一些，写明批准计划后才按它走。 */
const approvalTitle = computed(() => {
    const mode = currentApproval.value === null ? "" : text(currentApproval.value.label);
    return modeIsDefault.value ? t("composer.approvalMode", {mode}) : t("composer.approvalModeWhileGated", {mode, current: currentMode.value?.label ?? ""});
});

function descriptionOf(id: string): string {
    const option = composer.value.approval?.options.find((item) => item.key === id);
    return option === undefined ? "" : text(option.description);
}

// ─── 附件 ───────────────────────────────────────────────────────────────

// 缺省的普通文本框收不了附件（host.ts 的 plainEditor）；追问时只发文字，也不收。
const acceptFiles = computed(() => !followingUp.value && props.ctx.interaction.canRegisterAttachments && !renderers.value.plainEditor);
/**
 * 允许登记全部附件时图片一起放行（模型不能看图时由内核换成一行说明，见 docs/specs/harness/runtime.md 输出 61）；
 * 外部对话只允许图片附件、不允许任意文件时设 `interaction.canRegisterImages: true`。
 */
const acceptImages = computed(() => !followingUp.value && (props.ctx.interaction.canRegisterImages ?? props.ctx.interaction.canRegisterAttachments) && !renderers.value.plainEditor);
const fileInputAccept = computed(() => (acceptFiles.value ? undefined : acceptImages.value ? "image/png,image/jpeg,image/gif,image/webp" : undefined));

// ─── 单行版式 ───────────────────────────────────────────────────────────

/** 单行版式没有附件条与框顶眉区的位置：宿主收附件、收图片或出现模型故障眉区时退回两层。 */
const inline = computed(() => props.layout === "inline" && !acceptFiles.value && !acceptImages.value && faultView.value === null);
/** 上下文大小只在单行版式里画（两层版式的宿主由状态栏显示用量）；不知道窗口或还没有用量时不画。 */
const contextMeter = computed(() => {
    const {contextTokens, contextLimit} = props.ctx.usage;
    return inline.value && contextLimit !== null && contextLimit > 0 && contextTokens > 0 ? {used: contextTokens, limit: contextLimit} : null;
});

function onAttachmentAdd(payload: {localId: string; kind: PromptAttachmentKind; file: File}): void {
    liveAttachments.value = new Set(liveAttachments.value).add(payload.localId);
    emit("action", {type: "composer.attachmentAdded", localId: payload.localId, kind: payload.kind, file: payload.file});
}

function onAttachmentRemove(payload: {localId: string}): void {
    const next = new Set(liveAttachments.value);
    next.delete(payload.localId);
    liveAttachments.value = next;
    emit("action", {type: "composer.attachmentRemoved", localId: payload.localId});
}

function onAttachmentReject(payload: {kind: PromptAttachmentKind; count: number}): void {
    if (payload.kind === "file") {
        rejectNotice.value = t("composer.reject.file", {count: payload.count});
    }
    else {
        rejectNotice.value = t("composer.reject.imageSession", {count: payload.count});
    }
}

function chooseFiles(): void {
    fileInputRef.value?.click();
}

function onFilesChosen(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = [...input.files ?? []];
    // 清空后再选同一个文件也会触发 change。
    input.value = "";
    if (files.length > 0) {
        withEditor((editor) => {
            editor.insertFiles(files);
            editor.focus("end");
        });
    }
}

function resolveThumbnail(target: string): string | null {
    return props.services.resolveAttachmentUrl?.(target, "thumbnail") ?? null;
}

function onTokenActivate(token: PromptToken): void {
    const action = tokenAction(token, (number) => t("imagePreview.image", {number}));
    if (action !== null) emit("action", action);
}

// ─── 展开 ───────────────────────────────────────────────────────────────

const expanded = ref(false);
/** 有草稿正文时轻显右上角展开按钮（多行或展开后常显），完全空输入静息时收起、悬停或聚焦输入框再淡入。 */
const hasDraft = computed(() => currentText.value.trim() !== "");
const hasLongDraft = computed(() => currentText.value.includes("\n") || currentText.value.length > 60);

async function toggleExpanded(): Promise<void> {
    expanded.value = !expanded.value;
    await nextTick();
    withEditor((editor) => editor.focus("end"));
}

/**
 * 宿主要聚焦时输入框可能还是只读的（会话还在加载）：编辑器只读时聚焦不起作用（ProseMirror 只在可编辑时聚焦），先记下，变成可写之后
 * 再聚焦。`post`：等编辑器自己按新的只读值改完可编辑状态再聚焦。等的期间用户在页面上按了键或点了鼠标，就不再抢焦点。
 */
let focusWhenWritable = false;
/**
 * 同理，会话还在加载时宿主要插的文字（“引用到对话”揭示消息视图后接着插）先记下，变成可写后按先后插在末尾、焦点进输入框；
 * 用户点了别处也照插（文字是用户要的），卸载时丢掉。
 */
const insertWhenWritable: string[] = [];
const dropPendingFocus = (): void => {
    focusWhenWritable = false;
    document.removeEventListener("pointerdown", dropPendingFocus, true);
    document.removeEventListener("keydown", dropPendingFocus, true);
};
watch(readonly, (now) => {
    if (now) return;
    const texts = insertWhenWritable.splice(0);
    if (texts.length > 0) {
        dropPendingFocus();
        withEditor((editor) => {
            editor.focus("end");
            editor.insertText(texts.join(""));
        });
        return;
    }
    if (!focusWhenWritable) return;
    dropPendingFocus();
    withEditor((editor) => editor.focus("end"));
}, {flush: "post"});
onBeforeUnmount(() => {
    insertWhenWritable.length = 0;
});
onBeforeUnmount(dropPendingFocus);

defineExpose({
    /** 打开选模型（出错气泡的“换模型”）：有角色时是浮层，没有时把焦点放到下拉的按钮上。 */
    openModelPicker(): void {
        if (rolePickerRef.value !== null) rolePickerRef.value.openPicker("");
        else frameRef.value?.querySelector<HTMLElement>("[data-model-picker]")?.focus();
    },
    focus(): void {
        if (readonly.value) {
            if (!focusWhenWritable) {
                focusWhenWritable = true;
                document.addEventListener("pointerdown", dropPendingFocus, true);
                document.addEventListener("keydown", dropPendingFocus, true);
            }
            return;
        }
        withEditor((editor) => editor.focus("end"));
    },
    /**
     * 把一段文字插进输入框（宿主的“引用到对话”与拖入的引用）：焦点在输入框里时插在光标处，不在时插在末尾，插完焦点留在输入框。
     * 会话还在加载时先记下、可写后插（交回 true）；别的只读（不能发送、没有模型等）不插，交回 false。
     */
    insert(text: string): boolean {
        if (props.ctx.availability.status === "loading") {
            insertWhenWritable.push(text);
            return true;
        }
        if (readonly.value) return false;
        withEditor((editor) => {
            if (frameRef.value === null || !frameRef.value.contains(document.activeElement)) editor.focus("end");
            editor.insertText(text);
        });
        return true;
    },
});
</script>

<template>
    <footer class="acv-composer" :class="{'is-expanded': expanded}" data-agent-composer :data-readonly="readonly ? '' : undefined" :data-resume="composer.resume ?? undefined">
        <AgentQueuedMessages :queued="composer.queued" :continue-disabled="continueDisabled" @edit="emit('action', {type: 'queued.edit', id: $event})" @remove="emit('action', {type: 'queued.remove', id: $event})" @continue="onContinue" />
        <p v-if="props.ctx.availability.status !== 'profile-unavailable' && props.ctx.availability.message !== ''" class="acv-composer__notice" role="status" data-composer-availability>
            <span class="i-lucide-info acv-composer__notice-icon" aria-hidden="true" />
            <span class="acv-composer__notice-text">{{ props.ctx.availability.message }}</span>
            <Button v-for="item in props.ctx.availability.actions" :key="item.id" size="sm" variant="subtle" :data-availability-action="item.id" @click="emit('action', {type: 'availability.act', action: item.id})">{{ item.label }}</Button>
        </p>
        <p v-if="composer.notice !== undefined" class="acv-composer__notice" role="status" data-composer-notice>
            <span class="i-lucide-info acv-composer__notice-icon" aria-hidden="true" />
            <span class="acv-composer__notice-text">{{ text(composer.notice) }}</span>
        </p>
        <p v-if="rejectNotice !== null" class="acv-composer__notice" role="status">
            <span class="i-lucide-info acv-composer__notice-icon" aria-hidden="true" />
            <span class="acv-composer__notice-text">{{ rejectNotice }}</span>
            <IconButton
                size="sm"
                icon-class="i-lucide-x"
                :title="t('composer.reject.dismiss')"
                :aria-label="t('composer.reject.dismiss')"
                @click="rejectNotice = null"
            />
        </p>
        <div v-if="props.followUp !== null" class="acv-composer__follow" data-composer-follow-up>
            <span class="i-lucide-reply acv-composer__follow-icon" aria-hidden="true" />
            <span class="acv-composer__follow-text">{{ t("work.followUp", {title: props.followUp.title}) }}</span>
            <IconButton size="xs" icon-class="i-lucide-x" :title="t('work.followUpEnd')" :aria-label="t('work.followUpEnd')" data-composer-follow-up-end @click="emit('action', {type: 'work.followUpEnd'})" />
        </div>
        <!-- 换模型的确认、说完后自动换用与模型故障共用这一处；换模型时只画它一张。 -->
        <Transition name="nb-ui-expand">
            <div v-if="slip !== null" class="nb-ui-expand acv-composer__slip-wrap" :data-fault-brow="handoff === null && faultView !== null ? '' : undefined">
                <div ref="slipRef" class="acv-composer__slip-inner">
                    <AgentModelHandoff v-if="handoff !== null" ref="handoffRef" :handoff="handoff" @choose="onHandoffChoice" @dismiss="chooseHandoff('back')" />
                    <template v-else>
                        <p v-if="queuedSwitch !== null" class="acv-composer__switch" role="status" data-model-handoff-queued>
                            <AgentIcon :icon="queuedSwitch.icon ?? null" :size="14" />
                            <span class="acv-composer__switch-text">{{ t("composer.handoff.queued", {model: queuedSwitch.model}) }}</span>
                            <button type="button" class="acv-composer__switch-cancel nb-ui-focus-ring" data-model-handoff-unqueue @click="chooseHandoff('unqueue')">{{ t("composer.handoff.cancel") }}</button>
                        </p>
                        <AgentNoticeCard
                            v-if="faultView !== null"
                            :notice="faultView"
                            @act="emit('action', {type: 'availability.act', action: $event})"
                        />
                    </template>
                </div>
            </div>
        </Transition>
        <div ref="frameRef" class="acv-composer__frame" :class="{'is-readonly': readonly, 'is-inline': inline, 'has-fault': faultView !== null}" :data-composer-layout="inline ? 'inline' : 'stacked'">
            <div v-if="inline && leadingButtons.length > 0" class="acv-composer__leading">
                <IconButton
                    v-for="button in leadingButtons"
                    :key="button.id"
                    size="sm"
                    :icon-class="button.icon"
                    :disabled="readonly"
                    :title="text(button.label)"
                    :aria-label="text(button.label)"
                    :data-composer-toolbar="button.id"
                    @click="onToolbarButton(button, $event)"
                />
            </div>
            <div class="acv-composer__editor">
                <component
                    :is="renderers.promptEditor"
                    ref="editorRef"
                    :draft="composer.draft"
                    :locale="locale"
                    :placeholder="placeholder"
                    :aria-label="t('composer.label')"
                    :readonly="readonly"
                    :enter-submits="!expanded"
                    :triggers="triggers"
                    :resolve-menu="resolveMenu"
                    :commands="commandNames"
                    :accept-images="acceptImages"
                    :accept-files="acceptFiles"
                    :attachments="composer.attachments"
                    :resolve-thumbnail="resolveThumbnail"
                    :paste-policy="composer.pastePolicy"
                    :recall="composer.recall"
                    :fill="expanded"
                    bare
                    @change="onChange"
                    @submit="submit($event.mod)"
                    :capture-shift-tab="canCycleMode"
                    @shift-tab="cycleMode"
                    @escape="emit('escape')"
                    @menu-open="emit('action', {type: 'menu.opened', trigger: $event.trigger})"
                    @menu-select="emit('action', {type: 'menu.selected', trigger: $event.trigger, id: $event.id})"
                    @token-activate="onTokenActivate"
                    @attachment-add="onAttachmentAdd"
                    @attachment-retry="emit('action', {type: 'composer.attachmentRetry', localId: $event.localId})"
                    @attachment-remove="onAttachmentRemove"
                    @attachment-reject="onAttachmentReject"
                />
                <IconButton
                    v-if="!inline"
                    class="acv-composer__expand"
                    :class="{'is-idle': !expanded && !hasDraft, 'is-quiet': !expanded && hasDraft && !hasLongDraft}"
                    size="sm"
                    :icon-class="expanded ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'"
                    :title="expanded ? t('composer.collapse') : t('composer.expand')"
                    :aria-label="expanded ? t('composer.collapse') : t('composer.expand')"
                    :aria-pressed="expanded"
                    data-composer-action="expand"
                    @click="toggleExpanded"
                />
            </div>
            <div class="acv-composer__toolbar">
                <div class="acv-composer__tools">
                    <template v-if="!inline">
                        <IconButton
                            v-for="button in leadingButtons"
                            :key="button.id"
                            size="sm"
                            :icon-class="button.icon"
                            :disabled="readonly"
                            :title="text(button.label)"
                            :aria-label="text(button.label)"
                            :data-composer-toolbar="button.id"
                            @click="onToolbarButton(button, $event)"
                        />
                    </template>
                    <DropdownMenu
                        v-if="plusMenu.length > 0"
                        :items="plusMenu"
                        :disabled="readonly"
                        align="start"
                        side="top"
                        @select="onPlusMenu($event)"
                    >
                        <IconButton
                            size="sm"
                            icon-class="i-lucide-plus"
                            :disabled="readonly"
                            :title="t('composer.plus')"
                            :aria-label="t('composer.plus')"
                            data-composer-action="plus"
                        />
                    </DropdownMenu>
                    <IconButton
                        v-for="button in afterAddButtons"
                        :key="button.id"
                        size="sm"
                        :icon-class="button.icon"
                        :disabled="readonly"
                        :title="text(button.label)"
                        :aria-label="text(button.label)"
                        :aria-expanded="button.popover === undefined ? undefined : popover?.id === button.id"
                        :data-composer-toolbar="button.id"
                        @mousedown="button.popover === undefined ? undefined : $event.preventDefault()"
                        @click="onToolbarButton(button, $event)"
                    />
                    <input ref="fileInputRef" type="file" multiple :accept="fileInputAccept" class="acv-composer__file-input" tabindex="-1" aria-hidden="true" @change="onFilesChosen">
                    <span class="sr-only" aria-live="polite">{{ modeAnnouncement }}</span>
                    <button
                        v-if="currentMode !== null"
                        type="button"
                        class="acv-composer__chip acv-composer__mode"
                        :class="{'is-accent': !modeIsDefault}"
                        :disabled="modeDisabled || composer.modes.length < 2"
                        :title="t('composer.mode', {mode: currentMode.label})"
                        :aria-label="t('composer.mode', {mode: currentMode.label})"
                        data-composer-action="mode"
                        @click="cycleMode"
                    >
                        <span :class="currentMode.icon ?? 'i-lucide-circle-dot'" class="acv-composer__chip-icon" aria-hidden="true" />
                        <span class="acv-composer__mode-label">{{ currentMode.label }}</span>
                    </button>
                    <DropdownMenu
                        v-if="composer.approval !== undefined && currentApproval !== null"
                        :items="approvalMenu"
                        :disabled="runtimeDisabled"
                        wrap
                        align="start"
                        side="top"
                        @select="emit('action', {type: 'approval.set', mode: $event})"
                    >
                        <button
                            type="button"
                            class="acv-composer__chip acv-composer__mode"
                            :class="{'is-muted': !modeIsDefault && currentApproval.danger !== true, 'is-danger': currentApproval.danger === true}"
                            :disabled="runtimeDisabled"
                            :title="approvalTitle"
                            :aria-label="approvalTitle"
                            data-composer-action="approval"
                        >
                            <span :class="currentApproval.icon" class="acv-composer__chip-icon" aria-hidden="true" />
                            <span class="acv-composer__mode-label">{{ text(currentApproval.label) }}</span>
                        </button>
                        <template #item="{item}">
                            <span class="acv-composer__approval-item">
                                <span>{{ item.label }}</span>
                                <small>{{ descriptionOf(item.id) }}</small>
                            </span>
                        </template>
                    </DropdownMenu>
                    <IconButton
                        v-for="button in trailingButtons"
                        :key="button.id"
                        size="sm"
                        :icon-class="button.icon"
                        :disabled="readonly"
                        :title="text(button.label)"
                        :aria-label="text(button.label)"
                        :data-composer-toolbar="button.id"
                        @click="onToolbarButton(button, $event)"
                    />
                </div>
                <div class="acv-composer__send">
                    <AgentRoleModelPicker
                        v-if="(composer.roles?.length ?? 0) > 0"
                        ref="rolePickerRef"
                        :roles="composer.roles ?? []"
                        :models="composer.models"
                        :model-key="composer.modelKey"
                        :effective-model="composer.effectiveModel ?? null"
                        :thinking-levels="composer.thinkingLevels"
                        :thinking="composer.thinking"
                        :effort="composer.effort ?? null"
                        :groups="composer.groups ?? []"
                        :handy="composer.handy ?? null"
                        :thinking-style="composer.thinkingStyle ?? 'armillary'"
                        :thinking-lush="composer.thinkingLush ?? false"
                        :anchor="frameRef"
                        :disabled="runtimeDisabled || handoffBusy"
                        :show-image-support="acceptFiles || acceptImages"
                        :can-manage="props.ctx.interaction.canManageModels"
                        :can-manage-external="props.ctx.interaction.canManageExternal ?? false"
                        :fault-tone="faultTone"
                        @open="onPickerOpen"
                        @select-model="emit('action', {type: 'model.set', modelKey: $event})"
                        @select-thinking="emit('action', {type: 'thinking.set', level: $event})"
                        @reset-thinking="emit('action', {type: 'thinking.reset'})"
                        @star-model="(modelKey, starred) => emit('action', {type: 'model.star', modelKey, starred})"
                        @manage="emit('action', {type: 'model.manage'})"
                        @manage-external="emit('action', {type: 'model.manageExternal'})"
                        @group-act="(groupId, action) => emit('action', {type: 'model.groupAct', groupId, action})"
                    />
                    <AgentModelPicker
                        v-else-if="composer.models.length > 0 || composer.thinkingLevels.length > 0 || !props.ctx.interaction.canChangeRuntime"
                        :models="composer.models"
                        :model-key="composer.modelKey"
                        :thinking-levels="composer.thinkingLevels"
                        :thinking="composer.thinking"
                        :disabled="runtimeDisabled"
                        :disabled-reason="props.ctx.availability.title ?? null"
                        :show-image-support="acceptFiles || acceptImages"
                        :can-manage="props.ctx.interaction.canManageModels"
                        :fault-tone="faultTone"
                        @select-model="emit('action', {type: 'model.set', modelKey: $event})"
                        @select-thinking="emit('action', {type: 'thinking.set', level: $event})"
                        @manage="emit('action', {type: 'model.manage'})"
                    />
                    <AgentContextMeter v-if="contextMeter !== null" :used="contextMeter.used" :limit="contextMeter.limit" />
                    <IconButton
                        v-if="inline"
                        size="sm"
                        :icon-class="expanded ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'"
                        :title="expanded ? t('composer.collapse') : t('composer.expand')"
                        :aria-label="expanded ? t('composer.collapse') : t('composer.expand')"
                        :aria-pressed="expanded"
                        data-composer-action="expand"
                        @click="toggleExpanded"
                    />
                    <IconButton
                        class="acv-composer__primary"
                        :class="{'is-stop': showStop, 'has-split': stopClearing !== null}"
                        :icon-class="showStop ? 'i-lucide-square' : showResume ? 'acv-composer__resume-icon' : 'i-lucide-arrow-up'"
                        size="sm"
                        :disabled="showStop ? false : sendDisabled"
                        :title="sendTitle"
                        :aria-label="sendTitle"
                        :data-composer-action="showStop ? 'stop' : showResume ? 'resume' : 'send'"
                        @click="onPrimaryButton"
                    />
                    <!-- 停止的第二个选项：与停止键拼成一个按钮，随它出现与消失（ui/agent-conversation-view.md）。 -->
                    <DropdownMenu v-if="stopClearing !== null" :items="stopMenuItems" :open="stopMenuOpen" side="top" align="end" :content-props="stopMenuContentProps" @update:open="onStopMenu" @select="onStopClearing">
                        <button
                            type="button"
                            class="acv-composer__stop-more nb-ui-focus-ring-inset"
                            :aria-label="t('composer.stopMore')"
                            :title="t('composer.stopMore')"
                            aria-haspopup="menu"
                            :aria-expanded="stopMenuOpen"
                            :aria-disabled="props.ctx.run.status === 'stopping'"
                            data-composer-action="stop-more"
                        >
                            <span class="i-lucide-chevron-down" aria-hidden="true" />
                        </button>
                    </DropdownMenu>
                </div>
            </div>
        </div>
        <!-- 弹层按钮（例如表情选择器）：锚在按钮上；输入框在面板底部，放不下下方时翻到上方。 -->
        <AnchoredPopover :open="popover !== null" :anchor="popover?.anchor ?? null" side="bottom" align="start">
            <div data-composer-popover>
                <component :is="popover.component" v-if="popover !== null" v-bind="popoverProps" />
            </div>
        </AnchoredPopover>
    </footer>
</template>

<style scoped>
.acv-composer {
    display: flex;
    flex-direction: column;
    flex-shrink: 0;
    gap: 6px;
    width: 100%;
    max-width: calc(var(--acv-column-max, 780px) + 24px);
    margin-inline: auto;
    padding: 6px 12px 10px;
    container-type: inline-size;
}

/* 展开后占视图高度的大部分，消息流让出高度；百分比相对对话视图这一列。 */
.acv-composer.is-expanded {
    height: min(55%, 560px);
}

.acv-composer__approval-item {
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.acv-composer__approval-item small {
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

/* 追问的标签：一枚贴在输入框上沿的小签，强调色底，右端的叉回到对主对话说。 */
.acv-composer__follow {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    gap: 4px;
    max-width: 100%;
    padding: 2px 2px 2px 8px;
    border-radius: var(--radius-control);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xs);
}

.acv-composer__follow-icon {
    flex: none;
    width: 12px;
    height: 12px;
}

.acv-composer__follow-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-composer__notice {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 6px;
    margin: 0;
    padding-left: 8px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.acv-composer__notice-icon {
    flex: none;
    width: 13px;
    height: 13px;
}

.acv-composer__notice-text {
    min-width: 0;
    flex: 1 1 auto;
}

.acv-composer__frame {
    position: relative;
    display: flex;
    min-height: 0;
    flex-direction: column;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 74%, transparent);
    /* 外框 14px、框内控件 8px：差值就是工具栏的内边距减去一点视觉余量，内外弧线才同心。 */
    border-radius: var(--radius-window);
    background: var(--surface-elevated, var(--bg-input));
    box-shadow:
        0 12px 28px -10px color-mix(in srgb, var(--shadow-color) 14%, transparent),
        0 2px 6px -1px color-mix(in srgb, var(--shadow-color) 6%, transparent);
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

:root[data-nb-appearance="dark"] .acv-composer__frame {
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 6%, transparent),
        0 12px 28px -10px color-mix(in srgb, var(--shadow-color) 48%, transparent),
        0 2px 6px -1px color-mix(in srgb, var(--shadow-color) 26%, transparent);
}

.acv-composer.is-expanded .acv-composer__frame {
    flex: 1 1 auto;
}

.acv-composer__frame:focus-within {
    border-color: color-mix(in srgb, var(--accent-main) 30%, var(--border-color));
    box-shadow:
        0 12px 28px -10px color-mix(in srgb, var(--shadow-color) 14%, transparent),
        0 0 0 3px color-mix(in srgb, var(--accent-main) 8%, transparent);
}

.acv-composer__frame.is-readonly {
    background: var(--bg-subtle);
    box-shadow: none;
}

/* 宿主在根上设 `data-agent-reference-drop`：有东西正拖在输入框上、放下就插进来。与工作台的落点同一套颜色。 */
.acv-composer[data-agent-reference-drop] .acv-composer__frame {
    border-color: var(--drop-area-border);
    /* 与 `--drop-area-fill` 同比例，混进输入框的底色：那个令牌是半透明的，叠在 `--bg-input` 上过渡不了。 */
    background-color: color-mix(in srgb, var(--accent-main) 12%, var(--bg-input));
}

/* 独立悬停于输入框外框正上方的轻浮纸签容器：抵消外层 gap 后由内部留出精确 10px（窄栏 8px）呼吸间隙，同时留 2px 余量防止 overflow:hidden 裁切卡片四边柔影。 */
.acv-composer__slip-wrap {
    min-width: 0;
    margin: -2px -2px -6px;
}

.acv-composer__slip-inner {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 8px;
    padding: 2px 6px 10px;
}

@container (max-width: 460px) {
    .acv-composer__slip-inner {
        padding: 2px 2px 8px;
    }
}

/* 说完后自动换用：与上面的浮签同一张纸，收成一行。 */
.acv-composer__switch {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding: 4px 5px 4px 13px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-panel);
    background-color: var(--surface-elevated, var(--bg-panel));
    box-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 7%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

:root[data-nb-appearance="dark"] .acv-composer__switch {
    border-color: color-mix(in srgb, var(--text-main) 12%, var(--border-color));
    background-color: color-mix(in srgb, var(--text-main) 3%, var(--surface-elevated, var(--bg-input)));
    box-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 28%, transparent);
}

.acv-composer__switch-text {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-composer__switch-cancel {
    flex: none;
    height: 26px;
    padding: 0 9px;
    border-radius: var(--radius-button-sm);
    color: var(--text-secondary);
    cursor: pointer;
    user-select: none;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-composer__switch-cancel:hover {
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.acv-composer__editor {
    position: relative;
    min-height: 0;
    padding: 7px 6px 2px;
}

.acv-composer.is-expanded .acv-composer__editor {
    flex: 1 1 auto;
}

.acv-composer__toolbar {
    display: flex;
    min-width: 0;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 4px 8px 8px;
}

/* 左边的按钮不收缩：窄时让出宽度的是右边的模型名（省略号）。它跟着缩的话，缩的只是这个盒子，里面的按钮溢出来压在模型名上。 */
.acv-composer__tools {
    display: flex;
    flex: 1 0 auto;
    align-items: center;
    gap: 4px;
}

/* 展开按钮在外框右上角，正好在发送按钮上方：空输入静息时淡隐，悬停输入框或聚焦时平滑显现。 */
.acv-composer__expand {
    position: absolute;
    top: 6px;
    right: 6px;
    transition: opacity var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-composer__expand.is-idle {
    opacity: 0;
}

.acv-composer__expand.is-quiet {
    opacity: 0.55;
}

.acv-composer__frame:hover .acv-composer__expand.is-idle,
.acv-composer__frame:hover .acv-composer__expand.is-quiet,
.acv-composer__expand.is-idle:focus-visible,
.acv-composer__expand.is-quiet:focus-visible {
    opacity: 1;
}

.acv-composer__frame.is-readonly .acv-composer__expand.is-idle {
    opacity: 0;
    pointer-events: none;
}

@media (hover: none) {
    .acv-composer__expand.is-idle {
        opacity: 1;
    }
}

.acv-composer__frame:not(.is-inline) .acv-composer__editor {
    padding-right: 28px;
}

.acv-composer__send {
    display: flex;
    min-width: 0;
    flex: 0 1 auto;
    align-items: center;
    gap: 4px;
}

/* 发送是这一行唯一的主操作：与旁边 28px 的触发器齐平、同一档圆角。没字可发时退成浅底细边，有字才亮成强调色；停止用危险色。 */
.acv-composer__primary {
    width: 28px;
    height: 28px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-control);
    background: var(--accent-main);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 16%, transparent);
    color: var(--text-inverse);
}

.acv-composer__primary:disabled {
    border-color: var(--divider);
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-muted);
    box-shadow: none;
    opacity: 1;
}

.acv-composer__primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--accent-main) 86%, var(--text-main));
    color: var(--text-inverse);
}

.acv-composer__primary.is-stop {
    background: var(--status-danger);
    box-shadow: none;
}

.acv-composer__primary.is-stop.has-split {
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
}

/* 下拉箭头与停止键拼成一个按钮：同样的危险色，中间以细内影分隔（无左边框装饰条）。 */
.acv-composer__stop-more {
    display: grid;
    place-items: center;
    width: 18px;
    height: 28px;
    margin-left: -4px;
    padding: 0;
    border: 0;
    border-radius: 0 var(--radius-control) var(--radius-control) 0;
    background: var(--status-danger);
    box-shadow: inset 1px 0 0 color-mix(in srgb, var(--text-inverse) 32%, transparent);
    color: var(--text-inverse);
    cursor: pointer;
}

.acv-composer__stop-more:hover:not([aria-disabled="true"]) {
    background: color-mix(in srgb, var(--status-danger) 86%, var(--text-main));
}

.acv-composer__stop-more[aria-disabled="true"] {
    opacity: 0.5;
    cursor: default;
}

.acv-composer__stop-more > span {
    width: 12px;
    height: 12px;
}

.acv-composer__primary.is-stop:hover {
    background: color-mix(in srgb, var(--status-danger) 86%, var(--text-main));
}

.acv-composer__file-input {
    display: none;
}

/* 模式、审批平时没有底色，悬停才浮出淡底：一排灰块会和模型名抢眼。 */
.acv-composer__chip {
    display: inline-flex;
    flex: none;
    height: 28px;
    align-items: center;
    gap: 5px;
    padding: 0 8px;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-composer__chip:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.acv-composer__chip:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: 1px;
}

.acv-composer__chip:disabled {
    cursor: not-allowed;
    opacity: 0.5;
}

.acv-composer__chip.is-accent {
    background: var(--accent-bg);
    color: var(--accent-text);
}

.acv-composer__chip.is-muted {
    color: var(--text-muted);
}

.acv-composer__chip.is-danger {
    color: var(--status-danger);
}

.acv-composer__chip-icon {
    width: 14px;
    height: 14px;
}

/*
 * 单行版式：正文与控件同一行，控件贴在右下（正文长高时它们留在底边）。容器窄于 520px 时控件整排折到正文下面，
 * 前置按钮（`+`）留在正文前。按容器宽度定折行点，不靠 flex-wrap 按内容挤：模型名变长时换行点不至于跟着跳。
 */
.acv-composer__frame.is-inline {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 2px;
    padding: 4px 6px;
}

/*
 * 控件贴底，并与正文最后一行的中线对齐：编辑器一行比控件高，上下留白对称，控件底下垫上半个差值（单行时与文字齐平，
 * 多行时对着最后一行）。编辑器由宿主注入，行高不归本组件管，这里按 nb-markdown 的 PromptEditor 实测：一行 36.8px
 * （14px × 1.6 加上下各 7.2px 内边距），控件 26px，垫 6px 时字形中线与控件中线差 0.1px 以内。换了编辑器或它的内边距要重量。
 */
.acv-composer__leading,
.acv-composer__frame.is-inline .acv-composer__toolbar {
    margin-bottom: 6px;
}

.acv-composer__leading {
    display: flex;
    flex: none;
    align-items: center;
    gap: 2px;
}

.acv-composer__frame.is-inline .acv-composer__editor {
    flex: 1 1 0;
    min-width: 0;
    padding: 0;
    align-self: center;
}

.acv-composer__frame.is-inline .acv-composer__toolbar {
    flex: none;
    padding: 0;
}

.acv-composer__frame.is-inline .acv-composer__tools {
    flex: none;
}

.acv-composer.is-expanded .acv-composer__frame.is-inline {
    align-content: stretch;
}

.acv-composer.is-expanded .acv-composer__frame.is-inline .acv-composer__editor {
    align-self: stretch;
}

@container (max-width: 520px) {
    /* 折到正文下面以后不再和文字对齐，去掉垫高。 */
    .acv-composer__frame.is-inline .acv-composer__toolbar {
        flex: 1 0 100%;
        justify-content: flex-end;
        margin-bottom: 0;
    }

    .acv-composer__frame.is-inline .acv-composer__tools {
        flex: 1 0 auto;
    }
}

/* 右栏宽度下模式、审批只留图标（名称在悬停提示与读屏名里），省出的宽度给模型名。 */
@container (max-width: 460px) {
    .acv-composer__mode-label {
        display: none;
    }

    .acv-composer__mode {
        justify-content: center;
        width: 28px;
        padding: 0;
    }

    .acv-composer__tools {
        gap: 2px;
    }
}

/* 更窄（380px 及以下的右栏）时把按钮之间的空也收掉，模型名仍完整。 */
@container (max-width: 360px) {
    .acv-composer__toolbar {
        gap: 2px;
        padding-inline: 5px;
    }

    .acv-composer__tools {
        gap: 0;
    }
}

@container (max-width: 340px) {
    .acv-composer__toolbar {
        gap: 0;
        padding-inline: 3px;
    }
}
</style>

<style>
/*
 * 继续按钮的 >>>：lucide 没有三个的箭头，用同样的线宽画一个遮罩，宽高和别的图标相同（IconButton 把图标放在按钮正中），所以和发送的箭头
 * 同一个中心。放在非 scoped 样式块里，供 IconButton 的内部图标节点直接命中。
 */
.acv-composer__resume-icon {
    display: inline-block;
    background: currentColor;
    -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 7l5 5-5 5M10 7l5 5-5 5M17 7l5 5-5 5'/%3E%3C/svg%3E") center / contain no-repeat;
    mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M3 7l5 5-5 5M10 7l5 5-5 5M17 7l5 5-5 5'/%3E%3C/svg%3E") center / contain no-repeat;
}
</style>
