import type {MarketCategoryId} from "@notnotype/nb-site-market-contract/constants";

/** 分类的图标（Lucide）：分类表本身（`MARKET_CATEGORIES`）只有名字与说明，图标是网页自己的选择。 */
export const CATEGORY_ICON: Readonly<Record<MarketCategoryId, string>> = {
    writing: "i-lucide-pen-line",
    review: "i-lucide-spell-check",
    worldbuilding: "i-lucide-globe",
    plotting: "i-lucide-git-branch",
    research: "i-lucide-book-open-text",
    translation: "i-lucide-languages",
    agents: "i-lucide-bot",
    models: "i-lucide-cpu",
    media: "i-lucide-image",
    "import-export": "i-lucide-arrow-down-up",
    appearance: "i-lucide-palette",
    productivity: "i-lucide-timer",
    integrations: "i-lucide-plug",
    other: "i-lucide-ellipsis",
};
