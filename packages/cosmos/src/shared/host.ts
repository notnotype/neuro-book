/**
 * 宿主能力服务键：后端宿主与浏览器宿主向运行实例注入的本地能力。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export interface StateRoot {
    readonly path: string;
}

export interface StartupEnv {
    readonly env: Readonly<Record<string, string | undefined>>;
}

export interface WindowNavigation {
    navigateDocument(href: string): void;
    reloadDocument(): void;
    openExternal(href: string): "opened" | "blocked";
    currentUrl(): string;
    replaceUrl(href: string): void;
}

export type WindowConnectionState = "online" | "offline";

export interface WindowConnection {
    state(): WindowConnectionState;
    onChange(listener: (state: WindowConnectionState) => void): () => void;
}

export const stateRootKey: ServiceKey<StateRoot> = defineServiceKey<StateRoot>("cosmos.host/state-root");
export const startupEnvKey: ServiceKey<StartupEnv> = defineServiceKey<StartupEnv>("cosmos.host/startup-env");
export const clockKey: ServiceKey<RuntimeClock> = defineServiceKey<RuntimeClock>("cosmos.host/clock");
export const windowNavigationKey: ServiceKey<WindowNavigation> = defineServiceKey<WindowNavigation>("cosmos.host/window-navigation");
export const windowConnectionKey: ServiceKey<WindowConnection> = defineServiceKey<WindowConnection>("cosmos.host/window-connection");
