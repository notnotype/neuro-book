/**
 * 向导“登录 NeuroBook”一步的贡献位（docs/specs/onboarding/first-run.md）：账号插件往这一步交一块登录面板。声明是纯数据，前后端都能引用；
 * 实现是 `nbook/shared/component-slot` 的 `ComponentSlotImplementation`。向导不认识贡献方，依赖方向是“贡献方 → 向导”；没有贡献时这一步
 * 只剩“这个版本没有开放账号登录”的一句话，仍可跳过。
 */

import {componentSlotPoint} from "nbook/shared/component-slot";

export const ONBOARDING_ACCOUNT_POINT = "onboarding.account-step";

export const accountStepPoint = componentSlotPoint(ONBOARDING_ACCOUNT_POINT);
