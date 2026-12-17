/**
 * 把 OneBot 消息段压平成给人读的文字，同时把账号换成掩码、判断有没有 @ 机器人自己。
 */

import {maskTail} from "cosmos/shared/ids";

import type {OneBotMessage, OneBotSegment} from "./onebot-client";

export interface FlattenedMessage {
    readonly text: string;
    readonly mentionsSelf: boolean;
}

const CQ_AT = /\[CQ:at,qq=(\d+|all)[^\]]*\]/gu;
const CQ_ANY = /\[CQ:(\w+)(?:,[^\]]*)?\]/gu;

function placeholderFor(type: string): string {
    switch (type) {
        case "image": return "[图片]";
        case "face": return "[表情]";
        case "record": return "[语音]";
        case "video": return "[视频]";
        case "reply": return "";
        default: return `[${type}]`;
    }
}

export function flattenMessage(message: OneBotMessage, selfId: string | null): FlattenedMessage {
    let mentionsSelf = false;
    const atText = (target: string): string => {
        if (target === "all") return "@全体成员";
        if (selfId !== null && target === selfId) mentionsSelf = true;
        return `@${maskTail("qq", target)}`;
    };

    let text: string;
    if (Array.isArray(message.message)) {
        text = (message.message as readonly OneBotSegment[]).map((segment) => {
            if (segment.type === "text") return String(segment.data?.["text"] ?? "");
            if (segment.type === "at") return atText(String(segment.data?.["qq"] ?? ""));
            return placeholderFor(segment.type);
        }).join("");
    } else {
        const raw = typeof message.message === "string" ? message.message : (message.raw_message ?? "");
        text = raw.replace(CQ_AT, (_all, target: string) => atText(target)).replace(CQ_ANY, (_all, type: string) => placeholderFor(type));
    }
    return {text: text.replace(/\s+/gu, " ").trim(), mentionsSelf};
}
