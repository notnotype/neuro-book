/**
 * 认出卡里带的一份独立网页（docs/specs/roleplay/trial.md 输出 37）：原生的 `extensions.neurobook.frontend` 声明，或酒馆卡写在开场、
 * 正则替换里的整页 HTML。只当文字读，不执行；外网的脚本、样式、图片去掉，内嵌的图片与字体留下。
 *
 * 这里的清洗不是安全边界：漏认的写法由沙箱的 CSP 挡住。先去掉是为了让用户导入时就知道少了什么，也免得一打开满是被挡下的请求。
 * 输入是陌生人写的，所以逐字往前扫，不用会回溯的写法。
 */

import {plainName} from "./clean";

/** 卡片界面能要的能力；L0 打开就有，L1、L2 要用户逐项允许。 */
export const CARD_CAPABILITY_LEVELS = {theme: 0, snapshot: 0, turns: 0, resize: 0, draft: 1, dice: 1, vars: 1, submit: 2, generate: 2, services: 2} as const;
export type CardCapability = keyof typeof CARD_CAPABILITY_LEVELS;
export const CARD_CAPABILITIES = Object.keys(CARD_CAPABILITY_LEVELS) as readonly CardCapability[];

/** 卡作者写好的一处额外生成：界面只能点名用它、填几个空，不能自己写系统提示词。 */
export interface CardSlot {
    readonly id: string;
    readonly title: string;
    readonly prompt: string;
}

export interface CardFrontendManifest {
    readonly source: "native" | "tavern";
    readonly title: string;
    /** 清洗过的整页，内嵌资源已经写成 `data:`。 */
    readonly entry: string;
    readonly capabilities: readonly CardCapability[];
    /** 用到了酒馆或酒馆助手的接口。 */
    readonly stCompatDetected: boolean;
    /** 去掉的外网地址（图片、样式、字体、脚本、框架）。 */
    readonly strippedLinks: number;
    /** 其中整段去掉的外部脚本。 */
    readonly strippedScripts: number;
    /** 写在脚本文字里、没有改动的外网地址：运行时由沙箱挡下。 */
    readonly remoteInScripts: number;
    /** 留下的内嵌资源。 */
    readonly assets: readonly {readonly type: string; readonly bytes: number}[];
    readonly slots: readonly CardSlot[];
}

const ENTRY_MAX = 8 * 1024 * 1024;
const ASSETS_MAX = 200;
const SLOTS_MAX = 8;
const SLOT_PROMPT_MAX = 4000;
/** 整段不要的标签：CSP 与沙箱反正不让它们起作用。 */
const DROPPED = new Set(["link", "meta", "base", "iframe", "frame", "frameset", "object", "embed", "applet", "portal", "fencedframe"]);
const RAW_TEXT = new Set(["script", "style", "textarea", "title", "xmp"]);
const URL_ATTRIBUTES = new Set(["src", "href", "xlink:href", "poster", "data", "background", "action", "formaction", "ping", "manifest", "srcset", "imagesrcset", "cite", "longdesc"]);
const SAFE_DATA = /^data:(image\/(?:png|jpe?g|gif|webp|avif|svg\+xml|bmp|x-icon)|font\/[a-z0-9.+-]{1,40}|application\/(?:font-[a-z0-9-]{1,20}|x-font-[a-z0-9-]{1,20}|vnd\.ms-fontobject)|audio\/[a-z0-9.+-]{1,40}|video\/[a-z0-9.+-]{1,40})[;,]/iu;
const REMOTE = /^(?:[a-z][a-z0-9+.-]{0,30}:)?[\\/]{2}/iu;
const TAVERN = /\b(?:TavernHelper|SillyTavern|getVariables|insertOrAssignVariables|replaceVariables|updateVariablesWith|triggerSlash|getChatMessages|eventOn|extension_settings|generateRaw)\b/u;
const PAGE = /<(?:!doctype\s+html|html|body)\b/iu;

/** 从脚本里用到的名字推断要哪些能力。 */
const HINTS: ReadonlyArray<readonly [CardCapability, RegExp]> = [
    ["draft", /\bfillDraft\b|\/setinput\b/u],
    ["dice", /\brollDice\b|\/(?:r|roll)\s/u],
    ["vars", /\b(?:patchVars|insertOrAssignVariables|replaceVariables|updateVariablesWith)\b/u],
    ["submit", /\bsubmitAction\b|\/(?:send|trigger)\b/u],
    ["generate", /\b(?:generateScoped|generateRaw)\b/u],
    ["services", /\bcallPluginService\b/u],
];

type Json = Readonly<Record<string, unknown>>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

class Washer {
    links = 0;
    scripts = 0;
    remote = 0;
    readonly assets = new Map<string, {readonly type: string; readonly bytes: number}>();

    constructor(readonly packed: ReadonlyMap<string, string>) {}

    /** 收得下的地址原样交回（打包的资源换成它的内容），收不下的是 null。 */
    url(raw: string): string | null {
        const value = raw.replace(/&#(?:x([0-9a-f]{1,6})|(\d{1,7}));?/giu, (_all, hex: string | undefined, dec: string | undefined) => {
            const code = hex === undefined ? Number(dec) : Number.parseInt(hex, 16);
            return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
        }).replace(/&colon;/giu, ":").replace(/&sol;/giu, "/").replace(/[\t\n\r]/gu, "").trim();
        if (value === "" || value.startsWith("#")) return value;
        const packed = value.startsWith("asset:") ? this.packed.get(value.slice(6)) : value;
        const type = packed === undefined ? null : SAFE_DATA.exec(packed);
        if (packed !== undefined && type !== null) {
            const key = `${String(packed.length)}:${packed.slice(0, 80)}${packed.slice(-80)}`;
            if (!this.assets.has(key)) {
                if (this.assets.size >= ASSETS_MAX) return null;
                const body = packed.length - packed.indexOf(",") - 1;
                this.assets.set(key, {type: type[1]!.toLowerCase(), bytes: /;base64,/iu.test(packed.slice(0, 200)) ? Math.floor(body * 3 / 4) : body});
            }
            return packed;
        }
        if (REMOTE.test(value)) this.links += 1;
        // 相对地址没有根，`javascript:`、`blob:` 与别的方案也不留。
        return null;
    }

    css(source: string): string {
        const plain = source.replace(/@import\b[^;]{0,2000};?/giu, (rule) => {
            if (/(?:https?:)?\/\//iu.test(rule)) this.links += 1;
            return "";
        });
        const lower = plain.toLowerCase();
        let result = "";
        let from = 0;
        for (;;) {
            const start = lower.indexOf("url(", from);
            if (start < 0) return result + plain.slice(from);
            let at = start + 4;
            while (at < plain.length && /\s/u.test(plain[at]!)) at += 1;
            const quote = plain[at] === "\"" || plain[at] === "'" ? plain[at]! : "";
            const end = plain.indexOf(quote === "" ? ")" : quote, at + quote.length);
            const close = end < 0 ? -1 : plain.indexOf(")", end);
            if (close < 0) return `${result}${plain.slice(from, start)}none`;
            const kept = this.url(plain.slice(at + quote.length, end).trim());
            result += plain.slice(from, start) + (kept === null || kept === "" ? "none" : `url("${kept.replace(/["\\\n]/gu, encodeURIComponent)}")`);
            from = close + 1;
        }
    }

    script(source: string): string {
        this.remote += source.match(/(?:https?:|wss?:)\/\//giu)?.length ?? 0;
        return source;
    }

    html(source: string): string {
        const lower = source.toLowerCase();
        let result = "";
        let from = 0;
        for (;;) {
            const start = source.indexOf("<", from);
            if (start < 0) return result + source.slice(from);
            result += source.slice(from, start);
            if (source.startsWith("<!--", start)) {
                const end = source.indexOf("-->", start + 4);
                from = end < 0 ? source.length : end + 3;
                continue;
            }
            const closing = source[start + 1] === "/";
            const head = start + (closing ? 2 : 1);
            if (!/[a-z]/u.test(lower[head] ?? "")) {
                // `<!doctype>` 与 `<?xml?>` 由沙箱自己写，单独一个 `<` 是文字。
                if (source[head] === "!" || source[head] === "?") from = endOf(source, ">", head);
                else {
                    result += "<";
                    from = start + 1;
                }
                continue;
            }
            const tag = readTag(source, head);
            from = tag.end;
            if (DROPPED.has(tag.name)) {
                if (!closing) for (const [name, value] of tag.attributes) if (URL_ATTRIBUTES.has(name) && value !== null) this.url(value);
                continue;
            }
            if (closing) {
                result += `</${tag.name}>`;
                continue;
            }
            const raw = RAW_TEXT.has(tag.name);
            let body = "";
            if (raw) {
                let end = lower.indexOf(`</${tag.name}`, from);
                if (end < 0) end = source.length;
                body = source.slice(from, end);
                from = endOf(source, ">", end);
            }
            if (tag.name === "script") {
                const src = tag.attributes.find(([name]) => name === "src")?.[1] ?? null;
                const type = (tag.attributes.find(([name]) => name === "type")?.[1] ?? "").trim().toLowerCase();
                if (src !== null) {
                    this.scripts += 1;
                    if (REMOTE.test(src.trim())) this.links += 1;
                    continue;
                }
                // 这两种脚本只用来预取或改写别的地址。
                if (type === "speculationrules" || type === "importmap") continue;
            }
            result += `<${tag.name}`;
            for (const [name, value] of tag.attributes) {
                if (name === "srcdoc" || name === "nonce" || name === "integrity") continue;
                let kept = value;
                if (value !== null && URL_ATTRIBUTES.has(name)) {
                    kept = this.url(value);
                    if (kept === null) continue;
                } else if (value !== null && name === "style") kept = this.css(value.replaceAll("&quot;", "'"));
                result += kept === null ? ` ${name}` : ` ${name}="${kept.replaceAll("\"", "&quot;")}"`;
            }
            result += ">";
            if (raw) result += `${tag.name === "script" ? this.script(body) : tag.name === "style" ? this.css(body) : body}</${tag.name}>`;
        }
    }
}

const endOf = (source: string, mark: string, from: number): number => {
    const at = source.indexOf(mark, from);
    return at < 0 ? source.length : at + mark.length;
};

function readTag(source: string, head: number): {readonly name: string; readonly attributes: ReadonlyArray<readonly [string, string | null]>; readonly end: number} {
    const until = (from: number, stop: RegExp): number => {
        let at = from;
        while (at < source.length && !stop.test(source[at]!)) at += 1;
        return at;
    };
    let at = until(head, /[\s/>]/u);
    const name = source.slice(head, at).toLowerCase().replace(/[^a-z0-9:_-]/gu, "");
    const attributes: Array<readonly [string, string | null]> = [];
    const seen = new Set<string>();
    while (at < source.length) {
        at = until(at, /[^\s/]/u);
        if (at >= source.length || source[at] === ">") return {name, attributes, end: Math.min(source.length, at + 1)};
        const start = at;
        at = until(at + 1, /[\s/>=]/u);
        // 名字里的引号与尖括号会在写回时另起一个属性。
        const key = source.slice(start, at).toLowerCase().replace(/["'<>=`]/gu, "");
        const equals = until(at, /\S/u);
        let value: string | null = null;
        if (source[equals] === "=") {
            at = until(equals + 1, /\S/u);
            const quote = source[at];
            if (quote === "\"" || quote === "'") {
                const end = source.indexOf(quote, at + 1);
                value = source.slice(at + 1, end < 0 ? source.length : end);
                at = end < 0 ? source.length : end + 1;
            } else {
                const from = at;
                at = until(at, /[\s>]/u);
                value = source.slice(from, at);
            }
        }
        if (key !== "" && !seen.has(key)) {
            seen.add(key);
            attributes.push([key, value]);
        }
    }
    return {name, attributes, end: source.length};
}

/** 一段文字里的整页 HTML（代码围栏里的，或直接写着的），以及去掉它们以后剩下的文字。 */
export function splitPages(source: string, loose: boolean): {readonly text: string; readonly pages: string[]} {
    const isPage = (body: string): boolean => PAGE.test(body) || (loose && /<script\b/iu.test(body) && /<(?:div|section|main|style)\b/iu.test(body));
    const parts = source.split("```");
    // 围栏总在奇数段；第一行是语言名。
    const pages: string[] = [];
    const rest = parts.map((part, index) => {
        if (index % 2 === 0) return part;
        const body = part.slice(part.indexOf("\n") + 1);
        if (isPage(body)) {
            pages.push(body);
            return "";
        }
        // 最后一段没有收尾的围栏。
        return `\`\`\`${part}${index === parts.length - 1 ? "" : "```"}`;
    }).join("");
    if (pages.length > 0) return {text: rest, pages};
    if (!isPage(source)) return {text: source, pages};
    const start = Math.max(0, source.search(PAGE));
    const end = source.toLowerCase().lastIndexOf("</html>");
    const stop = end < start ? source.length : end + 7;
    return {text: source.slice(0, start) + source.slice(stop), pages: [source.slice(start, stop)]};
}

function finish(source: "native" | "tavern", title: string, html: string, options: {readonly packed?: ReadonlyMap<string, string>; readonly declared?: readonly CardCapability[] | null; readonly slots?: readonly CardSlot[]}): CardFrontendManifest | null {
    if (html.length > ENTRY_MAX) return null;
    const washer = new Washer(options.packed ?? new Map());
    const entry = washer.html(html).trim();
    if (entry === "" || entry.length > ENTRY_MAX) return null;
    const wanted = new Set<CardCapability>(options.declared ?? HINTS.flatMap(([capability, pattern]) => (pattern.test(entry) ? [capability] : [])));
    return {
        source,
        title: title || "卡片界面",
        entry,
        capabilities: CARD_CAPABILITIES.filter((capability) => CARD_CAPABILITY_LEVELS[capability] === 0 || wanted.has(capability)),
        stCompatDetected: TAVERN.test(entry),
        strippedLinks: washer.links,
        strippedScripts: washer.scripts,
        remoteInScripts: washer.remote,
        assets: [...washer.assets.values()],
        slots: options.slots ?? [],
    };
}

function native(data: Json, declared: Json): CardFrontendManifest | null {
    const packed = new Map<string, string>();
    for (const item of list(data["assets"])) if (isObject(item) && text(item["uri"]).startsWith("data:") && text(item["name"]) !== "") packed.set(text(item["name"]), text(item["uri"]));
    if (isObject(declared["assets"])) for (const [name, uri] of Object.entries(declared["assets"])) if (typeof uri === "string") packed.set(name, uri);
    const css = text(declared["css"]);
    const js = text(declared["js"]);
    const html = `${css === "" ? "" : `<style>${css.replace(/<\/style/giu, "")}</style>`}${text(declared["html"])}${js === "" ? "" : `<script>${js.replace(/<\/script/giu, "<\\/script")}</script>`}`;
    const slots = list(declared["slots"]).flatMap((item): CardSlot[] => {
        const id = isObject(item) ? text(item["id"]) : "";
        const prompt = isObject(item) ? text(item["prompt"]).trim() : "";
        return /^[a-z0-9][a-z0-9_-]{0,39}$/iu.test(id) && prompt !== "" && prompt.length <= SLOT_PROMPT_MAX ? [{id, title: plainName(text((item as Json)["title"]), 40) || id, prompt}] : [];
    }).slice(0, SLOTS_MAX);
    const names = Array.isArray(declared["capabilities"]) ? CARD_CAPABILITIES.filter((capability) => list(declared["capabilities"]).includes(capability)) : null;
    return finish("native", plainName(text(declared["title"]), 40), html, {packed, declared: names, slots});
}

/** 卡里带的网页；没有、或大得不像话时是 null。几处都有时取最长的一份。 */
export function readFrontend(data: Json): CardFrontendManifest | null {
    const extensions = isObject(data["extensions"]) ? data["extensions"] : {};
    const own = isObject(extensions["neurobook"]) ? extensions["neurobook"]["frontend"] : extensions["neurobook.frontend"];
    if (isObject(own)) return native(data, own);
    const pages = [text(data["first_mes"]), ...list(data["alternate_greetings"]).map(text)].flatMap((item) => splitPages(item, false).pages.map((html) => ({title: "", html})));
    for (const item of list(extensions["regex_scripts"])) {
        if (isObject(item) && item["disabled"] !== true) pages.push(...splitPages(text(item["replaceString"]), true).pages.map((html) => ({title: plainName(text(item["scriptName"]), 40), html})));
    }
    const [first] = pages.sort((a, b) => b.html.length - a.html.length);
    return first === undefined ? null : finish("tavern", first.title, first.html, {});
}
