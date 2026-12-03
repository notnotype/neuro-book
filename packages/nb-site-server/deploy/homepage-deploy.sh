#!/usr/bin/env bash
# NeuroBook 静态宣传站（neurobook.net）主机端原子发布与 1 秒回滚脚本。
# 用法：
#   sudo ./homepage-deploy.sh deploy /tmp/nb-homepage-<sha>.tar.gz
#   sudo ./homepage-deploy.sh rollback
set -euo pipefail
BASE_DIR="${NB_SITE_STATIC_DIR:-/srv/nb-site-static}"
RELEASES_DIR="${BASE_DIR}/releases"
CURRENT_LINK="${BASE_DIR}/current"
KEEP_RELEASES=3

cmd="${1:-}"
case "${cmd}" in
    deploy)
        tarball="${2:-}"
        if [[ -z "${tarball}" || ! -f "${tarball}" ]]; then
            echo "用法：$0 deploy <dist-site.tar.gz>" >&2
            exit 2
        fi
        install -d -m 755 "${RELEASES_DIR}"
        release_id="$(date -u +%Y%m%dT%H%M%SZ)-$$"
        release_dir="${RELEASES_DIR}/${release_id}"
        install -d -m 755 "${release_dir}"
        tar -xzf "${tarball}" -C "${release_dir}"
        if [[ ! -f "${release_dir}/index.html" || ! -f "${release_dir}/download/index.html" ]]; then
            rm -rf "${release_dir}"
            echo "错误：压缩包内缺少 index.html 或 download/index.html，已中止并清理" >&2
            exit 1
        fi
        ln -sfn "${release_dir}" "${BASE_DIR}/current.next"
        mv -Tf "${BASE_DIR}/current.next" "${CURRENT_LINK}"
        echo "已原子切换 ${CURRENT_LINK} -> ${release_dir}"

        # 仅保留最近 KEEP_RELEASES 个版本（排除当前指向版本）
        mapfile -t all_releases < <(find "${RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d | sort -r)
        if (( ${#all_releases[@]} > KEEP_RELEASES )); then
            for old in "${all_releases[@]:KEEP_RELEASES}"; do
                if [[ "${old}" != "${release_dir}" ]]; then
                    rm -rf "${old}"
                    echo "已清理旧版：${old}"
                fi
            done
        fi
        ;;
    rollback)
        if [[ ! -L "${CURRENT_LINK}" ]]; then
            echo "错误：${CURRENT_LINK} 不存在" >&2
            exit 1
        fi
        active="$(readlink -f "${CURRENT_LINK}")"
        mapfile -t all_releases < <(find "${RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d | sort -r)
        target=""
        for candidate in "${all_releases[@]}"; do
            if [[ "${candidate}" != "${active}" ]]; then
                target="${candidate}"
                break
            fi
        done
        if [[ -z "${target}" ]]; then
            echo "错误：没有可回滚的上一版目录" >&2
            exit 1
        fi
        ln -sfn "${target}" "${BASE_DIR}/current.next"
        mv -Tf "${BASE_DIR}/current.next" "${CURRENT_LINK}"
        echo "已原子回滚 ${CURRENT_LINK} -> ${target}"
        ;;
    *)
        echo "用法：$0 deploy <tar.gz> | rollback" >&2
        exit 2
        ;;
esac
