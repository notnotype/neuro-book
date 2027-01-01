/**
 * 行内轻舱用的模型选择器数据装配：接入 `modelsSettingsContract`、`createSelectionData` 与共享纯函数 `nbook/ui/model-picker/options`，
 * 输出供共用 `AgentRoleModelPicker` 消费的响应式视图，不跨插件引入 `nbook.agent` 实现。
 */

import type {ComposerGroupView, ComposerModelView, ComposerRoleView} from "@notnotype/nb-agent-ui";
import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import {isTextRef, textRef} from "@notnotype/nb-ui/text";
import type {TextRef} from "@notnotype/nb-ui/text";
import {Type} from "typebox";
import type {Static} from "typebox";
import {computed, shallowRef} from "vue";

import {createSelectionData, modelsSettingsContract, needsModel, roleReference} from "nbook/plugins/models/shared/contracts";
import type {ModelsSnapshot, SelectionRow} from "nbook/plugins/models/shared/contracts";
import {defineRecord} from "nbook/shared/storage";
import type {StorageService} from "nbook/shared/storage";
import {effortViewFor, followOf, modelGroups, modelOptions, roleOptions} from "nbook/ui/model-picker/options";
import type {RoleOption} from "nbook/ui/model-picker/options";

import type {InlineModelPicker, InlineResolvedModel} from "../shared/contracts";

const useModels = (context: ActivationContext) => context.remote.use(modelsSettingsContract);
export type ModelsRemote = ReturnType<typeof useModels>;

const RECENT_LIMIT = 8;
const STARRED_LIMIT = 40;
const PicksSchema = Type.Object({
    starred: Type.Array(Type.String(), {maxItems: STARRED_LIMIT}),
    recent: Type.Array(Type.String(), {maxItems: RECENT_LIMIT}),
}, {additionalProperties: false});
type Picks = Static<typeof PicksSchema>;
const INLINE_PICKS_RECORD = defineRecord({key: "inline-ai.model-picks", scope: "user", locality: "local", version: 1, schema: PicksSchema});
const EMPTY_PICKS: Picks = {starred: [], recent: []};

const ROLE_STATUS_KEYS: Readonly<Record<Exclude<RoleOption["status"], "ok">, string>> = {
    unbound: "conversation.model.roleUnbound",
    "unknown-model": "conversation.model.unknownModel",
    "no-credentials": "conversation.model.noCredentials",
};

const toFront = (list: readonly string[], key: string, limit: number): string[] => [key, ...list.filter((item) => item !== key)].slice(0, limit);

export function createInlineModelPicker(options: {
    readonly remote: ModelsRemote;
    readonly storage: StorageService | null;
    readonly t: (value: TextRef) => string;
    readonly signal: AbortSignal;
}): InlineModelPicker {
    const {remote, storage, t, signal} = options;
    const snapshot = shallowRef<ModelsSnapshot | null>(null);
    const rawRoles = shallowRef<readonly RoleOption[]>([]);
    const rawModels = shallowRef<readonly ComposerModelView[]>([]);
    const groups = shallowRef<readonly ComposerGroupView[]>([]);
    const ready = shallowRef(false);
    const picks = shallowRef<Picks>(EMPTY_PICKS);

    const resolveLabel = (value: string | TextRef): string => (isTextRef(value) ? t(value) : value);
    const agentText = (key: string): string => t(textRef(key, undefined, "nbook.agent"));

    const selection = createSelectionData({
        remote,
        ref: shallowRef,
        usable: false,
    });

    const rebuild = (withModels = true): void => {
        const snap = snapshot.value;
        if (snap === null) return;
        rawRoles.value = roleOptions(snap, selection.lookup.value);
        if (!withModels || !selection.ready.value) return;
        rawModels.value = modelOptions(snap, selection.rows.value as readonly SelectionRow[], t);
        ready.value = true;
    };

    const stopSelection = selection.subscribe(() => rebuild(true));
    signal.addEventListener("abort", () => {
        stopSelection();
        selection.dispose();
    }, {once: true});

    const takeSnapshot = (next: ModelsSnapshot): void => {
        if (signal.aborted) return;
        snapshot.value = next;
        groups.value = modelGroups(next, t);
        const refs = next.roles.flatMap((role) => (role.model === null ? [] : [role.model]));
        selection.want(refs);
        const rereads = selection.attach(next);
        rebuild(!rereads);
    };

    // 标星与最近用过记录（按本插件命名空间独立存储，可选依赖 storage）。
    let picksLoaded = false;
    let writing: Promise<unknown> = Promise.resolve();
    const storePromise = storage === null
        ? Promise.resolve(null)
        : storage.open(INLINE_PICKS_RECORD).then((opened) => (opened.ok ? opened.handle : null)).catch(() => null);
    const loadPicks = (): void => {
        if (picksLoaded) return;
        picksLoaded = true;
        void storePromise.then(async (handle) => {
            if (handle === null || signal.aborted) return;
            const snap = await handle.read();
            if (snap.status === "ok" && !signal.aborted) picks.value = snap.value;
        }).catch(() => undefined);
    };
    const changePicks = (apply: (current: Picks) => Picks): void => {
        picks.value = apply(picks.value);
        writing = writing.then(async () => {
            const handle = await storePromise;
            if (handle === null || signal.aborted) return;
            await handle.update((current) => apply(current ?? EMPTY_PICKS));
        }).catch(() => undefined);
    };

    let started = false;
    const refresh = async (): Promise<void> => {
        if (signal.aborted) return;
        const fetched = await remote.snapshot({});
        if (fetched.ok && !signal.aborted) takeSnapshot(fetched.value);
    };
    const ensure = (): void => {
        if (started || signal.aborted) return;
        started = true;
        loadPicks();
        void remote.events.changed.subscribe({}, (next) => takeSnapshot(next), {onResync: () => void refresh()}).catch(() => undefined);
        void refresh().catch(() => undefined);
    };

    const roles = computed<readonly ComposerRoleView[]>(() => rawRoles.value.map((role) => {
        const unavailable = role.status === "ok" ? undefined : agentText(ROLE_STATUS_KEYS[role.status]);
        return {
            key: role.key,
            name: resolveLabel(role.name),
            axis: role.axis,
            ...(role.description === undefined ? {} : {description: resolveLabel(role.description)}),
            modelLabel: role.modelLabel,
            ...(role.followingMain === true ? {followingMain: true} : {}),
            ...(unavailable === undefined ? {} : {unavailable}),
            ...(role.icon === undefined ? {} : {icon: role.icon}),
            ...(role.modelIcon === undefined ? {} : {modelIcon: role.modelIcon}),
            effort: role.effort,
        };
    }));

    const models = computed<readonly ComposerModelView[]>(() => [
        {key: "", label: agentText("composer.model.follow"), supportsImages: false},
        ...rawModels.value,
    ]);

    const rolesFor = (defaultRole: string): readonly ComposerRoleView[] => {
        const key = roleReference(defaultRole);
        return roles.value.map((role) => (role.key === key ? {...role, isDefault: true} : role));
    };

    const effortFor = (resolved: InlineResolvedModel | null) => {
        if (resolved === null || resolved.reasoning === null) return null;
        return effortViewFor(
            resolved.reasoning,
            resolved.effort,
            resolved.effortSource,
            followOf({role: resolved.role, defaultEffort: resolved.defaultEffort}, roles.value),
        );
    };

    return {
        needsModel: computed(() => (snapshot.value === null ? false : needsModel(snapshot.value))),
        ready: computed(() => ready.value),
        roles,
        rolesFor,
        models,
        groups: computed(() => groups.value),
        handy: computed(() => picks.value),
        effortFor,
        star: (key, starred) => changePicks((current) => ({...current, starred: starred ? toFront(current.starred, key, STARRED_LIMIT) : current.starred.filter((item) => item !== key)})),
        used: (key) => changePicks((current) => ({...current, recent: toFront(current.recent, key, RECENT_LIMIT)})),
        ensure,
        refresh,
    };
}
