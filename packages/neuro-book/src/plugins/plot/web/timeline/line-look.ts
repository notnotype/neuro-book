/** 世界线的种类在界面上的图标：文字之外再给一个形状，不靠颜色分（docs/specs/plot/timeline-worldlines-ui.md 输出 32）。 */

import type {WorldLineSummary} from "../beats/canon-bridge";

export const LINE_ICONS: Readonly<Record<"main" | WorldLineSummary["type"], string>> = {
    main: "i-lucide-git-commit-horizontal",
    rollback: "i-lucide-rewind",
    branch: "i-lucide-git-branch",
    dream: "i-lucide-moon",
    if: "i-lucide-split",
};
