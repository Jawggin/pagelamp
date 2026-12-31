const { name, id, fileExtension } = require('./app.config.json');
module.exports = {
  appId: id, productName: name, copyright: name, npmRebuild: false,
  directories: { output: 'release', buildResources: 'assets/build' },
  // Everything the app needs is already bundled into dist.
  files: ['dist/**/*', '!dist/**/*.map', 'package.json', '!node_modules/**/*'],
  artifactName: '${productName}-${os}-${arch}.${ext}',
  fileAssociations: [{ ext: fileExtension, name: `${name} script`, role: 'Editor' }],
  // "-" signs the app for this computer's checks without a paid developer account.
  mac: { category: 'public.app-category.productivity', identity: '-', hardenedRuntime: false, target: [{ target: 'dmg', arch: ['arm64', 'x64'] }] },
  win: { target: [{ target: 'nsis', arch: ['x64'] }] },
  nsis: { oneClick: true, perMachine: false },
};
