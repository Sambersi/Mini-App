'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {helpPage} = require('../src/telegram/helpCopy');
const copy = require('../src/telegram/playerCopy');
const icons = require('../src/telegram/customEmoji.json');
const {createCardOperations} = require('../src/telegram/cardOperations');

test('help contents match every page and navigation preserves callback names',()=>{
  const index = helpPage(0);
  assert.match(index.rich_message.html, /<h3>.*<hr>/);
  for(let page=0;page<=7;page++){
    const {text,reply_markup} = helpPage(page);
    const buttons = reply_markup.inline_keyboard[0];
    const expected = [page-1,page+1].filter(n=>n>=0 && n<=7);
    assert.deepEqual(buttons.map(b=>b.callback_data),expected.map(n=>'help_page_'+n));
    assert.ok(buttons.every(b=>b.icon_custom_emoji_id));
    if(page){
      const title = text.match(/<b>([^<]+):<\/b>/)[1];
      assert.ok(index.rich_message.html.includes('<b>'+title+'</b> — стр. '+page));
      assert.ok(text.endsWith('Страница '+page+'/7'));
      assert.ok(text.includes(icons.page.id));
    }
  }
  assert.throws(()=>helpPage(8));
});

test('profile escapes text and retains distinct icons for the two containers',()=>{
  const text=copy.profile({user:{id:0,username:'A & B',balance:'9007199254740993'},prefix:'<x>',statuses:['A&B'],referrals:0,age:'1 день',registrationDate:'01.01.2026'});
  assert.ok(text.includes('A &amp; B') && text.includes('&lt;x&gt;') && text.includes('A&amp;B'));
  assert.ok(text.replace(/\s/g,'').includes('9007199254740993'));
  assert.ok(text.includes(icons.classicContainer.id) && text.includes(icons.premiumContainer.id));
  assert.equal((text.match(/<tg-emoji/g)||[]).length,19);
  assert.ok(text.replace(/<[^>]+>/g,'').length < 1024);
});

test('use committed amounts and keep new balance details out of groups',async()=>{
  for(const kind of ['topup','withdraw']){
    const result={amount:'25',fromBalance:'75',toBalance:'125',limited:true};
    const body=copy.movement(kind,result,true);
    assert.ok(body.includes('максимально'));
    assert.ok(body.includes(kind==='topup'?'Баланс карты: <b>125 PF</b> (+25)':'Баланс карты: <b>75 PF</b> (−25)'));
    let calls=0;
    const run=createCardOperations({perform:async()=>{calls++;return result;}});
    await run({chat:{type:'group'},from:{id:4},update:{update_id:3},reply:async(text,options)=>{
      assert.doesNotMatch(text,/125|75/);
      assert.equal(options.parse_mode,'HTML');
    }},{kind,amountText:'100'});
    assert.equal(calls,1);
  }
});
test('recipient sees the escaped sender and final card balance',async()=>{
  let notified=0;
  let received;
  const run=createCardOperations({perform:async()=>({amount:'50',toBalance:'70'}),notify:async(ctx,id,text)=>{
    notified++;
    received={id,text};
  }});
  await run({from:{id:1},update:{update_id:4},reply:async()=>{}},{kind:'transfer',recipientId:'2',senderName:'<A>',amountText:'50'});
  assert.equal(notified,1);
  assert.equal(received.id,'2');
  assert.match(received.text,/&lt;A&gt;/);
  assert.match(received.text,/70 PF/);
});
