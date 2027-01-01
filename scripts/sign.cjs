// Signs a Windows file with Azure Artifact Signing. Needs `az login` and `jsign`. Used by `npm run package:signed`.
const { execFile } = require('node:child_process');
const run = (cmd, args, env) => new Promise((ok, no) => execFile(cmd, args, { env: { ...process.env, ...env }, maxBuffer: 1e7 }, (e, out, err) => e ? no(new Error(`${cmd} failed: ${String(err || out).slice(0, 600)}`)) : ok(out)));

let token; // One sign-in token for the whole build. It is passed in the environment, never printed or saved.
const getToken = () => token ??= run('az', ['account', 'get-access-token', '--resource', 'https://codesigning.azure.net', '--query', 'accessToken', '-o', 'tsv']).then(s => s.trim());

exports.default = async function sign({ path }) {
  const env = { SIGN_TOKEN: await getToken() };
  for (let tries = 1; ; tries++) {
    try { await run('jsign', ['--storetype', 'TRUSTEDSIGNING', '--keystore', 'eus.codesigning.azure.net', '--storepass', 'env:SIGN_TOKEN', '--alias', 'pagelampsigning/pagelamp', '--replace', path], env); break; }
    catch (e) { if (tries === 3) throw e; await new Promise(r => setTimeout(r, 3000)); } // a file that cannot be signed stops the build
  }
  console.log('signed', require('node:path').basename(path));
};
