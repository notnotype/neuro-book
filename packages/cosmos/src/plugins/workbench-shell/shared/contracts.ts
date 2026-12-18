/**
 * `cosmos.workbench-shell` 公开合同：
 * - 浏览器根界面服务键 `cosmosWorkbenchRootKey`；
 * - 可插拔首页信息流贡献点 `cosmos.feed-layouts`（`FeedLayoutRegistration`）；
 * - 远程合同 `cosmos.workbench-shell/shell`（后端没装采集与整理插件时给界面用的示例数据）。
 */

import type {Component} from "vue";
import {Type} from "typebox";

import type {ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import type {FeedbackScope} from "cosmos/plugins/digest/shared/contracts";
import {SamplePayloadSchema} from "./dto";
import type {FeedCard, VocabReviewChoice, VocabTodayView} from "./dto";

export const FEED_LAYOUTS_POINT = "cosmos.feed-layouts";

export const feedLayoutsPoint: ContributionPointDefinition = {
    id: FEED_LAYOUTS_POINT,
    implementation: "required",
    schema: Type.Object({
        label: Type.String({minLength: 1}),
        description: Type.Optional(Type.String()),
        order: Type.Optional(Type.Number()),
    }),
};

/**
 * 首页布局组件收到的入参。布局只负责排版：数据从这里来，动作一律经 `FeedLayoutEmits` 交回壳层。
 */
export interface FeedLayoutProps {
    /** 当前频道里要排的卡片，已按得分排好、去掉了被“少看”收起的。 */
    readonly cards: ReadonlyArray<FeedCard>;
    /** 全部频道的卡片，给“今日脉络”这类不随频道变的区块。 */
    readonly allCards: ReadonlyArray<FeedCard>;
    readonly channel: "all" | FeedCard["kind"];
    readonly vocab: VocabTodayView | null;
    readonly vocabIndex: number;
    readonly vocabFlipped: boolean;
    readonly vocabSaved: string;
    readonly vocabBusy: boolean;
    /** 能不能对这张卡片记“多看、少看”。 */
    readonly canRate: (card: FeedCard) => boolean;
}

export type FeedLayoutEmits = {
    /** `origin` 是触发卡片在视口里的位置，精读弹层从这里展开。 */
    open: [card: FeedCard, origin: {left: number; top: number; width: number; height: number} | null];
    mute: [card: FeedCard];
    boost: [card: FeedCard];
    /** 透明理由调教弹层发出的多维度反馈（主题 / 作者 / 来源）。 */
    tune: [payload: {readonly card: FeedCard; readonly signal: "more" | "less"; readonly scope: FeedbackScope; readonly targetValue?: string}];
    /** 一键把主题写入 memory/PROFILE.md 关注领域。 */
    addProfileTopic: [topic: string];
    /** 列表渲染出的文章条目曝光上报。 */
    impressions: [itemIds: string[]];
    vocabFlip: [flipped: boolean];
    vocabNext: [];
    vocabReview: [choice: VocabReviewChoice];
    /** 今天的词没取到时再取一次。 */
    vocabReload: [];
};

/** 首页信息流布局注册合同：未来插件可通过 `cosmos.feed-layouts` 注册多套首页布局。 */
export interface FeedLayoutRegistration {
    readonly id: string;
    readonly label: string;
    readonly description: string;
    readonly order: number;
    readonly component: Component;
}

export interface WorkbenchRoot {
    readonly component: Component;
    readonly props: Record<string, unknown>;
}

export const cosmosWorkbenchRootKey: ServiceKey<WorkbenchRoot> = defineServiceKey<WorkbenchRoot>("cosmos.workbench-shell/root");

export const cosmosWorkbenchContract = defineRemoteService({
    id: "cosmos.workbench-shell/shell",
    version: 2,
    provider: "server",
    callers: ["browser"],
    methods: {
        getSample: {
            effect: "read",
            input: Type.Object({
                mode: Type.Optional(Type.Union([Type.Literal("sample"), Type.Literal("empty"), Type.Literal("degraded")])),
            }),
            output: SamplePayloadSchema,
            errors: {},
        },
    },
});
