import {RELEASE_MANIFEST, SITE_BUN_ENGINE, SITE_STAGE, SITE_VERSION, stageLabel} from "./release-manifest";

export {RELEASE_MANIFEST, SITE_BUN_ENGINE, SITE_STAGE, SITE_VERSION, stageLabel};

export const SITE_LINKS = {
    download: "/download",
    github: "https://github.com/notnotype/neuro-book",
    releases: RELEASE_MANIFEST.latest.releaseUrl,
    releasesAll: "https://github.com/notnotype/neuro-book/releases",
    sourceTarball: RELEASE_MANIFEST.latest.sourceTarballUrl,
    sourceTree: RELEASE_MANIFEST.latest.sourceTreeUrl,
    docs: "https://github.com/notnotype/neuro-book#readme",
    installGuide: "https://github.com/notnotype/neuro-book#%E5%BF%AB%E9%80%9F%E5%BC%80%E5%A7%8B",
    pluginSdk: "https://github.com/notnotype/neuro-book/blob/master/packages/neuro-book/plugin-sdk/README.md",
    issues: "https://github.com/notnotype/neuro-book/issues",
    license: "/LICENSE",
    notices: "/THIRD-PARTY-NOTICES.txt",
    brand: "https://github.com/notnotype/neuro-book/blob/master/BRAND.md",
    discord: "https://discord.gg/bSQB7mNpHB",
    npm: "https://www.npmjs.com/package/@notnotype/neuro-book",
    account: "https://account.neurobook.net",
    privacy: "https://account.neurobook.net/privacy",
    terms: "https://account.neurobook.net/terms",
    qqGroup: "287447372",
    cliCommand: "bun add -g @notnotype/neuro-book && nbook",
} as const;
