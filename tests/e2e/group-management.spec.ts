import {test,expect} from '@playwright/test';
import {createRoom, enterTeacher} from '../helpers/teacher-page.js';

test('分組管理直接顯示組碼、單行名單、換組與移除確認',async({browser,page},testInfo)=>{
 test.setTimeout(60000);
 const roomTitle='新版分組管理 '+testInfo.repeatEachIndex;
 const context=await browser.newContext();
 try{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  await enterTeacher(page);await createRoom(page,roomTitle);
  await expect(page.getByLabel('組別名稱')).toHaveCount(0);
  await expect(page.getByText('Excel 批次匯入分組',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'進入開題'})).toBeDisabled();
  await page.screenshot({path:'.local/ui-prepare-desktop.png',fullPage:true});
  await page.getByRole('tab',{name:'2. 分組與名單',exact:true}).click();
  await page.getByRole('button',{name:'管理分組與名單'}).click();
  const group=(name:string)=>page.getByRole('article').filter({has:page.getByRole('heading',{name,exact:true})});
  for(const name of ['甲組','乙組']){await page.getByLabel('組別名稱').fill(name);await page.getByRole('button',{name:'新增組別',exact:true}).click();await expect(group(name).locator('code')).toBeVisible();}
  const code=await group('甲組').locator('code').innerText();
  await group('甲組').getByRole('button',{name:'複製 甲組 加入碼'}).click();expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(code);
  await page.reload();await expect(group('甲組').locator('code')).toHaveText(code);
  await expect(group('甲組').getByRole('button',{name:'顯示加入碼'})).toHaveCount(0);
  await group('甲組').getByRole('button',{name:'收起加入碼'}).click();
  await expect(group('甲組').locator('code')).toHaveCount(0);
  await expect(group('乙組').locator('code')).toBeVisible();
  await group('甲組').getByRole('button',{name:'顯示加入碼'}).click();
  await expect(group('甲組').locator('code')).toHaveText(code);
  const student=await context.newPage();await student.goto('/student');await student.getByLabel('組別加入碼').fill(code);await student.getByLabel('你的名稱').fill('小文');await student.getByRole('button',{name:'加入課堂'}).click();
  await expect(student.getByText('我的組別：甲組')).toBeVisible();await expect(student.getByText('小文',{exact:true})).toBeVisible();
  await student.setViewportSize({width:390,height:844});await student.screenshot({path:'.local/ui-waiting-mobile.png',fullPage:true});
  student.once('dialog',d=>d.dismiss());await student.getByRole('link',{name:'切換組別 / 離開'}).click();await expect(student.getByText('我的組別：甲組')).toBeVisible();
  student.once('dialog',d=>d.accept());await student.getByRole('link',{name:'切換組別 / 離開'}).click();await expect(student.getByRole('heading',{name:'學生加入課堂'})).toBeVisible();
  await student.getByLabel('組別加入碼').fill(code);await student.getByLabel('你的名稱').fill('小文');await student.getByLabel('你的名稱').press('Enter');await expect(student.getByText('我的組別：甲組')).toBeVisible();
  const row=group('甲組').getByRole('listitem').filter({hasText:'小文'});
  await expect(row.getByRole('combobox')).toHaveValue('');await expect(row.getByRole('option',{name:'甲組',exact:true})).toHaveCount(0);
  for(const width of [1280,390]){
   await page.setViewportSize({width,height:900});
   await row.scrollIntoViewIfNeeded();
   // Read all three positions in one layout pass after the responsive layout settles.
   const bounds=await row.evaluate(item=>{
    const name=item.querySelector('strong')!.getBoundingClientRect();
    const select=item.querySelector('select')!.getBoundingClientRect();
    const remove=item.querySelector('button')!.getBoundingClientRect();
    return {
     nameWidth:name.width,
     selectHeight:select.height,
     removeHeight:remove.height,
     nameCenter:name.top+name.height/2,
     selectCenter:select.top+select.height/2,
     removeCenter:remove.top+remove.height/2,
     removeRight:remove.right,
    };
   });
   await page.screenshot({path:'.local/ui-groups-'+width+'.png',fullPage:true});
   expect(bounds.nameWidth).toBeGreaterThan(0);
   expect(bounds.selectHeight).toBeGreaterThan(0);
   expect(bounds.removeHeight).toBeGreaterThan(0);
   expect(Math.abs(bounds.nameCenter-bounds.selectCenter),width+'px 姓名與換組選單對齊').toBeLessThan(2);
   expect(Math.abs(bounds.selectCenter-bounds.removeCenter),width+'px 換組選單與移除按鈕對齊').toBeLessThan(2);
   expect(bounds.removeRight).toBeLessThanOrEqual(width);
  }
  await row.getByRole('combobox').selectOption({label:'乙組'});await expect(student.getByText('我的組別：乙組')).toBeVisible();
  const moved=group('乙組').getByRole('listitem').filter({hasText:'小文'});
  page.once('dialog',d=>d.dismiss());await moved.getByRole('button',{name:'移除學生'}).click();await expect(moved).toBeVisible();
  page.once('dialog',d=>d.accept());await moved.getByRole('button',{name:'移除學生'}).click();await expect(moved).toHaveCount(0);await expect(student.getByRole('heading',{name:'學生加入課堂'})).toBeVisible();
  await group('甲組').getByRole('button',{name:'撤銷此加入碼'}).click();await expect(group('甲組').locator('code')).toHaveCount(0);
  await group('甲組').getByRole('button',{name:'產生加入碼'}).click();await expect(group('甲組').locator('code')).toBeVisible();
  page.once('dialog',d=>d.dismiss());await group('乙組').getByRole('button',{name:'刪除組別'}).click();await expect(group('乙組')).toBeVisible();
  page.once('dialog',d=>d.accept());await group('乙組').getByRole('button',{name:'刪除組別'}).click();await expect(group('乙組')).toHaveCount(0);
  await page.getByRole('button',{name:'返回教室',exact:true}).click();await page.getByRole('tab',{name:'2. 分組與名單',exact:true}).click();await expect(page.getByRole('definition')).toHaveCount(2);await expect(page.locator('.prep-metrics dd')).toHaveText(['1','0']);
  await page.getByRole('button',{name:'展開選單'}).click();
  await page.getByRole('button',{name:'我的教室',exact:true}).click();
  const room=page.getByRole('article').filter({has:page.getByRole('heading',{name:roomTitle,exact:true})});
  expect(await room.locator('small').innerText()).not.toMatch(/\d{2}:\d{2}:\d{2}/);
  page.once('dialog',d=>d.dismiss());await room.getByRole('button',{name:'刪除教室'}).click();await expect(room).toBeVisible();
  page.once('dialog',d=>d.accept());await room.getByRole('button',{name:'刪除教室'}).click();await expect(room).toHaveCount(0);
 }finally{await context.close();}
});

test('組別自然排序在重新載入與操作後維持不變',async({page})=>{
 await enterTeacher(page);await createRoom(page,'排序驗收');await page.getByRole('tab',{name:'2. 分組與名單',exact:true}).click();
  await page.getByRole('button',{name:'管理分組與名單'}).click();
 for(const name of ['10','3','1','2']){await page.getByLabel('組別名稱').fill(name);await page.getByRole('button',{name:'新增組別',exact:true}).click();await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();}
 await expect(page.locator('article h3')).toHaveText(['1','2','3','10']);await page.reload();await expect(page.locator('article h3')).toHaveText(['1','2','3','10']);
 await expect(page.locator('article code')).toHaveCount(4);
});
