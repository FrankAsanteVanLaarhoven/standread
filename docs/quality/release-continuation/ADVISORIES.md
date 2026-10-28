# Unique advisory inventory

67 unique GHSA records across 17 packages; dependency-tree occurrences are retained in the JSON, not counted as distinct vulnerabilities.

| Package | Unique advisories | Role / production request-path assessment | Final disposition |
|---|---:|---|---|
| @hono/node-server | 1 | Only old shadcn MCP adapter; no deployed application Hono static server identified. | Removed from final audit |
| @modelcontextprotocol/sdk | 6 | Old shadcn CLI uses MCP; Standread imports CSS only and defines no SDK HTTP/OAuth service, taskStore or bearer middleware. | Removed from final audit |
| baseline-browser-mapping | 1 | Build/compiler browser support data; no request-derived public API to the mapper identified. | Removed from final audit |
| body-parser | 2 | Only the old shadcn MCP chain; no Standread Express/body-parser server or middleware found. | Removed from final audit |
| brace-expansion | 6 | ESLint/minimatch and CLI file matching; no request-derived expand() call found. | Removed from final audit |
| browserslist | 2 | Compiler/browser-target configuration; no app API accepts Browserslist queries or stats. | Removed from final audit |
| deepmerge | 1 | Production-listed shadcn CLI depends on deepmerge. No Standread deepmerge JavaScript import or request-path merge found; static CSS import does not invoke the CLI. | Unpatched, retained |
| fast-uri | 11 | Only old shadcn MCP/AJV chain; app URL handling uses the standard URL API, not fast-uri authorization. | Removed from final audit |
| hono | 12 | Only the old shadcn MCP chain; no Standread Hono adapter, JSX, CORS, language, proxy, SSG or static server found. | Removed from final audit |
| ip-address | 8 | Only old shadcn MCP Express rate limiter; no app ip-address trust or SSRF filtering found. | Removed from final audit |
| js-yaml | 3 | cosmiconfig YAML is consumed by shadcn tooling; no app YAML parser import found. | Removed from final audit |
| nanoid | 3 | Via PostCSS; no app import of affected Nano ID 3 or user-selected identifier size found. | Removed from final audit |
| postcss | 4 | Repository CSS and imported package CSS only; no app request-path PostCSS API found. | Removed from final audit |
| postcss-selector-parser | 2 | shadcn selector tooling; no HTTP CSS sanitization or selector-processing endpoint identified. | Removed from final audit |
| qs | 3 | Only old shadcn MCP Express chain; no app qs parser/stringifier import found. | Removed from final audit |
| source-map-js | 1 | Tailwind/PostCSS build consumers; no public source-map processing endpoint identified. | Removed from final audit |
| zod | 1 | Affected Zod 3 is under old shadcn only. App imports resolve direct already-patched Zod 4.6.7. | Removed from final audit |

Each unique advisory’s installed versions, affected/patched ranges, prerequisites, dependency paths, reachability limits and remediation are in [advisory-inventory.json](advisory-inventory.json).

The final unpatched deepmerge finding is not accepted or suppressed. No affected HTTP path was identified in the current source, but CLI/build use on malicious input remains a risk.
