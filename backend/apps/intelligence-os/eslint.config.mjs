import next from "eslint-config-next";

/**
 * Lint rules for the intelligence OS shell.
 *
 * Deliberately the same set as `apps/public-web`. Vendored from a separate repository, so it enters
 * the gate on the same terms as everything already here rather than on the
 * terms it arrived with — an application that joins a codebase without joining
 * its gate is a second standard nobody wrote down.
 *
 * `no-explicit-any` matters more here than anywhere: this app reads the
 * internal intelligence API, whose envelopes carried untyped rows, and `any` is
 * how an untyped backend row becomes an untyped rendered value.
 */
const config = [
  ...next,

  {
    ignores: [".next/**", "node_modules/**", "coverage/**", "next-env.d.ts"],
  },

  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrors: "all",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "no-console": ["error", { allow: ["warn", "error"] }],
      /* `null: "ignore"` because `x != null` is a deliberate idiom, not a
         slip: it catches `null` and `undefined` in one test, and every one of
         the eight sites here is that shape. Rewriting them to `!==` would
         narrow the check and let `undefined` through — a rule that forces a
         regression is a misconfigured rule, not a finding. Every other loose
         comparison stays an error. */
      eqeqeq: ["error", "always", { null: "ignore" }],

      /* The React Compiler's hook rules, as warnings against a ceiling rather
         than errors — and deliberately not switched off.

         This application arrived from another repository with 43 of them
         across 19.8k lines. Every one is a real finding; none is a correctness
         bug the build can prove, and fixing them means editing working
         components, which is a separate change from vendoring the app. Turning
         them off would make the debt invisible on the day it stopped being
         measured.

         The ceiling in `package.json` is the current count. It fails if the
         number grows, so new code is held to the rule while the existing
         backlog is driven down. Lower it whenever a batch is fixed; never
         raise it. Recorded in the engineering contract's gap list. */
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/exhaustive-deps": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/use-memo": "warn",
      "react/no-unescaped-entities": "warn",
      "@next/next/no-html-link-for-pages": "warn",
    },
  },

  {
    /* Tests reach into internals deliberately — that is what makes the
       architectural guards possible. */
    files: ["**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "no-console": "off",
    },
  },
];

export default config;
