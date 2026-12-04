'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash} = require('node:crypto');

// Uploaded assets are immutable. Keep an independently verifiable local snapshot
// alongside database backups; originals and appeal evidence remain private.
async function backupSkinMedia(root, date = new Date()) {
  const day = date.toISOString().slice(0, 10), folder = path.join(root, 'backups/skin-media', day);
  const entries = [];
  for (const directory of ['images', 'data/skin-originals', 'data/market-evidence']) {
    const files = await fs.readdir(path.join(root, directory), {withFileTypes: true}).catch(error => {if (error.code === 'ENOENT') return []; throw error;});
    for (const item of files) {
      if (!item.isFile() || item.name.endsWith('.partial') || (directory === 'images' && !/^upload_[a-f0-9]{64}\.png$/.test(item.name))) continue;
      const relative = directory + '/' + item.name, source = path.join(root, relative), target = path.join(folder, relative);
      const bytes = await fs.readFile(source), sha256 = createHash('sha256').update(bytes).digest('hex');
      await fs.mkdir(path.dirname(target), {recursive: true, mode: 0o700});
      await fs.writeFile(target, bytes, {flag: 'wx', mode: 0o600}).catch(error => {if (error.code !== 'EEXIST') throw error;});
      if (createHash('sha256').update(await fs.readFile(target)).digest('hex') !== sha256) throw Object.assign(new Error('Media backup checksum differs'), {code: 'SKIN_BACKUP_MISMATCH'});
      entries.push({file: relative, bytes: bytes.length, sha256});
    }
  }
  await fs.mkdir(folder, {recursive: true, mode: 0o700});
  const manifest = {date: date.toISOString(), entries};
  await fs.writeFile(path.join(folder, 'manifest.json.partial'), JSON.stringify(manifest, null, 2), {mode: 0o600});
  await fs.rename(path.join(folder, 'manifest.json.partial'), path.join(folder, 'manifest.json'));
  return {files: entries.length};
}
module.exports = {backupSkinMedia};
