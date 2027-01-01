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

import {createSelectionData, modelsSettingsContract, needsModel, requestEffort, roleOfReference, roleReference} from "nbook/plugins/models/shared/contracts";
import type {ModelRow, ModelsSnapshot, SelectionRow} from "nbook/plugins/models/shared/contracts";
import {defineRecord} from "nbook/shared/storage";
import type {StorageService} from "nbook/shared/storage";
import {effortViewFor, followOf, modelGroups, modelOptions, roleOptions} from "nbook/ui/model-picker/options";
import type {RoleOption} from "nbook/ui/model-picker/options";

import type {InlineModelOverride, InlineModelPicker, InlineResolvedModel} from "../shared/contracts";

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
    "unknown-model": "conversation.model.unknown",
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
    const rows = shallowRef<readonly SelectionRow[]>([]);
    const lookup = shallowRef<ReadonlyMap<string, ModelRow | null>>(new Map());
    const ready = shallowRef(false);
    const picks = shallowRef<Picks>(EMPTY_PICKS);
    /** 订阅句柄：窗口关闭（`signal.abort`）时显式释放。 */
    let releaseSubscription: (() => void) | null = null;

    const resolveLabel = (value: string | TextRef): string => (isTextRef(value) ? t(value) : value);
    const agentText = (key: string): string => t(textRef(key, undefined, "nbook.agent"));
    const modelsText = (key: string): string => t(textRef(key, undefined, "nbook.models"));

    const selection = createSelectionData({
        remote,
        ref: shallowRef,
        usable: false,
    });

    const syncSelection = (): void => {
        lookup.value = selection.lookup.value;
        if (!selection.ready.value) return;
        rows.value = selection.rows.value;
        ready.value = true;
    };

    const stopSelection = selection.subscribe(() => syncSelection());
    signal.addEventListener("abort", () => {
        stopSelection();
        selection.dispose();
        releaseSubscription?.();
        releaseSubscription = null;
    }, {once: true});

    const takeSnapshot = (next: ModelsSnapshot): void => {
        if (signal.aborted) return;
        snapshot.value = next;
        const refs = next.roles.flatMap((role) => (role.model === null ? [] : [role.model]));
        selection.want(refs);
        const rereads = selection.attach(next);
        if (!rereads) syncSelection();
    };

    // 标星与最近用过记录（按本插件命名空间独立存储，读盘前早到的 star/used 排进 early 队列再合并，防竞态覆盖）。
    let picksLoaded = false;
    let earlyPicks: Array<(current: Picks) => Picks> | null = [];
    let writing: Promise<unknown> = Promise.resolve();
    const storePromise = storage === null
        ? Promise.resolve(null)
        : storage.open(INLINE_PICKS_RECORD).then((opened) => (opened.ok ? opened.handle : null)).catch(() => null);
    const loadPicks = (): void => {
        if (picksLoaded) return;
        picksLoaded = true;
        void storePromise.then(async (handle) => {
            const snap = handle === null || signal.aborted ? null : await handle.read();
            const saved = snap?.status === "ok" ? snap.value : EMPTY_PICKS;
            if (!signal.aborted) {
                picks.value = (earlyPicks ?? []).reduce((current, change) => change(current), saved);
            }
        }).catch(() => undefined).finally(() => {
            earlyPicks = null;
        });
    };
    const changePicks = (apply: (current: Picks) => Picks): void => {
        earlyPicks?.push(apply);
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
        void (async () => {
            let subRelease: (() => void) | null = null;
            try {
                const sub = await remote.events.changed.subscribe({}, (next) => takeSnapshot(next), {onResync: () => void refresh()});
                if (signal.aborted) {
                    if (sub.ok) sub.value.release();
                    return;
                }
                if (!sub.ok) {
                    // 首次订阅失败时放开重试，避免后续打开选择器永久空态。
                    started = false;
                    return;
                }
                subRelease = () => sub.value.release();
                releaseSubscription = subRelease;
                const fetched = await remote.snapshot({});
                if (signal.aborted) return;
                if (fetched.ok) {
                    takeSnapshot(fetched.value);
                } else {
                    subRelease();
                    if (releaseSubscription === subRelease) releaseSubscription = null;
                    started = false;
                }
            } catch {
                subRelease?.();
                if (releaseSubscription === subRelease) releaseSubscription = null;
                started = false;
            }
        })();
    };

    // 所有展示文案均在 computed 内求值，运行期切换界面语言时自动重译。
    const rawRoles = computed<readonly RoleOption[]>(() => (snapshot.value === null ? [] : roleOptions(snapshot.value, lookup.value)));
    const groups = computed<readonly ComposerGroupView[]>(() => (snapshot.value === null ? [] : modelGroups(snapshot.value, t)));
    const rawModels = computed<readonly ComposerModelView[]>(() => (snapshot.value === null ? [] : modelOptions(snapshot.value, rows.value, t)));

    const roles = computed<readonly ComposerRoleView[]>(() => {
        const items = rawRoles.value;
        const names = items.map((role) => resolveLabel(role.name));
        const counts = new Map<string, number>();
        for (const name of names) {
            const key = name.trim();
            counts.set(key, (counts.get(key) ?? 0) + 1);
        }
        const colliding = new Set([...counts].filter(([, count]) => count > 1).map(([key]) => key));
        return items.map((role, index) => {
            const name = names[index]!;
            const unavailable = role.status === "ok" ? undefined : agentText(ROLE_STATUS_KEYS[role.status]);
            const tag = role.builtin !== undefined && colliding.has(name.trim())
                ? modelsText(role.builtin ? "roles.builtinTag" : "roles.customTag")
                : undefined;
            return {
                key: role.key,
                name,
                axis: role.axis,
                ...(role.description === undefined ? {} : {description: resolveLabel(role.description)}),
                ...(tag === undefined ? {} : {tag}),
                modelLabel: role.modelLabel,
                ...(role.followingMain === true ? {followingMain: true} : {}),
                ...(unavailable === undefined ? {} : {unavailable}),
                ...(role.icon === undefined ? {} : {icon: role.icon}),
                ...(role.modelIcon === undefined ? {} : {modelIcon: role.modelIcon}),
                effort: role.effort,
            };
        });
    });

    const models = computed<readonly ComposerModelView[]>(() => [
        {key: "", label: agentText("conversation.followDefault"), supportsImages: false},
        ...rawModels.value,
    ]);

    const rolesFor = (defaultRole: string): readonly ComposerRoleView[] => {
        const key = roleReference(defaultRole);
        return roles.value.map((role) => (role.key === key ? {...role, isDefault: true} : role));
    };

    const rowForReference = (reference: string): ModelRow | null => {
        const fromLookup = lookup.value.get(reference);
        if (fromLookup !== undefined) return fromLookup;
        const fromRows = rows.value.find((item) => `${item.provider}/${item.id}` === reference);
        return fromRows ?? null;
    };

    const resolveModelRef = (reference: string, roleId: string | null, defaultEffort: string | null, overrideEffort: string | null): InlineResolvedModel | null => {
        const row = rowForReference(reference);
        if (row === null) {
            return {
                model: reference,
                role: roleId,
                effort: overrideEffort ?? defaultEffort,
                effortSource: overrideEffort !== null ? "session" : defaultEffort !== null ? "role" : null,
                defaultEffort,
                reasoning: null,
            };
        }
        const computedEffort = requestEffort(overrideEffort, {
            info: {
                id: reference,
                contextWindow: row.contextWindow ?? 0,
                capabilities: {vision: row.vision, thinking: row.reasoning},
                efforts: row.efforts,
                reasoning: row.thinking,
            },
            ...(defaultEffort === null ? {} : {defaultEffort}),
        });
        return {
            model: reference,
            role: roleId,
            effort: computedEffort.effective,
            effortSource: computedEffort.source,
            defaultEffort,
            reasoning: row.thinking.kind === "levels" ? {...row.thinking, levels: [...row.thinking.levels]} : row.thinking,
        };
    };

    const resolveRole = (roleId: string, overrideEffort: string | null): InlineResolvedModel | null => {
        const snap = snapshot.value;
        if (snap === null) return null;
        const mainRole = snap.roles.find((item) => item.id === "main") ?? null;
        for (const candidateId of new Set([roleId, "main"])) {
            const role = snap.roles.find((item) => item.id === candidateId);
            if (role === undefined) continue;
            if (role.model !== null) {
                return resolveModelRef(role.model, role.id, role.effort, overrideEffort);
            }
            if (candidateId === "main") return null;
        }
        if (mainRole !== null && mainRole.model !== null) {
            return resolveModelRef(mainRole.model, "main", mainRole.effort, overrideEffort);
        }
        return null;
    };

    const resolveFor = ({taskRole, override}: {readonly taskRole: string; readonly override: InlineModelOverride}): InlineResolvedModel | null => {
        if (snapshot.value === null) return null;
        if (override.model !== null) {
            const roleId = roleOfReference(override.model);
            if (roleId !== null) return resolveRole(roleId, override.effort);
            return resolveModelRef(override.model, null, null, override.effort);
        }
        return resolveRole(taskRole, override.effort);
    };

    const effectiveModelName = (modelId: string | null): string | null => {
        if (modelId === null) return null;
        const row = rowForReference(modelId);
        return row?.name ?? modelId;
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
        groups,
        handy: computed(() => picks.value),
        resolveFor,
        effectiveModelName,
        effortFor,
        star: (key, starred) => changePicks((current) => ({...current, starred: starred ? toFront(current.starred, key, STARRED_LIMIT) : current.starred.filter((item) => item !== key)})),
        used: (key) => changePicks((current) => ({...current, recent: toFront(current.recent, key, RECENT_LIMIT)})),
        ensure,
        refresh,
    };
}
