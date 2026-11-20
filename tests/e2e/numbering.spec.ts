import {test,expect} from '@playwright/test';
import ExcelJS from 'exceljs';
import {enterTeacher} from '../helpers/teacher-page.js';

test('題組自動編號、開題前返回準備，刪題後學生從第一題開始',async({page,browser})=>{
 test.setTimeout(60000);
 const studentContext=await browser.newContext(),student=await studentContext.newPage();
 try{
  const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('題組');sheet.addRow(['題號','題目','作答']);
  for(let i=1;i<=5;i++)sheet.addRow([i<=3?1:2,'原題文 '+i,'___']);
  sheet.mergeCells('A2:A4');sheet.mergeCells('A5:A6');
  await enterTeacher(page);await page.getByLabel('活動名稱').fill('重新編號教室');await page.getByRole('button',{name:'建立教室'}).click();
  await page.getByLabel('選擇學習單').setInputFiles({name:'題組.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await book.xlsx.writeBuffer())});
  await page.getByRole('button',{name:'匯入選定工作表'}).click();
  const labels=()=>page.getByLabel('小題標號').evaluateAll(nodes=>nodes.map(n=>(n as HTMLInputElement).value));
  await expect(page.locator('.question-edit')).toHaveCount(5);expect(await labels()).toEqual(['1','2','3','1','2']);
  const groups=page.getByLabel('題組',{exact:true});await groups.nth(1).fill('2');await groups.nth(2).fill('2');expect(await labels()).toEqual(['1','1','2','3','4']);
  for(const key of await page.getByLabel('主要標準答案（可留空）').all())await key.fill('答案');
  await page.getByRole('button',{name:'管理分組與名單'}).click();
  await page.getByLabel('組別名稱').fill('測試組');await page.getByRole('button',{name:'新增組別',exact:true}).click();
  const code=await page.getByRole('article').filter({has:page.getByRole('heading',{name:'測試組',exact:true})}).locator('code').innerText();
  await page.getByRole('button',{name:'返回教室',exact:true}).click();
  await student.goto('/student');await student.getByLabel('組別加入碼').fill(code);await student.getByLabel('你的名稱').fill('同學');await student.getByRole('button',{name:'加入課堂'}).click();await expect(student.getByText('系統已連線')).toBeVisible();
  await page.getByRole('button',{name:'儲存設定並確認預覽'}).click();await page.getByRole('button',{name:'進入開題'}).click();
  await expect(student.getByText('等待老師出題中...')).toBeVisible();
  await page.reload();await page.getByRole('button',{name:'返回準備頁'}).click();
  await expect(student.getByText('等待老師出題中...')).toBeVisible();
  await expect(page.getByLabel('主要標準答案（可留空）').first()).toHaveValue('答案');
  await page.getByRole('button',{name:'移除第 1 筆題目',exact:true}).click();await page.getByRole('button',{name:'移除第 1 筆題目',exact:true}).click();expect(await labels()).toEqual(['1','2','3']);
  await page.getByRole('button',{name:'儲存設定並確認預覽'}).click();await expect(page.getByText('設定已儲存，預覽已確認。')).toBeVisible();await page.reload();await expect.poll(labels).toEqual(['1','2','3']);
  await expect(page.getByLabel('題組',{exact:true}).first()).toHaveValue('1');await expect(page.getByLabel('第 1 筆題目',{exact:true})).toHaveValue('原題文 3');
  await page.getByRole('button',{name:'進入開題'}).click();await page.getByRole('button',{name:'開放搶答'}).click();
  await expect(page.getByRole('button',{name:'返回準備頁'})).toHaveCount(0);
  await expect(student.locator('.round-title h2')).toHaveText('1');
  await expect(student.getByLabel('作答進度')).toContainText('題組 1／1');await expect(student.getByLabel('作答進度')).toContainText('小題 1–3／3');
  for(let i=1;i<=3;i++)await expect(student.getByRole('textbox',{name:'小題 '+i,exact:true})).toHaveAccessibleDescription('原題文 '+(i+2));
  await expect(student.getByRole('textbox',{name:'小題 4',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'結束搶答，開始審核'}).click();await expect(page.getByRole('button',{name:'返回準備頁'})).toHaveCount(0);
  await page.getByRole('button',{name:'留白定案（不補答）'}).click();
  await expect(page.getByText('未補答（無組別答對）',{exact:true})).toHaveCount(3);
  await expect(student.getByText('（留白）',{exact:true})).toHaveCount(3);
  await expect(student.getByRole('region',{name:'組別排名'})).toContainText('答對 0 小題');
  await page.reload();await expect(page.getByText('（留白）',{exact:true})).toHaveCount(3);
 }finally{await studentContext.close();}
});
