import {test,expect} from '@playwright/test';
import ExcelJS from 'exceljs';
import {readFile} from 'node:fs/promises';
import {createRoom, enterTeacher} from '../helpers/teacher-page.js';

test('老師修改與新增的題目會連同最終答案寫回 XLSX 原欄位',async({page})=>{
 test.setTimeout(60000);
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('學習單');
 sheet.addRow(['題號','題目','作答']);sheet.addRow([1,'原題目','___']);
 await enterTeacher(page);await createRoom(page,'題目回填');
 await page.getByLabel('選擇學習單').setInputFiles({name:'題目回填.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await book.xlsx.writeBuffer())});
 await page.getByRole('button',{name:'匯入選定工作表'}).click();
 await page.getByLabel('第 1 筆題目',{exact:true}).fill('修改後題目');await page.getByLabel('主要標準答案（可留空）').fill('答案一');
 await page.getByRole('button',{name:'手動新增填空'}).click();
 const manualId=await page.getByLabel('第 2 筆題目',{exact:true}).getAttribute('id');
 const manual=page.locator('.question-edit').filter({has:page.locator('#'+manualId)});
 await manual.getByLabel('第 2 筆題目',{exact:true}).fill('手動新增題目');await manual.getByLabel('主要標準答案（可留空）').fill('答案二');
 await manual.getByLabel('儲存格（合併區左上角）',{exact:true}).fill('C3');await manual.getByLabel('題目儲存格（可留空自動辨識）').fill('B3');
 await manual.getByLabel('拖曳第 2 筆題目').dragTo(page.getByLabel('拖曳第 1 筆題目'));
 await expect(page.getByLabel('第 1 筆題目',{exact:true})).toHaveValue('手動新增題目');
 await page.getByRole('button',{name:'儲存設定並確認預覽'}).click();await expect(page.getByText('設定已儲存，預覽已確認。')).toBeVisible();await page.reload();
 await manual.getByText('回填位置與可接受寫法').click();await expect(manual.getByLabel('題目儲存格（可留空自動辨識）')).toHaveValue('B3');
 await page.getByRole('button',{name:'進入開題'}).click();
 for(let i=0;i<2;i++){
  await expect(page.locator('.round-prompts .question-text')).toHaveText(i===0?'手動新增題目':'修改後題目');
  await page.getByRole('button',{name:'開放搶答'}).click();await page.getByRole('button',{name:'結束搶答，開始審核'}).click();await page.getByRole('button',{name:'確認定案'}).click();
 }
 await expect(page.getByText('活動完成 · 老師')).toBeVisible();
 const downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'完成版學習單',exact:true}).click();
 const result=new ExcelJS.Workbook();await result.xlsx.load(await readFile((await (await downloaded).path())!) as any);
 const written=result.getWorksheet('學習單')!;
 expect(written.getCell('B2').value).toBe('修改後題目');expect(written.getCell('B3').value).toBe('手動新增題目');
 expect(written.getCell('C2').value).toBe('答案一');expect(written.getCell('C3').value).toBe('答案二');
 expect(written.getCell('C3').font.bold).toBe(true);expect(written.getCell('C3').note).toContain('教師提供答案');
});

test('中文 XLSX 檔名正確，手動新增可儲存、排序、確認及刪除至零題',async({page})=>{
 const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('學習單');
 sheet.getCell('B2').value='第一題 ___';sheet.getCell('B3').value='未辨識位置';sheet.getCell('B4').value='第二題 ___';
 await enterTeacher(page);await createRoom(page,'手動填空修復');
 const name='guided notes_單題_範例.xlsx';
 await page.getByLabel('選擇學習單').setInputFiles({name,mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await book.xlsx.writeBuffer())});
 await page.getByRole('button',{name:'匯入選定工作表'}).click();
 await expect(page.getByText(name+' · 2 小題 · 尚未確認')).toBeVisible();
 const save=page.getByRole('button',{name:'儲存設定',exact:true}),confirm=page.getByRole('button',{name:'儲存設定並確認預覽'});
 await page.getByRole('button',{name:'手動新增填空'}).click();
 const manualId=await page.getByLabel('第 3 筆題目',{exact:true}).getAttribute('id');
 const manual=page.locator('.question-edit').filter({has:page.locator('#'+manualId)});
 await expect(manual.getByLabel('儲存格（合併區左上角）')).toBeVisible();
 await manual.getByLabel('第 3 筆題目',{exact:true}).fill('新增的題目');
 await confirm.click();await expect(page.getByRole('alert')).toContainText('第 3 筆題目（題組 3 · 小題 1）：請填寫工作表與回填儲存格');
 await manual.getByLabel('儲存格（合併區左上角）').fill('B3');
 await manual.getByRole('checkbox',{name:'只替換格內一段文字'}).check();
 await manual.getByLabel('起始位置（從 0 起算）').fill('0');await manual.getByLabel('結束位置（不含）').fill('5');
 await manual.getByLabel('主要標準答案（可留空）').fill('標準答案');
 await manual.getByLabel('其他可接受寫法（每行一個）').fill('別名');
 await manual.getByRole('button',{name:'上移第 3 筆題目'}).click();
 await confirm.click();await expect(page.getByText('設定已儲存，預覽已確認。')).toBeVisible();
 expect(await page.getByLabel('小題標號').evaluateAll(nodes=>nodes.map(n=>(n as HTMLInputElement).value))).toEqual(['1','1','1']);
 await page.reload();await expect(page.getByText(name+' · 3 小題 · 已確認')).toBeVisible();
 await expect(manual.getByLabel('主要標準答案（可留空）')).toHaveValue('標準答案');
 await manual.getByRole('button',{name:'移除第 2 筆題目'}).click();await save.click();
 await expect(page.getByText('設定已儲存；確認預覽後即可啟用活動。')).toBeVisible();
 await page.reload();await expect(page.locator('.question-edit')).toHaveCount(2);
 await page.getByRole('button',{name:'移除第 1 筆題目',exact:true}).click();await page.getByRole('button',{name:'移除第 1 筆題目',exact:true}).click();
 await save.click();await expect(page.getByText('設定已儲存；確認預覽後即可啟用活動。')).toBeVisible();await page.reload();
 await expect(page.locator('.question-edit')).toHaveCount(0);await expect(confirm).toBeDisabled();
 await page.getByRole('button',{name:'手動新增填空'}).click();await page.getByLabel('第 1 筆題目',{exact:true}).fill('重新新增');await page.getByLabel('儲存格（合併區左上角）').fill('B3');
 await confirm.click();await page.getByRole('button',{name:'進入開題'}).click();await expect(page.getByRole('button',{name:'開放搶答'})).toBeVisible();
});

test('文字學習單手動填空要求有效區間，儲存後保留題目與答案',async({page})=>{
 await enterTeacher(page);await createRoom(page,'文字手動填空');
 await page.getByLabel('選擇學習單').setInputFiles({name:'中文學習單.txt',mimeType:'text/plain',buffer:Buffer.from('答案：空白')});
 await expect(page.getByText('中文學習單.txt · 0 小題 · 尚未確認')).toBeVisible();
 await page.getByRole('button',{name:'手動新增填空'}).click();
 const confirm=page.getByRole('button',{name:'儲存設定並確認預覽'});
 await confirm.click();await expect(page.getByRole('alert')).toContainText('有效的起始與結束位置');
 await page.getByLabel('第 1 筆題目',{exact:true}).fill('請填入答案');await page.getByLabel('起始位置（從 0 起算）').fill('3');await page.getByLabel('結束位置（不含）').fill('5');
 await page.getByLabel('主要標準答案（可留空）').fill('測試');await confirm.click();
 await expect(page.getByText('設定已儲存，預覽已確認。')).toBeVisible();await page.reload();
 await expect(page.getByLabel('第 1 筆題目',{exact:true})).toHaveValue('請填入答案');await expect(page.getByLabel('主要標準答案（可留空）')).toHaveValue('測試');
});

test('Google 匯入授權返回後直接選 Drive 試算表，再選工作表範圍',async({page})=>{
 let granted=false, imported=false;
 await page.route('**/api/google/permissions',route=>route.fulfill({json:{read:true,browse:granted}}));
 await page.route('**/api/google/authorize',route=>{
  expect(route.request().postDataJSON()).toEqual({purpose:'import'});
  granted=true;return route.fulfill({json:{url:'/?google=import'}});
 });
 await page.route('**/api/google/spreadsheets',route=>{
  const {query,pageToken}=route.request().postDataJSON();
  const result=pageToken?{files:[{id:'worksheetTarget',name:'課堂學習單'}]}:
   query?{files:[],nextPageToken:'more'}:{files:[{id:'otherDocument',name:'其他講義'}]};
  return route.fulfill({json:result});
 });
 await page.route('**/api/google/worksheets',route=>{
  expect(route.request().postDataJSON()).toEqual({spreadsheetId:'worksheetTarget'});
  return route.fulfill({json:{sheets:[{sheetId:1,title:'封面'},{sheetId:7,title:'學習單'},{sheetId:8,title:'延伸題'}]}});
 });
 await page.route('**/api/google/import',route=>{
  expect(route.request().postDataJSON()).toEqual({spreadsheetId:'worksheetTarget',selections:[{sheetId:7,title:'學習單'},{sheetId:8,title:'延伸題',range:'A1:H20'}]});
  imported=true;return route.fulfill({status:201,json:{}});
 });
 await page.route('**/api/sessions/*/imports',route=>imported?route.fulfill({json:{
  documents:[{name:'課堂學習單',format:'google',confirmed:false}],questions:[],
 }}):route.continue());
 await enterTeacher(page);await createRoom(page,'Drive 選檔');
 await page.getByText('從 Google Sheets 匯入',{exact:true}).click();
 await expect(page.getByText(/請再次授權並允許查看檔案資訊/)).toBeVisible();
 await page.getByRole('button',{name:'授權 Google',exact:true}).click();
 await expect(page.getByRole('button',{name:'其他講義'})).toBeVisible();
 await expect(page).toHaveURL(/\/teacher$/);
 await page.getByLabel('搜尋試算表名稱').fill('課堂');
 await page.getByRole('button',{name:'搜尋',exact:true}).click();
 await page.getByRole('button',{name:'載入更多試算表'}).click();
 await page.getByRole('button',{name:'課堂學習單'}).click();
 const submit=page.getByRole('button',{name:'匯入選定工作表'});
 await expect(submit).toBeEnabled();
 for(const title of ['封面','學習單','延伸題']) await page.getByRole('checkbox',{name:title,exact:true}).uncheck();
 await expect(submit).toBeDisabled();
 await page.getByRole('checkbox',{name:'學習單',exact:true}).check();
 await page.getByRole('checkbox',{name:'延伸題',exact:true}).check();
 await page.getByLabel('學習單 的範圍（留白匯入全部題目）').fill('  ');
 await page.getByLabel('延伸題 的範圍（留白匯入全部題目）').fill('a1:h20');
 await submit.click();
 await expect(page.getByRole('heading',{name:/確認題組與答案位置/})).toBeVisible();
});

test('教師選取 XLSX 工作表與範圍，只能在修正映射後啟用',async({page})=>{
 const book=new ExcelJS.Workbook();
 book.addWorksheet('封面').getCell('A1').value='___';
 const sheet=book.addWorksheet('課堂');sheet.getCell('A1').value='範圍以外 ___';sheet.getCell('B2').value='請填 ___';
 await enterTeacher(page);await createRoom(page,'試算表定位');
 await expect(page).toHaveURL(/\/teacher$/);
 await page.getByLabel('選擇學習單').setInputFiles({name:'selection.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await book.xlsx.writeBuffer())});
 await page.getByRole('checkbox',{name:'封面',exact:true}).uncheck();
 await page.getByLabel('課堂 的範圍（留空使用整張）').fill('B2:C3');await page.getByRole('button',{name:'匯入選定工作表'}).click();
 await expect(page.getByText('selection.xlsx · 1 小題 · 尚未確認')).toBeVisible();
 await expect(page.getByRole('textbox',{name:'第 1 筆題目'})).toHaveValue('請填 ___');
 const activate=page.getByRole('button',{name:'進入開題'});
 await expect(activate).toBeDisabled();await page.getByText('回填位置與可接受寫法').click();
 const target=page.getByLabel('儲存格（合併區左上角）');
 await target.fill('A1');await page.getByRole('button',{name:'儲存設定並確認預覽'}).click();await expect(page.getByRole('alert')).toContainText('位置超出匯入範圍');await expect(activate).toBeDisabled();
 await target.fill('B2');await page.getByRole('button',{name:'儲存設定並確認預覽'}).click();await activate.click();await expect(page.getByRole('button',{name:'開放搶答'})).toBeVisible();
 await expect(page.getByText('請填 ___',{exact:true})).toBeVisible();
});
