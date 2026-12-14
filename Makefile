.DEFAULT_GOAL := distribution
PYTHON ?= python3
prefix ?= /usr/local
share ?= $(DESTDIR)$(prefix)/share
SRCCACHE ?= $(JULIA_SOURCE)/deps/srccache
include notices.version

ifeq ($(strip $(WASI_NOTICES_DIR)),)
ifndef JULIA_SOURCE
$(error Set JULIA_SOURCE to the Julia checkout or WASI_NOTICES_DIR to a local notice tool)
endif
include $(JULIA_SOURCE)/deps/tools/wasi-source.mk
$(eval $(call wasi-source,wasi-notices,NOTICES,$(SRCCACHE)))
WASI_NOTICES_DIR := $(SRCCACHE)/$(NOTICES_SRC_DIR)
notice_input := $(WASI_NOTICES_DIR)/source-extracted
$(SRCCACHE):
	mkdir -p "$@"
endif

.PHONY: distribution install-receipt
distribution: $(notice_input)
	$(PYTHON) -B "$(WASI_NOTICES_DIR)/generate.py" "$(share)"

install-receipt: $(notice_input)
	JULIA_SOURCE="$(JULIA_SOURCE)" $(PYTHON) -B "$(WASI_NOTICES_DIR)/collect.py" \
		--host-source "$(CURDIR)" --host-dir "$(share)/wasi-host" --julia-dir "$(share)/julia" $(RECEIPT_ARGS)
