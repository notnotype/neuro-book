/**
 * 酒馆卡片接口的适配（docs/specs/roleplay/trial.md 输出 43）：把酒馆助手的几个常用函数接到 `NBCard` 上，写成文字，用户开了兼容才放进沙箱。
 * 它只翻译，不多给一点权限：每一次仍经同一个网关。酒馆的读接口是同步的，所以从最近一份快照里读；没有对应的一律拒绝并记下。
 */
export const ST_COMPAT = String.raw`function(card,report,latest,request){
"use strict";
var G=window,define=Object.defineProperty;
function denied(name){report("forbidden",name);var error=new Error("酒馆的 "+name+" 不开放");error.name="PermissionDenied";return error;}
function vault(name){return new Proxy(Object.create(null),{
    get:function(target,key){if(typeof key==="symbol")return undefined;throw denied(name+"."+key);},
    set:function(target,key){throw denied(name+"."+String(key));},
    has:function(target,key){throw denied(name+"."+String(key));},
    ownKeys:function(){throw denied(name);}
});}
function plain(value){return typeof value==="object"&&value!==null&&!Array.isArray(value);}
function vars(){var now=latest();return now?now.vars:{};}
// 变量名里的点是层级：“沈栖.好感度”也能从 stat_data.沈栖.好感度 读到。
function tree(flat){var root=Object.create(null);
    Object.keys(flat).forEach(function(key){var at=root,path=key.split(".");
        path.slice(0,-1).forEach(function(step){at=plain(at[step])?at[step]:at[step]=Object.create(null);});
        at[path[path.length-1]]=flat[key];});
    return JSON.parse(JSON.stringify(root));}
function getVariables(){var nested=tree(vars());return Object.assign({},nested,vars(),{stat_data:nested});}
function flatten(value,prefix,out){Object.keys(value).forEach(function(key){
    var item=value[key],name=prefix===""?key:prefix+"."+key;
    // MVU 的一项写成 [值, 说明]。
    if(Array.isArray(item)&&item.length===2&&typeof item[1]==="string")item=item[0];
    if(plain(item))flatten(item,name,out);else out[name]=item;});return out;}
function assign(patch){
    var wanted=plain(patch)?patch:{},now=vars(),stat=plain(wanted.stat_data)?wanted.stat_data:null,rest={};
    Object.keys(wanted).forEach(function(key){if(key!=="stat_data")rest[key]=wanted[key];});
    var before=flatten(now,"",{}),all=flatten(rest,"",{}),deep=stat===null?{}:flatten(stat,"",{});
    // 平铺的一份与 stat_data 里都写了同一项时，以改动过的那个为准。
    Object.keys(deep).forEach(function(key){if(!(key in all)||all[key]===before[key])all[key]=deep[key];});
    var ops=Object.keys(all).filter(function(key){return all[key]!==before[key];}).map(function(key){return {op:"set",key:key,value:all[key]};});
    if(ops.length===0)return Promise.resolve(getVariables());
    return card.patchVars(ops).then(function(next){var shot=latest();if(shot)shot.vars=Object.assign({},shot.vars,next);return getVariables();});}
function messages(){var now=latest();return (now?now.turns:[]).map(function(turn,index){return {message_id:index,name:turn.speaker,role:turn.kind==="user"?"user":"assistant",is_hidden:false,message:turn.text,data:{stat_data:tree(vars())},extra:{}};});}
function lastId(){return messages().length-1;}
function getChatMessages(range){
    var all=messages(),last=all.length-1,text=String(range===undefined?-1:range).replace(/\{\{lastMessageId\}\}/gi,String(last)),match=/^\s*(-?\d+)\s*(?:-\s*(-?\d+))?\s*$/.exec(text);
    if(match===null)return [];
    function place(value){var at=Number(value);return at<0?last+1+at:at;}
    var from=place(match[1]),to=match[2]===undefined?from:place(match[2]);
    return all.filter(function(item){return item.message_id>=Math.min(from,to)&&item.message_id<=Math.max(from,to);});}
function triggerSlash(line){
    var text=String(line).trim(),match;
    if((match=/^\/(?:r|roll)\s+([^|]+?)\s*(?:\|.*)?$/i.exec(text)))return card.rollDice(match[1]).then(function(roll){return String(roll.total);});
    if((match=/^\/setinput\s+([\s\S]+)$/i.exec(text)))return card.fillDraft(match[1].trim());
    if((match=/^\/send\s+([\s\S]+?)\s*(?:\|\s*\/trigger\s*)?$/i.exec(text)))return card.submitAction(match[1]);
    return Promise.reject(denied("triggerSlash "+text.split(/\s/)[0]));}
function generateRaw(config){var from=plain(config)?config:{user_input:config};return card.generateScoped("tavern.raw",{prompt:String(from.user_input||from.prompt||"").slice(0,4000)}).then(function(got){return got.text;});}
var bound=[];
function eventOff(name,callback){bound=bound.filter(function(item){if(item.name!==name||item.callback!==callback)return true;item.stop();return false;});}
function eventOn(name,callback){eventOff(name,callback);var stop=card.onTurnChange(function(){callback(lastId());});bound.push({name:name,callback:callback,stop:stop});return {stop:function(){eventOff(name,callback);}};}
function eventOnce(name,callback){var hold=eventOn(name,function(id){hold.stop();callback(id);});return hold;}
var names=new Proxy(Object.create(null),{get:function(target,key){return typeof key==="symbol"?undefined:key.toLowerCase();}});
function macros(text){var now=latest();return String(text).replace(/\{\{user\}\}/gi,now?now.game.player:"").replace(/\{\{char\}\}/gi,now?now.game.card:"");}
var settings=vault("extension_settings");
var helper={
    getVariables:getVariables,getAllVariables:getVariables,insertOrAssignVariables:assign,replaceVariables:assign,
    updateVariablesWith:function(update){return Promise.resolve(update(getVariables())).then(assign);},
    getChatMessages:getChatMessages,getLastMessageId:lastId,getCurrentMessageId:lastId,
    triggerSlash:triggerSlash,generate:generateRaw,generateRaw:generateRaw,
    eventOn:eventOn,eventOnce:eventOnce,eventRemoveListener:eventOff,
    substitudeMacros:macros,waitGlobalInitialized:function(){return Promise.resolve();}
};
function give(name,value){define(G,name,{value:value,writable:false,configurable:false});}
Object.keys(helper).forEach(function(name){give(name,helper[name]);});
give("TavernHelper",new Proxy(Object.freeze(helper),{get:function(target,key){if(typeof key==="symbol"||key in target)return target[key];throw denied("TavernHelper."+key);}}));
give("extension_settings",settings);
give("SillyTavern",vault("SillyTavern"));
give("tavern_events",names);
give("Mvu",Object.freeze({events:names,getMvuData:function(){return getVariables();}}));
}`;
