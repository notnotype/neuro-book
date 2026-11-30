---
version: 2026-12-01
---

This policy explains how the NeuroBook official site (the "official site") handles your account data. Your novels are stored on your own computer. The new official site does not offer cloud backup and does not receive your writing. The NeuroBook app also sends usage statistics to the official site, and that has its own telemetry notice; this page only summarizes it.

## Who we are and how to reach us

The official site's data is handled by notnotype ("we"). For any question or request about your data, write to notnotype@gmail.com.

## What account data we collect

We collect only the data needed to register, sign in and manage an account. The table below lists each item with its purpose and how long we keep it.

| Data | Purpose | Retention |
|---|---|---|
| User name (3 to 30 characters: lowercase letters, digits, underscores and dots; cannot be changed after registration) | Signing in, telling accounts apart | While the account exists |
| Display name, avatar address, website, bio (the last three are optional) | Your own profile, as you set it | While the account exists; you can change it at any time |
| Email (required, unique across the whole site, and we do not verify it) | Signing in, telling accounts apart; the first version of the official site sends no email | While the account exists; you can change it at any time |
| Password | Signing in. Only a hash is stored, never the plain text, and we cannot see your password | While the account exists |
| The registration code you used to register, and who invited you | Controlling who can register; recording who invited whom. Registration codes and invite codes are stored as plain text, and administrators can see them | While the account exists |
| Invite codes you generate (at most 10 valid at the same time) and how many times each has been used | Inviting others to register | While the account exists |
| Consent record: which version of the terms you agreed to, whether you agreed to storing data outside mainland China, and when | Proof that you agreed, and deciding whether you need to agree again when the terms change version | While the account exists |
| Linked Google or GitHub identity: the provider name, the stable ID the provider gives, the name of the provider account (the login name for GitHub, the email for Google), and when it was linked | Letting you sign in with Google or GitHub, and letting you recognize which account is linked. After linking, the provider account name is not updated when it changes on their side, and only you can see it | While the account exists; you can unlink it yourself |
| Sessions: when each was created, when it was last used (to within an hour), and the browser name and system name | Keeping you signed in, and letting you see and end your own sign-ins on the account page. We do not store the source address or the raw browser identifier | See "Sessions and cookies" below |
| The time of your most recent successful sign-in | Shown in the admin's account list | While the account exists |
| The authorizations you gave to external apps: which app, which scopes, when | Letting you view and revoke authorizations | Until revoked; an authorization code expires after 10 minutes and an access token after 1 hour, and only a digest of the token is stored |
| Admin action records: banning, unbanning, changing a role, ending sessions, resetting a password, recording who did what to whom and when | Tracing admin actions. Contains no passwords | Kept long term |
| Counts of sign-in and registration attempts (by source address and user name) | Preventing password guessing and bulk registration. Kept only in memory and reset when the service restarts | Counted over a time window (a few minutes to an hour) and never written to disk |
| Source addresses in the reverse proxy's error log (the reverse proxy keeps no access log; the service process's own log contains no source addresses) | Troubleshooting and responding to attacks | At most 3 days |
| Nightly backup | Preventing data loss. It contains the account data above and is stored on the same host | The latest 7 are kept by default and older ones are deleted |

Apart from the purposes written in the table, we do not use this data for anything else.

## What we take when you sign in with Google or GitHub

We take data from Google or GitHub only when you choose to sign in, register or link with them, and we take only the few items needed to identify you and set up the account.

- **Google**: we request the openid, email and profile scopes. We use the stable ID of your Google account, your email, and whether Google has verified the email. At registration we accept only an email that Google marks as verified.
- **GitHub**: we request the read:user and user:email scopes. We use the stable ID of your GitHub account, your login name, and your verified primary email.
- **What we store**: the provider name, the stable ID the provider gives, and the name of the provider account (see the table above); at registration, also the email the provider gives. **We do not store** the access token, refresh token or ID token that the provider gives.
- **How we recognize you**: later sign-ins are matched by "provider plus stable ID", not by email. We never merge two accounts because their emails are the same.
- **Purpose**: only signing in, registering and linking.
- An account registered through social sign-in has no password; you can set one at any time. Your user name, display name and registration code are what you entered on our pages, not taken from the provider.

## Sessions and cookies

After you sign in, we set a cookie in your browser to keep you signed in. During social sign-in we set another short-lived cookie. The official site does not run its own traffic analytics.

- **Sign-in cookie**: it is named `__Host-nbsite.session_token`. It is sent only over HTTPS, page scripts cannot read it (HttpOnly), other subdomains under the same parent domain cannot read or write it, and cross-site requests are restricted from carrying it (SameSite=Lax).
- **Lifetime**: 30 days by default (a deployment can set it between 2 and 365 days). It is extended while you use it, at most once a day. When you sign out, the current session ends. If the account is banned, its role is changed, or its password is changed or reset, earlier sessions also end. One account can have several sessions at once, and you can see and end them on the account page.
- **During social sign-in**: when you start a Google or GitHub sign-in, a short-lived state cookie is set to confirm that the same browser is coming back. It is valid for 10 minutes and can be used only once.
- **Browser local storage**: the light or dark appearance you choose is kept in the browser's local storage. Before you go to Google or GitHub, what you have already filled in on the registration page and the continue marker on the sign-in page are kept briefly in this tab's temporary storage; they are read and deleted when you come back, and expire after 10 minutes. These are kept only in your browser.
- The address where we receive app telemetry does not read or record cookies or sign-in credentials.

## Viewing, correcting, deleting and closing

You can view and correct most of your data yourself. Deleting and closing an account currently has to be handled by us by hand.

- **View**: on the account page you can see your profile, email, whether you have set a password, the Google and GitHub accounts you have linked, your sign-in sessions, your invite codes, and the authorizations you gave to external apps.
- **Correct**: you can change your display name, email, avatar, website and bio directly. You can change your password. You can unlink Google or GitHub (at least one way to sign in must remain). You can end sessions, revoke authorizations and disable invite codes. You cannot change your user name after registration.
- **Export**: the official site has no self-service export. Write to notnotype@gmail.com to ask for a copy of your account data, and we will send it to you within 15 days.
- **Deleting and closing**: the official site currently has no self-service way to close an account. To close yours, write to notnotype@gmail.com from the email you registered with. After we confirm it is you, we delete the account within 15 days. What is deleted: the account and profile, linked Google and GitHub identities, sign-in sessions, authorizations you gave to external apps, and invite codes you generated. Admin action records stay, but they no longer contain anything that identifies you. Copies in the nightly backup disappear as backups rotate, within 7 days after deletion. Your user name is never assigned to anyone else again, so that nobody can impersonate you.
- **Withdrawing consent**: when you registered you agreed to the terms and to storing data outside mainland China, and both are required to use an account. If you no longer agree, ask us to close your account.
- We do not verify email, so anyone who has a registration code could have registered first with someone else's email. If you find that your email has been used by someone else, contact us to deal with it; when we do, we will not transfer the other person's account to you.

## Who we give data to

We do not offer your account data to third parties on our own. It is sent out only in the following cases:

- **External apps you authorize**: when another app lets people sign in with an official site account, it can get your account ID only after you click to agree on the authorization page. Depending on the scopes you agree to, it also gets your user name and display name, and whether your email is still to be filled in; an account whose email is not yet filled in has no email provided. The official site does not verify email, so the email is always marked "unverified". You can revoke the authorization at any time on the account page, and once you do, the access tokens under it stop working.
- **Google and GitHub**: when you choose to sign in with them, they learn that you are signing in to the official site, and handle that under their own policies.
- **Service providers**: the official site's server is rented from DMIT (data center in Los Angeles, USA), and the account data is stored on this server; DMIT provides only the server and does not otherwise handle the data. Domain registration and DNS use DNSPod (Tencent Cloud), which does not touch account data. We do not use any third-party email, logging, analytics or backup service.

We do not sell your personal information.

## Data stored outside mainland China

The official site's production host is outside mainland China, so your account data is stored and handled there. That is why we ask you to tick a separate box to agree when you register.

- **Where it is stored**: Los Angeles, USA, on a server provided by DMIT.
- **Which data**: all the data in the table "What account data we collect" above.
- **Recipient outside mainland China**: us, notnotype, contact notnotype@gmail.com.
- **Purpose and method**: the purpose is the one written in the table above; we store and handle the data directly on our host outside mainland China.
- **How to exercise your rights**: see "Viewing, correcting, deleting and closing" above, and write to notnotype@gmail.com.
- **If you do not agree**: if you do not agree to storing data outside mainland China, you cannot register an account. If the terms or this consent change and you sign in with an existing account, you will first see a page asking you to agree again; if you do not agree, you can only view your own profile, submit your consent or sign out, and cannot use the account's other features.
- **Backup**: the nightly backup is stored on the same host, so if the host is lost, the data and the backups are lost together. We have no off-site backup now; if we add one later, we will state here where the copy is stored.

## Statistics reported by the app

The NeuroBook app sends us usage statistics. These carry no account, device or random identifier and are not linked to your official site account. The rules are in the separate telemetry notice; only a summary is given here.

- **Sent by default**: one daily report of basic facts (app version, operating system and version, interface language, region and so on) and an online heartbeat. You can turn them off in the app's settings.
- **Sent only with your consent**: "Usage statistics" is off by default and is sent only after you turn it on.
- **Not collected**: the text of your novel, world notes, prompts, conversations, file names, project names, keys, the addresses of model services, and hardware fingerprints.
- **Retention**: raw reports are deleted after 7 days on the server, and aggregated data is kept long term. Anti-abuse logs contain source addresses for a short time. During those 7 days, several reports from the same installation can be matched to each other by their combination of fields, so we say only "no identifier, short retention".
- The full notice is attached at the end of this page as "Appendix: NeuroBook Telemetry Notice", and you can also see it on the "Privacy" page in the app's settings.

## Feedback and surveys

When feedback you send on your own and surveys go live, we will tell you separately.

## Data from the previous official site

If you had an account on the previous version of the official site, we import the account data into the new site, and the rest stays in a snapshot of the old site.

- **Imported into the new site**: user ID, user name, display name, avatar, website, bio, role and status, creation time and last sign-in time, password hash, GitHub identity, registration codes and invite codes, and how they were used. The old site had no email, so an imported account gets a placeholder email marked "to be filled in". After you sign in you will be asked to fill it in, and first to agree to the new terms and policy.
- **Not imported, left in the old site's snapshot**: sessions (you will need to sign in again), device codes and tokens, old OAuth clients and tokens, workshop content, and cloud backups. These features are unavailable until they are rebuilt on the new site. The snapshot is kept for 90 days after the new site goes live and then deleted.
- The import is done on the same host and creates no new transfer out of mainland China.

## How this policy changes

The privacy policy and the terms of service share one version number, which is the version date at the top of the page. When the policy is updated, we change the version date and update the text here.

If you sign in with an existing account after the version changes, you are first taken to a page that asks you to agree again; until you agree, you can only view your own profile, submit your consent or sign out. We have no separate way to notify you by email (the official site sends no email now), so please rely on this page at sign-in. Whatever the size of the change, a new version date always requires you to agree again.

Changes to the telemetry notice in the NeuroBook app are handled as described in "Manifest versions and changes" in the telemetry notice.

## Contact us

notnotype
notnotype@gmail.com

If you have questions about how we handle your data, want to exercise the rights above, or want to complain, write to the email address above. We reply within 15 days.
