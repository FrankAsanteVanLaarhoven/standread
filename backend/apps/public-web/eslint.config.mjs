import next from "eslint-config-next";

/**
 * Lint rules for the public web application.
 *
 * Parity with the Python half of the repository, which has run `ruff check` and
 * `ruff format --check` since the beginning. A gate that lints one language and
 * not the other reports green while half the product goes unexamined.
 *
 * The rules below are the ones this codebase would actually regress on. Each is
 * an error rather than a warning, because a warning in CI is a message nobody
 * reads: it either matters enough to block or it should not be here.
 */
const config = [
  ...next,

  {
    ignores: [".next/**", "node_modules/**", "coverage/**", "next-env.d.ts"],
  },

  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      /* An unused import in a server component is dead weight shipped to
         nobody's benefit; an unused variable is usually a half-finished edit.
         Underscore-prefixed names stay allowed for deliberate discards. */
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "all", caughtErrorsIgnorePattern: "^_" },
      ],

      /* `any` erases the type checking this project relies on to keep backend
         shapes and rendered output in agreement. */
      "@typescript-eslint/no-explicit-any": "error",

      /* A bare `console.log` left in a server component writes to the
         production log on every render. `warn` and `error` stay available. */
      "no-console": ["error", { allow: ["warn", "error"] }],

      /* `==` between a backend string and a literal has bitten enough products
         to be worth forbidding outright. */
      eqeqeq: ["error", "always"],
    },
  },

  {
    /* Tests reach into internals deliberately — that is what makes the
       architectural guards possible — so the rules that protect production
       code from doing so are relaxed here and nowhere else. */
    files: ["tests/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "no-console": "off",
    },
  },
];

export default config;
