/**
 * 每家拿密钥的资料（docs/specs/models/connect.md 输出 4、8、14）：数据在 `provider-guides.json`，改一家的网址或说法只改那份文件。
 * 没核实过的项不写，界面退回通用说法；有网址就要写核实的日期与依据（测试核对）。接上模型面板与新手引导读同一份。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import data from "./provider-guides.json";

const Https = Type.String({pattern: "^https://"});
export const ProviderGuideSchema = Type.Object({
    /** 界面上的名字（“Kimi”而不是模板名“Moonshot”）。 */
    name: Type.String({minLength: 1}),
    /** 搜索时也认的说法。 */
    aliases: Type.Array(Type.String({minLength: 1})),
    /** 官网名：拿密钥那句话里的链接文字。 */
    site: Type.Optional(Type.String({minLength: 1})),
    keyUrl: Type.Optional(Https),
    /** 国际站的密钥页（有地区的模板选了国际站时用）。 */
    keyUrlGlobal: Type.Optional(Https),
    topUpUrl: Type.Optional(Https),
    /** 密钥的开头，贴错了能提醒。 */
    keyPrefix: Type.Optional(Type.String({minLength: 1})),
    /** 在国内要开代理才连得上。 */
    abroad: Type.Optional(Type.Boolean()),
    /** 按套餐付费：价钱写“算在套餐里”。 */
    plan: Type.Optional(Type.Boolean()),
    /** 替用户选模型的顺序：取第一个在这家列表里启用且能用的（输出 8）。 */
    prefer: Type.Optional(Type.Array(Type.String({minLength: 1}))),
    checked: Type.Optional(Type.Object({date: Type.String({pattern: "^\\d{4}-\\d{2}-\\d{2}$"}), basis: Type.String({minLength: 1})}, {additionalProperties: false})),
}, {additionalProperties: false});
export type ProviderGuide = Static<typeof ProviderGuideSchema>;

const GuidesSchema = Type.Record(Type.String(), ProviderGuideSchema);

/** 按模板 id 取资料；没有的家交回 undefined，调用方用模板名与通用说法。 */
export const PROVIDER_GUIDES: Readonly<Record<string, ProviderGuide>> = Value.Parse(GuidesSchema, data);

export const guideOf = (template: string): ProviderGuide | undefined => PROVIDER_GUIDES[template];
