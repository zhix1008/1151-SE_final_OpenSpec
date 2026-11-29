import {test, expect, type Page} from '@playwright/test';
import {createRoom, enterTeacher} from '../helpers/teacher-page.js';

async function prepare(page: Page,title='課堂操作演練') {
  await enterTeacher(page);
  await createRoom(page,title);
  await page.getByLabel('選擇學習單').setInputFiles({
    name: '暖身題.txt', mimeType: 'text/plain', buffer: Buffer.from('水的化學式是 ___。'),
  });
  await expect(page.getByLabel('主要標準答案（可留空）')).toBeVisible();
}

test('老師切去帳號及教室清單後返回，仍可繼續編輯同一份備課草稿', async ({page}) => {
  await prepare(page,'備課往返演練');
  const answer = page.getByLabel('主要標準答案（可留空）');
  await answer.fill('H₂O');
  for (const section of ['帳號設定', '我的教室']) {
    await page.getByRole('button', {name: section, exact: true}).click();
    await expect(page.getByRole('navigation',{name:'教室導覽'})).toBeHidden();
    await page.getByRole('navigation',{name:'頁面導覽'}).getByRole('button', {name: '返回教室', exact: true}).click();
    await expect(answer).toHaveValue('H₂O');
    await page.getByRole('button',{name:'展開選單'}).click();
  }
  await page.getByRole('button',{name:'我的教室'}).click();
  await page.getByRole('button',{name:'建立新教室'}).click();
  await page.getByLabel('活動名稱').fill('另一間教室');
  page.once('dialog',dialog=>dialog.dismiss());
  await page.getByRole('button',{name:'建立教室',exact:true}).click();
  await page.getByRole('button',{name:'取消',exact:true}).click();
  await page.getByRole('article').filter({has:page.getByRole('heading',{name:'備課往返演練',exact:true})}).getByRole('button',{name:'恢復主持'}).click();
  await expect(answer).toHaveValue('H₂O');
});

test('最後一題沒有人作答，老師輸入補答後直接定案，結算與重新整理都保留該答案', async ({page}) => {
  await prepare(page);
  await page.getByRole('button', {name: '儲存設定並確認預覽'}).click();
  await page.getByRole('button', {name: '進入開題'}).click();
  await page.getByRole('button', {name: '開放搶答'}).click();
  await page.getByRole('button', {name: '結束搶答，開始審核'}).click();
  await page.getByRole('textbox', {name: '小題 1', exact: true}).fill('H₂O');
  await page.getByRole('button', {name: '確認定案', exact: true}).click();
  await expect(page.getByRole('region', {name:'已定案答案'}).locator('.answer')).toHaveText('H₂O');
  await page.reload();
  await expect(page.getByRole('region', {name:'已定案答案'}).locator('.answer')).toHaveText('H₂O');
});

test('留白定案捨棄本題補答草稿，下一題仍可正常定案', async ({page}) => {
  await enterTeacher(page);
  await createRoom(page, '兩回合補答');
  await page.getByLabel('選擇學習單').setInputFiles({
    name: '兩題.txt', mimeType: 'text/plain', buffer: Buffer.from('第一題 ___。\n第二題 ___。'),
  });
  await page.getByRole('button', {name: '儲存設定並確認預覽'}).click();
  await page.getByRole('button', {name: '進入開題'}).click();
  for (const isFirst of [true, false]) {
    await page.getByRole('button', {name: '開放搶答'}).click();
    await page.getByRole('button', {name: '結束搶答，開始審核'}).click();
    await page.getByRole('textbox', {name: '小題 1', exact: true}).fill(isFirst ? '捨棄的草稿' : '第二題的補答');
    await page.getByRole('button', {name: isFirst ? '留白定案（不補答）' : '確認定案', exact: true}).click();
  }
  await expect(page.getByRole('region', {name: '活動結算'})).toBeVisible();
  await expect(page.getByRole('region', {name:'已定案答案'}).locator('.answer')).toHaveText(['第二題的補答', '（留白）']);
});

test('手機學生可修正加入碼，沒有標準答案時老師可跳到待核對作答並定案', async ({page, browser}) => {
  await prepare(page,'自然組核對演練');
  await page.getByRole('tab',{name:'2. 分組與名單',exact:true}).click();
  await page.getByRole('button', {name: '管理分組與名單'}).click();
  await page.getByLabel('組別名稱').fill('自然組');
  await page.getByRole('button', {name: '新增組別', exact: true}).click();
  const code=await page.locator('.roster-card code').innerText();
  const phone=await browser.newContext({viewport:{width:375,height:812}});
  try {
    const student=await phone.newPage();
    await student.goto('/student');
    const input=student.getByLabel('組別加入碼');
    await student.getByLabel('你的名稱').fill('阿禾');
    await input.fill('12');await student.getByRole('button',{name:'加入課堂'}).click();
    await expect(input).toBeFocused();
    await expect(input).toHaveAccessibleDescription(/6 位/);
    const padded=[...code].map(n=>String.fromCharCode(n.charCodeAt(0)+0xfee0)).join('');
    await input.fill(padded.slice(0,3)+' '+padded.slice(3));
    await student.getByRole('button',{name:'加入課堂'}).click();
    await expect(student.getByText('我的組別：自然組')).toBeVisible();
    await page.getByRole('button',{name:'返回教室',exact:true}).click();
  await page.getByRole('tab',{name:'1. 匯入學習單',exact:true}).click();
    await page.getByRole('button',{name:'儲存設定並確認預覽'}).click();
    await page.getByRole('button',{name:'進入開題'}).click();
    await page.getByRole('button',{name:'開放搶答'}).click();
    await student.setViewportSize({width:812,height:375});
    await student.evaluate(()=>{document.documentElement.style.fontSize='150%';});
    await student.getByLabel('小題 1',{exact:true}).fill('水');
    expect(await student.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
    await student.getByRole('button',{name:'送出本組答案'}).click();
    await expect(student.getByText('本組已鎖定送出')).toBeVisible();
    await page.getByRole('button',{name:'結束搶答，開始審核'}).click();
    await expect(page.getByRole('button',{name:'確認定案'})).toBeDisabled();
    await page.getByRole('button',{name:'前往待核對作答（剩 1 筆）'}).click();
    const correct=page.getByRole('button',{name:'判正確',exact:true});
    await expect(correct).toBeFocused();
    await correct.press('Enter');
    await page.getByRole('button',{name:'確認定案'}).click();
    await expect(student.getByRole('region',{name:'活動結算'})).toContainText('自然組');
    await page.getByRole('button',{name:'我的教室'}).click();
    await page.getByRole('article').filter({has:page.getByRole('heading',{name:'自然組核對演練'})}).getByRole('button',{name:'查看結算'}).click();
    await expect(page.getByRole('region',{name:'活動結算'})).toContainText('自然組');
  }finally{await phone.close();}
});
