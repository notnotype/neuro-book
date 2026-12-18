/**
 * 书架右上角账号头像位的贡献位（docs/specs/workbench/bookshelf.md 输出 1）：账号插件往这一格交头像与账号浮层。声明是纯数据，前后端都能
 * 引用；实现（`load()` 交回组件）是 `nbook/shared/component-slot` 的 `ComponentSlotImplementation`。书架插件不认识贡献方，依赖方向是
 * “贡献方 → 书架插件”；没有贡献时头像位是一枚不可点的占位。
 */

import {componentSlotPoint} from "nbook/shared/component-slot";

export const PROJECTS_ACCOUNT_POINT = "projects.account";

export const accountPoint = componentSlotPoint(PROJECTS_ACCOUNT_POINT);
