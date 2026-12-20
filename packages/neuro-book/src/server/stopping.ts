/**
 * 停止的通知（docs/specs/runtime/server-host.md）：宿主能力 `serverStoppingKey` 的登记表。停止序列封闭接纳的同一个同步段里调 `notify`，
 * 会长时间占着在途请求的插件据此提前收尾，不拖满排空的上限。登记按调用方入口区分，入口停止时随门面撤下。
 */

import type {DiagnosticInput} from "@notnotype/nb-runtime/diagnostics";
import {perConsumer} from "@notnotype/nb-runtime/services";
import type {ConsumerIdentity, PerConsumerProvision} from "@notnotype/nb-runtime/services";

import type {ServerStopping} from "nbook/shared/host";

export interface StoppingNotices {
    /** 宿主能力 `serverStoppingKey` 的提供。 */
    readonly provision: PerConsumerProvision<ServerStopping>;
    /** 停止开始：每个监听者调一次，之后登记的当场调用。重复调用没有作用。 */
    notify(): void;
}

interface Registration {
    readonly plugin: string;
    readonly listener: () => void;
}

export function createStoppingNotices(report: (record: DiagnosticInput) => void): StoppingNotices {
    const registrations = new Set<Registration>();
    const byFacade = new Map<ServerStopping, Set<Registration>>();
    let stopping = false;
    const call = ({plugin, listener}: Registration): void => {
        try {
            listener();
        } catch (error) {
            report({level: "warn", event: "runtime.stopping.listener-failed", message: `插件 ${plugin} 处理停止的通知时出错`, error, source: {plugin}});
        }
    };
    return {
        provision: perConsumer((consumer: ConsumerIdentity): ServerStopping => {
            const own = new Set<Registration>();
            const facade: ServerStopping = {
                onStopping: (listener) => {
                    const registration: Registration = {plugin: consumer.plugin ?? consumer.instanceId, listener};
                    if (stopping) {
                        call(registration);
                        return () => undefined;
                    }
                    registrations.add(registration);
                    own.add(registration);
                    return () => {
                        registrations.delete(registration);
                        own.delete(registration);
                    };
                },
            };
            byFacade.set(facade, own);
            return facade;
        }, (facade) => {
            for (const registration of byFacade.get(facade) ?? []) registrations.delete(registration);
            byFacade.delete(facade);
        }),
        notify: () => {
            if (stopping) return;
            stopping = true;
            for (const registration of [...registrations]) call(registration);
        },
    };
}
