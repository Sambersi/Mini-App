const test = require('node:test');
const assert = require('node:assert/strict');
const ui = require('../src/telegram/messageCopy');
const bank = require('../src/telegram/bankCopy');
const game = require('../src/telegram/gameCopy');
const promo = require('../src/telegram/promoCopy');

test('Role notices retain rich dividers and escape input', async()=>{
  for(const name of Object.keys(require('../src/telegram/statusBenefits.json'))) {
    await ui.sendStatus({callApi(method,data){
      assert.equal(method,'sendRichMessage');
      assert.equal(data.rich_message.html.split('<hr>').length,3);
      assert.ok(data.rich_message.html.includes(name));
    }},1,name);
  }
  assert.match(ui.mute('<a>', '1 час','A&B'),/&lt;a&gt;.*A&amp;B/s);
});
test('Finance labels and order',()=>{
  const {rows}=bank.finance(1,{card:0,bank:5,crypto:10,skinMarket:15});
  assert.deepEqual(rows.flat().map(b=>b.text),['Карта','Банк','Крипта','Рынок скинов']);
  assert.deepEqual(bank.cardRows().map(r=>r.map(b=>b.text)),[['Операции','Инфо'],['Мои скины','Скин шоп'],['Меню финансов','Закрыть']]);
  assert.ok(rows.flat().every(b=>b.icon_custom_emoji_id));
});
test('Repeat choices isolate user, chat and status',()=>{
  const b={user_id:1,chat_id:2,status:'accepted',multiplier:'x5',amount:10};
  const rows=game.previousChoices([b,b,{...b,user_id:2},{...b,chat_id:1},{...b,status:'failed'}],1,2,'2');
  assert.equal(rows[0][0].callback_data,'bet_x5_40');
});
test('Promo templates keep activation placeholder and deadline',()=>{
  assert.throws(()=>promo.promoText(promo.templates.at(-1)));
  for(const t of promo.templates){
    const text=promo.promoText(t,'12:00',{BOT_USERNAME:'demo',DOUBLE_PLUS_URL:'https://example.org'});
    assert.ok(text.includes('{promo_link}'));
    assert.equal(text.split('<a href=').length,4);
    assert.doesNotMatch(promo.channelText(text),/tg-emoji/);
  }
});
