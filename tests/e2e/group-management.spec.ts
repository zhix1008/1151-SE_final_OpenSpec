import {test,expect} from '@playwright/test';
import {enterTeacher} from '../helpers/teacher-page.js';

test('在新瀏覽器從列表恢復主持、重看組碼、讓學生加入和換組',async({browser,page})=>{
 const separate=await browser.newContext(),studentContext=await browser.newContext();
 try{
  await enterTeacher(page);
  const title='分組管理驗收';
  await page.getByLabel('活動名稱').fill(title);
  await page.getByRole('button',{name:'建立教室'}).click();
  await page.getByLabel('組別名稱').fill('甲組');
  await page.getByRole('button',{name:'新增組別',exact:true}).click();
  const prepared=page.locator('.notice').filter({hasText:'甲組 加入碼'});
  const code=await prepared.locator('code').innerText();
  await prepared.getByRole('button',{name:'收起加入碼'}).click();
  await expect(prepared.locator('code')).toBeHidden();
  await expect(prepared.getByRole('button',{name:'複製學生加入連結'})).toBeHidden();
  await prepared.getByRole('button',{name:'顯示加入碼',expanded:false}).click();
  await expect(prepared.locator('code')).toHaveText(code);
  // Reloaded preparation uses the same single control, without a separate reveal step.
  await page.reload();
  await expect(prepared.getByRole('button',{name:'顯示加入碼',expanded:false})).toHaveCount(1);
  await expect(page.getByRole('button',{name:'顯示組別加入碼',exact:true})).toHaveCount(0);
  await prepared.getByRole('button',{name:'顯示加入碼',expanded:false}).click();
  await expect(prepared.locator('code')).toHaveText(code);
  const teacher=await separate.newPage();await enterTeacher(teacher);
  await teacher.getByRole('article').filter({hasText:title}).getByRole('button',{name:'恢復主持'}).click();
  await teacher.getByRole('button',{name:'開啟分組管理'}).click();
  const management=teacher.getByRole('region',{name:'分組管理'});
  await expect(management).toBeVisible();
  await teacher.reload();await expect(management).toBeVisible();
  const group=(name:string)=>management.getByRole('article').filter({has:teacher.getByRole('heading',{name,exact:true})});
  await group('甲組').getByRole('button',{name:'顯示加入碼'}).click();
  await expect(group('甲組').locator('code')).toHaveText(code);
  await management.getByLabel('組別名稱').fill('乙組');await management.getByRole('button',{name:'新增組別'}).click();
  const newCode=await group('乙組').locator('code').innerText();
  await group('甲組').getByRole('button',{name:'收起加入碼',expanded:true}).click();
  await expect(group('甲組').locator('code')).toBeHidden();
  await expect(group('甲組').getByRole('button',{name:'複製學生加入連結'})).toBeHidden();
  await expect(group('乙組').locator('code')).toHaveText(newCode);
  const student=await studentContext.newPage();await student.goto('/student');
  await student.getByLabel('組別加入碼').fill(code);await student.getByLabel('你的名稱').fill('小文');
  await student.getByRole('button',{name:'加入課堂'}).click();
  await expect(student.getByText('我的組別：甲組')).toBeVisible();
  await group('甲組').getByRole('button',{name:'顯示加入碼',expanded:false}).click();
  await expect(group('甲組').locator('code')).toHaveText(code);
  await expect(student.getByRole('status')).toHaveText('即時連線中');
  const layoutRoster=group('甲組').getByRole('listitem').filter({hasText:'小文'});
  for(const width of [1280,390]){
   await teacher.setViewportSize({width,height:900});
   const name=await layoutRoster.locator('strong').boundingBox(),select=await layoutRoster.getByRole('combobox').boundingBox(),remove=await layoutRoster.getByRole('button',{name:'移除學生',exact:true}).boundingBox();
   expect(name).not.toBeNull();expect(select).not.toBeNull();expect(remove).not.toBeNull();
   expect(Math.abs(name!.y+name!.height/2-select!.y-select!.height/2)).toBeLessThan(2);
   expect(Math.abs(select!.y+select!.height/2-remove!.y-remove!.height/2)).toBeLessThan(2);
   expect(name!.width).toBeGreaterThan(0);expect(select!.x).toBeGreaterThanOrEqual(name!.x+name!.width);
   expect(remove!.x).toBeGreaterThanOrEqual(select!.x+select!.width);expect(remove!.x+remove!.width).toBeLessThanOrEqual(width);
  }
  await studentContext.setOffline(true);
  await group('甲組').getByLabel('移動 小文 至').selectOption({label:'乙組'});
  await expect(group('乙組').getByText('小文',{exact:true})).toBeVisible();
  await studentContext.setOffline(false);
  await expect(student.getByText('我的組別：乙組')).toBeVisible();
  await group('乙組').getByLabel('移動 小文 至').selectOption({label:'甲組'});
  await expect(student.getByText('我的組別：甲組')).toBeVisible();
  await group('甲組').getByLabel('移動 小文 至').selectOption({label:'乙組'});
  await expect(student.getByText('我的組別：乙組')).toBeVisible();
  teacher.once('dialog',dialog=>dialog.accept());
  await group('乙組').getByRole('button',{name:'刪除組別'}).click();
  await expect(student.getByRole('heading',{name:'學生加入課堂'})).toBeVisible();
  await student.getByLabel('組別加入碼').fill(newCode);await student.getByLabel('你的名稱').fill('小文');
  await student.getByRole('button',{name:'加入課堂'}).click();await expect(student.getByRole('alert')).toContainText('加入碼無效');
  await student.getByLabel('組別加入碼').fill(code);await student.getByRole('button',{name:'加入課堂'}).click();
  await expect(student.getByText('我的組別：甲組')).toBeVisible();
  const roster=group('甲組').getByRole('listitem').filter({hasText:'小文'});
  teacher.once('dialog',dialog=>dialog.dismiss());
  await roster.getByRole('button',{name:'移除學生',exact:true}).click();
  await expect(roster).toBeVisible();
  teacher.once('dialog',dialog=>dialog.accept());
  await roster.getByRole('button',{name:'移除學生',exact:true}).click();
  await expect(roster).toHaveCount(0);
  await expect(student.getByRole('heading',{name:'學生加入課堂'})).toBeVisible();
  await teacher.getByRole('button',{name:'教室管理'}).click();
  await teacher.reload();await expect(teacher.getByRole('heading',{name:'我的教室'})).toBeVisible();
  teacher.once('dialog',dialog=>dialog.accept());
  await teacher.getByRole('article').filter({hasText:title}).getByRole('button',{name:'刪除教室'}).click();
  await expect(teacher.getByRole('article').filter({hasText:title})).toHaveCount(0);
  await expect(student.getByRole('heading',{name:'學生加入課堂'})).toBeVisible();
 }finally{await separate.close();await studentContext.close();}
});


test('準備頁組碼依自然排序，展開、收合、撤銷和重新載入不改變順序',async({page})=>{
 await enterTeacher(page);await page.getByLabel('活動名稱').fill('組碼排序');await page.getByRole('button',{name:'建立教室'}).click();
 const cards=page.locator('.notice').filter({has:page.locator('strong')});
 const names=['1 加入碼','2 加入碼','3 加入碼','10 加入碼'];
 for(const name of ['10','3','1','2']){
  await page.getByLabel('組別名稱').fill(name);await page.getByRole('button',{name:'新增組別',exact:true}).click();
  await expect(cards.filter({has:page.getByText(name+' 加入碼',{exact:true})})).toBeVisible();
 }
 await expect(cards.locator('strong')).toHaveText(names);
 await page.reload();await expect(cards.locator('strong')).toHaveText(names);
 for(const name of ['1','3','2','10']){
  const card=cards.filter({has:page.getByText(name+' 加入碼',{exact:true})});
  await card.getByRole('button',{name:'顯示加入碼',expanded:false}).click();await expect(card.locator('code')).toBeVisible();
  await expect(cards.locator('strong')).toHaveText(names);
  await card.getByRole('button',{name:'收起加入碼',expanded:true}).click();await expect(card.locator('code')).toBeHidden();
  await expect(cards.locator('strong')).toHaveText(names);
 }
 const first=cards.first();await first.getByRole('button',{name:'顯示加入碼'}).click();
 await first.getByRole('button',{name:'撤銷此加入碼'}).click();await expect(first.locator('code')).toBeHidden();
 await expect(cards.locator('strong')).toHaveText(names);
 await first.getByRole('button',{name:'顯示加入碼'}).click();await expect(first.locator('code')).toBeVisible();
 await expect(cards.locator('strong')).toHaveText(names);
 await page.reload();await expect(cards.locator('strong')).toHaveText(names);
});
