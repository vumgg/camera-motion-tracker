// Local entry point for both the Windows picker and npm run track.
const {spawnSync} = require('node:child_process');
const {existsSync, statSync} = require('node:fs');
const {homedir} = require('node:os');
const {join, relative, resolve} = require('node:path');

const project = resolve(__dirname, '..');
const windows = process.platform === 'win32';
const base =
  (process.env.npm_lifecycle_event && process.env.INIT_CWD) || process.cwd();
const interpreter = process.env.TRACKER_PYTHON;
const requirements = 'scripts/requirements.txt';
const options = {
  cwd: project,
  windowsHide: true,
  env: {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONNOUSERSITE: '1',
    PYTHONDONTWRITEBYTECODE: '1',
  },
};

function chooseClip() {
  if (!windows)
    throw Error('Supply a local clip path. Run with --help for examples.');
  // Return the selected path as UTF-8 data. User input never enters a shell command.
  const code = `
    $ErrorActionPreference = 'Stop'
    Add-Type -AssemblyName System.Windows.Forms
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    $dialog = [Windows.Forms.OpenFileDialog]::new()
    $dialog.Title = 'Choose a video to track'
    $dialog.Filter = 'Video clips|*.mp4;*.mov;*.m4v;*.mkv;*.webm;*.avi;*.mts;*.m2ts;*.mpg;*.mpeg|All files|*.*'
    try {
      if ($dialog.ShowDialog() -eq [Windows.Forms.DialogResult]::OK) {
        [Console]::Write($dialog.FileName)
      }
    } finally { $dialog.Dispose() }
  `;
  const result = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-STA', '-Command', code],
    {...options, encoding: 'utf8'},
  );
  if (result.status !== 0)
    throw Error(
      result.stderr || 'Could not open the picker. Pass a video path instead.',
    );
  return result.stdout;
}

function run(command, args) {
  const result = spawnSync(command, args, {...options, stdio: 'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

function track(args) {
  const pythonArgs = ['-u', 'scripts/track.py', ...args];
  const localUv = join(homedir(), '.local/bin', windows ? 'uv.exe' : 'uv');
  const uv = existsSync(localUv) ? localUv : 'uv';
  if (spawnSync(uv, ['--version'], options).status === 0) {
    // uv caches a separate interpreter environment for these exact dependencies.
    run(uv, [
      'run',
      '--no-project',
      '--python',
      interpreter || '3.12',
      '--with-requirements',
      requirements,
      '--',
      'python',
      ...pythonArgs,
    ]);
    return;
  }
  const py = windows ? '.tracker/Scripts/python.exe' : '.tracker/bin/python';
  if (!existsSync(join(project, py))) {
    const launcher = interpreter || (windows ? 'py' : 'python3');
    if (spawnSync(launcher, ['--version'], options).status !== 0) {
      throw Error('Install uv or Python 3.12 with venv, then retry.');
    }
    run(launcher, [
      ...(launcher === 'py' ? ['-3'] : []),
      '-m',
      'venv',
      '.tracker',
    ]);
  }
  run(py, [
    '-m',
    'pip',
    'install',
    '--disable-pip-version-check',
    '-q',
    '-r',
    requirements,
  ]);
  run(py, pythonArgs);
}

function main([input, ...args]) {
  if (input === '--help' || input === '-h') {
    console.log(`Double-click Track video.cmd or drag one video onto it in Windows.
From the project folder, run
  npm run track -- "path/to/clip.mov"
  npm run track -- "path/to/clip.mp4" --out "my-camera.json"
  npm run track -- --tracker-help

The first run may download Python packages. Videos stay on this computer.
By default each successful run replaces src/tracks/imported.json.
Start Studio with npm run dev and choose Imported to preview the motion.`);
    return;
  }
  if (input === '--tracker-help') return track(['--help']);
  const chosen = input || chooseClip();
  if (!chosen) {
    if (process.env.DUNES_PICKER) process.exitCode = 1223;
    return;
  }
  const source = resolve(base, chosen);
  if (!statSync(source, {throwIfNoEntry: false})?.isFile())
    throw Error('Video file not found — ' + source);

  const defaults = 'src/tracks/imported.json';
  let destination = defaults;
  let custom = false;
  for (let i = 0; i < args.length; ++i) {
    if (args[i] !== '--out' && !args[i].startsWith('--out=')) continue;
    if (custom) throw Error('Choose one output path.');
    const [flag, path] = args.splice(i, args[i] === '--out' ? 2 : 1);
    const chosenPath = path || flag.slice(6);
    if (!chosenPath) throw Error('Supply an output path after --out.');
    destination = resolve(base, chosenPath);
    custom = true;
    --i;
  }
  if (!relative(source, resolve(project, destination)))
    throw Error('Choose an output path different from your video.');
  console.log('Preparing the local camera tracker…');
  track([source, ...args, '--out', destination]);
  if (!custom)
    console.log(
      '\nOpen http://localhost:3000/Imported in Remotion Studio.\nIf Studio is closed, run npm run dev in the project folder.',
    );
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
