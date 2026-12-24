/**
 * 把卡片的页面装进两层沙箱（docs/specs/roleplay/trial.md 输出 38）。纯函数，浏览器与 Bun 测试共用。
 *
 * 为什么两层：CSP 管得住页面发的请求，管不住页面把自己换成别的地址（`location.href`、`<meta refresh>`、点一个链接），那一次导航就能
 * 把数据带出去。框架能去哪由装着它的那一页的 CSP 说了算，所以外面再套一页宿主自己写的：它的 `default-src 'none'` 让里面哪也去不了。
 * 外框和卡片不同源，卡片改不了它；用户刚点过没有，也由外框来答，卡片伪造不了。
 */

import {shimScript} from "./shim";
import type {ShimOptions} from "./shim";
import type {CardTheme} from "../../shared/card-client";

/** 两层都只有这一项；多给任何一项都会让卡片够到宿主或外网。 */
export const CARD_SANDBOX = "allow-scripts";
export const CARD_CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src blob: data:; media-src blob: data:; font-src blob: data:; connect-src 'none'; form-action 'none'; base-uri 'none';";
/** 另一份只收紧：写进页面的 HTML 都要过垫片里的那一道，造不出新的框架。 */
const CARD_TRUSTED_TYPES = "require-trusted-types-for 'script'; trusted-types default";

const escapeAttribute = (value: string): string => value.replaceAll("&", "&amp;").replaceAll("\"", "&quot;").replaceAll("<", "&lt;");
const policy = (content: string): string => `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(content)}">`;

export const themeCss = ({appearance, tokens}: CardTheme): string => `:root{color-scheme:${appearance};${Object.entries(tokens).map(([key, value]) => `${key}:${value}`).join(";")}}`;
/** 缺省的样子跟着应用；`:where` 的权重是零，卡片自己写了什么就用什么。 */
const BASE_CSS = ":where(html,body){margin:0;background:transparent;color:var(--text-main);font:14px/1.7 var(--font-ui)}:where(em,i){font-style:normal;font-family:var(--font-emphasis)}";

const OUTER = String.raw`(function(){
var inner=document.querySelector("iframe"),loaded=0,init=null,guard=null,gone=false;
function tell(){if(gone&&guard)guard.postMessage({type:"escaped"});}
function escaped(){if(gone)return;gone=true;inner.remove();tell();}
function pass(){if(gone||loaded!==1||init===null)return;inner.contentWindow.postMessage({type:"nbcard:init",nonce:NONCE,theme:init.data.theme},"*",[init.ports[0]]);}
inner.addEventListener("load",function(){loaded+=1;if(loaded===1)pass();else escaped();});
document.addEventListener("securitypolicyviolation",function(event){if(event.effectiveDirective==="frame-src")escaped();});
addEventListener("message",function(event){
    if(event.source!==parent||init!==null||!event.data||event.data.type!=="nbcard:init"||event.data.nonce!==NONCE||event.ports.length!==2)return;
    init=event;guard=event.ports[1];
    guard.onmessage=function(asked){guard.postMessage({type:"gesture",id:asked.data.id,active:!!navigator.userActivation&&navigator.userActivation.isActive});};
    tell();pass();
});
})();`;

export interface ComposeCard extends ShimOptions {
    readonly html: string;
    readonly title: string;
    readonly theme: CardTheme;
}

/** 里面那一页：策略、垫片、主题，然后才是卡片。 */
export function composeCard(options: ComposeCard): string {
    return `<!doctype html><html><head><meta charset="utf-8">${policy(CARD_CSP)}${policy(CARD_TRUSTED_TYPES)}<meta name="viewport" content="width=device-width"><script>${shimScript(options)}</script><style>${themeCss(options.theme)}${BASE_CSS}</style></head><body>${options.html}`;
}

export function composeSandbox(options: ComposeCard): string {
    return `<!doctype html><html><head><meta charset="utf-8">${policy(CARD_CSP)}<style>:root{color-scheme:${options.theme.appearance}}html,body{height:100%;margin:0;overflow:hidden;background:transparent}iframe{display:block;width:100%;height:100%;border:0}</style></head><body><iframe sandbox="${CARD_SANDBOX}" title="${escapeAttribute(options.title)}" srcdoc="${escapeAttribute(composeCard(options))}"></iframe><script>${OUTER.replaceAll("NONCE", JSON.stringify(options.nonce).replaceAll("<", "\\u003c"))}</script>`;
}
