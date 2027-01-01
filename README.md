# Pagelamp

A simple desktop screenwriting app.

    npm install
    npm start          run the app
    npm test           pagination, import/export and storage tests
    npm run e2e        drives the real app (add a name to run one: typing, toolbar, lifecycle, files, wrapping, live, dropout, apart, waiting, learn, hints, friends, colors, moving, reading, presets, zoom, board, boards, tags, refs, palette, cues, motion, comfort, films, cards, cardsboth, starters, versions, cast, drawer, review, storymap, atonce, paper, suggest, betterVoices, table, shelf, access, hidden
    npm run e2e -- public   two copies over the real public relays (needs the internet)

    npm run package    build the Mac and Windows installers into release/ (unsigned)
    npm run package:signed    build the signed Windows installer (needs our signing account)

How to open the installers on another computer: [INSTALL.md](INSTALL.md).

- **Rename the app:** change `name` in `app.config.json`. Scripts live in a folder named after the app, so move that folder too if you already have scripts.
- **Run a second copy with its own data:** `npm start -- --data-dir=/some/folder`
- **Pages:** `src/shared/layout.ts` decides every line and page break. The editor and the PDF both draw from it.
- **Co-writing:** `src/shared/sync.ts` keeps two copies equal, `src/renderer/link.ts` connects them with Trystero. Public relays only introduce the two computers; they see a hash of the code and encrypted connection details, never the script.
- **Lessons:** all of them, and the example scenes, are in `src/shared/lessons.ts`, with script samples in Fountain. `npm test` checks that each fixed example passes its own format check and reads in under two minutes.
- **Friends:** each pair shares one private code, which is their meeting place and key. The rules are in `src/shared/friends.ts`, the live part in `src/renderer/friends.ts`.
- **Board:** where things are is in the script's document (`src/shared/board.ts`). Pictures are files beside it, named after their contents, and `src/shared/pictures.ts` passes them between co-writers.
- **Scene cards:** `src/renderer/wall.ts` shows the scenes as cards. What is written on them lives beside the script (`src/shared/cards.ts`), never in it.
- **Versions:** named drafts are whole copies in the script's folder. `src/shared/compare.ts` finds the differences and `src/shared/versions.ts` goes back, leaving unchanged lines in place so notes and tags stay put.
- **Characters:** `src/shared/cast.ts` gathers each person's lines and scenes from the script, and keeps what you write about them beside it.
- **Ideas and cuts:** ideas are one file for the whole app; each script has its own cut pile. What counts as a big cut is in `src/shared/drawer.ts`.
- **Review:** story checks are in `src/shared/review.ts`, our own grammar rules in `src/shared/slips.ts`. Spelling and grammar come from [Harper](https://github.com/Automattic/harper) (Apache License 2.0), which runs in a worker on your computer (`src/main/checker.ts`).
- **Time:** `src/shared/time.ts` guesses how long a script runs from its words and action, and `src/shared/storymap.ts` lays it out scene by scene.
- **Suggested changes:** notes that carry the lines they propose (`src/shared/suggest.ts`). The script is untouched until someone accepts.
- **Better voices:** [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache License 2.0), an optional download that is checked against fixed fingerprints (`src/shared/voices.ts`). It runs in a process of its own (`src/main/voicework.ts`) on [ONNX Runtime](https://onnxruntime.ai) (MIT). Pronunciation is in `src/shared/pronounce.ts`, using the dictionaries of [misaki](https://github.com/hexgrad/misaki) (Apache License 2.0). To test with real voices, put the files in a folder laid out as they are online and set `VOICE_KIT`.
- **Read here:** the scripts in `assets/shelf` are not covered by this project’s license. Each has its own, listed with its source and credit in `src/shared/shelf.ts`.
- **Website:** the folder `site`, plain files with nothing to install. `npm run site` rebuilds its little demo from the app’s own rules, and `node scripts/site-pictures.mjs` retakes the pictures. To publish changes, commit them and run `git push origin $(git subtree split --prefix site):refs/heads/gh-pages`.
- **Moving scenes:** Yjs has no real move, so `src/shared/moves.ts` records each one and carries over words a partner wrote in the old place.
- **Test the packaged app:** `APP=/path/to/Pagelamp.app/Contents/MacOS/Pagelamp node tests/e2e.mjs lifecycle`
- **Before publishing:** `node scripts/check-build.mjs <Pagelamp.app or win-unpacked>` checks that the build holds the right voice engine and is locked down. `TEST_BUILD=1` builds are only for the tests.
- **Updates:** the installed app asks GitHub for the newest release when it opens and shows an Update button if there is one. `src/main/updater.ts` only accepts files from this repository whose SHA-256 matches. Publish `Pagelamp-Setup.exe` and `Pagelamp-mac-arm64.dmg` in a normal (not pre-) release tagged `v` plus the version. `tests/selfupdate.mjs` runs a real update on a Mac.
- **After a major Electron upgrade:** run `node scripts/line-breaks.mjs`, then `npm run e2e -- wrapping`.

## License

[MIT](LICENSE). The bundled Courier Prime font has its own license, the [SIL Open Font License](assets/fonts/OFL.txt).
