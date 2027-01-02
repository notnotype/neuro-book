/**
 * 标题栏左上角那本书的贡献点（docs/specs/ui/workbench-shell.md 输出 28、46）：谁管作品，谁交出这本书此刻的名字、颜色与窗口状态，以及
 * 点它执行哪条命令；场景模式与 IDE 模式画同一枚按钮。声明是纯数据，前后端都能引用；实现在 `web/contracts.ts`。工作台不认识贡献方，
 * 依赖方向是“贡献方 → 工作台”。没有贡献时按钮显示窗口的作品名，点了打开别的作品。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

export const WORKBENCH_TITLEBAR_BOOK_POINT = "workbench.titlebar-book";

/** 按钮上那本小书的元素（不含标题栏测量层里的复本）：贡献方的窗口从它这里取出书、关闭时收回它这里。 */
export const TITLEBAR_BOOK_SELECTOR = "[data-titlebar-book]:not([inert] *)";

export const TitlebarBookDeclarationSchema = Type.Object({
    /** 点这枚按钮执行的命令，不带参数。 */
    command: Type.String({minLength: 1, maxLength: 128}),
}, {additionalProperties: false});

export type TitlebarBookDeclaration = Static<typeof TitlebarBookDeclarationSchema>;

function validate(descriptor: ContributionDescriptor): string | null {
    if (descriptor.location !== "browser") return `${WORKBENCH_TITLEBAR_BOOK_POINT} 只接受浏览器入口的贡献`;
    return Value.Check(TitlebarBookDeclarationSchema, descriptor.declaration) ? null : `标题栏的书 ${descriptor.id} 的声明不合格：要有非空的 command`;
}

export const titlebarBookPoint: ContributionPointDefinition = {id: WORKBENCH_TITLEBAR_BOOK_POINT, implementation: "required", idPrefix: "plugin", validate};
