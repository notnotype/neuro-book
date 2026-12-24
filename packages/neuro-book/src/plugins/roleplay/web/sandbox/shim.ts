/**
 * 注入卡片页面最前面的一段脚本（docs/specs/roleplay/trial.md 输出 38、39）：接上宿主的端口，给出 `window.NBCard`，并收掉几条 CSP
 * 管不到的外联途径。写成文字而不是函数：它在另一个窗口里跑，打包器的改写与辅助函数都到不了那里。
 *
 * 这里不做权限判断：卡片的代码和它同在一个窗口，改得了它的任何东西。权限、额度在服务端判，外网由 CSP 与外框挡。唯一靠它的是
 * WebRTC：CSP 与 sandbox 都管不到，所以删掉构造函数，并用 Trusted Types 与 `createElement` 不让卡片造出另一个带着新构造函数的框架。
 */

export interface ShimOptions {
    readonly nonce: string;
    /** 兼容酒馆接口的脚本；空串是没开。 */
    readonly compat?: string;
    /** 兼容层开局就要的快照：酒馆的读接口是同步的，等不了一次来回。 */
    readonly seed?: unknown;
}

/** 放进 `<script>` 里的 JSON：不能出现结束标签与行分隔符。 */
export const inlineJson = (value: unknown): string => JSON.stringify(value ?? null).replace(/[<\u2028\u2029]/gu, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** 造不出来的标签：框架会带来新的窗口，`link` 会提前连外网。 */
export const BANNED_TAGS = "iframe|frame|frameset|object|embed|portal|fencedframe|link";

const BODY = String.raw`
var G=window,D=document,define=Object.defineProperty,apply=Reflect.apply;
if(D.currentScript)D.currentScript.remove();
var port=null,queue=[],waiting=new Map(),next=1,listeners=new Set(),latest=SEED,theme=null,auto=true;
function send(message){message.nonce=NONCE;if(port===null)queue.push(message);else port.postMessage(message);}
function report(reason,action){send({jsonrpc:"2.0",method:"report",params:{reason:reason,action:String(action).slice(0,120)}});}
function request(method,params){return new Promise(function(resolve,reject){var id=next++;waiting.set(id,{resolve:resolve,reject:reject});try{send({jsonrpc:"2.0",id:id,method:method,params:params});}catch(error){waiting.delete(id);reject(failure("SchemaRejected","参数传不出去"));}});}
function failure(name,message){var error=new Error(message);error.name=name;return error;}
function security(message){return new DOMException(message,"SecurityError");}

["RTCPeerConnection","webkitRTCPeerConnection","RTCDataChannel","WebTransport","XSLTProcessor"].forEach(function(name){try{define(G,name,{value:undefined,writable:false,configurable:false});}catch(error){}});
var banned=/^(?:[a-z]+:)?(?:BANNED)$/i,opening=/<(?=\/?(?:[a-z]+:)?(?:BANNED)(?![a-z0-9-]))/gi;
["createElement","createElementNS"].forEach(function(name){
    var original=Document.prototype[name],at=name==="createElement"?0:1;
    define(Document.prototype,name,{writable:false,configurable:false,value:function(){
        var args=Array.prototype.slice.call(arguments);
        args[at]=String(args[at]);
        if(banned.test(args[at])){report("forbidden","<"+args[at]+">");args[at]="span";}
        return apply(original,this,args);
    }});
});
var makeDocument=DOMImplementation.prototype.createDocument;
define(DOMImplementation.prototype,"createDocument",{writable:false,configurable:false,value:function(space,name,type){return apply(makeDocument,this,[space,banned.test(String(name))?"span":name,type===undefined?null:type]);}});
if(G.trustedTypes)G.trustedTypes.createPolicy("default",{
    createHTML:function(input,type,sink){if(/srcdoc/i.test(String(sink)))return null;return String(input).replace(opening,"&lt;");},
    createScript:function(input,type,sink){if(/^location/i.test(String(sink))||/"(?:prefetch|prerender)"\s*:/.test(input))return null;return input;},
    createScriptURL:function(input){return /^blob:/i.test(input)?input:null;}
});
var outside=new Proxy(Object.create(null),{
    get:function(target,key){if(typeof key==="symbol")return undefined;report("host","window.parent."+key);throw security("卡片界面碰不到宿主页面");},
    set:function(target,key){report("host","window.parent."+String(key));throw security("卡片界面碰不到宿主页面");}
});
define(G,"parent",{configurable:false,get:function(){return outside;}});
["localStorage","sessionStorage","indexedDB","caches"].forEach(function(name){define(G,name,{configurable:false,get:function(){report("storage",name);throw security("卡片界面没有浏览器存储");}});});
define(Document.prototype,"cookie",{configurable:false,get:function(){report("storage","document.cookie");throw security("卡片界面没有 Cookie");},set:function(){report("storage","document.cookie");}});
var seen=new Set();
D.addEventListener("securitypolicyviolation",function(event){
    var key=event.effectiveDirective+" "+event.blockedURI;
    // 外框与页面各有一份同样的策略，同一次外联会报两遍。
    if(seen.has(key))return;seen.add(key);setTimeout(function(){seen.delete(key);},50);
    var kind=event.effectiveDirective.indexOf("trusted-types")>=0||event.effectiveDirective==="script-src-elem"&&event.blockedURI==="inline"?"forbidden":"network";
    report(kind,event.effectiveDirective+" "+event.blockedURI);
});

var style=D.createElement("style");
function paint(value){theme=value;style.textContent=":root{color-scheme:"+value.appearance+";"+Object.keys(value.tokens).map(function(key){return key+":"+value.tokens[key];}).join(";")+"}";if(!style.isConnected&&D.head)D.head.prepend(style);}
function refresh(reason){return request("getSnapshot",{}).then(function(snapshot){latest=snapshot;listeners.forEach(function(callback){try{callback({reason:reason,snapshot:snapshot});}catch(error){G.reportError?G.reportError(error):console.error(error);}});},function(){});}
function receive(event){
    var message=event.data;
    if(message.id!==undefined){var item=waiting.get(message.id);waiting.delete(message.id);if(item===undefined)return;if(message.error)item.reject(failure(message.error.data.kind,message.error.message));else item.resolve(message.result);return;}
    if(message.method==="theme")paint(message.params);
    if(message.method==="theme"||message.method==="turn"||message.method==="grants")refresh(message.method);
}
G.addEventListener("message",function(event){
    event.stopImmediatePropagation();
    var data=event.data;
    if(port!==null||!data||data.type!=="nbcard:init"||data.nonce!==NONCE||!event.ports[0])return;
    paint(data.theme);
    port=event.ports[0];port.onmessage=receive;
    queue.splice(0).forEach(function(message){port.postMessage(message);});
},true);

var pending=false;
function measure(){
    if(!auto||pending||!D.body)return;pending=true;
    requestAnimationFrame(function(){pending=false;if(!auto)return;var body=G.getComputedStyle(D.body);
        send({jsonrpc:"2.0",method:"resize",params:{height:Math.ceil(D.body.getBoundingClientRect().height+parseFloat(body.marginTop)+parseFloat(body.marginBottom))}});});
}
D.addEventListener("DOMContentLoaded",function(){new ResizeObserver(measure).observe(D.body);measure();});

var card=Object.freeze({
    getThemeTokens:function(){return theme!==null?Promise.resolve(theme):request("getThemeTokens",{});},
    getSnapshot:function(){return request("getSnapshot",{}).then(function(snapshot){latest=snapshot;return snapshot;});},
    onTurnChange:function(callback){if(typeof callback!=="function")throw new TypeError("onTurnChange 要一个函数");listeners.add(callback);return function(){listeners.delete(callback);};},
    resize:function(height){auto=false;send({jsonrpc:"2.0",method:"resize",params:{height:Number(height)}});},
    fillDraft:function(text){return request("fillDraft",{text:text}).then(function(){});},
    rollDice:function(expr,label){return request("rollDice",label===undefined?{expr:expr}:{expr:expr,label:label});},
    patchVars:function(ops){return request("patchVars",{ops:ops});},
    submitAction:function(text,meta){return request("submitAction",meta===undefined?{text:text}:{text:text,meta:meta}).then(function(){});},
    generateScoped:function(slot,vars){return request("generateScoped",vars===undefined?{slot:slot}:{slot:slot,vars:vars});},
    callPluginService:function(service,method,args){return request("callPluginService",args===undefined?{service:service,method:method}:{service:service,method:method,args:args});}
});
define(G,"NBCard",{value:card,writable:false,configurable:false});
`.replaceAll("BANNED", BANNED_TAGS);

export function shimScript({nonce, compat = "", seed}: ShimOptions): string {
    return `(function(){"use strict";var NONCE=${inlineJson(nonce)},SEED=${inlineJson(seed)};${BODY}${compat === "" ? "" : `(${compat})(card,report,function(){return latest;},request);`}})();`;
}
