import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const stagingDir = path.join(rootDir, 'tmp', 'azure-bundle');
const zipPath = path.join(rootDir, 'tmp', 'omnipdf-azure.zip');

function copyIfExists(src, dest) {
  if (!fs.existsSync(src)) {
    throw new Error(`Required build artifact missing: ${src}. Run "npm run build" first.`);
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, dereference: true });
}

fs.rmSync(stagingDir, { recursive: true, force: true });
fs.rmSync(zipPath, { force: true });
fs.mkdirSync(stagingDir, { recursive: true });

// Copy root manifests
copyIfExists(path.join(rootDir, 'package.json'), path.join(stagingDir, 'package.json'));
copyIfExists(path.join(rootDir, 'package-lock.json'), path.join(stagingDir, 'package-lock.json'));

// Copy compiled workspaces required at runtime
const runtimeWorkspaces = ['packages/shared', 'packages/pdf-engine', 'apps/api', 'apps/web'];

for (const ws of runtimeWorkspaces) {
  copyIfExists(path.join(rootDir, ws, 'package.json'), path.join(stagingDir, ws, 'package.json'));
  copyIfExists(path.join(rootDir, ws, 'dist'), path.join(stagingDir, ws, 'dist'));
}

// Install production-only dependencies for @omnipdf/api (+ shared + pdf-engine)
// without frontend-only packages (react, react-dom, lucide-react) already bundled into apps/web/dist.
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
execFileSync(
  npmCmd,
  [
    'ci',
    '--omit=dev',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    '--workspace=@omnipdf/api',
    '--include-workspace-root=false',
  ],
  {
    cwd: stagingDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  },
);

// Replace workspace junctions/symlinks inside node_modules/@omnipdf/* with concrete copies
// so ZipDeploy preserves ESM resolution on Azure App Service Linux without symlinks.
const scopeDir = path.join(stagingDir, 'node_modules', '@omnipdf');
fs.mkdirSync(scopeDir, { recursive: true });
for (const pkgName of ['shared', 'pdf-engine']) {
  const targetPkgDir = path.join(scopeDir, pkgName);
  fs.rmSync(targetPkgDir, { recursive: true, force: true });
  copyIfExists(path.join(stagingDir, 'packages', pkgName), targetPkgDir);
}

// Remove @napi-rs/canvas Windows binary if pulled optionally (not used by server text extraction)
fs.rmSync(path.join(stagingDir, 'node_modules', '@napi-rs'), { recursive: true, force: true });

if (process.platform === 'win32') {
  // .NET Framework ZipFile.CreateFromDirectory emits Windows backslashes '\' in entry names,
  // which causes Azure Linux Kudu CIFS rsync to fail with EINVAL (Invalid argument 22).
  // Build the zip entry-by-entry using POSIX '/' separators.
  const psScript = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.IO.Compression',
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    '$src = [System.IO.Path]::GetFullPath($env:AZURE_STAGING_DIR).TrimEnd("\\")',
    '$prefix = $src + "\\"',
    '$zip = [System.IO.Compression.ZipFile]::Open($env:AZURE_ZIP_PATH, [System.IO.Compression.ZipArchiveMode]::Create)',
    'try {',
    '  Get-ChildItem -LiteralPath $src -Recurse -File | ForEach-Object {',
    '    $rel = $_.FullName.Substring($prefix.Length).Replace("\\", "/")',
    '    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null',
    '  }',
    '} finally {',
    '  $zip.Dispose()',
    '}',
  ].join('; ');
  execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], {
    stdio: 'inherit',
    env: {
      ...process.env,
      AZURE_STAGING_DIR: stagingDir,
      AZURE_ZIP_PATH: zipPath,
    },
  });
} else {
  execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: stagingDir, stdio: 'inherit' });
}

const stats = fs.statSync(zipPath);
console.info(`[azure-bundle] Built ${zipPath} (${(stats.size / (1024 * 1024)).toFixed(2)} MiB)`);
