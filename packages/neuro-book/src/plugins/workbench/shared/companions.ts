/**
 * 写作搭子贡献点 `workbench.companions`（w00066/t05）：插件交一个组件，场景模式里声明了浮动 Agent（`agentMode: "floating"`）的场景
 * 把它挂成角落里的轻浮层。工作台只管三态（`float` 轻浮窗、`dock` 右缘停靠、`collapsed` 收起）与位置的保存、停靠时让位给主画布、
 * 标题栏的开合入口；浮层里画什么（聊天、bot 切换、收起时的胶囊）完全由贡献方的组件决定。同一时刻只挂顺序最前的一个。
 * 声明是纯数据，前后端都能引用；实现（`load()`）在 `web/contracts.ts`。工作台不认识贡献方，依赖方向是“贡献方 → 工作台”。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

export const WORKBENCH_COMPANIONS_POINT = "workbench.companions";

export const CompanionDeclarationSchema = Type.Object({
    /** 多个搭子时的先后，升序；同值按 id。只挂第一个。 */
    order: Type.Optional(Type.Integer({minimum: -1_000_000, maximum: 1_000_000})),
}, {additionalProperties: false});

export type CompanionDeclaration = Static<typeof CompanionDeclarationSchema>;

const COMPANION_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u;

/** 只看这一条声明本身；id 的前缀由内核按贡献点的 `idPrefix` 核对。 */
export function validateCompanionContribution(descriptor: ContributionDescriptor): string | null {
    if (descriptor.location !== "browser") return `${WORKBENCH_COMPANIONS_POINT} 只接受浏览器入口的贡献`;
    const id = descriptor.id;
    if (id.length > 128 || !COMPANION_ID.test(id)) return `搭子 id 必须是点分的小写段、至多 128 个字符：${id}`;
    if (!Value.Check(CompanionDeclarationSchema, descriptor.declaration)) {
        const first = [...Value.Errors(CompanionDeclarationSchema, descriptor.declaration)][0];
        return `搭子 ${id} 的声明不合格：${first === undefined ? "" : `${first.instancePath === "" ? "/" : first.instancePath}：${first.message}`}`;
    }
    return null;
}

/** `workbench.companions` 贡献点：插件与测试都用这一份定义。 */
export const companionsPoint: ContributionPointDefinition = {id: WORKBENCH_COMPANIONS_POINT, implementation: "required", idPrefix: "plugin", validate: validateCompanionContribution};

/** 搭子浮层的三种形态，同 nb-ui `FloatingShell` 的 `mode`。 */
export type CompanionMode = "float" | "dock" | "collapsed";

/** 轻浮窗没拖过大小时的宽；外壳给正文让位也按它。 */
export const COMPANION_DEFAULT_WIDTH = 400;
/** 轻浮窗缩放的下限。 */
export const COMPANION_MIN_SIZE: CompanionSize = {width: 300, height: 320};

/** 轻浮窗拖出来的大小。 */
export interface CompanionSize {
    readonly width: number;
    readonly height: number;
}

/** 没拖动过的轻浮窗停在哪：离视口右边、底边多远。 */
export interface CompanionAnchor {
    readonly right: number;
    readonly bottom: number;
}

/** 搭子浮层在视口里的左上角（`float` 形态拖动后的位置）。 */
export interface CompanionPosition {
    readonly x: number;
    readonly y: number;
}
