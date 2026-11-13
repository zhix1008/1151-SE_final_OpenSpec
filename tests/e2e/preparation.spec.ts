import {test,expect} from '@playwright/test';
import ExcelJS from 'exceljs';
import { enterTeacher } from '../helpers/teacher-page.js';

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
 await enterTeacher(page);await page.getByLabel('活動名稱').fill('Drive 選檔');
 await page.getByRole('button',{name:'建立教室'}).click();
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
 await enterTeacher(page);await page.getByLabel('活動名稱').fill('試算表定位');await page.getByRole('button',{name:'建立教室'}).click();
 await expect(page).toHaveURL(/\/teacher$/);
 await page.getByLabel('選擇學習單').setInputFiles({name:'selection.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await book.xlsx.writeBuffer())});
 await page.getByRole('checkbox',{name:'封面',exact:true}).uncheck();
 await page.getByLabel('課堂 的範圍（留空使用整張）').fill('B2:C3');await page.getByRole('button',{name:'匯入選定工作表'}).click();
 await expect(page.getByText('selection.xlsx · 1 小題 · 尚未確認')).toBeVisible();
 await expect(page.getByRole('textbox',{name:'小題 1 的題目'})).toHaveValue('請填 ___');
 const activate=page.getByRole('button',{name:'啟用活動，進入控制台'});
 await expect(activate).toBeDisabled();await page.getByText('回填位置與可接受寫法').click();
 const target=page.getByLabel('儲存格（合併區左上角）');
 await target.fill('A1');await page.getByRole('button',{name:'儲存設定並確認預覽'}).click();await expect(page.getByRole('alert')).toContainText('位置超出匯入範圍');await expect(activate).toBeDisabled();
 await target.fill('B2');await page.getByRole('button',{name:'儲存設定並確認預覽'}).click();await activate.click();await expect(page.getByRole('button',{name:'開放搶答'})).toBeVisible();
 await expect(page.getByText('請填 ___',{exact:true})).toBeVisible();
});
