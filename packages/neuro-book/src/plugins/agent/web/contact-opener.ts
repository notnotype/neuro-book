/**
 * 点联系人到聊天出现之间的那一段（docs/specs/agent/conversation.md 输出 53，docs/specs/bots/view.md 输出 3、4、7）：取主对话、
 * 等模型、取不到时的盖层、联系人不能用时的盖层与自己恢复，按会话 id 进主对话的入口（含被删 bot 的主对话），开着的联系人从列表里
 * 消失时退订，与“看到”。消息视图与书房的看板娘
 * （`DeskCompanion.vue`）各用一份，各配自己的宿主；消息视图那份随插件建（`plugin.ts` 的 `openerAt`），`focus-session` 与宿主的恢复
 * 也经它。
 */

import {shallowRef, watch} from "vue";
import type {Ref, ShallowRef} from "vue";

import type {SessionOwner} from "@notnotype/nb-harness/kernel/contracts";

import type {SessionOwnerProvider} from "../shared/contracts";
import type {ActivityItem} from "../shared/remote";

/** 宿主里用到的那几样（`SessionHost` 的子集）。 */
export interface ContactHostPart {
    readonly sessionId: Readonly<Ref<string | null>>;
    readonly shownSeq: Readonly<Ref<number>>;
    readonly owner: Readonly<Ref<SessionOwner | null | undefined>>;
    /** 每打开一次会话加一（`SessionHost.opened`）。 */
    readonly opened: Readonly<Ref<number>>;
    open(id: string): Promise<void>;
    /** 退订当前会话、不再显示它（`SessionHost.detach`）：不算一次打开。 */
    detach(): void;
}

export interface ContactOpenerOptions {
    readonly host: ContactHostPart;
    readonly providers: () => readonly {readonly plugin: string; readonly provider: SessionOwnerProvider}[];
    readonly activity: () => readonly ActivityItem[];
    /** 有没有可用的模型：没有为 false，还没读到为 null。 */
    readonly hasModel: () => boolean | null;
    /**
     * 读会话的归属（插件级的归属表 `SessionOwners.ownerOf`）：`openSession` 的会话 id 不是任何联系人的主对话时，据此认出被删联系人的
     * 主对话。不给时这类会话照常打开（书房的面板不按会话 id 打开）。
     */
    readonly ownerOf?: (id: string) => Promise<SessionOwner | null | "unreadable" | "missing">;
}

/** `missing`：按会话 id 进的主对话，它的联系人已不在归属插件读完的列表里（例如 bot 已删除），盖“找不到这个 bot”、不打开。 */
export type PendingStep = "no-model" | "opening" | "failed" | "unavailable" | "missing";

export interface PendingContact {
    readonly key: string;
    readonly name: string;
    readonly step: PendingStep;
    /** 打开的是主对话之外的一场时，那一场的会话 id；主对话没有这一项。 */
    readonly sessionId?: string;
    /** `failed` 的失败码。 */
    readonly code?: string;
    /** `unavailable` 的原因文字：归属插件按当前语言写好的（联系人的 `unavailable` 或 `open` 失败带的）。 */
    readonly reason?: string;
}

export interface FoundContact {
    readonly plugin: string;
    readonly provider: SessionOwnerProvider;
    readonly id: string;
    readonly name: string;
    readonly sessionId: string | null;
    readonly unavailable: string | null;
}

export interface ContactOpener {
    /** 点了联系人、聊天出现之前；聊天区显示着宿主的对话时为 null。 */
    readonly pending: ShallowRef<PendingContact | null>;
    /** 在跑、等你处理按活动算，按会话树的根：主对话空闲、子代理在跑或在等，也算这个联系人在跑或在等。 */
    activityOf(sessionId: string | null): "idle" | "running" | "waiting";
    find(key: string): FoundContact | null;
    /**
     * 这个联系人确定不在了：它的归属插件登记着、联系人读完了（`ready`），而其中没有它。归属插件没登记、还在读、读失败时都交回 false，
     * 不下结论。读的是响应式数据。
     */
    vanished(key: string): boolean;
    /** 点联系人：它带 `unavailable` 时直接盖原因，不调 `open`。 */
    openContact(key: string): Promise<void>;
    /** 盖层上的“重试”：照常调归属插件的 `open`，联系人带 `unavailable` 也调（得到同样的原因，或已经能用了）。 */
    retry(key: string): Promise<void>;
    /**
     * 按会话 id 进主对话的入口（输出 53）：`id` 是某个联系人的主对话（联系人的 `sessionId`）时同点那个联系人；不是时读会话头，归属的
     * 联系人还在的是它的另一场聊天，经归属插件的 `open(id, sessionId)` 打开；联系人已不在（`vanished`）就盖“找不到这个 bot”
     * （`missing`）、不打开；其余宿主照常打开。联系人列表还在读时等它读完再定，读失败时
     * 照常打开。子会话不是任何联系人的主对话、会话头也不带归属，照常打开。
     *
     * `wanted`：调用方的“还要不要”，在每个等待点之后（列表读完、模型读到、`open` 回来）、宿主打开之前问一次，不要了就作废、撤掉盖层。
     * 宿主恢复最近的会话时用它：恢复期间用户新建了会话，新建要等建好才打开（不经 `opened`），这里看不到，只能由宿主回答。
     */
    openSession(id: string, wanted?: () => boolean): Promise<void>;
    /** 作废还在路上的联系人、撤掉盖层。 */
    cancel(): void;
    /** 交“看到”：有归属的会话开着、`active`、没有盖层时，把已应用的 seq 交给它的归属插件。 */
    watchSeen(active: () => boolean): () => void;
}

/** 联系人的键：归属插件与它给的 id。 */
export const contactKey = (owner: {readonly plugin: string; readonly id: string}): string => `${owner.plugin}/${owner.id}`;

export function createContactOpener(options: ContactOpenerOptions): ContactOpener {
    const {host} = options;

    const activityOf = (sessionId: string | null): "idle" | "running" | "waiting" => {
        if (sessionId === null) return "idle";
        const items = options.activity().filter((item) => item.root === sessionId);
        if (items.some((item) => item.state === "waiting")) return "waiting";
        return items.some((item) => item.state === "running") ? "running" : "idle";
    };

    const find = (key: string): FoundContact | null => {
        for (const {plugin, provider} of options.providers()) {
            const contact = provider.contacts.value.find((candidate) => contactKey({plugin, id: candidate.id}) === key);
            if (contact !== undefined) return {plugin, provider, id: contact.id, name: contact.name, sessionId: contact.sessionId, unavailable: contact.unavailable};
        }
        return null;
    };

    const vanished = (key: string): boolean => {
        // 键是“插件 id/联系人 id”（`contactKey`）；插件 id 里没有“/”。
        const entry = options.providers().find(({plugin}) => key.startsWith(`${plugin}/`));
        if (entry === undefined || entry.provider.state.value.kind !== "ready") return false;
        return !entry.provider.contacts.value.some((contact) => contactKey({plugin: entry.plugin, id: contact.id}) === key);
    };

    const pending = shallowRef<PendingContact | null>(null);
    /**
     * 每次点联系人、取消、别处换会话记一个号：点了别的之后，较早的 `open` 结果不再打开。只看这个号，不看联系人有没有更新：首次打开时
     * 正是这次 `open` 把联系人推成有主对话（给出 `sessionId`），未读与名字也可能在途中变，这些都不作废这次打开。
     */
    let asking = 0;

    function cancel(): void {
        asking += 1;
        pending.value = null;
    }
    /** 自己正在 `host.open` 的那一次：它引起的打开不算“被别处换了”。 */
    let opening = false;
    // 同步回调：异步的话回调跑的时候 `opening` 已经复位，自己打开的那一次会被当成别处换的。没有盖层时也记号：`openSession` 等联系人
    // 列表期间别处换了会话，等完不再打开。
    watch(() => host.opened.value, () => {
        if (!opening) cancel();
    }, {flush: "sync"});
    // 归属插件撤回了：在途的联系人作废。“找不到这个 bot”本来就找不到，留着。
    watch(() => options.providers(), () => {
        if (pending.value !== null && pending.value.step !== "missing" && find(pending.value.key) === null) cancel();
    });
    // 开着的联系人从列表里消失（输出 53，例如 bot 被删除）。在途的那个没了：作废这次打开（回执晚到也不附着）。宿主开着的主对话的联系人
    // 没了：退订、不再显示，只是这一样，不作废在途的别的联系人（用户已经点了下一个）。宿主正在打开（订阅、读快照）时没了，这时还没有
    // 归属，等打开完归属读到了再退订。同步回调：同一轮里接着到的回执要看到已经作废。getter 交回布尔值，只在变成真时动。
    watch(() => {
        const waiting = pending.value;
        return waiting !== null && waiting.step !== "missing" && vanished(waiting.key);
    }, (gone) => {
        if (gone) cancel();
    }, {flush: "sync"});
    watch(() => {
        const owner = host.owner.value;
        return owner !== null && owner !== undefined && vanished(contactKey(owner));
    }, (gone) => {
        if (gone) host.detach();
    }, {flush: "sync"});

    /**
     * 盖“不能用”：宿主正开着这个联系人的主对话时先退订（不画它的会话，输出 53）。`sessionId` 默认是联系人的主对话；刚由回执打开的
     * 传回执里的（首次打开时联系人的 `sessionId` 可能还没推到）。
     */
    function showUnavailable(found: FoundContact, reason: string, sessionId: string | null = found.sessionId): void {
        if (sessionId !== null && host.sessionId.value === sessionId) host.detach();
        pending.value = {key: contactKey(found), name: found.name, step: "unavailable", reason};
    }

    /**
     * 联系人的 `unavailable` 从有到 null 的次数，按联系人记：`open` 在途时联系人变回能用，那一刻盖层还是“正在打开”，下面的监视接不住；
     * 结果回来是“不能用”时据此知道它比联系人旧，再开一次（输出 53 的“较早发出的 open 结果不盖过更新后的状态”）。
     */
    const recovered = new Map<string, number>();
    /** 上一次看到的各联系人的 `unavailable`：监视只在变了的时候动。 */
    const lastUnavailable = new Map<string, string | null>();

    /** 停在等模型上的那一次的“还要不要”（`openSession` 给的）：模型读到后接着打开时照样问。`asked` 对不上就不是它了。 */
    let modelWait: {readonly asked: number; readonly wanted: () => boolean} | null = null;
    const always = (): boolean => true;

    /**
     * 打开联系人的另一场聊天。同 `ask` 的先后规则（只认最新的号、每个等待点后问 `wanted`、没有模型先等），但不看联系人的
     * `unavailable`：那说的是主对话，这一场能不能用只由归属插件的 `open` 回答，打不开也只盖这一场（输出 53）。
     */
    async function askChat(key: string, sessionId: string, retrying: boolean, wanted: () => boolean = always): Promise<void> {
        const found = find(key);
        if (found === null) return;
        if (!retrying && pending.value === null && host.sessionId.value === sessionId) return;
        const asked = (asking += 1);
        const cover = {key, name: found.name, sessionId};
        const model = options.hasModel();
        if (model !== true) {
            modelWait = {asked, wanted};
            pending.value = {...cover, step: model === false ? "no-model" : "opening"};
            return;
        }
        pending.value = {...cover, step: "opening"};
        const since = recovered.get(key) ?? 0;
        const opened = await found.provider.open(found.id, sessionId);
        if (asked !== asking) return;
        if (!wanted()) {
            cancel();
            return;
        }
        if (!opened.ok) {
            if (host.sessionId.value === sessionId) host.detach();
            pending.value = opened.unavailable === undefined
                ? {...cover, step: "failed", code: opened.code}
                : {...cover, step: "unavailable", reason: opened.unavailable};
            // 取的途中联系人变回能用：这个“不能用”可能是那之前判的，再开一次。
            if (opened.unavailable !== undefined && (recovered.get(key) ?? 0) !== since) void askChat(key, sessionId, true);
            return;
        }
        opening = true;
        try {
            await host.open(sessionId);
        } finally {
            opening = false;
        }
        if (asked === asking) pending.value = null;
    }

    /** 盖层上的那一次再来一遍：盖的是主对话就开主对话，是另一场就开那一场。 */
    const again = (waiting: PendingContact, retrying: boolean, wanted: () => boolean = always): Promise<void> => waiting.sessionId === undefined
        ? ask(waiting.key, retrying, wanted)
        : askChat(waiting.key, waiting.sessionId, retrying, wanted);

    async function ask(key: string, retrying: boolean, wanted: () => boolean = always): Promise<void> {
        const found = find(key);
        if (found === null) return;
        // 已经开着它的主对话：什么都不用做（再开一次会整段重载，滚动与“看到”都断一下）。
        if (!retrying && pending.value === null && found.unavailable === null && found.sessionId !== null && host.sessionId.value === found.sessionId) return;
        const asked = (asking += 1);
        // 联系人不能用：不取主对话，盖原因；它变回能用时下面的监视自己再开（点“重试”走 `retrying`，照常调 `open`）。
        if (!retrying && found.unavailable !== null) {
            showUnavailable(found, found.unavailable);
            return;
        }
        // 没有模型不取主对话（bots/view.md）：建了也聊不了。还没读到时先等，读到再说（见下面的 watch）。
        const model = options.hasModel();
        if (model !== true) {
            modelWait = {asked, wanted};
            pending.value = {key, name: found.name, step: model === false ? "no-model" : "opening"};
            return;
        }
        pending.value = {key, name: found.name, step: "opening"};
        const since = recovered.get(key) ?? 0;
        const opened = await found.provider.open(found.id);
        if (asked !== asking) return;
        if (!wanted()) {
            cancel();
            return;
        }
        if (!opened.ok) {
            // 归属插件标明的“不能用”：同联系人带 `unavailable` 的盖层，不是普通失败（普通失败不自己重试）。
            if (opened.unavailable === undefined) {
                pending.value = {key, name: found.name, step: "failed", code: opened.code};
                return;
            }
            // 联系人此刻的原因比回执的新（取的途中换了原因，或换了语言）：先取联系人的。
            showUnavailable(found, find(key)?.unavailable ?? opened.unavailable);
            if ((recovered.get(key) ?? 0) !== since) void ask(key, true);
            return;
        }
        // 取到了，但联系人此刻带 `unavailable`：那是比这次回执更新的状态（持有之后又判出不能用），不附着。
        const now = find(key);
        if (now !== null && now.unavailable !== null) {
            showUnavailable(now, now.unavailable);
            return;
        }
        opening = true;
        try {
            await host.open(opened.sessionId);
        } finally {
            opening = false;
        }
        if (asked !== asking) return;
        // 宿主打开（订阅、读快照）期间联系人变不能用：那时盖层还是“正在打开”，下面的监视接不住，这里补上，退订并盖原因。
        const after = find(key);
        if (after !== null && after.unavailable !== null) {
            showUnavailable(after, after.unavailable, opened.sessionId);
            return;
        }
        pending.value = null;
    }

    // 联系人的 `unavailable` 变了（输出 53）：变回 null、盖层还是它的“不能用”时自己再开一次；换了原因就换盖层上的字；聊天区正开着它的
    // 主对话、没有盖层时退订并盖原因。同步回调：`ask` 回来时要读到已经记下的变回次数。建好时先跑一次记下各联系人此刻的原因：
    // 一开始就不能用的联系人，之后变回能用才认得出是“变了”。
    watch(() => options.providers().flatMap(({plugin, provider}) => provider.contacts.value.map((contact) => ({key: contactKey({plugin, id: contact.id}), unavailable: contact.unavailable, sessionId: contact.sessionId}))), (contacts) => {
        for (const {key, unavailable, sessionId} of contacts) {
            const before = lastUnavailable.get(key) ?? null;
            lastUnavailable.set(key, unavailable);
            if (before === unavailable) continue;
            const waiting = pending.value;
            const covering = waiting !== null && waiting.key === key && waiting.step === "unavailable";
            if (unavailable === null) {
                recovered.set(key, (recovered.get(key) ?? 0) + 1);
                if (covering) void again(waiting, true);
            } else if (covering && waiting.sessionId === undefined) {
                pending.value = {...waiting, reason: unavailable};
            } else if (waiting === null && sessionId !== null && host.sessionId.value === sessionId) {
                const found = find(key);
                if (found !== null) {
                    asking += 1;
                    showUnavailable(found, unavailable);
                }
            }
        }
    }, {flush: "sync", immediate: true});

    // 模型读到了、或配好了：停在等模型上的那个联系人接着打开。
    watch(() => options.hasModel(), (model) => {
        const waiting = pending.value;
        if (waiting === null || waiting.step === "failed" || waiting.step === "unavailable" || waiting.step === "missing") return;
        if (model === true) {
            const wanted = modelWait?.asked === asking ? modelWait.wanted : always;
            if (!wanted()) cancel();
            else void again(waiting, false, wanted);
        }
        else if (model === false && waiting.step === "opening") pending.value = {...waiting, step: "no-model"};
    });

    const listing = (): boolean => options.providers().some(({provider}) => provider.state.value.kind === "loading");
    /** 等联系人列表读完（读到或读失败）；没在读时马上完成。 */
    const listed = (): Promise<void> => new Promise((resolve) => {
        if (!listing()) {
            resolve();
            return;
        }
        const stop = watch(listing, (now) => {
            if (now) return;
            stop();
            resolve();
        });
    });
    const contactOfSession = (id: string): string | null => {
        for (const {plugin, provider} of options.providers()) {
            const contact = provider.contacts.value.find((candidate) => candidate.sessionId === id);
            if (contact !== undefined) return contactKey({plugin, id: contact.id});
        }
        return null;
    };

    async function openSession(id: string, wanted: () => boolean = always): Promise<void> {
        const asked = asking;
        await listed();
        // 等的时候点了别的联系人、别处换了会话，或调用方不要了：让给它。
        if (asked !== asking || !wanted()) return;
        const key = contactOfSession(id);
        if (key !== null) {
            await ask(key, false, wanted);
            return;
        }
        // 不是任何联系人的主对话：可能是被删联系人的主对话（会话头还带着归属），读会话头认一下。读不出来的交给宿主，照常打开、照常失败。
        const owner = await options.ownerOf?.(id);
        if (asked !== asking || !wanted()) return;
        if (typeof owner === "object" && owner !== null && vanished(contactKey(owner))) {
            asking += 1;
            pending.value = {key: contactKey(owner), name: owner.id, step: "missing"};
            return;
        }
        if (typeof owner === "object" && owner !== null && find(contactKey(owner)) !== null) {
            await askChat(contactKey(owner), id, false, wanted);
            return;
        }
        await host.open(id);
    }

    return {
        pending,
        activityOf,
        find,
        vanished,
        openContact: (key) => ask(key, false),
        retry: (key) => (pending.value?.key === key ? again(pending.value, true) : ask(key, true)),
        openSession,
        cancel,
        watchSeen: (active) => watch(() => [host.owner.value, host.sessionId.value, host.shownSeq.value, active(), pending.value] as const, ([owner, sessionId, seq, isActive, waiting]) => {
            if (!owner || sessionId === null || !isActive || waiting !== null || seq === 0) return;
            options.providers().find((entry) => entry.plugin === owner.plugin)?.provider.seen({ownerId: owner.id, sessionId}, seq);
        }, {immediate: true}),
    };
}
