/**
 * 产品窗口的预加载脚本（docs/specs/runtime/desktop-shell.md 输出 10、12、13）：在页面脚本之前运行，经 Electrobun 的事件桥
 * `window.__electrobunSendToHost` 把三件事交给壳：页面标题、`window.open` 与带 `target` 的链接（新窗口请求）。别的什么都不
 * 暴露。页面自己发起的两种新窗口请求在这里截住，不等 WebView2 弹窗：Electrobun 2.0.6 在 Windows 上没有处理 WebView2 的新窗口请求，
 * 内嵌页面里的弹窗截不到；2.0.8 起它自己处理（`NewWindowRequested` 吞掉请求、发 `new-window-open`），内嵌页面里的弹窗也经壳的
 * `new-window-open` 监听，这里先截住的两种不会再双开（要在 Windows 上确认）。Ctrl、Meta 点击链接不在这里管：SDK 自己的预加载先在 window 的捕获阶段截下，发 `new-window-open`，
 * 壳的主进程接它；不带 `target` 的外部链接是整页导航，由导航规则拦下、经 `will-navigate` 交系统浏览器。
 *
 * 运行时机是文档刚创建（WebView2 的 `AddScriptToExecuteOnDocumentCreated`），那时还没有 `document.documentElement`，
 * 所以标题的观察器挂在 `document` 本身上，挂好就先报一次当前标题。
 *
 * 没有系统标题栏的窗口（输出 10）另做两件事：在页面脚本之前定义只读的能力标记 `__nbookDesktopFrame`（页面据此自己画标题栏，值说明窗口按钮
 * 归谁），`<html>` 一出现就设 `data-desktop-frame`（静态加载页据此把整页当拖动区域，那时页面脚本还没运行）。
 *
 * 作为字符串注入，所以不能有导入；`preloadScript()` 的结果由壳的主进程交给 `BrowserWindow` 的 `preload` 选项。
 */

import {DESKTOP_FRAME_MARKER, DESKTOP_FRAME_NATIVE_CONTROLS} from "../../../src/shared/desktop-bridge";
import type {DesktopFrameKind} from "../../../src/shared/desktop-bridge";

/** 产品窗口与启动页窗口的预加载脚本；`frame` 是这个窗口没有系统标题栏时窗口按钮归谁（null 是有系统标题栏）。 */
export function preloadScript(frame: DesktopFrameKind | null, backdrop: "mica" | "acrylic" | null = null): string {
    return frame === null ? BRIDGE : `${frameScript(frame)}\n${backdrop === null ? "" : `${backdropScript(backdrop)}\n`}${BRIDGE}`;
}

/**
 * 窗口以磨砂背景建出时（desktop-shell 输出 32），`<html>` 一出现就设 `data-window-backdrop`：样式据此让页面的底透明，页面脚本之前就生效，
 * 不闪一下不透明的底。值是这个窗口实际的背景，设置改了也不变（窗口是按建立时的设置建的）。
 */
function backdropScript(backdrop: "mica" | "acrylic"): string {
    return `(() => {
  const mark = () => {
    if (document.documentElement === null) return false;
    document.documentElement.setAttribute("data-window-backdrop", ${JSON.stringify(backdrop)});
    return true;
  };
  if (!mark()) {
    const observer = new MutationObserver(() => { if (mark()) observer.disconnect(); });
    observer.observe(document, {childList: true});
  }
})();`;
}

/**
 * 能力标记的值就是外框的种类；`<html>` 上 `data-desktop-frame` 的值只在 macOS 的窗口里写 `native-controls`（样式据此给红绿灯留位、
 * 不画窗口按钮），Windows 的窗口里是空值，与没有种类之分时的写法相同。
 */
function frameScript(frame: DesktopFrameKind): string {
    const attribute = frame === DESKTOP_FRAME_NATIVE_CONTROLS ? "native-controls" : "";
    return `(() => {
  Object.defineProperty(window, ${JSON.stringify(DESKTOP_FRAME_MARKER)}, {value: ${String(frame)}, writable: false, configurable: false, enumerable: false});
  const mark = () => {
    if (document.documentElement === null) return false;
    document.documentElement.setAttribute("data-desktop-frame", ${JSON.stringify(attribute)});
    return true;
  };
  if (!mark()) {
    const observer = new MutationObserver(() => { if (mark()) observer.disconnect(); });
    observer.observe(document, {childList: true});
  }
})();`;
}

const BRIDGE = `(() => {
  const send = (message) => {
    try { window.__electrobunSendToHost(message); } catch (error) { console.error("nbook-desktop bridge", error); }
  };
  const absolute = (url) => { try { return new URL(String(url), location.href).href; } catch { return null; } };
  // 交给壳之后没有真正的窗口对象可交回；返回 null 会让页面当作“被浏览器拦截”（boot.ts 的 openExternal 据此提示），
  // 所以交回一个什么都不做的替身。地址无效、没交给壳时才返回 null。
  window.open = function (url) {
    const href = url === undefined || url === null || url === "" ? null : absolute(url);
    if (href === null) return null;
    send({type: "open-window", url: href});
    return {closed: false, opener: null, close() {}, focus() {}, blur() {}};
  };
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (anchor === null) return;
    const target = anchor.getAttribute("target");
    if (target !== null && target !== "" && target !== "_self") {
      event.preventDefault();
      send({type: "open-window", url: anchor.href});
    }
  }, true);
  let title = null;
  const report = () => { if (document.title !== title) { title = document.title; send({type: "title", title}); } };
  new MutationObserver(report).observe(document, {subtree: true, childList: true, characterData: true});
  report();
})();`;
