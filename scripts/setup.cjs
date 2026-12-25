// Omit bulky render caches and local imports from version control.
// A fresh checkout starts with the example. Never replace an existing import.
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {join} = require('node:path');
const root = join(__dirname, '..');
const clips = join(root, 'src', 'tracks');
const destination = join(clips, 'imported.json');
if (!fs.existsSync(destination)) {
  fs.copyFileSync(
    join(clips, 'flight.json'),
    destination,
    fs.constants.COPYFILE_EXCL,
  );
}

if (!process.argv.includes('--skip-terrain')) {
  for (const [name, options] of [
    ['flight', ['--flight']],
    ['sand', []],
  ]) {
    const file = join(root, 'public', name + '.bin');
    if (fs.existsSync(file) && fs.statSync(file).size > 32) continue;
    console.log('Generating ' + name + ' terrain for the first run…');
    execFileSync(process.execPath, ['scripts/bake.mjs', ...options], {
      cwd: root,
      stdio: 'inherit',
    });
  }
}
