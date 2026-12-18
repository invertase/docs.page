# @docs.page/export-server

Runtime for sites built with `docs export --mode server` from [`@docs.page/cli`](https://www.npmjs.com/package/@docs.page/cli).

It serves the exported static site and adds an MCP endpoint, optional Ask AI, `Accept: text/markdown` negotiation and HTTP redirects. It runs on Node.js 20+ and needs no database.

```bash
npx @docs.page/cli export --mode server --out ./site
cd site
npm install
npm start
```

See the [export documentation](https://use.docs.page/features/export) for environment variables and deployment.

## Releasing

This package is released together with `@docs.page/cli` by `.github/workflows/publish-cli.yml`, and both must have the same version.

npm only allows trusted publishing for a package that already exists, so the first release has to be published by hand:

1. Run `bun run --cwd packages/export-server build`.
2. Run `npm publish --access public` from `packages/export-server`.
3. On npmjs.com, add this repository and `publish-cli.yml` as a trusted publisher for `@docs.page/export-server`.

Later releases are published by the workflow.
