/**
 * 工作台账号头像位的贡献位（docs/specs/ui/workbench-shell.md 输出 40、46）：账号插件往这一格交头像与账号浮层（场景模式画在
 * 标题栏最右边，IDE 模式画在活动栏底部，同一屏不重复出现）。声明是纯数据，前后端都能引用；实现（`load()` 交回组件）是
 * `nbook/shared/component-slot` 的 `ComponentSlotImplementation`。工作台不认识贡献方，依赖方向是“贡献方 → 工作台”；
 * 没有贡献或组件加载失败时，标题栏与活动栏照常，只是没有头像。
 */

import {componentSlotPoint} from "nbook/shared/component-slot";

export const WORKBENCH_ACCOUNT_POINT = "workbench.account";

export const accountPoint = componentSlotPoint(WORKBENCH_ACCOUNT_POINT);
