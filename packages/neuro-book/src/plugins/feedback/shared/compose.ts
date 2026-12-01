/**
 * 组出将要发送的答卷原文（surveys.md 输出 8、9）：作答对话框显示它，提交时原样交给服务端入口；服务端入口核对后补上答卷编号再存、
 * 再发。所以除答卷编号外，对话框里看到的与实际请求体逐字段相同。
 *
 * 紧凑的 JSON（protocol 输出 10：不缩进、不把字符转义成 `\uXXXX`，`JSON.stringify` 的缺省就是这样），键的先后固定为 `surveyId`、
 * `answers`、`environment`；答案按问卷里题目的先后，没答的题不出现。不勾“附上应用版本与环境”时没有 `environment`。纯函数。
 */

import type {Answer, Environment, Survey} from "@notnotype/nb-site-feedback-contract/constants";

export interface ComposeInput {
    readonly survey: Pick<Survey, "id" | "questions">;
    /** 按题 id；没答的题不给或给 undefined。 */
    readonly answers: Readonly<Record<string, Answer | undefined>>;
    /** 勾上“附上应用版本与环境”时给此刻的取值，不勾时为 null。 */
    readonly environment: Environment | null;
}

export function composeResponse(input: ComposeInput): string {
    const answers: Record<string, Answer> = {};
    for (const question of input.survey.questions) {
        const answer = Object.hasOwn(input.answers, question.id) ? input.answers[question.id] : undefined;
        if (answer !== undefined) answers[question.id] = answer;
    }
    const body = input.environment === null
        ? {surveyId: input.survey.id, answers}
        : {surveyId: input.survey.id, answers, environment: environmentInOrder(input.environment)};
    return JSON.stringify(body);
}

/** 环境的五项按 protocol 答卷表的先后写出，不随调用方对象的键序变。 */
function environmentInOrder(environment: Environment): Environment {
    return {appVersion: environment.appVersion, channel: environment.channel, form: environment.form, os: environment.os, locale: environment.locale};
}
