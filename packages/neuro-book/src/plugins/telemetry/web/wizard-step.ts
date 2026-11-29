/**
 * 首次启动向导里“发送哪些数据”这一步的数据（docs/specs/telemetry/client.md 输出 3，runtime/desktop-shell.md 输出 34）：两个开关显示
 * 什么、按“下一步”时写什么。画面是 `components/TelemetryWizardStep.vue`，向导（`nbook.desktop`）经具名插槽放进去，只管前后与时机。
 *
 * 开关拨了只改这里的在途值，不写设置：写入只在按“下一步”时（`commit`），与告知记录一起交给服务端的 `finishNotice`。在途值没拨过的
 * 那一项显示设置此刻的有效值。基础统计关着时使用统计显示为关、停用（关卡同样不发，client.md 输出 5），按“下一步”写的就是显示的值。
 */

import {computed, defineComponent, h, reactive} from "vue";
import type {Component, ComputedRef} from "vue";

import type {RemoteUse} from "@notnotype/nb-runtime/remote";

import type {SettingsService} from "nbook/shared/settings";

import {telemetryContract, telemetrySettings} from "../shared/contracts";
import type {TelemetryWizardStep, WizardStepCommit} from "../shared/contracts";

export interface WizardStepView {
    readonly basic: boolean;
    readonly usage: boolean;
}

export interface WizardStepModel extends TelemetryWizardStep {
    readonly view: ComputedRef<WizardStepView>;
    set(name: "basic" | "usage", value: boolean): void;
}

export interface WizardStepOptions {
    readonly settings: SettingsService;
    readonly remote: RemoteUse<typeof telemetryContract>;
    /** 组件按需加载：入口在 `load()` 里动态导入 `.vue`（bun 的合同测试不能加载它）；测试直接给组件。 */
    readonly component: () => Promise<Component>;
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/**
 * `finishNotice` 的失败码到状态行的原因；别的码（`choices-missing` 与其余路由层失败）不说具体原因。`record-unwritable` 时两个设置已经
 * 写下（服务端先写设置、后写记录），状态行不说“没有保存”。
 */
function causeOf(code: string): Extract<WizardStepCommit, {ok: false}>["cause"] {
    switch (code) {
        case "settings-unwritable":
            return "write-failed";
        case "record-unwritable":
            return "record-failed";
        case "unavailable":
            return "unavailable";
        default:
            return null;
    }
}

export function createWizardStep(options: WizardStepOptions): WizardStepModel {
    const {settings, remote} = options;
    const pending = reactive<{basic: boolean | null; usage: boolean | null}>({basic: null, usage: null});
    const view = computed((): WizardStepView => {
        const basic = pending.basic ?? settings.get(telemetrySettings.settings.basic);
        return {basic, usage: basic && (pending.usage ?? settings.get(telemetrySettings.settings.usage))};
    });
    return {
        view,
        set(name, value) {
            pending[name] = value;
        },
        reset() {
            pending.basic = null;
            pending.usage = null;
        },
        async load() {
            const Step = await options.component();
            return defineComponent({
                name: "TelemetryWizardStepHost",
                setup: () => () => h(Step, {
                    basic: view.value.basic,
                    usage: view.value.usage,
                    "onUpdate:basic": (value: boolean) => (pending.basic = value),
                    "onUpdate:usage": (value: boolean) => (pending.usage = value),
                }),
            });
        },
        // 连点“下一步”由向导的宿主挡住（第一次结算之前不再调），这里不另防。
        async commit(): Promise<WizardStepCommit> {
            const {basic, usage} = view.value;
            const result = await remote.finishNotice({where: "wizard", basic, usage});
            if (result.ok) {
                // 写下之后设置就是这两个值，在途值不再需要；命令重开向导时从设置读。
                pending.basic = null;
                pending.usage = null;
                return {ok: true};
            }
            // 遥测自己的诊断用 `warn`、不带错误码（`data.code` 会被本机统计记成错误码）：失败码放在 `failure` 里。
            options.report("telemetry.wizard-notice-failed", "the choices of the first-run wizard were not saved", {failure: result.code});
            return {ok: false, cause: causeOf(result.code)};
        },
    };
}
