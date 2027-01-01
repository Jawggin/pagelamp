const { name, id, fileExtension } = require('./app.config.json');
module.exports = {
  appId: id, productName: name, copyright: name, npmRebuild: false,
  directories: { output: 'release', buildResources: 'assets/build' },
  // Everything the app needs is already bundled into dist.
  files: ['dist/**/*', '!dist/**/*.map', 'package.json', '!node_modules/**/*', '!dist/ort/!(${platform}-${arch}){,/**}'], // only this computer's voice engine
  // The grammar checker runs in a process of its own, which needs real files
  asarUnpack: ['dist/checker.cjs', 'dist/harper.wasm', 'dist/voicework.cjs', 'dist/ort/**', 'dist/voices/**'],
  // Nobody gets to use our signed app as a way to run their own code, or swap its insides without it noticing.
  // TEST_BUILD=1 leaves one door open, for the tests that drive the packaged app. Never publish one of those.
  electronFuses: { runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: !!process.env.TEST_BUILD, enableEmbeddedAsarIntegrityValidation: true, onlyLoadAppFromAsar: true, grantFileProtocolExtraPrivileges: false, resetAdHocDarwinSignature: true },
  artifactName: '${productName}-${os}-${arch}.${ext}',
  fileAssociations: [{ ext: fileExtension, name: `${name} script`, role: 'Editor' }],
  // "-" signs the app for this computer's checks without a paid developer account.
  mac: { category: 'public.app-category.productivity', identity: '-', hardenedRuntime: false, target: [{ target: 'dmg', arch: ['arm64', 'x64'] }] },
  // Signing is only on for `npm run package:signed`, so anyone can still build without our account.
  win: { target: [{ target: 'nsis', arch: ['x64'] }], ...(process.env.SIGN_WINDOWS && { signExts: ['.dll', '.node'], signtoolOptions: { sign: './scripts/sign.cjs', signingHashAlgorithms: ['sha256'] } }) },
  // A normal setup wizard. Scripts live outside the app's folder, and uninstalling leaves them alone.
  nsis: {
    oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, createDesktopShortcut: true, createStartMenuShortcut: true, shortcutName: name,
    runAfterFinish: true, deleteAppDataOnUninstall: false, uninstallDisplayName: name, artifactName: '${productName}-Setup.${ext}',
    installerSidebar: 'assets/build/installerSidebar.bmp', uninstallerSidebar: 'assets/build/installerSidebar.bmp', installerHeader: 'assets/build/installerHeader.bmp',
  },
  dmg: {
    title: `Install ${name}`, background: 'assets/build/background.png', window: { width: 640, height: 420 }, iconSize: 104, iconTextSize: 13,
    contents: [{ x: 170, y: 170 }, { x: 470, y: 170, type: 'link', path: '/Applications' }, { x: 320, y: 345, type: 'file', path: 'assets/build/Read me first.txt' }],
  },
};
