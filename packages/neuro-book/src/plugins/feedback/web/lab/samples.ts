/**
 * Lab 场景与窗口组件的 dom 测试共用的样例：一份四种题型各一道的问卷、一份答好的草稿、一份环境。形状是存在本机记录里、经 `state()`
 * 交给窗口的那样（`shared/contracts.ts` 的 `StoredSurvey`）。服务端测试的样例在 `testing/samples.ts`，它带着服务端的依赖，窗口这边
 * 不引。
 */

import type {Environment} from "@notnotype/nb-site-feedback-contract/constants";

import type {StoredSurvey} from "../../shared/contracts";
import type {Draft} from "../answers";

type SampleQuestion = StoredSurvey["questions"][number];

export const SAMPLE_GENRE = {id: "genre", kind: "single", prompt: "你主要写哪一类作品？", required: true, options: [{id: "long", label: "长篇"}, {id: "short", label: "短篇"}, {id: "script", label: "剧本"}, {id: "other", label: "其他"}]} satisfies SampleQuestion;
export const SAMPLE_FEATURES = {id: "features", kind: "multi", prompt: "最常用的功能有哪些？", required: false, maxChoices: 2, options: [{id: "outline", label: "大纲"}, {id: "canon", label: "设定"}, {id: "agent", label: "Agent 对话"}, {id: "plot", label: "剧情线"}]} satisfies SampleQuestion;
export const SAMPLE_OVERALL = {id: "overall", kind: "rating", prompt: "总的来说，用起来顺手吗？", required: true, lowLabel: "很不顺手", highLabel: "很顺手"} satisfies SampleQuestion;
export const SAMPLE_WISH = {id: "wish", kind: "text", prompt: "还希望它能做什么？", required: false, maxLength: 100} satisfies SampleQuestion;

export const SAMPLE_SURVEY: StoredSurvey = {
    id: "writing-habits-2026q4",
    title: "写作习惯调查",
    intro: "想知道你平时怎样用 NeuroBook 写作，大约两分钟。",
    closesAt: "2026-12-31T15:59:59.000Z",
    audience: {},
    questions: [SAMPLE_GENRE, SAMPLE_FEATURES, SAMPLE_OVERALL, SAMPLE_WISH],
};

export const SAMPLE_GENRE_ENGLISH = {id: "genre", kind: "single", prompt: "What do you mostly write?", required: true, options: [{id: "long", label: "Novels"}, {id: "short", label: "Short stories"}, {id: "script", label: "Scripts"}, {id: "other", label: "Something else"}]} satisfies SampleQuestion;
export const SAMPLE_WISH_ENGLISH = {id: "wish", kind: "text", prompt: "What else would you like it to do?", required: false, maxLength: 100} satisfies SampleQuestion;

/** 英文界面的场景用的同一份问卷（问卷的文字由官方站给，不随界面语言换；这里只是让英文场景看得出排版）。 */
export const SAMPLE_SURVEY_ENGLISH: StoredSurvey = {
    ...SAMPLE_SURVEY,
    title: "How you write",
    intro: "We would like to know how you write with NeuroBook. It takes about two minutes.",
    questions: [
        SAMPLE_GENRE_ENGLISH,
        {id: "features", kind: "multi", prompt: "Which features do you use most?", required: false, maxChoices: 2, options: [{id: "outline", label: "Outline"}, {id: "canon", label: "World notes"}, {id: "agent", label: "Agent chat"}, {id: "plot", label: "Plot lines"}]},
        {id: "overall", kind: "rating", prompt: "Overall, how easy is it to use?", required: true, lowLabel: "Very hard", highLabel: "Very easy"},
        SAMPLE_WISH_ENGLISH,
    ],
};

/** 四题都答了的草稿。写成具体的形状（不标成 `Draft`）：Lab 的场景输入要能看出它是 JSON。 */
export const SAMPLE_DRAFT = {genre: "long", features: ["outline", "agent"], overall: 4, wish: "希望大纲能和正文对照着看。"} satisfies Draft;

export const SAMPLE_ENVIRONMENT: Environment = {appVersion: "0.18.0", channel: "canary", form: "desktop", os: "windows", locale: "zh-CN"};
