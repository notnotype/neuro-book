**Title:** [Feature Request] Let the runtime Updater use a proxy (HTTPS_PROXY / system proxy / explicit option)

### Problem

#533 made the Hutch CLI respect `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` (thanks!). The updater that ships inside a built app still connects directly, so users who can only reach GitHub through a proxy cannot update.

What we observed with an installed app on Windows 11 (baseUrl = GitHub Releases `latest/download`):

- The machine reaches GitHub through the Windows system proxy (Settings → Proxy → manual, `127.0.0.1:7890`). No proxy environment variables are set.
- `checkForUpdate` sometimes succeeds, because the manifest is small. `downloadUpdate` fails with `Delta preparation unavailable (HttpConnectionClosing); streaming the full update`, followed by connection resets.
- The same 93 MB `stable-win-x64-*.tar.zst` downloads at about 45 KB/s directly and about 8.6 MB/s through the proxy (curl, same machine).

In 2.0.6 the download runs in `extractor.exe`. In 2.0.8 the check and the download run in `ElectrobunCore.dll`. Neither binary contains any proxy variable names or a WinHTTP/WinINet proxy lookup; the only proxy-related string is the `proxy-authorization:` header from the Zig HTTP client. `api/sdks/main` has no proxy option either. As far as we can tell, there is currently no way to route updater traffic through a proxy.

### Request

Any of these would solve it. The first two would be ideal together:

1. **Read the standard variables in the native updater**: `HTTPS_PROXY`, `HTTP_PROXY`, `ALL_PROXY` (and lowercase), and `NO_PROXY`, the same way Hutch now does.
2. **An explicit runtime option**, for example `Updater.setProxy(url | null)` or a `proxy` field passed at configure time. GUI apps started from the Start menu or Dock do not inherit shell variables. Apps that already have their own network settings, or that read the OS proxy themselves, could then pass the proxy they resolved. The proxy would need to apply to both `checkForUpdate` and `downloadUpdate`, including patch downloads and the full-archive fallback.
3. Optionally, **fall back to the OS system proxy** when nothing else is set: Windows `Internet Settings` `ProxyServer`, macOS `scutil --proxy`.

An HTTP CONNECT proxy for https URLs would cover the common case. We are happy to test a beta on Windows behind a proxy.
