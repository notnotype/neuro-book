import type {PercentBox} from "../../core/annotations.js";

/**
 * 声明式零切图局部放大（`data-nbdev-crop="x,y,w,h"`，t29 第 2 批）与 Agent 标注自动局部裁切几何计算。
 *
 * 写板人只需在普通 `<img>` 上标 `data-nbdev-crop="0,0,100,14"`，平台自动套入裁切视口按真实自然宽高比 1:1 放大展示，
 * 点局部图直接打开整屏原图，既不往 Git 切几十张小图，也不破坏旧板排版。
 */

const CROP_STYLE = `
.nbdev-crop-viewport {
    position: relative;
    display: block;
    width: 100%;
    overflow: hidden;
    background: var(--bg-subtle, #f1ede4);
    line-height: 0;
    cursor: zoom-in;
    border-radius: var(--radius-control, 8px);
}
:root[data-nb-appearance="dark"] .nbdev-crop-viewport {
    background: var(--bg-subtle, #221f1c);
}
.nbdev-crop-viewport:focus-visible {
    outline: 2px solid var(--accent-main, #2b5f7e);
    outline-offset: 2px;
}
.nbdev-crop-canvas {
    position: absolute;
    pointer-events: none;
}
.nbdev-crop-canvas > img {
    display: block;
    width: 100%;
    height: 100%;
    max-width: none;
    user-select: none;
    pointer-events: auto;
    cursor: zoom-in;
}
figure[data-nbdev-crop-figure="true"] {
    margin: 0;
    border-radius: var(--radius-panel, 12px);
    border: 1px solid var(--border-color, #dcd6ca);
    background: var(--bg-panel, #fdfbf7);
    overflow: hidden;
    display: flex;
    flex-direction: column;
}
:root[data-nb-appearance="dark"] figure[data-nbdev-crop-figure="true"] {
    border-color: var(--border-color, #38332d);
    background: var(--bg-panel, #26231f);
}
figure[data-nbdev-crop-figure="true"] > figcaption {
    padding: 6px 10px;
    background: var(--bg-sidebar, #f5f2eb);
    border-bottom: 1px solid var(--divider, rgba(31, 29, 26, 0.09));
    font: 600 12px/1.35 var(--font-ui, -apple-system, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif);
    color: var(--text-secondary, #4d4942);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
:root[data-nb-appearance="dark"] figure[data-nbdev-crop-figure="true"] > figcaption {
    background: var(--bg-sidebar, #201d1a);
    border-bottom-color: var(--divider, rgba(237, 231, 220, 0.09));
    color: var(--text-secondary, #c2bab0);
}
figure[data-nbdev-crop-figure="true"] > .nbdev-crop-viewport {
    border-radius: 0;
}
[data-nbdev-compare][data-nbdev-compare-grid="true"] {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    align-items: start;
}
@media (max-width: 779px) {
    [data-nbdev-compare][data-nbdev-compare-grid="true"] {
        grid-template-columns: minmax(0, 1fr);
    }
}
`;

/** 解析 `data-nbdev-crop="x,y,w,h"`（四个 0..100 百分比数值）；格式或边界不合法返回 null。 */
export function parseCropSpec(raw: string | null | undefined): PercentBox | null {
    if (typeof raw !== "string") return null;
    const parts = raw.split(",").map((part) => Number(part.trim()));
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
    const [x, y, w, h] = parts as [number, number, number, number];
    if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 100.01 || y + h > 100.01) return null;
    const cw = Math.max(0.5, Math.min(100, w));
    const ch = Math.max(0.5, Math.min(100, h));
    return {
        x: Math.max(0, Math.min(100 - cw, x)),
        y: Math.max(0, Math.min(100 - ch, y)),
        w: cw,
        h: ch,
    };
}

/**
 * 为一条 Agent 标注框算出带上下文留白的局部裁切视口：
 * 既避免把极小标点拉得发糊，又不截断纵向很高的整栏标注，并保证截图正文在 1440px 下 ≥ 11px 清晰可读。
 */
export function computeMarkCropBox(box: PercentBox): PercentBox {
    const padX = Math.max(8, box.w * 0.35);
    const padY = Math.max(5, box.h * 0.5);
    const dx = Math.min(100, Math.max(46, box.w + padX * 2));
    const dy = Math.min(100, Math.max(box.h, Math.min(48, Math.max(18, box.h + padY * 2))));
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const x = Math.max(0, Math.min(100 - dx, cx - dx / 2));
    const y = Math.max(0, Math.min(100 - dy, cy - dy / 2));
    const round2 = (n: number) => Math.round(n * 100) / 100;
    return {x: round2(x), y: round2(y), w: round2(dx), h: round2(dy)};
}

/** 按图片真实自然宽高比（未载入时暂按 16:10，载入后自动重算）设定裁切视口的纵横比与内部定位。 */
export function applyCropGeometry(viewport: HTMLElement, canvas: HTMLElement, img: HTMLImageElement, crop: PercentBox): void {
    const update = () => {
        const natW = img.naturalWidth > 0 ? img.naturalWidth : 1600;
        const natH = img.naturalHeight > 0 ? img.naturalHeight : 1000;
        const aspect = (natW * crop.w) / (natH * crop.h);
        viewport.style.aspectRatio = aspect.toFixed(4);
        canvas.style.width = `${(10000 / crop.w).toFixed(4)}%`;
        canvas.style.height = `${(10000 / crop.h).toFixed(4)}%`;
        canvas.style.left = `${((-crop.x * 100) / crop.w).toFixed(4)}%`;
        canvas.style.top = `${((-crop.y * 100) / crop.h).toFixed(4)}%`;
    };
    update();
    if (!img.complete || img.naturalWidth === 0) {
        img.addEventListener("load", update, {once: true});
    }
}

export function injectCropStyles(): void {
    if (document.querySelector("style[data-nbdev-crop-style]")) return;
    const style = document.createElement("style");
    style.setAttribute("data-nbdev-crop-style", "true");
    style.textContent = CROP_STYLE;
    (document.head ?? document.documentElement).append(style);
}

/** 扫描并挂载页面里所有声明了 `data-nbdev-crop` 的普通 `<img>`，不动未声明该属性的旧板图片。 */
export function mountDeclarativeCrops(): void {
    const imgs = [...document.querySelectorAll<HTMLImageElement>("img[data-nbdev-crop]")];
    if (imgs.length === 0) return;
    injectCropStyles();
    for (const img of imgs) {
        if (img.getAttribute("data-nbdev-crop-mounted") === "true") continue;
        const spec = parseCropSpec(img.getAttribute("data-nbdev-crop"));
        if (!spec) continue;
        const parent = img.parentElement;
        if (!parent) continue;

        img.setAttribute("data-nbdev-crop-mounted", "true");
        const viewport = document.createElement("div");
        viewport.className = "nbdev-crop-viewport";
        viewport.setAttribute("data-nbdev-crop-viewport", "true");
        viewport.tabIndex = 0;
        viewport.setAttribute("role", "button");
        viewport.setAttribute("aria-haspopup", "dialog");
        const label = img.getAttribute("alt")?.trim() || img.closest("figure")?.querySelector("figcaption")?.textContent?.trim() || "图片";
        viewport.setAttribute("aria-label", `点击查看整屏原图：${label}`);

        const canvas = document.createElement("div");
        canvas.className = "nbdev-crop-canvas";

        parent.insertBefore(viewport, img);
        canvas.append(img);
        viewport.append(canvas);
        // 视口本身已承担键盘焦点，避免 Tab 在视口与内部 img 上落两次。
        img.tabIndex = -1;
        applyCropGeometry(viewport, canvas, img, spec);

        const fig = viewport.closest("figure");
        if (fig && fig.parentElement) {
            fig.setAttribute("data-nbdev-crop-figure", "true");
            const compare = fig.closest<HTMLElement>("[data-nbdev-compare]");
            if (compare) compare.setAttribute("data-nbdev-compare-grid", "true");
        }
    }
}
