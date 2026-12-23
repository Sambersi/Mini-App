'use strict';

// Convert only the Desktop nodes used by our templates. Reject unknown markup.
function richText(node) {
  switch (node.type) {
    case 'plain': return node.text;
    case 'concat': return node.text.map(richText);
    case 'bold':
    case 'italic':
    case 'underline':
    case 'strikethrough':
    case 'spoiler':
      return {type:node.type, text:richText(node.text)};
    case 'custom_emoji':
      return node.custom_emoji_id ? {
        type:node.type, custom_emoji_id:node.custom_emoji_id, alternative_text:node.text
      } : node.text;
    case 'bot_command': {
      const text = richText(node.text);
      if (typeof text !== 'string') throw Error('complex command');
      return {type:node.type, text, bot_command:text};
    }
    default: throw Error('unsupported rich text');
  }
}

function richDraft(parts) {
  return {blocks:parts.map(block => {
    if (block.type === 'divider') return {type:'divider'};
    if (block.type === 'paragraph') return {type:'paragraph', text:richText(block.text)};
    if (block.type === 'heading' && Number.isInteger(block.level) && block.level >= 1 && block.level <= 6)
      return {type:'heading', size:block.level, text:richText(block.text)};
    throw Error('unsupported rich block');
  })};
}
module.exports = {richDraft};
