/**
 * 页边薄纸贡献点 `workbench.margin-sheets`（w00066/t18）：插件交一个只读的组件，盖在稿面右缘的留白上，写与正在写的这一章有关的事。
 * 场景在声明里用 `marginSheet` 点名要哪一张；开合归工作台，右缘的几样（薄纸、右岛、展开的搭子）同时只留一样。纸放在哪、稿纸怎么让开由编辑器控件定，
 * 工作台只经编辑区的 `context.marginSheet` 把组件与开合交过去。声明是纯数据，前后端都能引用；实现（`load()`）在 `web/contracts.ts`。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

export const WORKBENCH_MARGIN_SHEETS_POINT = "workbench.margin-sheets";

export const MarginSheetDeclarationSchema = Type.Object({}, {additionalProperties: false});

export type MarginSheetDeclaration = Static<typeof MarginSheetDeclarationSchema>;

const SHEET_ID = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/u;

/** 只看这一条声明本身；id 的前缀由内核按贡献点的 `idPrefix` 核对。 */
export function validateMarginSheetContribution(descriptor: ContributionDescriptor): string | null {
    if (descriptor.location !== "browser") return `${WORKBENCH_MARGIN_SHEETS_POINT} 只接受浏览器入口的贡献`;
    const id = descriptor.id;
    if (id.length > 128 || !SHEET_ID.test(id)) return `页边薄纸 id 必须是点分的小写段、至多 128 个字符：${id}`;
    return Value.Check(MarginSheetDeclarationSchema, descriptor.declaration) ? null : `页边薄纸 ${id} 的声明不合格：不收任何字段`;
}

/** `workbench.margin-sheets` 贡献点：插件与测试都用这一份定义。 */
export const marginSheetsPoint: ContributionPointDefinition = {id: WORKBENCH_MARGIN_SHEETS_POINT, implementation: "required", idPrefix: "plugin", validate: validateMarginSheetContribution};
