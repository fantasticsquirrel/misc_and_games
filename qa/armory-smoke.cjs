const assert = require('node:assert/strict');
const path = require('node:path');

function fits(box, viewport, name) {
  assert(box && box.width >= 48 && box.height >= 48, `${name} has a 48px target`);
  assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width + 1 && box.y + box.height <= viewport.height + 1,
    `${name} is immediately reachable: ${JSON.stringify(box)}`);
}

module.exports = async function armorySmoke(page, viewport, output) {
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('little-game-hub:v1'));
    data.version = 4;
    data.kaleidriftCampaign = {credits:970,highestUnlocked:12,unlockedAttacks:['pulse','trident'],equippedAttack:'pulse',techRanks:{'trident-unlock':1}};
    localStorage.setItem('little-game-hub:v1', JSON.stringify(data));
  });
  await page.reload();
  await page.getByRole('button', {name:'Play Polygon Panic',exact:true}).click();
  await page.getByRole('button', {name:'Open campaign armory',exact:true}).click();
  const dialog = page.getByTestId('polygon-panic-campaign-armory');
  const done = page.getByRole('button', {name:'Done — close campaign armory',exact:true});
  const credits = page.getByText('Credits: 970', {exact:true});
  const initialDone = await done.boundingBox();
  fits(initialDone, viewport, 'Pinned Done');
  assert.equal(await done.innerText(), 'Done');
  assert.equal(await page.getByRole('button',{name:'Reset campaign progress',exact:true}).count(), 0, 'reset is not beside ordinary navigation');
  await page.screenshot({path:path.join(output,`armory-initial-${viewport.name}.png`)});

  // Assert fixed controls without scrolling them back into view.
  await dialog.evaluate(root => {
    for (const node of root.querySelectorAll('div')) if (/auto|scroll/.test(getComputedStyle(node).overflowY)) node.scrollTop = node.scrollHeight;
  });
  fits(await done.boundingBox(), viewport, 'Done after browsing');
  const afterDone = await done.boundingBox();
  assert(Math.abs(afterDone.y - initialDone.y) < 1, 'Done stays fixed');
  const creditBox = await credits.boundingBox();
  assert(creditBox.y >= 0 && creditBox.y + creditBox.height <= viewport.height, 'balance stays visible');
  for (const name of ['Defense','Campaign options']) fits(await page.getByRole('button',{name,exact:true}).boundingBox(),viewport,name);

  await page.getByRole('button',{name:'Defense',exact:true}).click();
  await page.getByRole('button',{name:'Unlock · 55 credits — Aegis shield',exact:true}).click();
  await page.getByText('Credits: 915',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Upgrade · 100 credits — Aegis capacity',exact:true}).click();
  await page.getByText('Credits: 815',{exact:true}).waitFor();
  await page.screenshot({path:path.join(output,`armory-defense-${viewport.name}.png`)});
  await page.getByRole('button',{name:'Campaign options',exact:true}).click();
  await page.getByRole('button',{name:'Reset campaign progress',exact:true}).click();
  await page.getByRole('button',{name:'Continue to final confirmation',exact:true}).click();
  await page.getByRole('button',{name:'Cancel reset',exact:true}).click();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('little-game-hub:v1')).kaleidriftCampaign.credits),815,'cancel retains purchased progress');
  fits(await done.boundingBox(),viewport,'Done after reset cancellation');
  await done.click();
  await page.getByRole('button',{name:'Start Campaign level 12',exact:true}).waitFor();
  await page.reload();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('little-game-hub:v1')).kaleidriftCampaign.techRanks['shield-capacity']),1,'Defense purchase persists');
  return {fixedHeader:true,separateOptions:true,defensePurchase:true,resetCancel:true};
};
