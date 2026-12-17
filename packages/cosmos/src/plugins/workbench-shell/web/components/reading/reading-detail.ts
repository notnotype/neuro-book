/** 精读弹层里正在看的内容：按卡片类型向数据来源取详情。 */

import type {BriefView, DeepReadView, FeedCard, TopicView} from "cosmos/plugins/workbench-shell/shared/dto";

import type {CosmosDataSource} from "../../data/source";

export type ReadingDetail =
    | {readonly kind: "deep_article"; readonly view: DeepReadView}
    | {readonly kind: "interactive_brief"; readonly view: BriefView}
    | {readonly kind: "qq_topic"; readonly view: TopicView}
    | {readonly kind: "vocab_app"};

export async function loadReadingDetail(source: CosmosDataSource, card: FeedCard): Promise<ReadingDetail> {
    switch (card.kind) {
        case "deep_article":
            return {kind: card.kind, view: await source.article(card.itemId)};
        case "interactive_brief":
            return {kind: card.kind, view: await source.brief(card.briefId)};
        case "qq_topic":
            return {kind: card.kind, view: await source.topic(card.storyId)};
        case "vocab_app":
            return {kind: card.kind};
    }
}
