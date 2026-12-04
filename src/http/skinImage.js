'use strict';
const sharp = require('sharp');
const {createHash} = require('node:crypto');
const fs = require('node:fs/promises');
async function writeSkinImage(file, bytes) {
  const temporary = file + '.' + require('node:crypto').randomUUID() + '.partial';
  try {
    await fs.writeFile(temporary, bytes, {flag: 'wx', mode: 0o600});
    await fs.rename(temporary, file);
  } finally {await fs.unlink(temporary).catch(error => {if (error.code !== 'ENOENT') throw error;});}
}

async function normalizeSkinImage(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 10 * 1024 * 1024) throw Object.assign(new Error('Image invalid'), {code: 'IMAGE_INVALID'});
  try {
  const image = sharp(bytes, {limitInputPixels: 4096 * 4096});
  const metadata = await image.metadata();
  if (!['png', 'jpeg', 'webp'].includes(metadata.format) || metadata.width > 4096 || metadata.height > 4096 || metadata.width < 64 || metadata.height < 64 || (metadata.pages || 1) > 1) throw Object.assign(new Error('Image invalid'), {code: 'IMAGE_INVALID'});
  const {data, info} = await image.rotate().png().toBuffer({resolveWithObject: true});
  return {bytes: data, width: info.width, height: info.height, hash: createHash('sha256').update(data).digest('hex'), originalHash: createHash('sha256').update(bytes).digest('hex')};
  } catch { throw Object.assign(new Error('Image invalid'), {code: 'IMAGE_INVALID'}); }
}
module.exports = {normalizeSkinImage, writeSkinImage};
