# This file is a part of Julia. License is MIT: https://julialang.org/license
# Sourced by drivers that start guests: every proxy is a closed loopback port and Pkg is
# offline, so a guest reaches only 127.0.0.1.
export http_proxy=http://127.0.0.1:9
export https_proxy=$http_proxy all_proxy=$http_proxy HTTP_PROXY=$http_proxy HTTPS_PROXY=$http_proxy ALL_PROXY=$http_proxy
export no_proxy=127.0.0.1,localhost NO_PROXY=127.0.0.1,localhost
export JULIA_PKG_OFFLINE=true JULIA_PKG_SERVER=$http_proxy
