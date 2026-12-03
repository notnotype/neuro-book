/* 首帧外置同步外观脚本（严格兼容 CSP script-src 'self'）：避免记住昼/夜偏好后首屏闪烁。 */
(function () {
    try {
        var saved = window.localStorage.getItem("nb-site-appearance");
        if (saved === "day") {
            document.documentElement.dataset.siteAppearance = "day";
            document.documentElement.style.backgroundColor = "#ece3d2";
            document.documentElement.style.colorScheme = "light";
        } else {
            document.documentElement.dataset.siteAppearance = "night";
            document.documentElement.style.backgroundColor = "#120c10";
            document.documentElement.style.colorScheme = "dark";
        }
    } catch (_e) {
        document.documentElement.dataset.siteAppearance = "night";
    }
})();
