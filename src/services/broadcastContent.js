'use strict';

function compileBroadcast(data) {
  const parts = data.parts.map(part => ({...part}));
  const photos = parts.filter(part => part.type === 'photo');
  const texts = parts.filter(part => part.type === 'text');
  if (!photos.length && texts.length > 1) {
    let text = '';
    const entities = [];
    for (const part of texts) {
      if (text) text += '\n\n';
      for (const entity of part.entities || []) entities.push({...entity, offset: text.length + entity.offset});
      text += part.text;
    }
    if (text.length > 4096) throw new Error('Общий текст выпуска превышает 4096 символов. Сократите текст.');
    const first = parts.findIndex(part => part.type === 'text');
    return {...data, parts: parts.flatMap((part, index) => index === first ? [{type: 'text', text, entities}] : part.type === 'text' ? [] : [part])};
  }
  if (photos.length > 1 && texts.length) throw new Error('Для объединения текста и фото в одно сообщение оставьте одно фото.');
  if (photos.length === 1 && texts.length) {
    const photo = photos[0];
    const blocks = parts.filter(part => part.type === 'text' || part === photo);
    let caption = '';
    const entities = [];
    for (const block of blocks) {
      const text = block.type === 'text' ? block.text : block.caption || '';
      if (!text) continue;
      if (caption) caption += '\n\n';
      const offset = caption.length;
      for (const entity of block.entities || []) entities.push({...entity, offset: offset + entity.offset});
      caption += text;
    }
    if (caption.length > 1024) throw new Error('Текст с фото должен помещаться в подпись до 1024 символов. Сократите текст выпуска.');
    photo.caption = caption;
    photo.entities = entities;
    const first = parts.findIndex(part => part.type === 'text' || part === photo);
    return {...data, parts: parts.flatMap((part, index) => index === first ? [photo] : part.type === 'text' || part === photo ? [] : [part])};
  }
  return {...data, parts};
}
function audienceCounts(targets) {
  return 'Лички — ' + targets.filter(chat => chat.type === 'private').length +
    ' · Чаты — ' + targets.filter(chat => ['group', 'supergroup'].includes(chat.type)).length +
    ' · Каналы — ' + targets.filter(chat => chat.type === 'channel').length;
}
module.exports = {compileBroadcast, audienceCounts};
