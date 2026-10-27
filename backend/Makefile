.PHONY: install lint format typecheck test check check-py run run-ephemeral openapi clean guard \
        authorship authorship-history \
        web-install web-lint web-typecheck web-test web-build web smoke e2e matrix guard-web

# Prefer the project virtualenv when one exists, so `make check` behaves the
# same whether or not the caller remembered to activate it. Overridable by
# environment (`PY=... make check`) or command line (`make PY=... check`).
#
# `$(or ...)` rather than `?=`: with `?=` the value stays recursively expanded,
# so the probe subshell re-runs on every reference. This form is
# simply-expanded, evaluates the probe exactly once, and still yields to an
# environment or command-line override.
#
# A gate that silently runs against a different interpreter than the developer
# expects is not a gate, which is why `check` prints the one it used.
PY := $(or $(PY),$(shell [ -x .venv/bin/python ] && echo .venv/bin/python || command -v python3))

REQUIRED_TOOLS := ruff mypy pytest

# Fail immediately, with an instruction, rather than dying three targets in.
# The failure mode this prevents: `make check` gets partway, errors on a
# missing tool, and the developer concludes the gate is broken rather than
# their environment.
guard:
	@test -n "$(PY)" || { echo "error: no python interpreter found"; exit 1; }
	@$(PY) -c "import sys; sys.exit(0)" 2>/dev/null || { \
		echo "error: '$(PY)' is not a working interpreter"; exit 1; }
	@missing=""; for tool in $(REQUIRED_TOOLS); do \
		$(PY) -c "import importlib.util,sys; sys.exit(0 if importlib.util.find_spec('$$tool') else 1)" \
			2>/dev/null || missing="$$missing $$tool"; \
	done; \
	if [ -n "$$missing" ]; then \
		echo "error: missing dev tools for '$(PY)':$$missing"; \
		echo "       run 'make install', or activate the project venv,"; \
		echo "       or pass one explicitly: make PY=.venv/bin/python check"; \
		exit 1; \
	fi

install:
	$(PY) -m pip install -e ".[dev]"
	@git config core.hooksPath .githooks && echo "hooks enabled: core.hooksPath=.githooks"

# The authorship boundary, runnable on demand.
#
# `make check` runs the content and identity halves. It does NOT run the
# full-history audit, which belongs to `pre-push` and to CI: reading every
# commit on every ref on each local test run costs more than it catches, and a
# gate people stop running catches nothing.
authorship: guard
	$(PY) scripts/enforce_sole_authorship.py --tree . --skip-identity
	$(PY) -m pytest --noconftest -q tests/regression/test_authorship_enforcement.py

authorship-history:
	bash scripts/enforce_history_authorship.sh

# Every target below depends on `guard` individually, and must continue to.
# Under `make -j`, prerequisites start concurrently: `check: guard lint ...`
# alone would let lint run before guard finished. It is safe only because guard
# is a common prerequisite of each real target, so make completes it once
# before any dependent starts. Removing `guard` from these lines because
# "check already depends on it" reintroduces the race silently.
lint: guard
	$(PY) -m ruff check src tests scripts
	$(PY) -m ruff format --check src tests scripts

format: guard
	$(PY) -m ruff format src tests scripts
	$(PY) -m ruff check --fix src tests scripts

typecheck: guard
	$(PY) -m mypy

test: guard
	$(PY) -m pytest --cov=nqfin --cov-report=term-missing --cov-fail-under=90

# ------------------------------------------------------------------ web ---
#
# `apps/public-web` is part of the product, so it is part of the gate. A
# `make check` that covered only Python would report green while 50-odd files
# of production TypeScript went unexamined — which is the same failure the
# interpreter probe above exists to prevent, one language over.
#
# The frontend is checked four ways because each catches what the others
# cannot. eslint proves the idioms — it is what caught a variable being mutated
# during render, which worked but would not have survived concurrent
# rendering. `tsc` proves the types. vitest proves the behaviour *and* the
# architectural constraints (no content rails, no fabricated football object,
# no locally-computed permission). `next build` proves it compiles for
# production, which a page can fail to do while typechecking cleanly.

WEB := apps/public-web

# The internal explorer. A separate application, and for a long time an
# ungated one: not in `check`, not in CI, so its dependencies, its lint, its
# hand-written type mirror and its rendering went unexamined while the rest of
# the repository was held to ruff, mypy --strict, eslint and two test suites.
# It was three high-severity advisories behind as a result. An application
# nothing checks is not held to a lower standard — it is held to an unknown one.
EXPLORER := apps/intelligence-explorer

# The OS shell, vendored from a separate repository. It joins the gate on the
# same terms as everything already here — an application that joins a codebase
# without joining its gate is a second standard nobody wrote down.
OS := apps/intelligence-os

JS_APPS := $(WEB) $(EXPLORER) $(OS)

guard-web:
	@command -v node >/dev/null 2>&1 || { \
		echo "error: node is not installed, and $(JS_APPS) are part of this project"; \
		echo "       install Node 20+, or run 'make check-py' to gate Python only"; \
		exit 1; }
	@for app in $(JS_APPS); do \
		test -d $$app/node_modules || { \
			echo "error: $$app/node_modules is missing"; \
			echo "       run 'make web-install'"; \
			exit 1; }; \
	done

web-install:
	@for app in $(JS_APPS); do (cd $$app && npm ci) || exit 1; done

# Each app's own `lint` script, not a literal eslint invocation. `public-web`
# and `intelligence-explorer` allow no warnings at all; `intelligence-os`
# carries a declared ceiling for the React-Compiler backlog it arrived with,
# which fails if the count grows. A literal flag here would ignore all three
# and impose a fourth policy nobody wrote down.
web-lint: guard-web
	@for app in $(JS_APPS); do (cd $$app && npm run --silent lint) || exit 1; done

web-typecheck: guard-web
	@for app in $(JS_APPS); do (cd $$app && npx tsc --noEmit) || exit 1; done

# Each app's own `test` script, because the public one gates on coverage
# thresholds that apply only when --coverage is passed and the explorer has
# none. A literal invocation here would drift from the one CI runs.
web-test: guard-web
	@for app in $(JS_APPS); do (cd $$app && npm test) || exit 1; done

web-build: guard-web
	@for app in $(JS_APPS); do (cd $$app && npm run build) || exit 1; done

web: web-lint web-typecheck web-test web-build

# The matrix must not claim more than the evidence supports.
#
# Cheap and offline, so it runs inside `check`: a row cannot be OPERATIONAL
# while marked as unreviewed, nor cite a test file that does not exist, nor name
# a test that is not in the file it cites, nor reference an endpoint or route
# that does not exist.
matrix: guard
	$(PY) scripts/validate_capability_matrix.py

# Browser journeys against the production build and a real durable API.
#
# Separate from `web` because it starts two servers and drives a real browser:
# useful before a release or when touching a flow, wasteful on every save. It
# proves the things no other check can — that a member can finish, that what
# they finished survives killing the backend, and that undoing it makes rights
# fail closed.
e2e: guard-web
	cd $(WEB) && npx playwright test

# The only check that proves the two halves agree.
#
# Everything else examines one side alone: pytest the backend, vitest the
# frontend's logic, `next build` the pages. None of them catches a field renamed
# on the server, a cookie that stops being forwarded, or a route that 403s
# because durability was checked before authorisation — each passes both suites
# and breaks the product.
#
# Depends on web-build because it drives the production build, not the dev
# server. Ephemeral database, ephemeral ports, nothing left running.
smoke: guard web-build
	$(PY) scripts/smoke_web.py

# The whole gate. Both halves, always.
check: guard authorship lint typecheck test matrix web
	@echo "interpreter: $(PY)"
	@echo "web:         $$(cd $(WEB) && node --version)"

# The Python half on its own. An explicit escape hatch rather than a silent
# skip: a developer who has not installed node can still gate their own work,
# and the name makes it obvious in a transcript that the frontend was not run.
check-py: guard authorship lint typecheck test matrix
	@echo "interpreter: $(PY)"

# The durable server — the one that can actually accept a write.
#
# `nqfin.api.app:app` is constructed with no engine, so every customer write it
# receives returns PERSISTENCE_UNAVAILABLE. `make run` used to start that one,
# which meant following the documented workflow produced an API where signup,
# sign-in and the entire member portal failed, with nothing to indicate the
# server was the reason. It is kept as `run-ephemeral` for the in-memory graph
# demo, named so nobody reaches for it by accident.
run: guard
	@test -n "$$NQFIN_DATABASE_URL" || { \
		echo "error: NQFIN_DATABASE_URL is not set, and the durable server will not guess"; \
		echo "       e.g. export NQFIN_DATABASE_URL=sqlite:///\$$PWD/nqfin.db"; \
		echo "       then 'alembic upgrade head' before the first run"; \
		exit 1; }
	$(PY) -m uvicorn nqfin.api.server:create --factory --reload --port 8000

# In-memory. Reads work; every write that needs durability is refused.
run-ephemeral: guard
	$(PY) -m uvicorn nqfin.api.app:app --reload --port 8000

openapi: guard
	$(PY) -m nqfin.api.export_openapi docs/openapi.json

clean:
	rm -rf .pytest_cache .mypy_cache .ruff_cache .hypothesis htmlcov .coverage coverage.xml
	find . -name '__pycache__' -type d -prune -exec rm -rf {} +
	rm -rf $(WEB)/.next $(WEB)/coverage $(WEB)/tsconfig.tsbuildinfo
