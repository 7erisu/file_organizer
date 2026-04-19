#!/usr/bin/env node
import path from 'path';
import { Scanner } from './lib/scanner.js';
import { DuplicateFinder } from './lib/duplicates.js';
import { Organizer } from './lib/organizer.js';
import { Cleanup } from './lib/cleanup.js';

// ─── Helpers ────────────────────────────────────────────────────────────────

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function drawProgressBar(current, total, width = 20) {
  const percentage = total > 0 ? current / total : 1;
  const filled = Math.round(percentage * width);
  const bar = '█'.repeat(filled) + '░'.repeat(width - filled);
  return `${bar} ${current}/${total}`;
}

function printProgress(current, total, label = 'Processing...') {
  process.stdout.write(`\r${label} ${drawProgressBar(current, total)}   `);
  if (current === total) process.stdout.write('\n');
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const result = { command: args[0], positional: [], flags: {} };
  for (let i = 1; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const key = args[i].slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        result.flags[key] = next;
        i++;
      } else {
        result.flags[key] = true;
      }
    } else {
      result.positional.push(args[i]);
    }
  }
  return result;
}

// ─── Commands ────────────────────────────────────────────────────────────────

async function cmdScan(directory) {
  if (!directory) {
    console.error('❌ Usage: node file-organizer.js scan <directory>');
    process.exit(1);
  }

  const scanner = new Scanner();
  let total = 0;

  console.log(`\n📂 Scanning: ${directory}`);

  scanner.on('file-found', (file) => {
    total++;
    printProgress(total, total, 'Processing...');
  });

  let stats;
  try {
    stats = await scanner.scan(directory);
  } catch (err) {
    console.error(`❌ Error: ${err.message}`);
    process.exit(1);
  }

  const now = Date.now();
  const DAY = 1000 * 60 * 60 * 24;

  console.log('\n📊 Scan Results:');
  console.log('━'.repeat(36));
  console.log(`Total files: ${stats.totalFiles}`);
  console.log(`Total size:  ${formatSize(stats.totalSize)}`);

  console.log('\nBy File Type:');
  const MAX_TYPES = 5;
  const shown = stats.byType.slice(0, MAX_TYPES);
  const other = stats.byType.slice(MAX_TYPES);
  for (const [ext, data] of shown) {
    console.log(`  ${ext.padEnd(10)} ${String(data.count).padStart(4)} files   ${formatSize(data.totalSize)}`);
  }
  if (other.length > 0) {
    const otherCount = other.reduce((s, [, d]) => s + d.count, 0);
    const otherSize = other.reduce((s, [, d]) => s + d.totalSize, 0);
    console.log(`  (other)    ${String(otherCount).padStart(4)} files   ${formatSize(otherSize)}`);
  }

  console.log('\nFile Age:');
  console.log(`  Last 7 days:    ${stats.age.last7} files`);
  console.log(`  Last 30 days:   ${stats.age.last30} files`);
  console.log(`  Older than 90:  ${stats.age.older90} files`);

  console.log('\nLargest files:');
  stats.top3.forEach((f, i) => {
    console.log(`  ${i + 1}. ${f.name.padEnd(30)} ${formatSize(f.size)}`);
  });

  if (stats.oldest) {
    const daysOld = Math.round((now - stats.oldest.mtime.getTime()) / DAY);
    console.log(`\nOldest file: ${stats.oldest.name} (modified ${daysOld} days ago)`);
  }
  console.log('');
}

async function cmdDuplicates(directory) {
  if (!directory) {
    console.error('❌ Usage: node file-organizer.js duplicates <directory>');
    process.exit(1);
  }

  const finder = new DuplicateFinder();
  let total = 0;

  console.log(`\n🔍 Searching for duplicates in: ${directory}`);

  finder.on('file-processed', ({ processed, total: t }) => {
    total = t;
    printProgress(processed, t, 'Calculating hashes...');
  });

  let result;
  try {
    result = await finder.find(directory);
  } catch (err) {
    console.error(`❌ Error: ${err.message}`);
    process.exit(1);
  }

  const { duplicateGroups, totalWasted } = result;

  if (duplicateGroups.length === 0) {
    console.log('\n✅ No duplicates found!\n');
    return;
  }

  console.log(`\nFound ${duplicateGroups.length} duplicate groups (${formatSize(totalWasted)} wasted):\n`);

  duplicateGroups.forEach((group, i) => {
    console.log('━'.repeat(36));
    console.log(`Group ${i + 1} (${group.files.length} copies, ${formatSize(group.files[0].size)} each):`);
    console.log(`  SHA-256: ${group.hash.slice(0, 16)}...`);
    console.log('');
    for (const file of group.files) {
      console.log(`  📄 ${file.path}`);
    }
    console.log(`\n  Wasted space: ${formatSize(group.wastedSpace)}\n`);
  });

  console.log('━'.repeat(36));
  console.log(`💾 Total wasted space: ${formatSize(totalWasted)}\n`);
}

async function cmdOrganize(sourceDir, flags) {
  const targetDir = flags['output'] || flags['o'];
  if (!sourceDir || !targetDir) {
    console.error('❌ Usage: node file-organizer.js organize <source> --output <target>');
    process.exit(1);
  }

  const organizer = new Organizer();

  console.log(`\n📦 Organizing: ${sourceDir}`);
  console.log(`Target: ${targetDir}\n`);
  console.log('Creating folders...');

  organizer.on('dir-created', ({ name }) => {
    console.log(`  ✓ ${name}/`);
  });

  organizer.on('copy-complete', ({ processed, total }) => {
    printProgress(processed, total, 'Copying files...');
  });

  organizer.on('copy-error', ({ source, error }) => {
    process.stderr.write(`\n⚠️  Failed to copy ${path.basename(source)}: ${error.message}\n`);
  });

  let result;
  try {
    result = await organizer.organize(sourceDir, targetDir);
  } catch (err) {
    console.error(`❌ Error: ${err.message}`);
    process.exit(1);
  }

  console.log('\n✅ Organization complete!\n');
  console.log('Summary:');
  for (const [cat, data] of Object.entries(result.stats)) {
    if (data.count > 0) {
      console.log(`  ${cat.padEnd(12)} ${String(data.count).padStart(4)} files → ${targetDir}/${cat}/`);
    }
  }
  console.log(`\nTotal copied: ${result.totalCopied} files (${formatSize(result.totalSize)})\n`);
}

async function cmdCleanup(directory, flags) {
  const olderThan = parseInt(flags['older-than'] || '90', 10);
  const confirm = flags['confirm'] === true;

  if (!directory) {
    console.error('❌ Usage: node file-organizer.js cleanup <directory> --older-than <days> [--confirm]');
    process.exit(1);
  }

  const cleanup = new Cleanup();

  console.log(`\n🧹 Cleanup: ${directory}`);
  console.log(`Looking for files older than ${olderThan} days...\n`);

  let oldFiles;
  try {
    oldFiles = await cleanup.findOldFiles(directory, olderThan);
  } catch (err) {
    console.error(`❌ Error: ${err.message}`);
    process.exit(1);
  }

  if (oldFiles.length === 0) {
    console.log(`✅ No files older than ${olderThan} days found.\n`);
    return;
  }

  console.log(`Found ${oldFiles.length} files to delete:\n`);
  console.log('━'.repeat(36));

  const SHOW_MAX = 3;
  const shown = oldFiles.slice(0, SHOW_MAX);
  for (const file of shown) {
    const dateStr = file.mtime.toISOString().split('T')[0];
    console.log(`${path.basename(file.path)}`);
    console.log(`  Size: ${formatSize(file.size)}`);
    console.log(`  Modified: ${file.daysOld} days ago (${dateStr})\n`);
  }
  if (oldFiles.length > SHOW_MAX) {
    console.log(`... (${oldFiles.length - SHOW_MAX} more files)`);
  }

  const totalSize = oldFiles.reduce((s, f) => s + f.size, 0);
  console.log('━'.repeat(36));
  console.log(`\nTotal: ${oldFiles.length} files (${formatSize(totalSize)})\n`);

  if (!confirm) {
    console.log('⚠️  DRY RUN MODE: No files were deleted.');
    console.log('To actually delete these files, run with --confirm flag.\n');
    return;
  }

  console.log(`⚠️  DELETING ${oldFiles.length} files (${formatSize(totalSize)}). This action cannot be undone!\n`);

  cleanup.on('file-deleted', ({ deleted, total }) => {
    printProgress(deleted, total, 'Deleting...');
  });
  cleanup.on('file-error', ({ path: p, message }) => {
    process.stderr.write(`\n⚠️  Error deleting ${path.basename(p)}: ${message}\n`);
  });

  let result;
  try {
    result = await cleanup.deleteFiles(oldFiles);
  } catch (err) {
    console.error(`❌ Error: ${err.message}`);
    process.exit(1);
  }

  console.log('\n✅ Cleanup complete!');
  console.log(`Deleted: ${result.deleted} files (${formatSize(result.freedSpace)} freed)\n`);
}

// ─── Main ────────────────────────────────────────────────────────────────────

const { command, positional, flags } = parseArgs(process.argv);

switch (command) {
  case 'scan':
    await cmdScan(positional[0]);
    break;
  case 'duplicates':
    await cmdDuplicates(positional[0]);
    break;
  case 'organize':
    await cmdOrganize(positional[0], flags);
    break;
  case 'cleanup':
    await cmdCleanup(positional[0], flags);
    break;
  default:
    console.log(`
📁 file-organizer — CLI tool to organize your files

Usage:
  node file-organizer.js scan <directory>
  node file-organizer.js duplicates <directory>
  node file-organizer.js organize <source> --output <target>
  node file-organizer.js cleanup <directory> --older-than <days> [--confirm]

Commands:
  scan        Scan directory and show statistics
  duplicates  Find duplicate files by content (SHA-256)
  organize    Copy and sort files into categories
  cleanup     Find and delete old files

Examples:
  node file-organizer.js scan ~/Downloads
  node file-organizer.js duplicates ~/Downloads
  node file-organizer.js organize ~/Downloads --output ~/Organized
  node file-organizer.js cleanup ~/Downloads --older-than 90
  node file-organizer.js cleanup ~/Downloads --older-than 90 --confirm
`);
    process.exit(0);
}
