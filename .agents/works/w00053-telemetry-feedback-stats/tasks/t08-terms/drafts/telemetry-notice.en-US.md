# NeuroBook Telemetry Notice

## Short version: one step in the first-run wizard

**What gets sent**

From the next start, NeuroBook sends basic facts such as version, system and language once a day, and reports that it is in use every 15 minutes while you use it. No account, device or random identifier is included, and your writing is never sent.

Two switches:

- **Basic statistics** (starts on): Once a day: version, system, language, rough region, days since the last report and the week the app was installed
- **Usage statistics** (starts off): Counts only error codes, unexpected exits and upgrade results, without your writing or logs

Notice in the workbench (when you skip the wizard or open the app in a browser): the title is "Basic statistics will be sent from the next start", the text is "Only basic facts such as version, system and rough region, plus an online heartbeat, with no identifier of any kind.", and the action is "Open settings".

---

## Full text: the complete notice on the settings page

Manifest versions: basic tier 1, usage tier 1. Last updated: 2026-12-01.

### In one sentence

NeuroBook sends a small amount of data that carries no account, device or random identifier, to help us understand how many people use it, which versions they use and which versions have problems. You can turn off every item in settings, and turning them off does not affect any feature of the app.

### What is sent: the tiers

The data is split into three tiers, and each tier has its own switch. They are "Basic statistics", "Online heartbeat" and "Usage statistics" on the "Privacy" page in settings.

| Tier | What is sent | When it is sent | Default | Switch |
|---|---|---|---|---|
| Basic tier: daily report | App version, release channel, how the app is run (desktop app or command line), operating system and major version, CPU architecture, interface language, region, days since the last report, the week the app was installed, whether "Usage statistics" is on, and where you saw this notice | At most one a day, at a random moment while the app is running | On | Basic statistics |
| Basic tier: online heartbeat | App version, how the app is run | At most once in each 15-minute period, at a random moment in that period, when a window has been connected and you have done something in the last 15 minutes | On | Online heartbeat (only takes effect while "Basic statistics" is on) |
| Usage statistics | For now only one category, "Stability": ranges for how many errors happened, counted by "built-in plugin plus error code", ranges for how many unexpected exits happened, and the upgrade result (none, succeeded, failed). After an unexpected exit or a failed upgrade, one more message that carries only an error code is sent on the next start | With each daily report; the message for an unexpected exit or a failed upgrade is sent on the next start | Off until you turn it on | Usage statistics (only takes effect while "Basic statistics" is on) |

How some fields are written:

- **Region**: the app uses your computer's time zone to work out one of eight regions (East Asia, Southeast Asia, South Asia, Europe, North America, Latin America, Middle East and Africa, Oceania). If it cannot work one out, it records "Other". The time zone itself is not sent.
- **Days since the last report**: the exact number for 1 to 28 days, "More than 28 days" for anything longer, and "First" for the first report. We use it to count how many installations were active recently, so we do not need to give you an identifier.
- **Week of installation**: sent only within 12 weeks of installing; after that it is recorded as "Earlier".
- **Operating system**: only the system name and major version are sent (for example Windows 11 or macOS 15). For Linux, the kernel version is not sent.
- **Interface language**: Simplified Chinese or English (US); anything else is recorded as "Other".
- **Counts in usage statistics**: exact numbers are not sent, only ranges: 0, 1, 2 to 4, 5 to 9, 10 to 49, and 50 or more.
- **Random ID**: each daily report carries a random ID. It is used only to avoid counting a report twice if it is sent again. The next report gets a new one, so it is not an identifier for you.

If we later want to add another category to usage statistics (for example how often features are used), we will ask for your agreement again first. See "Manifest versions and changes" below.

### What we explicitly do not collect

None of the following appears in any report:

- The text of your novel, world notes, prompts or conversations;
- File names, project names, file paths or your user name;
- Any kind of key, or the addresses of the model services you configured;
- Hardware fingerprints, or any installation identifier, account identifier or device identifier;
- Login credentials: reports do not read or record cookies or login information, and are not linked to your official site account.

Apart from "Usage statistics", the statistics you see in the app about your own computer (word counts, model usage and so on) are stored only on your computer and are never sent over the network.

Diagnostic reports and the feedback you write on your own are not covered by this notice. We will describe them separately when they go live.

### How to turn off each tier, and what it costs

Turning a tier off takes effect immediately: the matching data is no longer sent, and a request that is already being sent is not retried. The app keeps recording its on-device statistics and keeps showing them to you. Turning a tier off does not affect any feature of the app.

- **Basic statistics**: turn this item off in settings and all three kinds of report stop. The other two switches show as unavailable and explain why. The cost is that we do not know your installation is still in use, so we undercount active installations, and our data on version and system coverage will be lower than the real figures.
- **Online heartbeat**: turn it off on its own in settings to stop only the heartbeat; the daily report keeps going. The cost is that "how many copies are in use at the same time" undercounts you.
- **Usage statistics**: this is off by default and is sent only if you turn it on. Once you turn it off, stability counts are no longer sent, and counts recorded before you turned it on are not sent later. The cost is that it is harder for us to spot the errors and unexpected exits of a version in time.
- **Turning everything off**: set the environment variable `NBOOK_TELEMETRY=off` before starting. The app then stops reporting over the network and does not show the notice, and "Last sent" on the settings page shows "Off (environment variable)". The switches in settings are not changed; once you remove the variable, reports are sent according to the switches as before.
- **Development and test builds**: a build that is not an official release never sends anything. A command-line run with no interface cannot show you this notice, so it also sends nothing until the notice has been shown.

At any time, on the "Privacy" page in settings, you can click "View" on the "Next report to be sent" row to see the full text of the next daily report. It is identical, field by field, to what is actually sent.

The run in which you first see this notice sends nothing. The first report is sent from the next start, so you have a chance to turn it off first. On the day you turn on usage statistics, counts from before you turned it on are not in the report. If you leave the app closed for several days, only one report is sent at the next start; the missed days are not made up. A failed report does not show an error and does not affect any other feature, and the settings page shows the date of the last successful report.

### How the server handles it

Reports go to the statistics module of the NeuroBook official site. It uses its own address and does not require you to be signed in. The production host is outside mainland China; for where the data is stored, see the section "Data stored outside mainland China" in the official site's privacy policy.

- **Raw reports are kept for only 7 days.** Each report is stored under the date it was received and deleted day by day once it is 7 days old. It is not included in the nightly backup either.
- **Aggregated results are kept long term.** We count reports into numbers grouped by date, version, system and so on, and keep these totals long term. When a group has very few reports (fewer than 5), the admin panel shows it merged as "fewer than 5", but the stored totals are not merged.
- **We do not store the source IP.** The statistics module's database, logs and totals contain no source address. The rate limit that guards against abuse uses addresses only temporarily in memory and clears them when the time window ends.
- **Anti-abuse logs contain IPs for a short time.** The reverse proxy in front of the write endpoint keeps no access log. Its error log either carries no client address, or is stored in a separate file kept for at most 3 days. The service process's own log does not contain source addresses and is kept for at most 7 days through rotation. So we cannot write "we never store IPs"; we can only say it is for a short time.
- **Within 7 days, several reports may be matched to each other.** We do not give you any identifier, but during the 7 days that raw reports are kept, several reports from the same installation can be matched to each other by their combination of fields. So for now we promise only "no identifier, short retention", and we do not promise "cannot be linked". Before launching at scale, we plan to switch to storing only running counts instead of individual reports, or to reassess how long we keep them.
- **What the data is used for.** To see how many installations are active and how well each version is covered, to decide whether a version can keep being rolled out, to decide which systems and languages to support, and to see how many copies are in use at the same time. It is not linked to official site accounts.
- **The numbers on the dashboard are not a head count.** They count reports and heartbeats. A reinstall counts as a new installation, and one person on several computers counts as several. Forged reports could push the numbers up, so use them only as a trend.

### Manifest versions and changes

What we collect is decided by a public "collection manifest". The basic tier and the usage tier each have a version number. What the app sends comes only from this manifest, and there are no free-text fields. There are three kinds of change:

- **Only adding values or changing descriptions** (for example adding one entry to the feature list, or one code to the error code table): sending does not stop, and the change is recorded in the "Change log" at the end of this notice.
- **Adding a field to a tier, or changing a range boundary**: that tier pauses until you have seen the new notice in the app; the other tier is not affected.
- **Adding a category to usage statistics**: the "Usage statistics" switch goes back to off, and you have to turn it on again.

For the second and third kinds of change, the app tells you again. The collection manifest is part of the public code repository [github.com/notnotype/neuro-book](https://github.com/notnotype/neuro-book) (`packages/nb-site-telemetry-contract/src/manifest/`), and it states the values and purpose of every field.

### Information sent to third parties

These items do not go through our telemetry, but they send information to third parties, so we list them here for you to compare:

- **The model services you configure.** A model service you set up and use in NeuroBook (including relay services) receives the content of the requests you send it, which may include your text, world notes and conversations. This is a service you chose. The request goes straight from your computer to it and we do not handle it; how that service treats the content is governed by its own policy.
- **Update checks.** The desktop app's automatic update checks GitHub Releases and does not go through the official site. GitHub sees the source address of that request and handles it under its own policy.

### Contact us

For questions about telemetry, or to ask to see or delete a category of data, write to notnotype: notnotype@gmail.com. We reply within 15 days.

### Change log

- 2026-12-01: First version. Basic tier manifest version 1, usage tier manifest version 1.
