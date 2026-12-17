/**
 * 两阶段开箱引导。
 *
 * 第一阶段只落盘用户给的东西：偏好写进 `memory/PROFILE.md`（只写状态摘要），凭据写进各自的加密存储
 * （模型密钥、QQ 令牌、SMTP 口令都经 `cosmos.secrets`），不调用任何模型。
 * 第二阶段把推荐订阅源、默认看门狗规则、首个每日微应用（词汇）装好并做一次试探，
 * 每一步失败都只记在步骤日志里，不中断后面的步骤，也不回滚已经装好的部分（重跑是幂等的）。
 */

import type {CosmosAgentService} from "cosmos/plugins/agent/shared/contracts";
import type {CosmosQqService} from "cosmos/plugins/channels-qq/shared/contracts";
import type {CosmosRssService} from "cosmos/plugins/collectors-rss/shared/contracts";
import type {CosmosDigestService} from "cosmos/plugins/digest/shared/contracts";
import type {CosmosSettingsService} from "cosmos/plugins/settings/shared/contracts";
import type {CosmosWatchdogService} from "cosmos/plugins/watchdog/shared/contracts";
import {parseProfile, PROFILE_PATH, renderProfile} from "cosmos/shared/profile-doc";

import {ONBOARDING_SETTING_KEY} from "../shared/contracts";
import type {
    CosmosOnboardingService,
    OnboardingStatus,
    OnboardingStep,
    Stage1Input,
    Stage2Log,
    Stage2Options,
    Stage2Result,
    StepStatus,
} from "../shared/contracts";

export interface OnboardingDeps {
    readonly agent: CosmosAgentService;
    readonly qq: CosmosQqService;
    readonly rss: CosmosRssService;
    readonly watchdog: CosmosWatchdogService;
    readonly digest: CosmosDigestService;
    readonly settings: CosmosSettingsService;
    readonly clock: {now(): number};
}

interface StoredStatus {
    readonly stage1At?: number;
    readonly stage2At?: number;
    readonly stage2Log?: Stage2Log;
}

interface RecommendedSource {
    readonly name: string;
    readonly url: string;
    readonly tags: readonly string[];
}

/** 内置推荐：按关注领域里的关键词挑选；没有命中任何领域时给通用技术源。出厂默认，用户可在第二阶段请求里覆盖。 */
const RECOMMENDED: ReadonlyArray<{readonly match: readonly string[]; readonly sources: readonly RecommendedSource[]}> = [
    {match: ["ai", "人工智能", "大模型", "机器学习", "llm"], sources: [
        {name: "Simon Willison's Weblog", url: "https://simonwillison.net/atom/everything/", tags: ["ai"]},
        {name: "Hugging Face Blog", url: "https://huggingface.co/blog/feed.xml", tags: ["ai"]},
    ]},
    {match: ["半导体", "芯片", "算力", "液冷", "硬件", "基础设施"], sources: [
        {name: "SemiAnalysis", url: "https://semianalysis.substack.com/feed", tags: ["semiconductor"]},
    ]},
    {match: ["编程", "开发", "工程", "后端", "前端", "开源"], sources: [
        {name: "阮一峰的网络日志", url: "https://www.ruanyifeng.com/blog/atom.xml", tags: ["engineering"]},
        {name: "少数派", url: "https://sspai.com/feed", tags: ["engineering"]},
    ]},
];
const GENERIC_SOURCES: readonly RecommendedSource[] = [
    {name: "Hacker News 前页", url: "https://hnrss.org/frontpage", tags: ["tech"]},
];

const STARTER_WORDS = [
    {term: "latency", meaning: "延迟：一次请求从发出到收到响应的时间", example: "p99 latency spiked after the deploy."},
    {term: "throughput", meaning: "吞吐量：单位时间内处理的请求或数据量", example: "The new cache doubled our throughput."},
    {term: "idempotent", meaning: "幂等：重复执行与执行一次的效果相同", example: "Make the retry endpoint idempotent."},
    {term: "backpressure", meaning: "背压：下游处理不过来时向上游施加的限流信号", example: "Streams propagate backpressure to producers."},
    {term: "eventual consistency", meaning: "最终一致性：副本之间允许暂时不一致，但最终会收敛", example: "The feed is eventually consistent."},
] as const;

const SOURCE_LABEL: Record<string, string> = {rss: "RSS 订阅", qq: "QQ 群"};

function pickSources(domains: readonly string[]): RecommendedSource[] {
    const lowered = domains.map((domain) => domain.toLowerCase());
    const picked = RECOMMENDED.filter((group) => group.match.some((word) => lowered.some((domain) => domain.includes(word)))).flatMap((group) => group.sources);
    return picked.length > 0 ? picked : [...GENERIC_SOURCES];
}

export function createOnboardingService(deps: OnboardingDeps): CosmosOnboardingService {
    const {agent, qq, rss, watchdog, digest, settings, clock} = deps;

    const stored = (): StoredStatus => (settings.raw(ONBOARDING_SETTING_KEY) as StoredStatus | undefined) ?? {};
    const saveStored = async (patch: StoredStatus): Promise<void> => {
        const result = await settings.set(ONBOARDING_SETTING_KEY, {...stored(), ...patch});
        if (!result.ok) throw new Error(`onboarding status not saved: ${result.detail}`);
    };

    const readProfile = async () => {
        const file = await agent.memory.read(PROFILE_PATH);
        return file.ok ? {profile: parseProfile(file.value.content), hash: file.value.hash} : {profile: parseProfile(""), hash: null};
    };

    const status = async (): Promise<OnboardingStatus> => {
        const state = stored();
        const model = await agent.modelConnection.view();
        const email = watchdog.getEmailConfig();
        const connection = qq.getConnection();
        const {profile} = await readProfile();
        return {
            stage1: {done: state.stage1At !== undefined, completedAt: state.stage1At ?? null},
            stage2: {done: state.stage2At !== undefined, completedAt: state.stage2At ?? null, log: state.stage2Log ?? null},
            profile: {domains: profile.domains, sourceTypes: profile.sourceTypes, microApps: profile.microApps},
            credentials: {
                model: {configured: model.configured, hasKey: model.hasKey, modelId: model.modelId},
                qq: {baseUrl: connection.baseUrl, hasToken: connection.hasToken},
                smtp: {configured: email.configured, hasCredentials: email.hasCredentials},
            },
        };
    };

    /** 第二阶段的实际装配；调用方经 `runStage2` 排队进入。 */
    const assemble = async (options: Stage2Options): Promise<Stage2Result> => {
        if (stored().stage1At === undefined) return {ok: false, code: "stage1_required", message: "Complete stage 1 before assembling."};
        const startedAt = clock.now();
        const {profile} = await readProfile();
        const steps: OnboardingStep[] = [];
        const summarize = (items: OnboardingStep["items"]): StepStatus => (items.length === 0 ? "skipped" : items.every((item) => item.status === "failed") ? "failed" : "ok");

        // 1. 推荐订阅源（已存在的地址跳过，所以重跑不会重复添加）
        const wanted = options.rssSources ?? (profile.sourceTypes.includes(SOURCE_LABEL["rss"]!) ? pickSources(profile.domains) : []);
        const rssItems: OnboardingStep["items"][number][] = [];
        const addedSourceIds: string[] = [];
        for (const source of wanted) {
            // 每个源添加前现查一次：本次装配里前面的源、或别处刚加的同地址订阅都要算进去。
            if (rss.listSources().some((existing) => existing.url === source.url)) {
                rssItems.push({label: source.name, status: "skipped", note: "already subscribed"});
                continue;
            }
            try {
                const added = await rss.addSource({name: source.name, url: source.url, ...(source.tags === undefined ? {} : {tags: source.tags})});
                addedSourceIds.push(added.id);
                rssItems.push({label: source.name, status: "ok", note: "subscribed"});
            } catch (error) {
                rssItems.push({label: source.name, status: "failed", note: error instanceof Error ? error.message : "add failed"});
            }
        }
        steps.push({id: "rss_sources", title: "添加推荐订阅源", status: wanted.length === 0 ? "skipped" : summarize(rssItems), detail: wanted.length === 0 ? "No RSS preference selected." : `${String(addedSourceIds.length)} of ${String(wanted.length)} sources added.`, items: rssItems});

        // 2. 默认看门狗规则（按名字去重）
        const ruleItems: OnboardingStep["items"][number][] = [];
        if (profile.sourceTypes.includes(SOURCE_LABEL["qq"]!)) {
            const existing = new Set(watchdog.listRules().map((rule) => rule.name));
            const defaults = [
                {name: "被 @ 提醒", kind: "mention" as const, pattern: "", severity: "alert" as const},
                ...profile.domains.map((domain) => ({name: `领域关注：${domain}`, kind: "keyword" as const, pattern: domain, severity: "watch" as const})),
            ];
            for (const rule of defaults) {
                if (existing.has(rule.name)) {
                    ruleItems.push({label: rule.name, status: "skipped", note: "already exists"});
                    continue;
                }
                try {
                    watchdog.addRule({...rule, cooldownSeconds: 600});
                    ruleItems.push({label: rule.name, status: "ok", note: "created"});
                } catch (error) {
                    ruleItems.push({label: rule.name, status: "failed", note: error instanceof Error ? error.message : "create failed"});
                }
            }
        }
        steps.push({id: "watchdog_rules", title: "创建默认看门狗规则", status: summarize(ruleItems), detail: ruleItems.length === 0 ? "QQ groups were not selected." : `${String(ruleItems.filter((item) => item.status === "ok").length)} rules created.`, items: ruleItems});

        // 3. 首个每日微应用：词汇（只在词表还没有内容时放起步词，不覆盖用户已有的）
        const microItems: OnboardingStep["items"][number][] = [];
        if (profile.microApps.includes("每日词汇")) {
            const today = await digest.vocabToday(1);
            if (today.total > 0) {
                microItems.push({label: "每日词汇", status: "skipped", note: "vocab.md already has words"});
            } else {
                const added = await digest.addVocab(STARTER_WORDS);
                microItems.push({label: "每日词汇", status: added.added > 0 ? "ok" : "failed", note: `${String(added.added)} starter words`});
            }
        }
        steps.push({id: "daily_micro_app", title: "准备每日微应用", status: summarize(microItems), detail: microItems.length === 0 ? "No micro app selected." : "Daily vocab ready.", items: microItems});

        // 4. 首次探测与试采集：只动这次新添加的订阅源，其余渠道按已配置情况各探一次
        const trialItems: OnboardingStep["items"][number][] = [];
        for (const sourceId of addedSourceIds) {
            const view = rss.getSource(sourceId);
            const label = view?.name ?? "RSS source";
            const probe = await rss.probe({sourceId});
            if (!probe.ok) {
                trialItems.push({label, status: "failed", note: `probe ${probe.status}`});
                continue;
            }
            const collected = await rss.collect(sourceId, "manual");
            trialItems.push({label, status: collected.status === "failed" ? "failed" : "ok", note: `collect ${collected.status}`});
        }
        if (profile.sourceTypes.includes(SOURCE_LABEL["qq"]!) && qq.getConnection().hasToken) {
            const probe = await qq.probe();
            trialItems.push({label: "QQ 渠道", status: probe.ok ? "ok" : "failed", note: `probe ${probe.status}`});
        }
        if (watchdog.getEmailConfig().configured) {
            const probe = await watchdog.probeEmail();
            trialItems.push({label: "邮件通知", status: probe.ok ? "ok" : "failed", note: probe.ok ? "probe ok" : `probe ${probe.code ?? "failed"}`});
        }
        steps.push({id: "trial_probe", title: "首次探测与试采集", status: summarize(trialItems), detail: `${String(trialItems.filter((item) => item.status === "ok").length)} of ${String(trialItems.length)} checks passed.`, items: trialItems});

        const log: Stage2Log = {startedAt, finishedAt: clock.now(), steps};
        await saveStored({stage2At: log.finishedAt, stage2Log: log});
        return {ok: true, log};
    };

    let stage2Tail: Promise<void> = Promise.resolve();

    return {
        status,

        async submitStage1(input: Stage1Input) {
            const domains = [...new Set(input.profile.domains.map((domain) => domain.trim()).filter((domain) => domain !== ""))];
            if (domains.length === 0) return {ok: false, code: "invalid_profile", message: "At least one non-empty domain is required."};
            try {
                // 凭据先写：画像里的“已配置”摘要要反映真实状态。
                if (input.model !== undefined) {
                    await agent.modelConnection.save({
                        baseUrl: input.model.baseUrl,
                        modelId: input.model.modelId,
                        ...(input.model.apiKey === undefined ? {} : {apiKey: input.model.apiKey}),
                        ...(input.model.keyless === true ? {keyless: true} : {}),
                    });
                }
                if (input.qq !== undefined) {
                    await qq.setConnection({
                        ...(input.qq.baseUrl === undefined ? {} : {baseUrl: input.qq.baseUrl}),
                        ...(input.qq.token === undefined ? {} : {token: input.qq.token}),
                    });
                }
                if (input.smtp !== undefined) await watchdog.setEmailConfig(input.smtp);

                const model = await agent.modelConnection.view();
                const connection = qq.getConnection();
                const email = watchdog.getEmailConfig();
                const summary = [
                    `模型：${model.configured ? `已配置（${model.modelId ?? "未命名"}）` : "未配置"}`,
                    `QQ 渠道：${connection.hasToken ? "已配置令牌" : "未配置令牌"}`,
                    `邮件通知：${email.configured ? "已配置" : "未配置"}`,
                ];
                const current = await readProfile();
                const written = await agent.memory.write(PROFILE_PATH, renderProfile({
                    domains,
                    sourceTypes: input.profile.sourceTypes.map((type) => SOURCE_LABEL[type] ?? type),
                    microApps: input.profile.microApps.map((app) => (app === "vocab" ? "每日词汇" : app)),
                    configSummary: summary,
                }), {...(current.hash === null ? {} : {expectedHash: current.hash}), createParents: true});
                if (!written.ok) return {ok: false, code: "save_failed", message: `Could not write ${PROFILE_PATH} (${written.code}).`};
                await saveStored({stage1At: clock.now()});
            } catch (error) {
                if (error instanceof Error && error.name === "InvalidConnectionError") return {ok: false, code: "invalid_connection", message: error.message};
                return {ok: false, code: "save_failed", message: error instanceof Error ? error.message : "Could not save onboarding settings."};
            }
            return {ok: true, status: await status()};
        },

        runStage2(options: Stage2Options = {}) {
            // 装配的每一步都是“先查已有、再添加”，只在串行时幂等：两次并发调用（双击、两个标签页）会在 await 处交错，
            // 各自按旧快照重复添加订阅源。排队执行，后到的那次看到的就是前一次装好的结果。
            const run = stage2Tail.then(() => assemble(options));
            stage2Tail = run.then(() => undefined, () => undefined);
            return run;
        },
    };
}
