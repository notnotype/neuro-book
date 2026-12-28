#!/usr/bin/env node
/**
 * 通用页面布局检查脚本（design-review / house-style 交稿前自检）：
 *
 * 1. clipped-card-border：用边框或外阴影画边的卡片，有没有哪条边被外层（overflow: hidden / clip / 滚动容器边界）裁掉。
 * 2. form-control-misalignment：同一张表单里，输入框和下拉的左右两端有没有未对齐。
 * 3. switch-sibling-shift：横排标签、筛选或单选切换逐个点过去，旁边每一项的宽度和相对位置有没有挪位（> 0.5px）。
 *
 * 由 Node 运行（Bun 下 Playwright 连接 Chrome 握手会超时）：
 *   node .agents/skills/design-review/scripts/check-ui-layout.mjs --url <页面地址> [选项]
 *
 * 退出码：0 干净；1 检出问题；2 参数或页面加载失败。
 */

import {createRequire} from "node:module";
import {dirname, resolve} from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";

const USAGE = `用法：node .agents/skills/design-review/scripts/check-ui-layout.mjs --url <地址> [选项]

  --url <地址>                 目标页面地址（http/https/file），必填
  --path <路径>                同源相对路径，拼在 --url 上
  --click <选择器>             点击首个可见匹配元素；可重复，与 --wait-for 按顺序执行
  --wait-for <选择器>          等待首个可见匹配元素；可重复
  --scope <选择器>             仅检查该容器内部（默认整页可见区域）
  --window <宽x高>             浏览器窗口尺寸，默认 1440x900
  --theme light|dark           模拟 prefers-color-scheme
  --timeout <秒>               每步等待上限，默认 45
  --browser-executable <路径>  指定浏览器可执行文件（默认本机 Chrome）
  --skip-switch-check          跳过“切换挪位”点击检查（仅测只读几何）
  --json                       输出 JSON 报告
  --help                       显示本说明

退出码：0 干净；1 检出布局问题；2 参数错误或运行失败`;

const RENDERED_SELECTOR = '[data-window-state="ready"][data-rpc-state="online"][data-page-rendered]';

function loadPlaywright() {
    const here = dirname(fileURLToPath(import.meta.url));
    const candidates = [
        resolve(here, "../../../../package.json"),
        resolve(process.cwd(), "package.json"),
        import.meta.url,
    ];
    for (const base of candidates) {
        try {
            const req = createRequire(base);
            try {
                return req("playwright-core");
            } catch {
                return req("@playwright/test");
            }
        } catch {
            // 尝试下一处 node_modules
        }
    }
    throw new Error("找不到 playwright-core 或 @playwright/test，请在仓库根目录安装依赖后再运行。");
}

function parseArgs(argv) {
    let url = null;
    let path = null;
    const steps = [];
    let scope = null;
    let width = 1440;
    let height = 900;
    let theme = null;
    let timeoutMs = 45_000;
    let browserExecutable = null;
    let skipSwitchCheck = false;
    let json = false;

    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === "--help" || arg === "-h") return null;
        if (arg === "--json") {
            json = true;
            continue;
        }
        if (arg === "--skip-switch-check") {
            skipSwitchCheck = true;
            continue;
        }
        const val = argv[i + 1];
        if (val === undefined || val.startsWith("--")) {
            throw new Error(`参数 ${arg} 缺少取值\n\n${USAGE}`);
        }
        i += 1;
        switch (arg) {
            case "--url":
                url = val;
                break;
            case "--path":
                path = val;
                break;
            case "--click":
                steps.push({kind: "click", selector: val});
                break;
            case "--wait-for":
                steps.push({kind: "wait-for", selector: val});
                break;
            case "--scope":
                scope = val;
                break;
            case "--window": {
                const match = /^(\d+)x(\d+)$/u.exec(val);
                if (!match) throw new Error(`--window 需要 宽x高，收到：${val}`);
                width = Number(match[1]);
                height = Number(match[2]);
                break;
            }
            case "--theme":
                if (val !== "light" && val !== "dark") throw new Error(`--theme 只能是 light 或 dark，收到：${val}`);
                theme = val;
                break;
            case "--timeout": {
                const sec = Number(val);
                if (!Number.isFinite(sec) || sec <= 0) throw new Error(`--timeout 需要正数，收到：${val}`);
                timeoutMs = sec * 1000;
                break;
            }
            case "--browser-executable":
                browserExecutable = val;
                break;
            default:
                throw new Error(`未知参数：${arg}\n\n${USAGE}`);
        }
    }

    if (!url) throw new Error(`缺少 --url\n\n${USAGE}`);
    const targetUrl = path ? new URL(path, url).href : new URL(url).href;
    return {targetUrl, steps, scope, width, height, theme, timeoutMs, browserExecutable, skipSwitchCheck, json};
}

async function waitSettled(page, timeoutMs) {
    await page.evaluate(async (limitMs) => {
        const deadline = performance.now() + limitMs;
        if (document.fonts && document.fonts.ready) {
            await Promise.race([
                document.fonts.ready,
                new Promise((r) => setTimeout(r, Math.min(3000, limitMs))),
            ]);
        }
        const waitFrame = () => new Promise((r) => requestAnimationFrame(r));
        let idle = 0;
        while (performance.now() < deadline && idle < 2) {
            await waitFrame();
            const runningFinite = typeof document.getAnimations === "function"
                ? document.getAnimations().some((anim) => {
                    if (anim.playState !== "running") return false;
                    const timing = anim.effect && typeof anim.effect.getTiming === "function" ? anim.effect.getTiming() : null;
                    return timing !== null && Number.isFinite(timing.iterations) && Number(timing.duration) > 0;
                })
                : false;
            idle = runningFinite ? 0 : idle + 1;
        }
    }, Math.min(timeoutMs, 8000));
}

async function waitForPageReady(page, timeoutMs) {
    const kind = await page.evaluate(() => {
        if (window.__nbLab !== undefined || location.pathname.startsWith("/lab")) return "lab";
        if (document.querySelector("[data-window-state]") !== null) return "nb-app";
        return "generic";
    });
    if (kind === "lab") {
        await page.waitForFunction(() => Boolean(window.__nbLab?.state?.()?.ready), null, {timeout: timeoutMs});
    } else if (kind === "nb-app") {
        await page.waitForSelector(RENDERED_SELECTOR, {timeout: timeoutMs});
    }
    await waitSettled(page, timeoutMs);
}

/**
 * 在真实浏览器中执行两项几何检查（纯 DOM + getComputedStyle + getBoundingClientRect，不依赖业务框架）。
 */
export function evaluateLayoutInPage(scopeSelector) {
    const root = scopeSelector ? document.querySelector(scopeSelector) : document.body;
    if (!root) {
        return {
            error: `找不到检查范围：${scopeSelector}`,
            clippedCards: [],
            formMisalignments: [],
            stats: {cardsChecked: 0, formsChecked: 0},
        };
    }

    function describeElement(el) {
        if (!el || el.nodeType !== 1) return String(el);
        const tag = el.tagName.toLowerCase();
        const dataAttr = Array.from(el.attributes).find((a) =>
            a.name.startsWith("data-") &&
            !a.name.startsWith("data-v-") &&
            a.name !== "data-state" &&
            a.name !== "data-tone",
        );
        const idPart = el.id ? `#${el.id}` : "";
        const dataPart = dataAttr ? `[${dataAttr.name}${dataAttr.value ? `="${dataAttr.value}"` : ""}]` : "";
        const classes = typeof el.className === "string"
            ? el.className.trim().split(/\s+/u).filter((c) => c && !c.startsWith("i-") && c.length <= 48).slice(0, 2)
            : [];
        const classPart = classes.length > 0 ? `.${classes.join(".")}` : "";
        const label = el.getAttribute("aria-label") || el.getAttribute("placeholder") || "";
        const labelPart = label ? `("${label.slice(0, 24)}")` : "";
        return `${tag}${idPart}${dataPart || classPart}${labelPart}`;
    }

    function parseAlpha(colorStr) {
        if (!colorStr) return 0;
        const s = colorStr.trim().toLowerCase();
        if (s === "transparent" || s === "none") return 0;
        // color(srgb r g b / a) 或 rgb(r g b / a) 或 hsl(... / a)
        const slashMatch = /\/\s*([0-9.]+%?)\s*\)/u.exec(s);
        if (slashMatch) {
            const raw = slashMatch[1];
            return raw.endsWith("%") ? parseFloat(raw) / 100 : parseFloat(raw);
        }
        // rgba(r, g, b, a) / hsla(h, s, l, a)
        const commaMatch = /^(?:rgba|hsla)\([^,]+,[^,]+,[^,]+,\s*([0-9.]+%?)\s*\)$/u.exec(s);
        if (commaMatch) {
            const raw = commaMatch[1];
            return raw.endsWith("%") ? parseFloat(raw) / 100 : parseFloat(raw);
        }
        return 1;
    }

    function splitTopLevelCommas(str) {
        const parts = [];
        let depth = 0;
        let start = 0;
        for (let i = 0; i < str.length; i += 1) {
            const ch = str[i];
            if (ch === "(") depth += 1;
            else if (ch === ")") depth = Math.max(0, depth - 1);
            else if (ch === "," && depth === 0) {
                parts.push(str.slice(start, i).trim());
                start = i + 1;
            }
        }
        const tail = str.slice(start).trim();
        if (tail) parts.push(tail);
        return parts;
    }

    function parseOuterShadowRings(boxShadow) {
        const ring = {top: 0, right: 0, bottom: 0, left: 0};
        if (!boxShadow || boxShadow === "none") return ring;
        for (const layer of splitTopLevelCommas(boxShadow)) {
            if (/\binset\b/u.test(layer)) continue;
            // 提取颜色函数（color(...) / rgba(...) / rgb(...) / oklch(...) / hsl(...) 等）
            const colorFnMatch = /[a-z-]+\([^)]*\)/iu.exec(layer);
            const alpha = colorFnMatch ? parseAlpha(colorFnMatch[0]) : 1;
            if (alpha < 0.03) continue;
            const withoutColor = layer.replace(/[a-z-]+\([^)]*\)/giu, " ");
            const nums = [...withoutColor.matchAll(/(-?\d*\.?\d+)px\b/gu)].map((m) => parseFloat(m[1]));
            if (nums.length < 2) continue;
            const ox = nums[0] ?? 0;
            const oy = nums[1] ?? 0;
            const spread = nums[3] ?? 0;
            // 只算外扩描边环（spread >= 0.5px）：这是“用外阴影画边”的实质边线，不把纯虚化阴影误报成边框被裁。
            if (spread >= 0.5) {
                ring.left = Math.max(ring.left, Math.max(0, spread - ox));
                ring.right = Math.max(ring.right, Math.max(0, spread + ox));
                ring.top = Math.max(ring.top, Math.max(0, spread - oy));
                ring.bottom = Math.max(ring.bottom, Math.max(0, spread + oy));
            }
        }
        return ring;
    }

    function parseVisibleBorders(style) {
        const side = (w, st, col) => {
            if (!st || st === "none" || st === "hidden") return 0;
            const px = parseFloat(w) || 0;
            if (px < 0.5) return 0;
            return parseAlpha(col) >= 0.03 ? px : 0;
        };
        return {
            top: side(style.borderTopWidth, style.borderTopStyle, style.borderTopColor),
            right: side(style.borderRightWidth, style.borderRightStyle, style.borderRightColor),
            bottom: side(style.borderBottomWidth, style.borderBottomStyle, style.borderBottomColor),
            left: side(style.borderLeftWidth, style.borderLeftStyle, style.borderLeftColor),
        };
    }

    function isElementVisible(el) {
        if (!el || el.nodeType !== 1) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return false;
        let cur = el;
        while (cur && cur.nodeType === 1) {
            if (cur.hasAttribute("inert") || cur.getAttribute("aria-hidden") === "true") return false;
            const st = getComputedStyle(cur);
            if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) < 0.02) return false;
            cur = cur.parentElement;
        }
        return true;
    }

    function createsFixedContainingBlock(style) {
        if (style.transform && style.transform !== "none") return true;
        if (style.filter && style.filter !== "none") return true;
        if (style.backdropFilter && style.backdropFilter !== "none") return true;
        if (style.perspective && style.perspective !== "none") return true;
        if (style.contain && /\b(?:paint|strict|content)\b/u.test(style.contain)) return true;
        return false;
    }

    /** 按 CSS 包含块链向上找真正能裁切 el 的祖先。 */
    function getClippingAncestors(el) {
        const ancestors = [];
        let cur = el;
        while (cur && cur !== document.documentElement) {
            const st = getComputedStyle(cur);
            const pos = st.position;
            let next = null;
            if (pos === "fixed") {
                let scan = cur.parentElement;
                while (scan && scan !== document.documentElement) {
                    if (createsFixedContainingBlock(getComputedStyle(scan))) {
                        next = scan;
                        break;
                    }
                    scan = scan.parentElement;
                }
            } else if (pos === "absolute") {
                const offsetParent = cur.offsetParent;
                let scan = cur.parentElement;
                while (scan && scan !== document.documentElement) {
                    const scanSt = getComputedStyle(scan);
                    if (scan === offsetParent || scanSt.position !== "static" || createsFixedContainingBlock(scanSt)) {
                        next = scan;
                        break;
                    }
                    scan = scan.parentElement;
                }
            } else {
                next = cur.parentElement;
            }
            if (!next || next === document.documentElement) break;
            ancestors.push(next);
            cur = next;
        }
        return ancestors;
    }

    // =========================================================================
    // 检查 1：用边框或外阴影画边的卡片，有没有哪条边被外层裁掉
    // =========================================================================
    const SKIP_CARD_TAGS = new Set([
        "HTML", "BODY", "SCRIPT", "STYLE", "LINK", "META", "SVG", "PATH", "G", "CIRCLE", "RECT", "LINE",
        "INPUT", "TEXTAREA", "SELECT", "OPTION", "IMG", "CANVAS", "VIDEO", "AUDIO", "IFRAME", "HR", "BR",
    ]);
    const SKIP_CARD_ROLES = new Set([
        "radio", "radiogroup", "switch", "checkbox", "combobox", "tab", "tablist", "menuitem",
        "option", "slider", "progressbar", "tooltip", "separator", "scrollbar",
    ]);

    const clippedCards = [];
    let cardsChecked = 0;

    const allEls = [root, ...root.querySelectorAll("*")];
    for (const el of allEls) {
        if (SKIP_CARD_TAGS.has(el.tagName)) continue;
        const role = el.getAttribute("role");
        if (role && SKIP_CARD_ROLES.has(role)) continue;
        if (el.hasAttribute("data-segmented-indicator")) continue;
        if (el.classList.contains("nb-ui-control") || el.classList.contains("nb-ui-trough")) continue;

        const rect = el.getBoundingClientRect();
        if (rect.width < 120 || rect.height < 44) continue;
        // 按钮/链接只有在卡片尺寸（如接入服务商大瓷砖）才按卡片查，普通按钮不查。
        if ((el.tagName === "BUTTON" || el.tagName === "A") && (rect.height < 48 || rect.width < 140)) continue;
        // 完全在视口外不查
        if (rect.right <= 0 || rect.left >= window.innerWidth || rect.bottom <= 0 || rect.top >= window.innerHeight) continue;
        if (!isElementVisible(el)) continue;

        const style = getComputedStyle(el);
        const ring = parseOuterShadowRings(style.boxShadow);
        const border = parseVisibleBorders(style);
        const hasOuterRing = Math.max(ring.top, ring.right, ring.bottom, ring.left) >= 0.5;
        const borderSides = [border.top, border.right, border.bottom, border.left].filter((w) => w >= 0.5).length;
        // 必须是“画了边”的卡片：要么用外阴影描环，要么至少三条边画了边框（排除仅底部 1px 分隔线的标题栏）。
        if (!hasOuterRing && borderSides < 3) continue;

        cardsChecked += 1;

        const clippedBySide = new Map();
        let passedHorizontalScroller = false;
        let passedVerticalScroller = false;
        for (const anc of getClippingAncestors(el)) {
            if (anc === document.body || anc === document.documentElement) continue;
            const ancStyle = getComputedStyle(anc);
            const ox = ancStyle.overflowX;
            const oy = ancStyle.overflowY;
            const clipsX = ox === "hidden" || ox === "clip" || ox === "auto" || ox === "scroll";
            const clipsY = oy === "hidden" || oy === "clip" || oy === "auto" || oy === "scroll";
            if (!clipsX && !clipsY) continue;
            // 收起态折叠容器（如关闭中的 Collapsible）跳过
            if (anc.clientWidth < 4 || anc.clientHeight < 4) continue;

            const ancRect = anc.getBoundingClientRect();
            const ancBl = parseFloat(ancStyle.borderLeftWidth) || 0;
            const ancBt = parseFloat(ancStyle.borderTopWidth) || 0;
            const cl = ancRect.left + ancBl;
            const ct = ancRect.top + ancBt;
            const cr = cl + anc.clientWidth;
            const cb = ct + anc.clientHeight;

            if (clipsX && !passedHorizontalScroller) {
                const boundLeft = (ox === "hidden" || ox === "clip") ? cl : cl - anc.scrollLeft;
                const boundRight = (ox === "hidden" || ox === "clip") ? cr : boundLeft + anc.scrollWidth;

                if (!clippedBySide.has("left")) {
                    const ringDeficit = ring.left >= 0.5 ? boundLeft - (rect.left - ring.left) : 0;
                    const borderDeficit = border.left >= 0.5 ? boundLeft - rect.left : 0;
                    if (ringDeficit >= 0.4 || borderDeficit >= 0.75) {
                        clippedBySide.set("left", {
                            ancestor: describeElement(anc),
                            overflow: ox,
                            kind: ringDeficit >= 0.4 ? "outer-shadow" : "border",
                            deficitPx: Number(Math.max(ringDeficit, borderDeficit).toFixed(1)),
                        });
                    }
                }
                if (!clippedBySide.has("right")) {
                    const ringDeficit = ring.right >= 0.5 ? (rect.right + ring.right) - boundRight : 0;
                    const borderDeficit = border.right >= 0.5 ? rect.right - boundRight : 0;
                    if (ringDeficit >= 0.4 || borderDeficit >= 0.75) {
                        clippedBySide.set("right", {
                            ancestor: describeElement(anc),
                            overflow: ox,
                            kind: ringDeficit >= 0.4 ? "outer-shadow" : "border",
                            deficitPx: Number(Math.max(ringDeficit, borderDeficit).toFixed(1)),
                        });
                    }
                }
                if ((ox === "auto" || ox === "scroll") && anc.scrollWidth > anc.clientWidth + 1) {
                    passedHorizontalScroller = true;
                }
            }

            if (clipsY && !passedVerticalScroller) {
                const boundTop = (oy === "hidden" || oy === "clip") ? ct : ct - anc.scrollTop;
                const boundBottom = (oy === "hidden" || oy === "clip") ? cb : boundTop + anc.scrollHeight;

                if (!clippedBySide.has("top")) {
                    const ringDeficit = ring.top >= 0.5 ? boundTop - (rect.top - ring.top) : 0;
                    const borderDeficit = border.top >= 0.5 ? boundTop - rect.top : 0;
                    if (ringDeficit >= 0.4 || borderDeficit >= 0.75) {
                        clippedBySide.set("top", {
                            ancestor: describeElement(anc),
                            overflow: oy,
                            kind: ringDeficit >= 0.4 ? "outer-shadow" : "border",
                            deficitPx: Number(Math.max(ringDeficit, borderDeficit).toFixed(1)),
                        });
                    }
                }
                if (!clippedBySide.has("bottom")) {
                    const ringDeficit = ring.bottom >= 0.5 ? (rect.bottom + ring.bottom) - boundBottom : 0;
                    const borderDeficit = border.bottom >= 0.5 ? rect.bottom - boundBottom : 0;
                    if (ringDeficit >= 0.4 || borderDeficit >= 0.75) {
                        clippedBySide.set("bottom", {
                            ancestor: describeElement(anc),
                            overflow: oy,
                            kind: ringDeficit >= 0.4 ? "outer-shadow" : "border",
                            deficitPx: Number(Math.max(ringDeficit, borderDeficit).toFixed(1)),
                        });
                    }
                }
                // 一旦越过可垂直滚动的祖先，外层固定窗口（如 overflow: clip）只裁视口、不再永久裁掉未滚到的卡片底边。
                if ((oy === "auto" || oy === "scroll") && anc.scrollHeight > anc.clientHeight + 1) {
                    passedVerticalScroller = true;
                }
            }
        }

        if (clippedBySide.size > 0) {
            clippedCards.push({
                element: describeElement(el),
                rect: {
                    left: Number(rect.left.toFixed(1)),
                    top: Number(rect.top.toFixed(1)),
                    width: Number(rect.width.toFixed(1)),
                    height: Number(rect.height.toFixed(1)),
                },
                clippedSides: Object.fromEntries(clippedBySide.entries()),
            });
        }
    }

    // =========================================================================
    // 检查 2：同一张表单里，输入框和下拉的左右两端有没有未对齐
    // =========================================================================
    const CONTROL_SELECTOR = [
        'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="color"])',
        "select",
        '[role="combobox"]',
    ].join(", ");

    function resolveVisualControlBox(ctrl) {
        const ctrlRect = ctrl.getBoundingClientRect();
        let best = ctrl;
        let parent = ctrl.parentElement;
        for (let depth = 0; depth < 2 && parent && parent !== root; depth += 1) {
            const pRect = parent.getBoundingClientRect();
            if (pRect.height > ctrlRect.height + 12 || pRect.height > 56) break;
            const pStyle = getComputedStyle(parent);
            const pBorders = parseVisibleBorders(pStyle);
            const isFrame =
                parent.classList.contains("nb-ui-control") ||
                parent.hasAttribute("data-form-control-frame") ||
                (pBorders.left >= 0.5 && pBorders.right >= 0.5 && pBorders.top >= 0.5 && pBorders.bottom >= 0.5);
            if (isFrame) {
                // 确保这个外框里没有竖排多行控件（否则它是表单容器而不是单个字段框）
                const innerCtrls = [...parent.querySelectorAll(CONTROL_SELECTOR)].filter(isElementVisible);
                const multiRow = innerCtrls.some((other) => {
                    const or = other.getBoundingClientRect();
                    return Math.abs((or.top + or.bottom) / 2 - (ctrlRect.top + ctrlRect.bottom) / 2) > 12;
                });
                if (!multiRow) best = parent;
            }
            parent = parent.parentElement;
        }
        return best;
    }

    function hasVisibleFrame(el) {
        const st = getComputedStyle(el);
        const b = parseVisibleBorders(st);
        if (b.left >= 0.5 && b.right >= 0.5) return true;
        const r = parseOuterShadowRings(st.boxShadow);
        if (r.left >= 0.5 && r.right >= 0.5) return true;
        return parseAlpha(st.backgroundColor) >= 0.08;
    }

    function isToolbarOrNavControl(el) {
        if (el.closest("form")) return false;
        return Boolean(
            el.closest('nav, [role="toolbar"], [role="navigation"], [role="search"], .provider-detail__toolbar, .all-models__head, .settings-side'),
        );
    }

    const boxMap = new Map();
    for (const ctrl of root.querySelectorAll(CONTROL_SELECTOR)) {
        if (!isElementVisible(ctrl)) continue;
        const box = resolveVisualControlBox(ctrl);
        if (boxMap.has(box)) continue;
        if (isToolbarOrNavControl(box)) continue;
        const rect = box.getBoundingClientRect();
        if (rect.width < 48 || rect.height < 18 || rect.height > 60) continue;
        if (!hasVisibleFrame(box)) continue;
        const isNumberOnly =
            (ctrl.tagName === "INPUT" && ctrl.type === "number") ||
            box.classList.contains("nb-ui-trough") ||
            Boolean(ctrl.closest('[data-nb-number-input]'));
        boxMap.set(box, {
            el: box,
            ctrl,
            rect,
            cy: (rect.top + rect.bottom) / 2,
            isNumberOnly,
            label: describeElement(box),
        });
    }

    const allControls = [...boxMap.values()];

    /** 为每个控件找所属表单容器：优先 <form>/fieldset，否则找最近的卡片/面板/分区/对话框。 */
    function findFormContainer(ctrlInfo) {
        const directForm = ctrlInfo.el.closest("form, fieldset");
        if (directForm && root.contains(directForm)) return directForm;

        let cur = ctrlInfo.el.parentElement;
        while (cur && cur !== root && cur !== document.body && cur !== document.documentElement) {
            const st = getComputedStyle(cur);
            const ring = parseOuterShadowRings(st.boxShadow);
            const border = parseVisibleBorders(st);
            const hasCardBox =
                Math.max(ring.top, ring.right, ring.bottom, ring.left) >= 0.5 ||
                (border.left >= 0.5 && border.right >= 0.5 && border.top >= 0.5 && border.bottom >= 0.5) ||
                cur.getAttribute("role") === "dialog" ||
                cur.hasAttribute("data-conn-expanded") ||
                cur.hasAttribute("data-settings-group") ||
                cur.classList.contains("settings-group");

            if (hasCardBox) {
                const inside = allControls.filter((c) => cur.contains(c.el));
                // 需要至少 2 个不同纵坐标的行才构成表单
                const hasMultiRows = inside.some((a) => inside.some((b) => Math.abs(a.cy - b.cy) > 16));
                if (hasMultiRows) return cur;
            }
            cur = cur.parentElement;
        }
        return null;
    }

    const forms = new Map();
    for (const ctrlInfo of allControls) {
        const container = findFormContainer(ctrlInfo);
        if (!container) continue;
        if (!forms.has(container)) forms.set(container, []);
        forms.get(container).push(ctrlInfo);
    }

    function findAdjacentRightButton(rowControls, formContainer) {
        const rightmost = rowControls.reduce((a, b) => (a.rect.right >= b.rect.right ? a : b));
        const rowCy = rightmost.cy;
        // 往上找包含该控件与同行按钮的行容器（不超过 2 层且不越出表单容器）
        let rowWrap = rightmost.el.parentElement;
        for (let i = 0; i < 2 && rowWrap && rowWrap !== formContainer; i += 1) {
            const buttons = [...rowWrap.querySelectorAll('button:not([role="combobox"]):not([role="switch"])')].filter((btn) => {
                if (rowControls.some((c) => c.el.contains(btn) || btn.contains(c.el))) return false;
                if (!isElementVisible(btn)) return false;
                const br = btn.getBoundingClientRect();
                const bcy = (br.top + br.bottom) / 2;
                return Math.abs(bcy - rowCy) <= 14 && br.left >= rightmost.rect.right - 2 && br.left - rightmost.rect.right <= 24;
            });
            if (buttons.length > 0) {
                const farthest = buttons.reduce((a, b) => (a.getBoundingClientRect().right >= b.getBoundingClientRect().right ? a : b));
                return {
                    element: describeElement(farthest),
                    text: (farthest.textContent || "").trim().slice(0, 24),
                    right: farthest.getBoundingClientRect().right,
                };
            }
            rowWrap = rowWrap.parentElement;
        }
        return null;
    }

    const formMisalignments = [];
    let formsChecked = 0;

    for (const [container, ctrls] of forms.entries()) {
        // 按视觉行聚类（纵坐标中心差 <= 14px 算同一行）
        const sorted = [...ctrls].sort((a, b) => a.cy - b.cy || a.rect.left - b.rect.left);
        const rows = [];
        for (const c of sorted) {
            const existing = rows.find((r) => Math.abs(r.cy - c.cy) <= 14);
            if (existing) {
                existing.controls.push(c);
                existing.left = Math.min(existing.left, c.rect.left);
                existing.right = Math.max(existing.right, c.rect.right);
            } else {
                rows.push({
                    cy: c.cy,
                    left: c.rect.left,
                    right: c.rect.right,
                    controls: [c],
                });
            }
        }
        if (rows.length < 2) continue;
        formsChecked += 1;

        for (const row of rows) {
            row.adjacentButton = findAdjacentRightButton(row.controls, container);
            row.isShortNumeric = row.controls.length === 1 && row.controls[0].isNumberOnly && (row.right - row.left) < 130;
        }

        const issues = [];

        // 找主左缘簇（最多行落在同一 24px 带宽内）
        let bestLeftCluster = [];
        let bestRefLeft = 0;
        for (const anchor of rows) {
            const cluster = rows.filter((r) => Math.abs(r.left - anchor.left) <= 24);
            if (cluster.length > bestLeftCluster.length) {
                bestLeftCluster = cluster;
                // 取簇内众数/最小一致左缘作为参考线
                const counts = new Map();
                for (const r of cluster) {
                    const key = Math.round(r.left);
                    counts.set(key, (counts.get(key) || 0) + 1);
                }
                let modalLeft = cluster[0].left;
                let maxCount = 0;
                for (const r of cluster) {
                    const cnt = counts.get(Math.round(r.left)) || 0;
                    if (cnt > maxCount || (cnt === maxCount && r.left < modalLeft)) {
                        maxCount = cnt;
                        modalLeft = r.left;
                    }
                }
                bestRefLeft = modalLeft;
            }
        }

        const isSharedLeftForm = bestLeftCluster.length >= 2;
        if (isSharedLeftForm) {
            // 1) 左端未对齐（同列中差 1.5px ~ 24px）
            for (const row of bestLeftCluster) {
                const delta = Math.abs(row.left - bestRefLeft);
                if (delta > 1.5) {
                    issues.push({
                        edge: "left",
                        deltaPx: Number(delta.toFixed(1)),
                        expectedPx: Number(bestRefLeft.toFixed(1)),
                        actualPx: Number(row.left.toFixed(1)),
                        controls: row.controls.map((c) => c.label),
                    });
                }
            }

            // 2) 同左缘列里的右端未对齐
            const alignedLeftRows = bestLeftCluster.filter((r) => Math.abs(r.left - bestRefLeft) <= 2);
            if (alignedLeftRows.length >= 2) {
                const colMaxRight = Math.max(...alignedLeftRows.map((r) => r.right));
                for (const row of alignedLeftRows) {
                    if (row.isShortNumeric) continue;
                    const diff = colMaxRight - row.right;
                    if (diff <= 1.5) continue;
                    const rowWidth = row.right - row.left;
                    // 三类确凿问题：
                    // a) 差几像素到 32px（明显没齐）
                    // b) 框外紧挨操作按钮把它顶短（如外部“清除”“检测协议”“还原”）
                    // c) 同列已有撑满行，而本行单个宽控件（>=140px）停在半路（如固定宽下拉框没拉齐到同列右端）
                    const isSmallDrift = diff <= 32;
                    const isPushedByButton = row.adjacentButton !== null;
                    const isShortFullRowField = row.controls.length === 1 && rowWidth >= 140 && diff <= 260;
                    if (isSmallDrift || isPushedByButton || isShortFullRowField) {
                        issues.push({
                            edge: "right",
                            deltaPx: Number(diff.toFixed(1)),
                            expectedPx: Number(colMaxRight.toFixed(1)),
                            actualPx: Number(row.right.toFixed(1)),
                            controls: row.controls.map((c) => c.label),
                            ...(row.adjacentButton ? {pushedBy: `${row.adjacentButton.element} "${row.adjacentButton.text}"`} : {}),
                        });
                    }
                }
            }
        } else {
            // 右对齐表单（如 SettingsGroup / SettingsFieldRow：左端宽度各异，右端对齐卡片右边）
            // 带右侧单位字（如“秒”“次”）的短数字步进框不算右端未对齐。
            const eligible = rows.filter((r) => !r.isShortNumeric);
            const colMaxRight = eligible.length > 0 ? Math.max(...eligible.map((r) => r.right)) : 0;
            const rightCluster = eligible.filter((r) => (colMaxRight - r.right) <= 48 || (r.adjacentButton && Math.abs(colMaxRight - r.adjacentButton.right) <= 6));
            if (rightCluster.length >= 2) {
                for (const row of rightCluster) {
                    const diff = colMaxRight - row.right;
                    if (diff > 1.5) {
                        issues.push({
                            edge: "right",
                            deltaPx: Number(diff.toFixed(1)),
                            expectedPx: Number(colMaxRight.toFixed(1)),
                            actualPx: Number(row.right.toFixed(1)),
                            controls: row.controls.map((c) => c.label),
                            ...(row.adjacentButton ? {pushedBy: `${row.adjacentButton.element} "${row.adjacentButton.text}"`} : {}),
                        });
                    }
                }
            }
        }

        if (issues.length > 0) {
            formMisalignments.push({
                form: describeElement(container),
                rowCount: rows.length,
                issues,
            });
        }
    }

    return {
        error: null,
        clippedCards,
        formMisalignments,
        stats: {cardsChecked, formsChecked},
    };
}

/**
 * 检查 3：把横排标签、筛选、单选切换逐个点过去，量组内每一项的宽度和相对位置有没有挪位（> 0.5px）。
 * 测试结束后自动点回原来的选中项，不留脏状态。
 */
export async function evaluateSwitchShiftsInPage(scopeSelector) {
    const root = scopeSelector ? document.querySelector(scopeSelector) : document.body;
    if (!root) return {switchShifts: [], switchesChecked: 0};

    function describeElement(el) {
        if (!el || el.nodeType !== 1) return String(el);
        const tag = el.tagName.toLowerCase();
        const dataAttr = Array.from(el.attributes).find((a) =>
            a.name.startsWith("data-") &&
            !a.name.startsWith("data-v-") &&
            a.name !== "data-state" &&
            a.name !== "data-tone" &&
            a.name !== "data-label",
        );
        const idPart = el.id ? `#${el.id}` : "";
        const dataPart = dataAttr ? `[${dataAttr.name}${dataAttr.value ? `="${dataAttr.value}"` : ""}]` : "";
        const classes = typeof el.className === "string"
            ? el.className.trim().split(/\s+/u).filter((c) => c && !c.startsWith("i-") && c.length <= 48).slice(0, 2)
            : [];
        const classPart = classes.length > 0 ? `.${classes.join(".")}` : "";
        const text = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/gu, " ").slice(0, 24);
        return `${tag}${idPart}${dataPart || classPart}${text ? `("${text}")` : ""}`;
    }

    function isVisible(el) {
        if (!el || el.nodeType !== 1) return false;
        const rect = el.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return false;
        if (rect.right <= 0 || rect.left >= window.innerWidth || rect.bottom <= 0 || rect.top >= window.innerHeight) return false;
        let cur = el;
        while (cur && cur.nodeType === 1) {
            if (cur.hasAttribute("inert") || cur.getAttribute("aria-hidden") === "true") return false;
            const st = getComputedStyle(cur);
            if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) < 0.02) return false;
            cur = cur.parentElement;
        }
        return true;
    }

    function isEnabled(el) {
        return !el.disabled && el.getAttribute("aria-disabled") !== "true";
    }

    const waitTwoFrames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    const groups = new Map();
    const registerGroup = (container, items) => {
        if (groups.has(container)) return;
        const valid = items.filter((el) => isVisible(el) && isEnabled(el));
        if (valid.length < 2 || valid.length > 12) return;
        const rects = valid.map((el) => el.getBoundingClientRect());
        const cys = rects.map((r) => (r.top + r.bottom) / 2);
        const hasHorizontalPair = cys.some((cy, i) => cys.some((other, j) => i !== j && Math.abs(cy - other) <= 10));
        const xs = rects.map((r) => r.left);
        if (!hasHorizontalPair || Math.max(...xs) - Math.min(...xs) <= 20) return;
        groups.set(container, valid);
    };

    for (const tablist of root.querySelectorAll('[role="tablist"]')) {
        if (!isVisible(tablist)) continue;
        const tabs = [...tablist.querySelectorAll('[role="tab"]')].filter((el) => el.closest('[role="tablist"]') === tablist);
        registerGroup(tablist, tabs);
    }

    for (const radiogroup of root.querySelectorAll('[role="radiogroup"]')) {
        if (!isVisible(radiogroup)) continue;
        const radios = [...radiogroup.querySelectorAll('[role="radio"]')].filter((el) => el.closest('[role="radiogroup"]') === radiogroup);
        registerGroup(radiogroup, radios);
    }

    const pressedParents = new Set();
    for (const btn of root.querySelectorAll("button[aria-pressed]")) {
        if (btn.parentElement && root.contains(btn.parentElement)) pressedParents.add(btn.parentElement);
    }
    for (const parent of pressedParents) {
        if (!isVisible(parent)) continue;
        const directPressed = [...parent.children].filter((child) => child.tagName === "BUTTON" && child.hasAttribute("aria-pressed"));
        registerGroup(parent, directPressed);
    }

    const switchShifts = [];
    let switchesChecked = 0;

    for (const [container, items] of groups.entries()) {
        if (!container.isConnected || items.some((el) => !el.isConnected)) continue;
        switchesChecked += 1;

        const groupRect0 = container.getBoundingClientRect();
        const rects0 = items.map((el) => el.getBoundingClientRect());
        const isPressedGroup = items.every((el) => el.hasAttribute("aria-pressed"));
        const initialActive = items.map((el) =>
            el.getAttribute("aria-selected") === "true" ||
            el.getAttribute("aria-checked") === "true" ||
            el.getAttribute("aria-pressed") === "true",
        );

        const issues = [];
        let aborted = false;

        for (let i = 0; i < items.length; i += 1) {
            if (!isPressedGroup && initialActive[i]) continue;
            items[i].click();
            await waitTwoFrames();

            if (!container.isConnected || items.some((el) => !el.isConnected || el.getBoundingClientRect().width < 1)) {
                aborted = true;
                break;
            }

            const groupRect1 = container.getBoundingClientRect();
            const rects1 = items.map((el) => el.getBoundingClientRect());
            for (let j = 0; j < items.length; j += 1) {
                const widthDelta = Math.abs(rects1[j].width - rects0[j].width);
                const relLeftDelta = Math.abs((rects1[j].left - groupRect1.left) - (rects0[j].left - groupRect0.left));
                const relRightDelta = Math.abs((groupRect1.right - rects1[j].right) - (groupRect0.right - rects0[j].right));
                const topDelta = Math.abs((rects1[j].top - groupRect1.top) - (rects0[j].top - groupRect0.top));
                if (widthDelta > 0.5 || relLeftDelta > 0.5 || relRightDelta > 0.5 || topDelta > 0.5) {
                    issues.push({
                        clicked: describeElement(items[i]),
                        shifted: describeElement(items[j]),
                        widthDeltaPx: Number(widthDelta.toFixed(1)),
                        relLeftDeltaPx: Number(relLeftDelta.toFixed(1)),
                        relRightDeltaPx: Number(relRightDelta.toFixed(1)),
                        topDeltaPx: Number(topDelta.toFixed(1)),
                    });
                }
            }
        }

        // 恢复原选中状态，避免对后续操作或页面留脏状态；每次点击后等两帧，避免受控多选组同 tick 合并丢更新。
        if (!aborted && container.isConnected) {
            if (isPressedGroup) {
                for (let k = 0; k < items.length; k += 1) {
                    if (initialActive[k] && items[k].getAttribute("aria-pressed") !== "true") {
                        items[k].click();
                        await waitTwoFrames();
                    }
                }
                for (let k = 0; k < items.length; k += 1) {
                    if (!initialActive[k] && items[k].getAttribute("aria-pressed") === "true") {
                        items[k].click();
                        await waitTwoFrames();
                    }
                }
            } else {
                const origIdx = initialActive.findIndex(Boolean);
                if (origIdx >= 0 && items[origIdx].isConnected) {
                    items[origIdx].click();
                    await waitTwoFrames();
                }
            }
        }

        if (issues.length > 0) {
            switchShifts.push({
                group: describeElement(container),
                itemCount: items.length,
                issues,
            });
        }
    }

    return {switchShifts, switchesChecked};
}

function formatTextReport(url, result) {
    const lines = [];
    const switches = result.switchShifts ?? [];
    const switchesChecked = result.stats.switchesChecked ?? 0;
    lines.push(`检查地址：${url}`);
    lines.push(`已检卡片：${result.stats.cardsChecked}，已检表单：${result.stats.formsChecked}，已检切换组：${switchesChecked}`);

    if (result.clippedCards.length === 0 && result.formMisalignments.length === 0 && switches.length === 0) {
        lines.push("结果：通过（0 处卡片裁边，0 处表单未对齐，0 处切换挪位）");
        return lines.join("\n");
    }

    if (result.clippedCards.length > 0) {
        lines.push(`\n[裁边] 发现 ${result.clippedCards.length} 张卡片的边被外层裁掉：`);
        for (const item of result.clippedCards) {
            const sideText = Object.entries(item.clippedSides)
                .map(([side, info]) => `${side}(${info.kind}, 缺 ${info.deficitPx}px, 裁切层 ${info.ancestor} overflow=${info.overflow})`)
                .join("；");
            lines.push(`  - ${item.element} (${item.rect.width}×${item.rect.height}) -> ${sideText}`);
        }
    }

    if (result.formMisalignments.length > 0) {
        lines.push(`\n[未对齐] 发现 ${result.formMisalignments.length} 张表单存在输入框/下拉未对齐：`);
        for (const form of result.formMisalignments) {
            lines.push(`  - 表单 ${form.form}（${form.rowCount} 行）：`);
            for (const issue of form.issues) {
                const extra = issue.pushedBy ? `，右侧被 ${issue.pushedBy} 顶短` : "";
                lines.push(`      * ${issue.edge === "left" ? "左端" : "右端"}差 ${issue.deltaPx}px（期望 ${issue.expectedPx}，实际 ${issue.actualPx}）：${issue.controls.join(" + ")}${extra}`);
            }
        }
    }

    if (switches.length > 0) {
        lines.push(`\n[切换挪位] 发现 ${switches.length} 组横排切换在点击时发生宽度或位置跳动：`);
        for (const group of switches) {
            lines.push(`  - 切换组 ${group.group}（${group.itemCount} 项）：`);
            for (const issue of group.issues) {
                lines.push(`      * 点 ${issue.clicked} 时，${issue.shifted} 挪位（宽差 ${issue.widthDeltaPx}px，左偏 ${issue.relLeftDeltaPx}px，右偏 ${issue.relRightDeltaPx}px，纵偏 ${issue.topDeltaPx}px）`);
            }
        }
    }
    return lines.join("\n");
}

async function main() {
    let options;
    try {
        options = parseArgs(process.argv.slice(2));
    } catch (error) {
        process.stderr.write(`${error.message}\n`);
        process.exit(2);
    }
    if (options === null) {
        process.stdout.write(`${USAGE}\n`);
        process.exit(0);
    }

    const {chromium} = loadPlaywright();
    const browser = await chromium.launch(
        options.browserExecutable
            ? {executablePath: options.browserExecutable, headless: true}
            : {channel: "chrome", headless: true},
    );

    try {
        const context = await browser.newContext({
            viewport: {width: options.width, height: options.height},
            ...(options.theme ? {colorScheme: options.theme} : {}),
        });
        const page = await context.newPage();
        await page.goto(options.targetUrl, {waitUntil: "domcontentloaded", timeout: options.timeoutMs});
        await waitForPageReady(page, options.timeoutMs);

        for (const step of options.steps) {
            const loc = page.locator(`${step.selector} >> visible=true`).first();
            if (step.kind === "wait-for") {
                await loc.waitFor({state: "visible", timeout: options.timeoutMs});
            } else {
                await loc.click({timeout: options.timeoutMs});
            }
            await waitSettled(page, options.timeoutMs);
        }

        const baseResult = await page.evaluate(evaluateLayoutInPage, options.scope);
        if (baseResult.error) {
            process.stderr.write(`${baseResult.error}\n`);
            process.exit(2);
        }

        const switchResult = options.skipSwitchCheck
            ? {switchShifts: [], switchesChecked: 0}
            : await page.evaluate(evaluateSwitchShiftsInPage, options.scope);

        const result = {
            ...baseResult,
            switchShifts: switchResult.switchShifts,
            stats: {
                ...baseResult.stats,
                switchesChecked: switchResult.switchesChecked,
            },
        };

        if (options.json) {
            process.stdout.write(`${JSON.stringify({url: page.url(), ...result}, null, 2)}\n`);
        } else {
            process.stdout.write(`${formatTextReport(page.url(), result)}\n`);
        }

        const total = result.clippedCards.length + result.formMisalignments.length + result.switchShifts.length;
        process.exit(total === 0 ? 0 : 1);
    } catch (error) {
        process.stderr.write(`布局检查失败：${error instanceof Error ? error.message : String(error)}\n`);
        process.exit(2);
    } finally {
        await browser.close();
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    void main();
}
