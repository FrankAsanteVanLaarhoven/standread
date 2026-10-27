# NQ-FIN public web

The public site and member workspace. **Renders backend decisions; infers none.**

That subtitle is the operating rule, not a slogan. This application computes no
permission, derives no entitlement, and holds no rights logic. Every outcome it
shows was decided by the rights service and is reproduced as returned. A second
rights implementation in TypeScript, revised on a different schedule from the
first, is how a product ends up showing somebody video it was not licensed to
show them.

## Running it

You need the durable API. The in-memory one cannot accept a write, so signup,
sign-in and the whole portal will fail against it — with nothing on screen to
say the server was the reason.

```bash
# once
export NQFIN_DATABASE_URL="sqlite:///$PWD/nqfin.db"
alembic upgrade head

# from the repository root — the durable server, on :8000
make run
```

Then, in `apps/public-web`:

```bash
npm ci
NQFIN_API_BASE_URL=http://localhost:8000 \
NQFIN_SECURE_COOKIES=false \
npm run dev            # :3100
```

`NQFIN_API_BASE_URL` has no default. A deployment silently pointed at nothing
would render every page as "you have no entitlements", which is
indistinguishable from a correct answer — so it fails loudly instead.

Set `NQFIN_SECURE_COOKIES=false` only for local HTTP. It is `true` everywhere
else and nothing should change that.

### Getting a verified account locally

Verification tokens go to the delivery adapter and nowhere else — the default
adapter holds them in process memory precisely so they are not reachable, which
is correct for the product and inconvenient here. For local work, mint one:

```python
# with the API stopped
import sqlite3, secrets, hashlib, datetime
tok = secrets.token_urlsafe(32)
c = sqlite3.connect("nqfin.db")
cid = c.execute("select id from customer_accounts").fetchone()[0]
now = datetime.datetime.now(datetime.UTC)
c.execute(
    "insert into email_verifications (id,customer_id,token_hash,created_at,expires_at)"
    " values (?,?,?,?,?)",
    ("ev_local", cid, hashlib.sha256(tok.encode()).hexdigest(),
     now.isoformat(sep=" "), (now + datetime.timedelta(days=1)).isoformat(sep=" ")),
)
c.commit()
print(tok)   # POST to /v1/customers/verify-email
```

Restart the API afterwards so it reloads state, then verify and sign in.

## The gate

```bash
make web          # lint + typecheck + test + build
make check        # the above, plus the whole Python half
```

Four checks because each catches what the others cannot. eslint proves the
idioms — it is what caught a variable being mutated during render, which worked
and would not have survived concurrent rendering. `tsc` proves the types.
vitest proves the behaviour **and the architectural constraints**. `next build`
proves it compiles for production, which a page can fail to do while
typechecking cleanly.

## What the tests actually enforce

Most of the suite is not testing rendering. It is preventing a design from being
undone by the third person to add a feature under time pressure.

| Guard | Failure it prevents |
| --- | --- |
| No horizontal rails, no card-grid, one object surface | The media-discovery model growing back |
| One `<nav>` in the whole workspace | Six vocabularies for one idea |
| `assertPopulatable` throws for match/club/player | An invented fixture rendered beside real state |
| Scan for club, competition and player names; scoreline patterns | Reaching for a familiar name to make a screen look populated |
| No unsupported broadcaster in the application at all | A greyed-out "Sky — soon" reading as an integration in progress |
| Marketing may name a broadcaster only inside a negation | Weakening the anti-phishing statement into vagueness |
| No provider-password field anywhere | NQ-FIN becoming a credential store for accounts it does not own |
| PermissionMatrix never combines two permission lookups | A second rights implementation in the browser |
| Motion registry covers every `@keyframes` | Animation that communicates nothing |

Several were written after a mutation test showed an earlier version passing
when it should have failed. If you change one, break it deliberately first and
confirm it fails — a guard that cannot fail is worse than none, because it reads
as coverage.

## Architecture

One object is active; the dock, canvas, evidence rail and temporal rail are four
views of it. **The active context lives in the URL, never in component state** —
so back, forward, reload, deep links and shared links are one mechanism rather
than four features, and selection survives temporal scrubbing and evidence views
by construction.

Every object presents the same eight parts in the same order: identity, state,
time, evidence, confidence, warnings, relationships, actions. Actions last,
because a surface that leads with actions expects to be operated rather than
understood.

Full rationale, including the deviation from the specified stack (no Tailwind,
no shadcn, and why): [`docs/product/m6.4-c-unified-interface.md`](../../docs/product/m6.4-c-unified-interface.md).

## Security posture

- The browser holds one HttpOnly session cookie. No API key, editorial
  credential or broadcaster token is ever readable by client JavaScript.
- No field anywhere accepts a provider password. Enforced by test.
- Hidden navigation is never authorisation — blocked destinations are shown
  with their blocker, and the API enforces every entitlement server-side
  regardless of what renders.
- `src/lib/config.ts` and `src/lib/client.ts` are `server-only`. The backend
  base URL never reaches the browser.
