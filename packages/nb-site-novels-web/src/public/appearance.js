(function () {
    try {
        var stored = window.localStorage.getItem("nb-site-novels.appearance");
        if (stored !== "light" && stored !== "dark") return;
        var root = document.documentElement;
        root.style.colorScheme = stored;
        root.dataset.nbAppearance = stored;
    } catch (_error) {
        // 存储禁用时按系统明暗呈现
    }
})();
