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
