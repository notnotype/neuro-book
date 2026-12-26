import {createSubjectFixture, defineLabFixture} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixture} from "nbook/plugins/lab/web/scene-kit";

import type {AccountStatus, AccountView} from "../../shared/contracts";
import type AccountAvatar from "../components/AccountAvatar.vue";
import type AccountPanel from "../components/AccountPanel.vue";
import {withAccountText} from "./account-text";

const status = (patch: Partial<AccountStatus>): AccountStatus => ({phase: "signed-out", configured: true, skipped: false, account: null, expiresAt: null, lastError: null, quota: null, ...patch});
const view = (patch: Partial<AccountView> = {}): AccountView => ({status: status({}), unavailable: false, starting: false, loginUrl: null, blocked: false, startError: null, ...patch});
const ME = {sub: "u-1", username: "linxi", name: "林夕"};

/** 账号面板与书架头像的场景：四种状态、没配置、读不到、发起失败、浏览器拦了弹出窗口、英文。 */
const PANEL_SCENES = [
    {id: "signed-out", label: "未登录", input: {props: {view: view()}}},
    {id: "starting", label: "未登录：正在打开登录页", input: {props: {view: view({starting: true})}}},
    {id: "pending", label: "等待授权", input: {props: {view: view({status: status({phase: "pending"})})}}},
    {id: "pending-blocked", label: "等待授权：浏览器拦了弹出窗口", input: {props: {view: view({status: status({phase: "pending"}), loginUrl: "https://account.example/authorize?x=1", blocked: true})}}},
    {id: "signed-in", label: "已登录", input: {props: {view: view({status: status({phase: "signed-in", account: ME})})}}},
    {id: "expired", label: "登录已过期", input: {props: {view: view({status: status({phase: "expired", account: ME})})}}},
    {id: "not-configured", label: "这个版本没有开放账号登录", input: {props: {view: view({status: status({configured: false})})}}},
    {id: "unavailable", label: "连不上本机服务", input: {props: {view: view({status: null, unavailable: true})}}},
    {id: "start-error", label: "发起登录失败", input: {props: {view: view({startError: "discovery-failed"})}}},
    {id: "last-error", label: "上次授权被拒绝", input: {props: {view: view({status: status({lastError: "access-denied"})})}}},
    {id: "english", label: "英文界面", input: {props: {view: view()}}},
    {id: "step-signed-in-english", label: "英文界面：已登录", input: {props: {view: view({status: status({phase: "signed-in", account: ME})})}}},
];

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof AccountPanel>({
        component: "AccountPanel",
        scenes: PANEL_SCENES,
        load: async () => withAccountText(createSubjectFixture<typeof AccountPanel>((await import("../components/AccountPanel.vue")).default, {events: ["login", "cancel", "logout"], class: ""})),
    }),
    defineLabFixture<typeof AccountAvatar>({
        component: "AccountAvatar",
        scenes: PANEL_SCENES.slice(0, 8),
        load: async () => withAccountText(createSubjectFixture<typeof AccountAvatar>((await import("../components/AccountAvatar.vue")).default, {events: ["login", "cancel", "logout"], class: ""})),
    }),
];
