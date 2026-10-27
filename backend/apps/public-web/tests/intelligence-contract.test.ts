import { readFileSync } from "node:fs";
import path from "node:path";

import { executable, frontendSources, read } from "./source-text";
import { describe, expect, it } from "vitest";

import {
  INTELLIGENCE_CONTEXTS,
  isIntelligenceContext,
  type CustomerSourceProfile,
} from "@/lib/intelligence";

/**
 * The frontend cannot drift away from the pinned backend contract.
 *
 * `src/lib/intelligence.ts` is written by hand rather than generated, and that
 * is a deliberate choice: these are the shapes the whole portal reasons about
 * and a reader should find them in source. The cost is that a hand-written
 * mirror rots in silence. A field renamed in the facade still compiles here,
 * because a response is parsed as JSON and asserted into an interface — nothing
 * in TypeScript ever sees the wire. What a reader sees is a blank line where a
 * statement about coverage used to be, which is indistinguishable from the
 * backend having nothing to say.
 *
 * So the mirror is checked against `docs/openapi.json`, which `make openapi`
 * regenerates from the FastAPI models and which CI fails on when stale. That
 * file is the contract. This suite is what makes the frontend obey it.
 *
 * These checks read source text rather than importing the modules under
 * examination. Most of the intelligence surface is `server-only` — importing it
 * into a unit test would mean mocking `next/headers`, and a mock proves the mock
 * matches the contract rather than the code.
 */

const APP = path.resolve(__dirname, "..");
const SRC = path.join(APP, "src");
const REPO = path.resolve(APP, "..", "..");

/**
 * Source with comments removed.
 *
 * A rule's own explanation must neither satisfy the rule nor trip it — the type
 * module says in prose that a source carries no `publisher`, and that sentence
 * must not read as a component rendering one.
 *
 * Line comments go first, and the order is load-bearing. A line comment in
 * `client.ts` quotes the internal route family as a wildcard, and the last two
 * characters of that wildcard open a block comment as far as a regex is
 * concerned. Stripping blocks first therefore deleted everything from that line
 * to the next block-comment terminator — which was every facade method in the
 * file — and the route checks below then examined an empty list and passed.
 * That is why they assert they found something before asserting anything
 * about it.
 */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
}

// ------------------------------------------------------------- the contract

interface SchemaProperty {
  readonly $ref?: string;
  readonly anyOf?: readonly SchemaProperty[];
  readonly items?: SchemaProperty;
  readonly type?: string;
}

interface Schema {
  readonly properties?: Readonly<Record<string, SchemaProperty>>;
  readonly required?: readonly string[];
}

interface Contract {
  readonly components: { readonly schemas: Readonly<Record<string, Schema>> };
  readonly paths: Readonly<
    Record<
      string,
      Readonly<
        Record<
          string,
          {
            readonly responses: Readonly<
              Record<string, { readonly content?: Record<string, { readonly schema?: SchemaProperty }> }>
            >;
          }
        >
      >
    >
  >;
}

const CONTRACT = JSON.parse(readFileSync(path.join(REPO, "docs", "openapi.json"), "utf8")) as Contract;

function schemaOf(name: string): Schema {
  const schema = CONTRACT.components.schemas[name];
  if (!schema) throw new Error(`docs/openapi.json declares no schema named "${name}"`);
  return schema;
}

function propertiesOf(name: string): Readonly<Record<string, SchemaProperty>> {
  return schemaOf(name).properties ?? {};
}

/** The schema a property points at, whether directly or as an array element. */
function referencedSchema(property: SchemaProperty): string | null {
  const ref = property.$ref ?? property.items?.$ref;
  return ref === undefined ? null : (ref.split("/").pop() ?? null);
}

function nullableInContract(property: SchemaProperty): boolean {
  return (property.anyOf ?? []).some((option) => option.type === "null");
}

// -------------------------------------------------------------- the mirror

interface MirroredField {
  readonly name: string;
  readonly type: string;
  readonly optional: boolean;
}

/**
 * The exported interfaces of a module, as name/type pairs.
 *
 * Deliberately a small parser rather than the TypeScript compiler API. Every
 * interface in the mirror is flat — a list of scalars, arrays and references to
 * other interfaces in the same file — and the moment one stops being flat this
 * parser silently drops fields. `the parser read every interface in the module`
 * below is what stops that happening quietly.
 */
function parseInterfaces(source: string): Map<string, MirroredField[]> {
  const parsed = new Map<string, MirroredField[]>();
  for (const block of source.matchAll(/export interface (\w+)(?:<[^>]*>)?\s*\{([^}]*)\}/g)) {
    const fields: MirroredField[] = [];
    for (const statement of block[2]!.split(";")) {
      const field = /^\s*(\w+)(\??)\s*:\s*([\s\S]+)$/.exec(statement);
      if (field) {
        fields.push({ name: field[1]!, type: field[3]!.trim(), optional: field[2] === "?" });
      }
    }
    parsed.set(block[1]!, fields);
  }
  return parsed;
}

const MIRROR_SOURCE = code(path.join(SRC, "lib", "intelligence.ts"));
const MIRROR = parseInterfaces(MIRROR_SOURCE);

function fieldsOf(name: string): MirroredField[] {
  const fields = MIRROR.get(name);
  if (!fields) throw new Error(`src/lib/intelligence.ts declares no interface named "${name}"`);
  return fields;
}

function nullableInMirror(type: string): boolean {
  return type.split("|").some((member) => member.trim() === "null");
}

/** The interface named by a field, ignoring an array suffix. `unknown[]` and
 *  the scalars yield a name that is simply not a mirrored interface. */
function elementType(type: string): string {
  return type.replace(/\[\]$/, "").trim();
}

/**
 * Each mirrored interface and the schema it mirrors.
 *
 * The names differ because the backend suffixes its response models `Out` while
 * the portal reads them as the thing they describe. Written out rather than
 * matched by convention so a new interface has to be placed deliberately: an
 * unmapped one fails the first test below instead of being skipped, which is
 * exactly how a hand-written mirror acquires a shape nothing checks.
 *
 * Note that `CustomerCoverage` and `CustomerEnvelopeCoverage` map to different
 * schemas. That is not tidiness — the facade genuinely carries two coverage
 * models with different field names, and one interface for both is a bug this
 * suite has already caught once.
 */
const MIRRORED: Readonly<Record<string, string>> = {
  CustomerCoverage: "CustomerCoverage",
  CustomerEnvelopeCoverage: "CustomerEnvelopeCoverage",
  CustomerRedaction: "CustomerRedaction",
  CustomerPagination: "CustomerPagination",
  CustomerOriginRef: "CustomerOriginRef",
  CustomerSourceProfile: "CustomerSourceProfile",
  CustomerSourceResponse: "CustomerSourceOut",
  CustomerRevisionNode: "CustomerRevisionNode",
  CustomerRevisionTransition: "CustomerRevisionTransition",
  CustomerRevisionChain: "CustomerRevisionChain",
  CustomerSearchEntityRow: "CustomerSearchEntityRow",
  CustomerSearchResponse: "CustomerSearchOut",
  CustomerEntityRelationshipRow: "CustomerEntityRelationshipRow",
  CustomerEntityClaimRow: "CustomerEntityClaimRow",
  CustomerFirstAssertion: "CustomerFirstAssertion",
  CustomerLineage: "CustomerLineage",
  CustomerCorroboration: "CustomerCorroboration",
  CustomerContradiction: "CustomerContradiction",
};

/**
 * The five list responses, as `[schema, row interface]`.
 *
 * The mirror declares one generic `CustomerEnvelope<Row>` and five aliases of
 * it, because every envelope carries identical metadata and differs only in its
 * rows. The contract declares five separate schemas — FastAPI has no generics —
 * so the envelope is checked against each of them rather than mapped one-to-one
 * above.
 */
const ENVELOPES: ReadonlyArray<readonly [string, string]> = [
  ["CustomerEntityRelationshipsOut", "CustomerEntityRelationshipRow"],
  ["CustomerEntityClaimsOut", "CustomerEntityClaimRow"],
  ["CustomerFirstAssertionOut", "CustomerFirstAssertion"],
  ["CustomerCorroborationOut", "CustomerCorroboration"],
  ["CustomerContradictionsOut", "CustomerContradiction"],
];

/** What each envelope alias in the mirror resolves to in the contract. Aliases
 *  are `type X = CustomerEnvelope<Row>`, not interfaces, so the parser above
 *  never sees them and the client-method check needs them by name. */
const ENVELOPE_ALIASES: Readonly<Record<string, string>> = {
  CustomerEntityRelationshipsResponse: "CustomerEntityRelationshipsOut",
  CustomerEntityClaimsResponse: "CustomerEntityClaimsOut",
  CustomerFirstAssertionResponse: "CustomerFirstAssertionOut",
  CustomerCorroborationResponse: "CustomerCorroborationOut",
  CustomerContradictionsResponse: "CustomerContradictionsOut",
};
/**
 * The one interface with no schema behind it.
 *
 * A tier refusal is the body of an HTTP 403, and FastAPI does not describe a
 * raised exception in its schema — so `docs/openapi.json` says nothing about it
 * and there is nothing here to compare against. It is pinned to the router that
 * raises it instead, further down.
 */
const UNSCHEMAED = ["CapabilityRefusal", "CustomerEnvelope"];

const PAIRS = Object.entries(MIRRORED);

describe("the mirrored interfaces match the pinned schemas", () => {
  it("the parser read every interface in the module", () => {
    /* `[^}]*` cannot see past a nested brace, so an interface holding an inline
       object type would parse as zero fields and pass every check below by
       having nothing to disagree about. */
    const declared = [...MIRROR_SOURCE.matchAll(/export interface /g)].length;

    expect(MIRROR.size).toBe(declared);
    expect(declared).toBeGreaterThan(0);
  });

  it("every exported interface is either mirrored or explicitly exempt", () => {
    /* An interface nobody mapped is an interface nobody checks. Adding one and
       forgetting to map it is the ordinary way this suite would stop covering
       the thing it exists to cover. */
    const unaccounted = [...MIRROR.keys()].filter(
      (name) => MIRRORED[name] === undefined && !UNSCHEMAED.includes(name),
    );

    expect(unaccounted).toEqual([]);
  });

  it.each(PAIRS)("%s carries exactly the fields %s declares", (mirrored, schema) => {
    const mine = fieldsOf(mirrored)
      .map((field) => field.name)
      .sort();
    const theirs = Object.keys(propertiesOf(schema)).sort();

    /* Both directions. A field the contract dropped renders `undefined`; a
       field the contract added and the mirror lacks is data the portal cannot
       reach and will not notice it is missing. */
    expect(mine).toEqual(theirs);
  });

  it.each(PAIRS)("%s agrees with %s about which fields may be null", (mirrored, schema) => {
    const properties = propertiesOf(schema);
    const disagreements: string[] = [];

    for (const field of fieldsOf(mirrored)) {
      const property = properties[field.name];
      if (!property) continue; // Reported by the field-parity test above.
      if (nullableInMirror(field.type) !== nullableInContract(property)) {
        disagreements.push(`${mirrored}.${field.name}`);
      }
    }

    /* A nullable field mirrored as non-nullable is how a component ends up
       printing "null" or an empty string where the backend deliberately
       withheld a value. `source_ref` is the case that matters most and it is
       asserted again by name below. */
    expect(disagreements).toEqual([]);
  });

  it.each(PAIRS)("%s marks a field optional only where %s allows it", (mirrored, schema) => {
    const required = schemaOf(schema).required ?? [];
    const wrong = fieldsOf(mirrored)
      .filter((field) => field.optional && required.includes(field.name))
      .map((field) => `${mirrored}.${field.name}`);

    /* The converse is deliberately not asserted. A schema field with a default
       is not in `required`, but FastAPI still serialises it on every response,
       so mirroring it as non-optional is correct — and stronger, because it
       stops a component treating an always-present list as maybe-absent. */
    expect(wrong).toEqual([]);
  });

  it("a field typed as another mirrored interface points at that interface's schema", () => {
    /* The check the field-name tests cannot make. `CustomerEnvelope.coverage`
       and `CustomerSourceProfile.coverage` are both called `coverage` and both
       hold an object with a `known_gaps` array, so field parity passes on each
       one — while the envelope's schema names the other field `summary` and the
       profile's names it `scope`. Reusing one interface for both put a blank
       coverage line under every relationship, claim, provenance and
       corroboration list, and a blank coverage line reads as "nothing is out of
       scope". Resolving the reference is what notices. */
    const wrong: string[] = [];

    for (const [mirrored, schema] of PAIRS) {
      const properties = propertiesOf(schema);
      for (const field of fieldsOf(mirrored)) {
        const target = MIRRORED[elementType(field.type)];
        if (target === undefined) continue;
        const property = properties[field.name];
        if (!property) continue; // Reported by the field-parity test above.
        const actual = referencedSchema(property);
        if (actual !== target) {
          wrong.push(`${mirrored}.${field.name}: mirrors ${target}, contract says ${actual}`);
        }
      }
    }

    expect(wrong).toEqual([]);
  });

  it.each(ENVELOPES)("%s carries the envelope fields, with rows of %s", (schema, row) => {
    /* The mirror has one generic envelope and the contract has five concrete
       ones, so the shared fields are compared against each. `rows` is compared
       separately below because `Row[]` names no schema on its own. */
    const mine = fieldsOf("CustomerEnvelope")
      .map((field) => field.name)
      .sort();
    const theirs = Object.keys(propertiesOf(schema)).sort();

    expect(mine).toEqual(theirs);
    expect(MIRRORED[row]).toBe(row);
  });

  it.each(ENVELOPES)("%s pins its rows to %s rather than leaving them open", (schema, row) => {
    /* This assertion replaces one that required the opposite. While the facade
       returned `tuple[Any, ...]` the contract declared an array with no item
       schema, and `unknown[]` was the honest mirror of that — the old test
       pinned it there deliberately so nobody could write `any[]`.

       The contract has changed, so the test has to. `unknown[]` is now the
       *wrong* mirror: it would force a component to narrow past a shape the
       backend has since declared, and a hand-written narrowing is exactly where
       a field that stopped arriving goes unnoticed. */
    const rows = propertiesOf(schema).rows;

    expect(rows?.type).toBe("array");
    expect(referencedSchema(rows!.items ?? {})).toBe(row);
  });

  it("the mirrored envelope declares its rows generically and never as `unknown`", () => {
    const rows = fieldsOf("CustomerEnvelope").find((field) => field.name === "rows");

    expect(rows?.type).toBe("Row[]");
    expect(MIRROR_SOURCE).toContain("export interface CustomerEnvelope<Row>");
    expect(MIRROR_SOURCE).not.toContain("rows: unknown[]");
  });

  it.each(Object.entries(ENVELOPE_ALIASES))("%s is an alias of the envelope over its row type", (alias, schema) => {
    /* An alias pointing at the wrong row type compiles and renders the wrong
       list. Checked against the contract's own `rows` reference rather than
       against the alias declaration alone. */
    const declared = new RegExp(`type ${alias} = CustomerEnvelope<(\\w+)>`).exec(MIRROR_SOURCE);

    expect(declared, `${alias} is not declared in the mirror`).not.toBeNull();
    expect(referencedSchema(propertiesOf(schema).rows!.items ?? {})).toBe(declared![1]);
  });
});

// ------------------------------------------------------------ the transport

const CLIENT = code(path.join(SRC, "lib", "client.ts"));

const PREFIX = /const PREFIX = "([^"]+)"/.exec(CLIENT)?.[1] ?? "";

/** A template literal reduced to the route it addresses: the version prefix
 *  substituted, every interpolation collapsed to a parameter slot, the query
 *  string dropped. */
function routeOf(template: string): string {
  return template
    .replaceAll("${PREFIX}", PREFIX)
    .replace(/\$\{[^}]*\}/g, "{}")
    .replace(/\?.*$/, "");
}

const CALLED_ROUTES = [...CLIENT.matchAll(/`([^`]*)`/g)]
  .map((literal) => routeOf(literal[1]!))
  .filter((route) => route.startsWith(`${PREFIX}/`));

const FACADE = "/customer-intelligence/";

const CALLED_FACADE_ROUTES = [...new Set(CALLED_ROUTES.filter((route) => route.includes(FACADE)))].sort();

const CONTRACT_FACADE_ROUTES = Object.keys(CONTRACT.paths)
  .filter((route) => route.includes(FACADE))
  .map((route) => route.replace(/\{[^}]*\}/g, "{}"))
  .sort();

/** Every `call<T>(\`route\`)` in the client, as a response type and a route. */
const CALL_SITES = [...CLIENT.matchAll(/\bcall<(\w+)>\(\s*`([^`]*)`/g)].map((site) => ({
  type: site[1]!,
  route: routeOf(site[2]!),
}));

describe("the portal reaches only the customer-safe facade", () => {
  it("the version prefix and the call sites were actually found", () => {
    /* Every assertion in this block is a filter over parsed text, and a parse
       that silently returns nothing passes them all. */
    expect(PREFIX).toBe("/v1");
    expect(CALLED_FACADE_ROUTES.length).toBeGreaterThan(0);
    expect(CALL_SITES.length).toBeGreaterThan(0);
  });

  it("no route the client calls belongs to the internal intelligence family", () => {
    /* `/v1/intelligence/*` requires a Principal, which a customer session
        cannot produce. Keeping the portal off it is meant to be a property of
        the code rather than a convention somebody remembers — so there must be
        no client method that could reach it, not merely none that does. */
    const internal = CALLED_ROUTES.filter((route) => route.startsWith(`${PREFIX}/intelligence`));
    expect(internal).toEqual([]);

    /* Every executable module, not only the client. Review proved the narrow
       version vacuous: a `fetch("http://api/v1/intelligence/mentions/pending")`
       added to facade.ts passed, even though facade.ts is listed as a facade
       source and this test claims the portal reaches only the facade. */
    const reaching = frontendSources().filter((file) => {
      const text = executable(read(file));
      return /["'`][^"'`]*\/v1\/intelligence\//.test(text);
    });

    expect(reaching.map((f) => path.basename(f))).toEqual([]);
    expect(frontendSources().length).toBeGreaterThan(20);
  });

  it("every facade route the client calls exists in the pinned contract", () => {
    /* A call to a route the backend does not serve is a 404 the member reads as
       an empty graph. Scoped to the facade family because the membership routes
       interpolate a path segment from a union of literals, which no amount of
       normalising can match back to three separate declared paths. */
    const undeclared = CALLED_FACADE_ROUTES.filter((route) => !CONTRACT_FACADE_ROUTES.includes(route));

    expect(undeclared).toEqual([]);
  });

  it("every facade route in the contract is reachable from the portal", () => {
    /* The facade exists to be the portal's only door. A route with no client
       method is a tier policy nothing in this product exercises — and the first
       place a future author will look when they need one is `/v1/intelligence`. */
    expect(CALLED_FACADE_ROUTES).toEqual(CONTRACT_FACADE_ROUTES);
  });

  it("each client method declares the response type its route actually returns", () => {
    /* The strongest link in the chain: it binds a route to a schema to a
       mirrored interface. A method typed `CustomerEnvelope` against the
       supersession route would compile, run, and render an empty list where a
       revision chain belongs. */
    const wrong: string[] = [];

    for (const site of CALL_SITES) {
      if (!site.route.includes(FACADE)) continue;
      const declared = Object.entries(CONTRACT.paths).find(
        ([route]) => route.replace(/\{[^}]*\}/g, "{}") === site.route,
      );
      if (!declared) continue; // Reported by the route-existence test above.
      const returned = referencedSchema(
        declared[1].get?.responses["200"]?.content?.["application/json"]?.schema ?? {},
      );
      const expected = MIRRORED[site.type] ?? ENVELOPE_ALIASES[site.type];
      if (expected !== returned) {
        wrong.push(`${site.route}: client reads ${site.type}, contract returns ${returned}`);
      }
    }

    expect(wrong).toEqual([]);
  });
});

// ------------------------------------------------------------- what is held

const INTELLIGENCE_SOURCES = [
  path.join(SRC, "components", "intelligence", "contexts.tsx"),
  path.join(SRC, "components", "intelligence", "shared.tsx"),
  path.join(SRC, "app", "portal", "page.tsx"),
];

const FACADE_SOURCES = [
  path.join(SRC, "lib", "intelligence.ts"),
  path.join(SRC, "lib", "client.ts"),
  path.join(SRC, "lib", "facade.ts"),
  ...INTELLIGENCE_SOURCES,
];

/**
 * Fields the facade deliberately never emits.
 *
 * A source has no name, no publisher and no URL; a claim carries a summary of
 * what it asserts and never the evidence behind it; a review has no reviewer and
 * a correction no free-text note. Each of these was withheld because emitting it
 * would publish something about a real person that the record does not support,
 * or would let a protected source be identified. A component that reads one is
 * either reading a field that does not exist — rendering `undefined` — or the
 * contract has quietly started emitting it.
 */
const WITHHELD = [
  "name",
  "publisher",
  "url",
  "external_ref",
  "raw_evidence",
  "protected_identifier",
  "reviewer",
  "correction_note",
];

describe("nothing renders a field the facade withholds", () => {
  it("no mirrored interface declares a withheld field", () => {
    const declared: string[] = [];
    for (const [name, fields] of MIRROR) {
      for (const field of fields) {
        if (WITHHELD.includes(field.name)) declared.push(`${name}.${field.name}`);
      }
    }

    expect(declared).toEqual([]);
  });

  it.each(WITHHELD)("no intelligence surface reads a `%s` property", (field) => {
    /* Property reads, not the bare word. `display_name` and `clock_name` are
       contract fields and `className="name"` is a stylesheet hook; none of them
       is a component reaching for an identity. Matching `.name` and
       `["name"]` catches the reach and leaves the three alone. */
    const reads = new RegExp(String.raw`\.${field}\b|\[\s*["']${field}["']\s*\]`);
    const offenders = INTELLIGENCE_SOURCES.filter((file) => reads.test(code(file)));

    expect(offenders.map((file) => path.basename(file))).toEqual([]);
  });

  it("no facade response is typed `any`", () => {
    /* One `any` puts the frontend back where these models were pinned to stop
       it being: rendering whatever arrives, with redaction reduced to a
       property of what a component remembered not to display. Lint forbids
       `any` in `src/` too — this repeats it because the reason is specific
       here, and a rule that can be turned off in a config file is not the same
       kind of guarantee as a test that says why. */
    const offenders: string[] = [];
    for (const file of FACADE_SOURCES) {
      code(file)
        .split("\n")
        .forEach((line, index) => {
          /* Widened after review proved the narrow form vacuous:
             `Record<string, any>` and `Array<any>` both passed, and
             `Record<string, unknown>` is already the idiom here, so a regression
             would most likely arrive in exactly that shape. */
          if (/\bany\b/.test(line.replace(/\/\/.*$/, "")) && !/\bany\w/.test(line)) {
            offenders.push(`${path.basename(file)}:${index + 1}`);
          }
        });
    }

    expect(offenders).toEqual([]);
  });

  it("the refusal code the portal matches on is the one the backend raises", () => {
    /* Not in `docs/openapi.json`: FastAPI does not describe a raised exception,
       so the router is the only pin available. A mismatch here would show a
       member "that request could not be completed" for what is really a
       membership limit — a fault where the truthful answer is a boundary. */
    const code_ = "INTELLIGENCE_CAPABILITY_NOT_IN_TIER";
    const router = readFileSync(
      path.join(REPO, "src", "nqfin", "api", "routers", "customer_intelligence.py"),
      "utf8",
    );

    expect(router).toContain(code_);
    expect(MIRROR_SOURCE).toContain(code_);
    expect(code(path.join(SRC, "lib", "facade.ts"))).toContain(code_);
  });
});

// ------------------------------------------------------ the protected source

/** The compile-time half of the same claim. `npm run typecheck` covers
 *  `tests/`, so dropping `| null` from the mirror fails the build here as well
 *  as failing the assertion below. */
type Nullable<T> = null extends T ? true : false;
const SOURCE_REF_IS_NULLABLE: Nullable<CustomerSourceProfile["source_ref"]> = true;

describe("a protected source has no reference to render", () => {
  it("source_ref is nullable in the mirror and in the contract", () => {
    /* The backend emits no reference for a protected source and deliberately no
       pseudonym either — a stable stand-in would let a reader correlate claims
       back to the one hidden source, rebuilding the identity out of what was
       withheld. Typing the field non-nullable would make a component's handling
       of absence look optional. */
    const field = fieldsOf("CustomerSourceProfile").find((f) => f.name === "source_ref");

    expect(field?.type).toBe("string | null");
    expect(nullableInContract(propertiesOf("CustomerSourceProfile").source_ref!)).toBe(true);
    expect(SOURCE_REF_IS_NULLABLE).toBe(true);
  });

  it("every function reading source_ref handles its absence", () => {
    /* An unguarded read renders the empty string, which is not "no reference
       exists" — it is a reference row that looks broken, and a reader cannot
       tell that from a bug.

       Checked per function rather than per occurrence. The previous version
       required every textual `.source_ref` to be *immediately* followed by a
       guard operator, which only the `??` idiom can satisfy: a component that
       returns early on `source_ref === null` and then renders the value in a
       branch TypeScript has already narrowed was reported as unguarded. That
       is not the property — the property is that a function reading the field
       decides what to do when it is absent, and the only way to satisfy the
       old rule was to make the code worse or hide the read behind a rename.

       It is still strict: a function that reads the field and never mentions
       its absence fails, which is the regression that matters. */
    const guard = /source_ref\s*(\?\?|===\s*null|!==\s*null|\?\.)/;
    let functions = 0;
    const unguarded: string[] = [];

    for (const file of INTELLIGENCE_SOURCES) {
      /* Split on top-level declarations. Every component in these modules is a
         top-level `function`, so a body cannot straddle two chunks. */
      for (const chunk of code(file).split(/\n(?=export function |function )/)) {
        if (!chunk.includes(".source_ref")) continue;
        functions += 1;
        if (!guard.test(chunk)) {
          unguarded.push(`${path.basename(file)}:${/function (\w+)/.exec(chunk)?.[1] ?? "?"}`);
        }
      }
    }

    expect(unguarded).toEqual([]);
    /* A vacuous pass would mean the reference row had been deleted outright,
       which is a different product decision and should not slip through as a
       green test. */
    expect(functions).toBeGreaterThan(0);
  });

  it("the source context states protection rather than substituting for it", () => {
    const contexts = code(path.join(SRC, "components", "intelligence", "contexts.tsx"));

    expect(contexts).toContain("redaction_reason");
    expect(contexts).toContain("no customer-visible reference");
  });
});

// -------------------------------------------------------- the four contexts

describe("the URL addresses exactly the four customer-safe contexts", () => {
  it("the portal dispatches on the contexts the module declares", () => {
    const portal = code(path.join(SRC, "app", "portal", "page.tsx"));

    expect([...INTELLIGENCE_CONTEXTS].sort()).toEqual(["claim", "entity", "intelligence", "source"]);
    for (const context of INTELLIGENCE_CONTEXTS) expect(isIntelligenceContext(context)).toBe(true);
    expect(portal).toContain("isIntelligenceContext");
  });

  it("a name from the internal family is not a portal context", () => {
    /* `/v1/intelligence` serves pending mentions, blocked projections and the
       review queue. Those are internal review surfaces, and a context name that
       resolved would be the first half of exposing one. */
    for (const internal of ["mentions", "projections", "review", "provenance", "relationships"]) {
      expect(isIntelligenceContext(internal)).toBe(false);
    }
    expect(isIntelligenceContext(undefined)).toBe(false);
  });
});
