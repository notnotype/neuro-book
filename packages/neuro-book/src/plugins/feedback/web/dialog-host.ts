/**
 * 作答对话框的两处宿主共用的部分（计划 3.6“对话框的宿主”）：工作台页的浮层（`invite.ts`，邀请的“参加”）与设置窗口“问卷”页
 * （`settings-page.ts`，问卷行的“参加”）各挂一份 `SurveyDialog.vue`，各自一份“当前作答中的问卷”，只在这个窗口里，不跨窗口。
 *
 * 环境在打开时取一次（surveys.md 输出 8）：作答期间换了界面语言，原文里的仍是打开时的那份。问卷在对话框的关闭过渡走完（`closed`）
 * 之后才清掉：过渡期间对话框还在画它。
 *
 * 这个文件在后端的类型检查范围里，没有 DOM 类型；`.vue` 由调用方在 `load()` 里动态导入后交进来。
 */

import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {h, ref, shallowRef} from "vue";
import type {Component, Ref, VNode} from "vue";

import type {feedbackContract, StoredSurvey, SubmitOutcome} from "../shared/contracts";

export type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export interface SurveyDialogSlot {
    readonly open: Readonly<Ref<boolean>>;
    readonly survey: Readonly<Ref<StoredSurvey | null>>;
    /** 打开对话框作答这一份；已开着另一份时换成这一份（对话框随之从空白的作答一步开始）。 */
    show(survey: StoredSurvey): void;
    /** 画对话框；在宿主组件的渲染函数里调，读到的几个 ref 随之成为依赖。 */
    render(dialog: Component): VNode;
}

export function createSurveyDialogSlot(input: {
    readonly remote: RemoteUse<typeof feedbackContract>;
    /** 此刻窗口的环境（`environment.ts` 的 `windowEnvironment`）。 */
    readonly environment: () => Environment;
    readonly warn: Warn;
}): SurveyDialogSlot {
    const open = ref(false);
    const survey = shallowRef<StoredSurvey | null>(null);
    const environment = shallowRef<Environment | null>(null);

    /**
     * 交出原文、回结果。远程调用本身失败（断开、超时、入口停止）时对话框写“提交失败”，可以重新作答再交。对话框只在有问卷时走到提交，
     * 问卷要到关闭过渡之后才清掉，所以这里总读得到它。
     */
    const submit = async (rawBody: string): Promise<SubmitOutcome> => {
        const current = survey.value;
        if (current === null) return "failed";
        const result = await input.remote.submit({surveyId: current.id, rawBody});
        if (result.ok) return result.value.outcome;
        input.warn("feedback.submit-unreachable", "the window could not hand the response to the server", {failure: result.code});
        return "failed";
    };

    return {
        open,
        survey,
        show(next) {
            environment.value = input.environment();
            survey.value = next;
            open.value = true;
        },
        render(dialog) {
            return h(dialog, {
                open: open.value,
                survey: survey.value,
                environment: environment.value ?? input.environment(),
                submit,
                "onUpdate:open": (value: boolean) => {
                    open.value = value;
                },
                onClosed: () => {
                    if (!open.value) survey.value = null;
                },
                // `submit` 按约定不 reject；真 reject 了（编程错误）对话框已写“提交失败”，这里留下诊断。
                onSubmitError: (error: unknown) => {
                    input.warn("feedback.submit-threw", "handing the response to the server threw", {error: error instanceof Error ? error.message : String(error)});
                },
            });
        },
    };
}
