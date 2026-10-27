import next from "eslint-config-next";

/**
 * Lint rules for the intelligence explorer.
 *
 * Deliberately the same set as `apps/public-web`. This application was outside
 * the gate entirely — not in `make check`, not in CI — so its type mirror, its
 * dependencies and its rendering went unexamined while the rest of the
 * repository was held to ruff, mypy --strict, eslint and two test suites. An
 * ungated application is not a lower standard, it is an unknown one.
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
    files: ["src/**/*.{ts,tsx}"],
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
      eqeqeq: ["error", "always"],
    },
  },

  {
    /* Tests reach into internals deliberately — that is what makes the
       architectural guards possible. */
    files: ["tests/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "no-console": "off",
    },
  },
];

export default config;
