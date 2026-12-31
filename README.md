# Pagelamp

A simple desktop screenwriting app.

    npm install
    npm start          run the app
    npm test           pagination, import/export and storage tests
    npm run e2e        drives the real app (add a name to run one: typing, toolbar, lifecycle, files, wrapping)

- **Rename the app:** change `name` in `app.config.json`. Scripts live in a folder named after the app, so move that folder too if you already have scripts.
- **Run a second copy with its own data:** `npm start -- --data-dir=/some/folder`
- **Pages:** `src/shared/layout.ts` decides every line and page break. The editor and the PDF both draw from it.
- **After a major Electron upgrade:** run `node scripts/line-breaks.mjs`, then `npm run e2e -- wrapping`.
