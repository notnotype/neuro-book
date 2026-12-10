/**
 * e2e 探针服务端装配问卷插件的办法（docs/specs/feedback/surveys.md 验收 2）：产品装配（`src/server/plugins.ts`）不读环境变量，发行标记是
 * 打包时定下的常量、收件地址是写死的；探针服务端（`src/server/testing/fixture-entry.ts`）是只由测试启动的入口，环境变量
 * `NBOOK_TEST_FEEDBACK_ORIGIN` 有值时用它换掉问卷的产品定义：发行构建为真、收件地址是它给的（测试进程里起的真实反馈模块）。
 *
 * 自动取清单要等启动后随机 1 到 10 分钟，e2e 等不起：随机数的前两次取值固定为 0.5（启动时问题报告的发送器先取一次算它的发送延迟，
 * 自动取清单再取一次，得到固定的 330 秒），时钟只把这一个计时缩成 20 毫秒；别的计时（重发的退避、满 7 天）照常。之后的随机数
 * （答卷编号）取系统的密码学随机源。启动时谁先取随机数变了，要同步改 `FIXED_DRAWS`。
 *
 * 只由测试使用，不含断言。
 */

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {AUTO_DELAY_MIN_MS, AUTO_DELAY_SPAN_MS} from "../backend/fetcher";
import {createFeedbackBackendPlugin} from "../backend/plugin";
import {systemRandom} from "../backend/sender";

/** 给了收件地址的环境变量名；没有或为空串时探针服务端用问卷的产品定义。 */
export const FEEDBACK_PROBE_ORIGIN_ENV = "NBOOK_TEST_FEEDBACK_ORIGIN";

const FIRST_RANDOM = 0.5;
/** 取固定值的次数：发送器、自动取清单各取一次。 */
const FIXED_DRAWS = 2;
/** 随机数取 `FIRST_RANDOM` 时自动取清单的延迟。 */
const AUTO_DELAY_MS = AUTO_DELAY_MIN_MS + Math.floor(FIRST_RANDOM * AUTO_DELAY_SPAN_MS);
/** 缩短之后的延迟：留够插件激活完、窗口连上的时间之外不再多等。 */
const AUTO_DELAY_SHORT_MS = 20;

export function feedbackProbePlugin(env: Readonly<Record<string, string | undefined>>): PluginDefinition | null {
    const origin = env[FEEDBACK_PROBE_ORIGIN_ENV];
    if (origin === undefined || origin === "") return null;
    let drawn = 0;
    const clock: RuntimeClock = {
        now: () => systemClock.now(),
        schedule: (callback, ms) => systemClock.schedule(callback, ms === AUTO_DELAY_MS ? AUTO_DELAY_SHORT_MS : ms),
    };
    return createFeedbackBackendPlugin({
        release: true,
        origin,
        random: () => {
            if (drawn >= FIXED_DRAWS) return systemRandom();
            drawn += 1;
            return FIRST_RANDOM;
        },
        clock,
    });
}
