# Security

Found something? Please [open an issue](https://github.com/Jawggin/pagelamp/issues) saying only that you have a security problem to report, without the details, and we will find a private way to talk.

## What to expect

- **Scripts are files on your computer.** There is no account and no server of ours. Anyone who can use your computer as you can read them, as with any document.
- **Share codes are the key.** Anyone who has the code can read and change that script, so send it privately. To cut someone off, choose Stop sharing and make a new code.
- **Writing together is direct.** Your computers connect to each other, encrypted. Public relays introduce them and only see a scrambled room name. As with any direct connection, the other person's computer learns your internet address.
- **A co-writer is never trusted blindly.** Everything that arrives is checked and rebuilt as plain text and numbers. `tests/hostile.test.ts` and the app test `hostile` attack it with junk, broken files and a rogue client.
- **The app is locked down.** Its window runs without access to your computer, loads nothing from the web, and can only ask for a short list of things. Public builds refuse to run other code or changed app files.
- **Downloads are checked.** An update must match the fingerprint GitHub publishes for it. The optional voices must match fingerprints built into the app.
- **What goes online:** looking for updates, writing together or friends, and the voices if you ask for them. Spelling, grammar, reading aloud and everything else happen on your computer.
