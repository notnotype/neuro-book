/**
 * “还没有模型”（docs/specs/models/connect.md“术语”，agent/conversation.md 输出 79）：模型快照已读到、没有任何角色绑着模型，也没有
 * Profile 指名模型（任何一个 Profile 写了 `model`、而且那家服务商在快照里就算指名）。读不到模型服务时当成有，由对话里的提示卡兜底；
 * 还没读到为 null。
 *
 * 已知限制：只给甲 Profile 指名了模型时也算“有”，点乙仍会看到“角色还没绑定”的提示卡（w00066 t16 计划“不做与风险”）。
 */

import {markRaw, shallowRef, watch} from "vue";
import type {Component, Ref, ShallowRef} from "vue";

import {needsModel} from "nbook/plugins/models/shared/contracts";
import type {ConnectPanelService, ModelsSnapshot} from "nbook/plugins/models/shared/contracts";

const LYRA_CONTACT_KEY = "nbook.bots/lyra";

/** 第一屏“还没有模型”的展示身份：星璃用自带立绘（avatar 为 null），其它 Bot 用自己的头像，没有联系人时名字留空（显示“AI”）。 */
export function noModelDoorOf(contact: {readonly key: string; readonly name: string; readonly avatar?: string} | null | undefined): {
    readonly kind: "no-model";
    readonly name: string;
    readonly avatar: string | null;
} {
    return {
        kind: "no-model",
        name: contact?.name ?? "",
        avatar: contact == null || contact.key === LYRA_CONTACT_KEY ? null : contact.avatar ?? null,
    };
}

export function hasModelOf(input: {
    readonly snapshot: ModelsSnapshot | null;
    readonly failed: boolean;
    /** 各 Profile 设置里写的 `model`（`<服务商>/<模型>`）。 */
    readonly profileModels: readonly string[];
}): boolean | null {
    if (input.failed) return true;
    if (input.snapshot === null) return null;
    if (!needsModel(input.snapshot)) return true;
    const providers = new Set(input.snapshot.providers.map((provider) => provider.id));
    return input.profileModels.some((reference) => providers.has(reference.split("/")[0] ?? ""));
}

/**
 * 把外部 Agent 并进“有没有模型”：装好并登录着的一家也算。只看本机缓存与这个窗口问到过的结果，不为这个判断起外部进程。内置那边
 * 没有、而外部的缓存还没读完时为 null：先说没有的话，第一屏会闪一下。
 */
export function hasAnyModel(builtin: boolean | null, external: {readonly connected: boolean; readonly settled: boolean}): boolean | null {
    if (builtin !== false) return builtin;
    return external.connected ? true : external.settled ? false : null;
}

/**
 * 窗口里的“接上模型”（connect.md“状态与转换”，conversation.md 输出 79）：哪个对话位置开着面板、面板组件（第一次打开时才加载）。
 * 接好了没有只看模型快照：`hasModel`（只算接进来的服务商）由假变真时收起面板并让它回到选一家，不看面板自己的进度。快照可能先于“开始用”的写入返回
 * 到达，那时面板已经被拿掉，所以不能等面板报告完成。没有面板服务（别的插件没装）时按钮回落到设置里的“服务商与模型”。
 * 外部 Agent 就绪不算接好，用户点了“开始聊”才由 `finish` 收起。
 */
export type ConnectOrigin = "door" | "notice";

export interface ModelConnect {
    /** 这个位置要画的面板组件；没开着、或还在加载时为 null。 */
    panelAt(position: string): Component | null;
    /** 面板开在哪个位置；没开着为 null。 */
    position(): string | null;
    /** `origin` 是从哪里打开的：第一屏（`door`，缺省）或输入框上方的提示卡（`notice`）；接好后要不要接着开对话、开始教学看它。 */
    open(position: string, origin?: ConnectOrigin): void;
    /** 用外部 Agent 开始聊：与接好了走同一条路。 */
    finish(): void;
    /** 面板在选一家上返回：回到第一屏。 */
    leave(): void;
}

export function createModelConnect(options: {
    readonly hasModel: Readonly<Ref<boolean | null>>;
    readonly service: ConnectPanelService | null;
    readonly openSettings: () => void;
    readonly report: (message: string) => void;
    /** 开着面板时接好了（`hasModel` 由假变真）：在面板收起之前调一次，带位置与从哪里打开的。 */
    readonly onConnected?: (position: string, origin: ConnectOrigin) => void;
}): ModelConnect & {dispose(): void} {
    const component: ShallowRef<Component | null> = shallowRef(null);
    const connecting = shallowRef<string | null>(null);
    let origin: ConnectOrigin = "door";
    const finish = (): void => {
        const position = connecting.value;
        if (position === null) return;
        options.onConnected?.(position, origin);
        connecting.value = null;
        options.service?.reset();
    };
    const stop = watch(options.hasModel, (now) => {
        if (now === true) finish();
    });
    return {
        position: () => connecting.value,
        panelAt: (position) => (connecting.value === position ? component.value : null),
        open(position, from = "door") {
            const service = options.service;
            if (service === null) {
                options.openSettings();
                return;
            }
            connecting.value = position;
            origin = from;
            if (component.value === null) {
                service.load().then((loaded) => {
                    component.value = markRaw(loaded) as Component;
                }, (error: unknown) => {
                    connecting.value = null;
                    options.report(`loading the connect panel failed: ${String(error)}`);
                });
            }
        },
        finish,
        leave() {
            connecting.value = null;
        },
        dispose: stop,
    };
}
