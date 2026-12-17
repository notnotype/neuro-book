/**
 * Cosmos 的两套配色：沙白纸墨（昼）与暖黑胶暗房（夜）。
 *
 * 只有这里写字面颜色。界面组件一律读变量；安全 HTML 沙箱是另一个文档、读不到宿主变量，
 * 所以 `shared/safe-html/sandbox.ts` 也从这里取值。
 *
 * 前半是 nb-ui 的配色变量（nb-ui 组件跟着换色），`--cosmos-*` 是本应用自己的角色。
 */

export type CosmosAppearance = "light" | "dark";

export const COSMOS_PALETTE: Readonly<Record<CosmosAppearance, Readonly<Record<string, string>>>> = {
    light: {
        "--color-scheme": "light",
        "--bg-main": "#fbf9f5",
        "--bg-panel": "#ffffff",
        "--bg-sidebar": "#f6f4ef",
        "--bg-subtle": "#f2efe9",
        "--bg-input": "#ffffff",
        "--bg-hover": "#eae5dc",
        "--text-main": "#1c1b18",
        "--text-secondary": "#555148",
        "--text-muted": "#716b61",
        "--text-inverse": "#faf8f4",
        "--border-color": "rgba(28, 27, 24, 0.12)",
        "--border-strong": "rgba(28, 27, 24, 0.18)",
        "--border-accent": "rgba(30, 77, 59, 0.34)",
        "--accent-main": "#1e4d3b",
        "--accent-bg": "rgba(30, 77, 59, 0.085)",
        "--accent-text": "#1e4d3b",
        "--selection-bg": "rgba(30, 77, 59, 0.2)",
        "--status-success": "#1e6b4b",
        "--status-success-bg": "rgba(30, 107, 75, 0.1)",
        "--status-warning": "#b4532a",
        "--status-warning-bg": "rgba(180, 83, 42, 0.095)",
        "--shadow-color": "#2a2418",
        "--shadow-panel": "0 1px 2px rgba(28, 24, 16, 0.05), 0 10px 28px rgba(28, 24, 16, 0.07)",
        "--overlay-bg": "rgba(24, 22, 18, 0.34)",
        "--cosmos-clay": "#a34a24",
        "--cosmos-clay-bg": "rgba(180, 83, 42, 0.095)",
        "--cosmos-line": "rgba(28, 27, 24, 0.075)",
        "--cosmos-inset-deep": "#eae5dc",
        "--cosmos-glass": "rgba(255, 255, 255, 0.86)",
        "--cosmos-glass-strong": "rgba(252, 250, 246, 0.95)",
        "--cosmos-skeleton": "#ece8df",
        "--cosmos-skeleton-shine": "#f7f4ee",
        "--cosmos-lift": "0 2px 6px rgba(28, 24, 16, 0.06), 0 18px 44px rgba(28, 24, 16, 0.12)",
    },
    dark: {
        "--color-scheme": "dark",
        "--bg-main": "#181614",
        "--bg-panel": "#211e1b",
        "--bg-sidebar": "#121110",
        "--bg-subtle": "#2a2622",
        "--bg-input": "#2a2622",
        "--bg-hover": "#322d28",
        "--text-main": "#f2eee6",
        "--text-secondary": "#b9b2a5",
        "--text-muted": "#9b9489",
        "--text-inverse": "#141210",
        "--border-color": "rgba(242, 238, 230, 0.13)",
        "--border-strong": "rgba(242, 238, 230, 0.2)",
        "--border-accent": "rgba(90, 180, 144, 0.4)",
        "--accent-main": "#5ab490",
        "--accent-bg": "rgba(90, 180, 144, 0.14)",
        "--accent-text": "#6ec4a1",
        "--selection-bg": "rgba(90, 180, 144, 0.3)",
        "--status-success": "#5ab490",
        "--status-success-bg": "rgba(90, 180, 144, 0.14)",
        "--status-warning": "#df8359",
        "--status-warning-bg": "rgba(223, 131, 89, 0.15)",
        "--shadow-color": "#000000",
        "--shadow-panel": "0 1px 2px rgba(0, 0, 0, 0.4), 0 12px 32px rgba(0, 0, 0, 0.36)",
        "--overlay-bg": "rgba(6, 5, 4, 0.58)",
        "--cosmos-clay": "#df8359",
        "--cosmos-clay-bg": "rgba(223, 131, 89, 0.15)",
        "--cosmos-line": "rgba(242, 238, 230, 0.085)",
        "--cosmos-inset-deep": "#322d28",
        "--cosmos-glass": "rgba(33, 30, 27, 0.86)",
        "--cosmos-glass-strong": "rgba(36, 32, 29, 0.96)",
        "--cosmos-skeleton": "#2a2622",
        "--cosmos-skeleton-shine": "#36312c",
        "--cosmos-lift": "0 2px 6px rgba(0, 0, 0, 0.5), 0 20px 48px rgba(0, 0, 0, 0.5)",
    },
};

/** 不随昼夜变的尺寸角色。 */
export const COSMOS_SHAPE: Readonly<Record<string, string>> = {
    "--cosmos-radius-card": "16px",
    "--cosmos-radius-hero": "20px",
    "--cosmos-radius-sheet": "22px",
    "--radius-dialog": "20px",
};
