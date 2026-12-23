/** 测试与样例用：把一份卡的 JSON 拼成真的 PNG（一个像素），块的长度与校验都对。 */

import {crc32} from "../png";

const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
/** 1×1 的灰度图：IHDR 的内容，与压缩好的一行像素。 */
const HEADER = Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0);
const PIXELS = Uint8Array.of(0x78, 0x9c, 0x63, 0xf8, 0x0f, 0x00, 0x01, 0x01, 0x01, 0x00);

function concat(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
    const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
        result.set(part, offset);
        offset += part.length;
    }
    return result;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
    const body = concat([new TextEncoder().encode(type), data]);
    const head = new Uint8Array(4);
    const tail = new Uint8Array(4);
    new DataView(head.buffer).setUint32(0, data.length);
    new DataView(tail.buffer).setUint32(0, crc32(body));
    return concat([head, body, tail]);
}

export function textChunk(keyword: string, value: unknown): Uint8Array {
    const json = new TextEncoder().encode(JSON.stringify(value));
    let binary = "";
    for (const byte of json) binary += String.fromCharCode(byte);
    return chunk("tEXt", new TextEncoder().encode(`${keyword}\0${btoa(binary)}`));
}

/** `base` 给了就把文字块插进这张真的 PNG（放在 IEND 之前），不给用一个像素的图。 */
export function buildCardPng(chunks: Readonly<Record<string, unknown>>, base?: Uint8Array): Uint8Array<ArrayBuffer> {
    const texts = Object.entries(chunks).map(([keyword, value]) => textChunk(keyword, value));
    const end = chunk("IEND", new Uint8Array());
    if (base !== undefined) return concat([base.subarray(0, base.length - end.length), ...texts, end]);
    return concat([SIGNATURE, chunk("IHDR", HEADER), ...texts, chunk("IDAT", PIXELS), end]);
}

/** 自造的一张卡：文字条目、常驻、停用、脚本、变量、占位开场都有。结构仿常见的文字卡，文字全是自己写的。 */
export const SAMPLE_CARD = {
    spec: "chara_card_v3",
    spec_version: "3.0",
    data: {
        name: "雾港来信",
        description: "{{char}}是灰雾港的邮差公会留下的一册旧档案，讲一座靠钟声报时的港城。\n{{user}}在一个雨夜来到这里。",
        personality: "叙述克制，多写气味、光线与手上的动作。",
        scenario: "雨夜，{{user}}带着一封没有收件人的信走进旧邮局。",
        first_mes: "雨点顺着旧邮局的铅框窗往下坠。柜台后面，沈栖把灯芯拨高了一点。\n\n「这封信在架上等了七年。」她把信封推过来，「收件人那一栏，写的是你的名字。」\n\n*她其实早就听见了门外的脚步声。*\n<script>setvar(\"affection\", 12); renderStatusBar();</script>",
        alternate_greetings: [
            "退潮以后，灯塔的石阶露出一截。沈栖提着灯走在前面，没有回头。\n\n「第七级是松的。」她说。",
            "<StatusPlaceHolderImpl/>",
        ],
        mes_example: "<START>\n{{user}}: 你在等谁？\n{{char}}: 「等一个会问这句话的人。」",
        system_prompt: "用第三人称写，每次不超过三百字。",
        post_history_instructions: "",
        creator_notes: "自造样例。",
        creator: "NeuroBook",
        character_version: "1.0",
        tags: ["轻悬疑", "港城"],
        character_book: {
            entries: [
                {keys: ["旧邮局", "邮局"], content: "旧邮局在灰雾港北崖下，三十年前停止投递，柜台后的分拣架仍按旧街名排列。", comment: "旧邮局", insertion_order: 100, enabled: true},
                {keys: ["钟声"], content: "灰雾港靠钟声报时。钟楼的钟每敲一次，就有一封信从架上消失。", comment: "钟声报时", constant: true, insertion_order: 90, enabled: true},
                {keys: ["沈栖"], content: "沈栖，旧邮局的守夜人，左手戴一只灰线手套，从不说自己等了多久。{{setvar::met::1}}", comment: "沈栖", insertion_order: 80, enabled: true},
                {keys: ["灯塔", "石阶"], content: "灯塔在防波堤尽头，石阶第七级是松的，熟客会下意识避开。", comment: "灯塔", insertion_order: 70, enabled: true},
                {keys: ["回收令"], content: "议会签发的回收令：凡私藏旧信者，信与人名一并收回。", comment: "回收令", insertion_order: 60, enabled: false},
                {keys: ["/状态栏.*/i"], content: "<div class=\"hud\">{{getvar::affection}}</div>", comment: "状态栏", insertion_order: 10, enabled: true},
            ],
        },
        extensions: {regex_scripts: [{scriptName: "状态栏美化", findRegex: "/<hud>/g"}]},
    },
} as const;
