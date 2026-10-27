import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The explorer's type mirror, checked against the published contract.
 *
 * `src/lib/types.ts` is hand-written, and until the internal envelopes were
 * pinned there was nothing it could have been checked against: the contract
 * declared `rows` as an array with no item schema at all, so every row shape
 * this file describes existed only here. A hand-written mirror with nothing
 * comparing it to the backend rots in silence — a renamed field still compiles,
 * because a response is parsed as JSON and asserted into an interface and
 * nothing in TypeScript ever sees the wire. What a reader sees is a blank cell
 * where a fact used to be.
 *
 * These checks read source text rather than importing the modules. Most of this
 * app is `server-only`; importing it into a unit test would mean mocking
 * `next/headers`, and a mock proves the mock matches the contract.
 */

const APP = path.resolve(__dirname, "..");
const REPO = path.resolve(APP, "..", "..");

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
              Record<
                string,
                { readonly content?: Record<string, { readonly schema?: SchemaProperty }> }
              >
            >;
          }
        >
      >
    >
  >;
}

const CONTRACT = JSON.parse(
  readFileSync(path.join(REPO, "docs", "openapi.json"), "utf8"),
) as Contract;

function schemaOf(name: string): Schema {
  const schema = CONTRACT.components.schemas[name];
  if (!schema) throw new Error(`docs/openapi.json declares no schema named "${name}"`);
  return schema;
}

function propertiesOf(name: string): Readonly<Record<string, SchemaProperty>> {
  return schemaOf(name).properties ?? {};
}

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

/** Source with comments removed, so a sentence about a field is not a field. */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .split("\n")
    .map((line) => {
      const comment = line.indexOf("//");
      return comment === -1 || line.slice(0, comment).includes('"') ? line : line.slice(0, comment);
    })
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
}

/**
 * The exported interfaces of a module, as name/type pairs.
 *
 * Brace-balanced rather than `[^}]*`. Several interfaces here hold an inline
 * object type — `explanation: { steps: ExplanationStep[] }` — and a
 * non-nesting parser stops at the first `}`, which truncates the interface and
 * silently drops every field after it. Those dropped fields are exactly what a
 * parity check exists to compare.
 */
function parseInterfaces(source: string): Map<string, MirroredField[]> {
  const parsed = new Map<string, MirroredField[]>();

  for (const header of source.matchAll(/export interface (\w+)(?:<[^>]*>)?\s*\{/g)) {
    const name = header[1]!;
    let depth = 1;
    let index = header.index! + header[0].length;
    const start = index;
    while (index < source.length && depth > 0) {
      if (source[index] === "{") depth += 1;
      else if (source[index] === "}") depth -= 1;
      index += 1;
    }
    const body = source.slice(start, index - 1);

    const fields: MirroredField[] = [];
    let nesting = 0;
    let statement = "";
    for (const character of body) {
      if (character === "{") nesting += 1;
      if (character === "}") nesting -= 1;
      if ((character === ";" || character === "\n") && nesting === 0) {
        const field = /^\s*(\w+)(\??)\s*:\s*([\s\S]+?)\s*$/.exec(statement);
        if (field) fields.push({ name: field[1]!, type: field[3]!, optional: field[2] === "?" });
        statement = "";
        continue;
      }
      statement += character;
    }
    parsed.set(name, fields);
  }
  return parsed;
}

const MIRROR_SOURCE = code(path.join(APP, "src", "lib", "types.ts"));
const MIRROR = parseInterfaces(MIRROR_SOURCE);

function fieldsOf(name: string): MirroredField[] {
  const fields = MIRROR.get(name);
  if (!fields) throw new Error(`src/lib/types.ts declares no interface named "${name}"`);
  return fields;
}

function nullableInMirror(type: string): boolean {
  return type.split("|").some((member) => member.trim() === "null");
}

/**
 * Each mirrored interface and the schema it mirrors.
 *
 * Written out rather than matched by convention, so a new interface has to be
 * placed deliberately: an unmapped one fails the accounting test below instead
 * of being skipped, which is exactly how a hand-written mirror acquires a shape
 * nothing checks.
 */
const MIRRORED: Readonly<Record<string, string>> = {
  Coverage: "InternalCoverage",
  Pagination: "InternalPagination",
  RankedPagination: "InternalRankedPagination",
  ExplanationStep: "InternalExplanationStep",

  RelationshipEdge: "InternalRelationshipRow",
  MentionResolution: "InternalMentionResolution",
  Proposition: "InternalProposition",
  RelationshipExplanation: "InternalRelationshipExplanationRow",

  FirstAssertion: "InternalFirstAssertionRow",
  Lineage: "InternalLineageRow",
  Corroboration: "InternalCorroborationRow",
  Contradiction: "InternalContradictionRow",

  RevisionStep: "InternalRevisionRow",
  RevisionChain: "InternalRevisionChainRow",

  PendingMention: "InternalPendingMentionRow",
  BlockedProjection: "InternalBlockedProjectionRow",
  EntityClaim: "InternalClaimRow",

  EntityMatch: "InternalSearchEntityRow",
  ClaimMatch: "InternalSearchClaimRow",
  SourceMatch: "InternalSearchSourceRow",
  RelationshipMatch: "InternalSearchRelationshipRow",
  GlobalSearch: "InternalGlobalSearchOut",

  SourceIdentity: "SourceOut",
  SourceHistory: "InternalSourceHistory",
  SourceDetail: "InternalSourceDetailOut",
  SourceClaim: "InternalSourceClaimRow",
};

/** The ten clock envelopes the generic `Envelope<T>` stands in for. */
const CLOCK_ENVELOPES = [
  "InternalFirstAssertionsOut",
  "InternalCorroborationOut",
  "InternalContradictionsOut",
  "InternalSupersessionOut",
  "InternalRelationshipsOut",
  "InternalRelationshipExplanationOut",
  "InternalPendingMentionsOut",
  "InternalBlockedProjectionsOut",
  "InternalPropositionClaimsOut",
  "InternalSourceClaimsOut",
];

/** The four categories the generic `CategoryResult<T>` stands in for. */
const CATEGORIES = [
  "InternalEntityCategoryOut",
  "InternalClaimCategoryOut",
  "InternalSourceCategoryOut",
  "InternalRelationshipCategoryOut",
];

/** Generic shapes with no single schema behind them, checked against each
 *  concrete one instead. */
const GENERIC = ["Envelope", "SearchEnvelope", "CategoryResult"];

const PAIRS = Object.entries(MIRRORED);

describe("the parser sees the whole mirror", () => {
  it("read every interface the module declares", () => {
    /* An interface holding an inline object type would parse as truncated with
       a non-nesting parser, dropping every field after it and passing every
       parity check below by having nothing to disagree about. */
    const declared = [...MIRROR_SOURCE.matchAll(/export interface /g)].length;

    expect(MIRROR.size).toBe(declared);
    expect(declared).toBeGreaterThan(20);
  });

  it("read the fields inside an interface that holds a nested object", () => {
    const fields = fieldsOf("FirstAssertion").map((field) => field.name);

    expect(fields).toContain("explanation");
    // The field *after* the nested one is what a truncating parser loses.
    expect(fieldsOf("RelationshipExplanation").map((f) => f.name)).toContain("explanation");
    expect(fields.length).toBeGreaterThan(5);
  });

  it("every exported interface is mirrored or explicitly generic", () => {
    const unaccounted = [...MIRROR.keys()].filter(
      (name) => MIRRORED[name] === undefined && !GENERIC.includes(name),
    );

    expect(unaccounted).toEqual([]);
  });
});

describe("the mirrored interfaces match the pinned schemas", () => {
  it.each(PAIRS)("%s carries exactly the fields %s declares", (mirrored, schema) => {
    const mine = fieldsOf(mirrored)
      .map((field) => field.name)
      .sort();
    const theirs = Object.keys(propertiesOf(schema)).sort();

    /* Both directions. A field the contract dropped renders `undefined`; a
       field the contract added and the mirror lacks is data this app cannot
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

    expect(disagreements).toEqual([]);
  });

  it.each(PAIRS)("%s marks a field optional only where %s allows it", (mirrored, schema) => {
    const required = schemaOf(schema).required ?? [];
    const wrong = fieldsOf(mirrored)
      .filter((field) => field.optional && required.includes(field.name))
      .map((field) => `${mirrored}.${field.name}`);

    expect(wrong).toEqual([]);
  });

  it("a field typed as another mirrored interface points at that interface's schema", () => {
    const wrong: string[] = [];

    for (const [mirrored, schema] of PAIRS) {
      const properties = propertiesOf(schema);
      for (const field of fieldsOf(mirrored)) {
        const target = MIRRORED[field.type.replace(/\[\]$/, "").trim()];
        if (target === undefined) continue;
        const property = properties[field.name];
        if (!property) continue;
        const actual = referencedSchema(property);
        if (actual !== target) {
          wrong.push(`${mirrored}.${field.name}: mirrors ${target}, contract says ${actual}`);
        }
      }
    }

    expect(wrong).toEqual([]);
  });
});

describe("the generic envelopes match every concrete one", () => {
  it.each(CLOCK_ENVELOPES)("Envelope<T> carries the fields %s declares", (schema) => {
    const mine = fieldsOf("Envelope")
      .map((field) => field.name)
      .sort();

    expect(mine).toEqual(Object.keys(propertiesOf(schema)).sort());
  });

  it("SearchEnvelope<T> carries the fields the ranked envelope declares", () => {
    const mine = fieldsOf("SearchEnvelope")
      .map((field) => field.name)
      .sort();

    expect(mine).toEqual(Object.keys(propertiesOf("InternalEntitySearchOut")).sort());
  });

  it.each(CATEGORIES)("CategoryResult<T> carries the fields %s declares", (schema) => {
    const mine = fieldsOf("CategoryResult")
      .map((field) => field.name)
      .sort();

    expect(mine).toEqual(Object.keys(propertiesOf(schema)).sort());
  });

  it.each(CLOCK_ENVELOPES)("%s pins its rows to a named row schema", (schema) => {
    /* The property the mirror cannot state on its own. While the contract said
       `items: {}`, `Envelope<T>` was a promise this app made to itself. */
    const rows = propertiesOf(schema).rows;

    expect(rows?.type).toBe("array");
    expect(referencedSchema(rows!)).toMatch(/^Internal\w+Row$/);
  });
});

// ------------------------------------------------------------- the transport

const CLIENT = code(path.join(APP, "src", "lib", "client.ts"));

/** Routes are built from a `PREFIX` constant, so the literal has to be
 *  resolved before it looks like a path at all. */
const PREFIX = /const PREFIX = "([^"]+)"/.exec(CLIENT)?.[1] ?? "";

const CALLED = [...CLIENT.matchAll(/`([^`]*)`/g)]
  .map((literal) =>
    literal[1]!
      .replaceAll("${PREFIX}", PREFIX)
      .replace(/\$\{[^}]*\}/g, "{}")
      .replace(/\?.*$/, ""),
  )
  .filter((route) => route.startsWith(`${PREFIX}/`));

describe("the explorer reaches the internal API and nothing else", () => {
  it("the prefix and the call sites were actually found", () => {
    /* Every assertion below filters parsed text, and a parse that silently
       returns nothing passes them all. */
    expect(PREFIX).toBe("/v1/intelligence");
    expect(CALLED.length).toBeGreaterThanOrEqual(14);
  });

  it("every route it calls exists in the pinned contract", () => {
    const declared = Object.keys(CONTRACT.paths).map((route) =>
      route.replace(/\{[^}]*\}/g, "{}"),
    );
    const undeclared = [...new Set(CALLED)].filter((route) => !declared.includes(route));

    expect(undeclared).toEqual([]);
  });

  it("it never calls a customer-facing route", () => {
    /* The two families answer different questions for different audiences. An
       explorer reading `/v1/customer-intelligence` would be a journalist
       looking at the redacted view and believing it was the record. */
    expect(CALLED.filter((route) => route.includes("customer-intelligence"))).toEqual([]);
  });
});

describe("no type in this application is `any`", () => {
  it.each(["src/lib/types.ts", "src/lib/client.ts"])("%s declares none", (file) => {
    /* One `any` on a response type puts this app back where the untyped
       envelope left it: rendering whatever arrived. Lint forbids it too — this
       repeats it because the reason is specific here, and a rule that can be
       switched off in a config file is not the same kind of guarantee. */
    const offenders = code(path.join(APP, file))
      .split("\n")
      .map((line, index) => ({ line, number: index + 1 }))
      .filter(({ line }) => /\bany\b/.test(line) && !/\bany\w/.test(line))
      .map(({ number }) => `${file}:${number}`);

    expect(offenders).toEqual([]);
  });
});
