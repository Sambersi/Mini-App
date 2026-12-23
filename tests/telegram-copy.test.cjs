const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {extract,entityDraft} = require('../.agents/skills/mybot-telegram-copy/scripts/import.cjs');
const {createEmojiImport, collect} = require('../src/telegram/emojiImport');
const {richDraft} = require('../.agents/skills/mybot-telegram-copy/scripts/rich.cjs');
const id = '987654321012345678';
const args = ['-100123','42','2026-10-03T00:00:00+03:00'];
const date = Date.parse(args[2])/1000;
const icon = {type:'custom_emoji',text:'🔤',document_id:'stickers/a.tgs'};
const msg = {type:'message',from_id:'user42',date_unixtime:String(date),text_entities:[icon]};
test('recover styled icons only on verified match and preserve overlapping UTF-16 ranges',()=>{
  const data={id:123,messages:[{...msg,text_entities:[{type:'bold',text:'💸'},' ',icon]}]};
  const captures=[{date,ids:['123',id]}];
  const result=extract(data,...args,captures,{'123':'💸',[id]:'🔤'});
  assert.deepEqual(entityDraft(result.drafts[0].parts),{text:'💸 🔤',entities:[
    {type:'bold',offset:0,length:2},
    {type:'custom_emoji',offset:0,length:2,custom_emoji_id:'123'},
    {type:'custom_emoji',offset:3,length:2,custom_emoji_id:id}
  ]});
  assert.equal(extract(data,...args,captures,{'123':'🔔'}).summary.unresolved,1);
  assert.throws(()=>entityDraft([{type:'mention_name',text:'sample'}]));
});
test('catalog retains distinct variants, numeric strings and fallback characters',()=>{
  const icons=require('../src/telegram/customEmoji.json');
  const entries=Object.values(icons);
  assert.ok(entries.length>=115);
  for(const entry of entries){
    assert.match(entry.id,/^[1-9]\d+$/);
    assert.ok(entry.fallback);
  }
  assert.equal(new Set(entries.map(e=>e.id)).size,entries.length);
  assert.equal(new Set(['gameG','gameA','gameM','gameE'].map(k=>icons[k].id)).size,4);
});
test('scope, nested rich formatting, repeated media and distinct IDs with identical fallback',()=>{
  const rich_message = {blocks:[{type:'divider'},{type:'paragraph',text:{type:'bold',text:{type:'concat',
    text:[icon,{...icon,document_id:'stickers/b.tgs'}]}}}]};
  const data = {id:123,messages:[{...msg,rich_message},{...msg,date_unixtime:String(date+1)},
    {...msg,from_id:'user43'},{...msg,type:'service'},{...msg,date_unixtime:String(date-1)}]};
  assert.throws(()=>extract({...data,id:12},...args));
  assert.equal(extract(data,...args).summary.unresolved,3);
  assert.equal(extract(data,...args,[{date,ids:[id]}]).summary.unresolved,3);
  const r = extract(data,...args,[{date,ids:[id,'123']}]);
  assert.equal(r.summary.selected,2);
  assert.equal(r.emoji[id].count,2);
  assert.equal(r.drafts[0].parts[1].text.text.text[1].custom_emoji_id,'123');
  assert.deepEqual(richDraft(r.drafts[0].parts).blocks[1].text.text[0],
    {type:'custom_emoji',custom_emoji_id:id,alternative_text:'🔤'});
});
test('preserve structured heading, divider and command',()=>{
  const command={type:'bot_command',text:{type:'plain',text:'/help'}};
  const r=richDraft([{type:'heading',level:3,text:command},{type:'divider'}]);
  assert.deepEqual(r.blocks,[{type:'heading',size:3,text:{type:'bot_command',text:'/help',bot_command:'/help'}},{type:'divider'}]);
  assert.throws(()=>richDraft([{type:'table'}]));
});
test('nested and caption IDs only, no text or mention',()=>{
  const e={type:'custom_emoji',custom_emoji_id:id};
  assert.deepEqual(collect({rich_message:{blocks:[{text:[e,e]}]}}).ids,[id,id]);
  assert.deepEqual(collect({caption_entities:[e],caption:'private'}),{date:null,ids:[id]});
});
test('private owner opt-in, expiry, cancellation and atomic save',t=>{
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'emoji-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'icons.json');
  let time=0;
  const run=createEmojiImport({owner:'42',file,now:()=>time});
  const send=(text,user=42,type='private',extra={})=>run({from:{id:user},chat:{type},
    message:{text,...extra},reply:s=>s},()=> 'next');
  assert.equal(send('/emoji_import',1),'next');
  assert.equal(send('/emoji_import',42,'group'),'next');
  assert.equal(send('test'),'next');
  send('/emoji_import');
  send('/emoji_cancel');
  assert.equal(send('test'),'next');
  send('/emoji_import');
  time=2000000;
  send('/emoji_done');
  assert.ok(!fs.existsSync(file));
  send('/emoji_import');
  send('/emoji_done',42,'private',{forward_origin:{date},entities:[{type:'custom_emoji',custom_emoji_id:id}]});
  assert.ok(!fs.existsSync(file));
  send('/emoji_done');
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),[{date,ids:[id]}]);
  assert.equal(send('test'),'next');
});
