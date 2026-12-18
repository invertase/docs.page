This document outlines the spec for the CLI.

## Requirements

1. [Commander](https://github.com/tj/commander.js/) - for the base CLI interface
2. [Clack](https://www.npmjs.com/package/@clack/prompts) - for interactive CLI
3. Node compatible - even though the workspace is in Bun, the CLI should be Node compatible (no `Bun` global or imports)
4. Interactive & Programatic by design - interactive by default (for humans), override with `--` options (for CI / Agents (bash))
5. Installed via `@docs.page/cli`, invoked via `docs` alias

## Commands

For reference:

Arguments = positional values passed after the base command
Options = additional configuration for the user to pass. If not provided via a `--` flag, the user is prompted via Clack.

### Global Options

1. `--api-url <url>` - defines the default base API URL to use, defaults to `process.env.DOCS_PAGE_API_BASE?.trim() || "https://docspage-production.up.railway.app",`.

### `init`

Initalizes the current project with a base docs setup:

```bash
docs init
```

Arguments:

1. `[path]` - optional, defaults to current working directory.

Options:

1. `--name` (string) - project name. If not provided, infer from (if exists), package.json, pubspec.yaml (and any others which make sense), and fallback to the project working directory name. This should be provided as a "default" in the prompting, but the user can override.
2. `--docs` (bool = true) - whether to add default `docs/` files to the project. If they already exist, check `--overwrite` / prompt.
3. `--overwrite` (bool = false) - whether to overwrite any existing `docs.json` or `docs/` files. 

The default contents should pull from a local `templates/init/{docs.json,docs/index.mdx,etc}` directory, using [handlebars](https://handlebarsjs.com/) to overwrite any values provided from the CLI.

See the existing init.ts file for content to use.

### `check`

Runs a check of the users documentation.

```bash
docs check
```

Arguments:

1. `[path]` - optional, defaults to current working directory.

Options:

1. `--external-links` (flag (error) - `off`, `warn`, `error`) - specifies whether to check external markdown links resolve.
2. `--internal-links` (flag (error) - `off`, `warn`, `error`) - specifies whether to check internal links resolve to another markdown file.
3. `--assets` (flag (error) - `off`, `warn`, `error`) - specifies whether to check any referenced links (e.g. in images) resolve to a local asset if they are relative.
4. `--render` (flag (error) - `off`, `warn`, `error`) - specifies whether to check MDX files render through the docs.page render pipeline.
5. `--metadata` (flag (error) - `off`, `warn`, `error`) - specifies whether to check page and project metadata values.

Much like running a linter tool such as Biome/ESLint etc, the check flow should:

- Validate a docs.json (or docs.yaml) file exists in the working directory, and that it is parsable as JSON.
- Collate all `docs/**/*.mdx` files.
- Build a URL/path tree of those MDX files (e.g. `/docs/foo.mdx` -> `/foo`, `/docs/foo/index.mdx` -> `/foo`).
- For each MDX file, use remark/parsing to:
 1. Find all anchor nodes (external + internal links)
 2. Find all image nodes, both `![..](..)` and `<Image ... src="...">` (assets)
 3. Find any frontmatter with: `redirect`, `next` and/or `previous`
- For each MDX file, validate that it can render via the shared `@docs.page/mdx-bundler` pipeline.
- Validate project and page metadata values that are used for client-side generated social image URLs.
- If the link source is:
 1. Internal = ensure that the URL -> mdx file mapping exists so there would be no 404s.
 2. External = validate the URL exists (follow redirects.. should be 1xx-2xx range (I think?))

The check should stream report these back based on the correct error flag. Any errors should return a `1` exit code (for CI/CD etc).

### `agent`

A command which enables users to define agents for their repositories. An example implementation is already within the src.

Subcommands:

#### `create`

Creates a new agent configuration for the users documentation.

```bash
docs agent create
```

Options:

1. `--repo` (string, required) - The GitHub repository to add an agent for. Must be in the format `<org>/<repo>` (e.g. invertase/docs.page).
2. `--provider` (string, required) - The provider to use, one of:
 - xai
 - openai
 - anthropic
 - google
3. `--apikey` (string, required) - the API key to use for the chosen provider.
4. `--gh-auth` (string, optional) - the github auth token used to validate the user (see below).
5. `--force` (bool = false) - if the configuration for this repo is already provided, whether to force overwrite. If false, throw an error.

The provider API key is encrypted locally before the create request is sent. The CLI fetches the API public key from `/.well-known/jwks.json`, selects the agent credentials key by its agent-specific `kid`, encrypts `{ provider, apikey }` as a compact JWE using `RSA-OAEP-256` and `A256GCM`, then posts that JWE as `credentials`. The API decrypts the JWE, validates the payload, and then stores the provider API key using the server-side at-rest encryption.

The `gh-token` is used on the server to validate that the user has admin permissions on the `repo` specified. If they do not, they can't add an agent. This token should by default attempt to resolve from the `gh` cli locally. See `resolveGitHubToken` in CLI currently for implementation.

The GitHub token is not stored server-side. It is sent in the create request only for the admin permission check.

Production deployments must set `AGENT_CREDENTIALS_PRIVATE_KEY` to a PKCS#8 RSA private key. The app exposes the corresponding public key through `/.well-known/jwks.json`.

Upon success from the API, a `token` is returned. This should show the user a message on how to use it, something like:

````
Your documentation agent is ready to use. Add the following configuration to your docs.json file in the <org>/<repo> repository:

```json
"agent": {
  "key": "<token>",
},
```

To learn more, view the documentation at `https://use.docs.page/agent`.
````

#### `delete`

Deletes an agent

```
docs agent delete
```

Options:

1. `--repo` (string, required) - The GitHub repository to delete an agent for. Must be in the format `<org>/<repo>` (e.g. invertase/docs.page).
2. `--gh-auth` (string, optional) - the github auth token used to validate the user (see below).

The `gh-token` is used on the server to validate that the user has admin permissions on the `repo` specified. If they do not, they can't add an agent. This token should by default attempt to resolve from the `gh` cli locally. See `resolveGitHubToken` in CLI currently for implementation.


### `export`

Builds the documentation as a self-hostable site.

```bash
docs export [source]
```

Arguments:

1. `[source]` - optional GitHub repository (`owner/repo`, `owner/repo@ref`, `owner/repo~ref`, `owner/repo#<pr>`). Defaults to the current directory.

Options:

1. `--mode` (`static` | `server`, default `static`) - `server` also emits a Node server package (`@docs.page/export-server`), `manifest.json`, the text sources and a Dockerfile.
2. `--out` (string, default `./dist`) - output directory. Must be empty, missing, or a previous export (marked by `.docs-export`); other non-empty directories, the current/home/repository directory, directories containing them, and directories containing `docs/` are refused. Prompts before replacing a previous export; non-interactive runs require `--force`.
3. `--force` (bool) - replace a previous export without prompting.
4. `--base-path` (string) - URL prefix for subpath hosting.
5. `--site-url` (string) - public origin; enables `sitemap.xml`, canonical links and absolute `llms.txt` links.
6. `--ref` (string) - export a git ref of the current repository (via `git archive`).
7. `--gh-auth` (string) - token for private repositories; falls back to `GITHUB_TOKEN`, then `gh auth token`.
8. `--serve` (bool) and `--port` (number, default 4173) - serve the output locally.
9. `--no-google-fonts` (bool) - don't link Google Fonts.

The page tree is rendered with `@docs.page/renderer` (shared with the hosted app) and hydrated by prebuilt browser assets in `dist/export-assets/`, so the user's machine needs no bundler. The export implementation is loaded lazily so other commands stay fast.
