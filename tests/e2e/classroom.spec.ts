import { readFile } from 'node:fs/promises';
import { enterTeacher } from '../helpers/teacher-page.js';
import pg from 'pg';
import { test,expect } from '@playwright/test';
test('同一瀏覽器的不同組分頁、同組雙裝置與投影維持各自身分並完成搶答',async({browser})=>{
 test.setTimeout(90000);
 const contexts=await Promise.all([browser.newContext(),browser.newContext(),browser.newContext()]);
 const [teacher,member,projector]=await Promise.all(contexts.map(c=>c.newPage()));
 const second=await contexts[0].newPage();
 try{
  await enterTeacher(teacher);await teacher.getByLabel('活動名稱').fill('端到端教室');await teacher.getByRole('button',{name:'建立教室',exact:true}).click();
  await teacher.getByLabel('選擇學習單').setInputFiles({name:'activity.txt',mimeType:'text/plain',buffer:Buffer.from('甲 ___ 乙 ___ 丙 ___\n丁 ___ 戊 ___ 己 ___ 庚 ___')});
  await expect(teacher.getByText('activity.txt',{exact:false})).toBeVisible();
  const firstPrompt='細胞中合成蛋白質的構造是 ___。';
  await expect(teacher.getByLabel('第 1 筆題目',{exact:true})).toHaveValue('甲 【___】 乙 ___ 丙 ___');
  await teacher.getByLabel('第 1 筆題目',{exact:true}).fill(firstPrompt);
  const groups=teacher.getByLabel('題組',{exact:true}),keys=teacher.getByLabel('主要標準答案（可留空）');
  for(let i=0;i<7;i++){await groups.nth(i).fill(i<3?'1':i<6?'2':'3');await keys.nth(i).fill('yes');}
  await teacher.getByRole('button',{name:'管理分組與名單'}).click();
  await teacher.getByLabel('組別名稱').fill('A 組');await teacher.getByRole('button',{name:'新增組別',exact:true}).click();
  const code=await teacher.getByRole('article').filter({has:teacher.getByRole('heading',{name:'A 組',exact:true})}).locator('code').innerText();
  expect(code).toMatch(/^\d{6}$/);
  await contexts[0].grantPermissions(['clipboard-read','clipboard-write']);
  await teacher.getByRole('article').filter({has:teacher.getByRole('heading',{name:'A 組',exact:true})}).getByRole('button',{name:'複製學生加入連結'}).click();
  const invite=await teacher.evaluate(()=>navigator.clipboard.readText());
  expect(new URL(invite).hash).toBe('#code='+code);
  await teacher.getByLabel('組別名稱').fill('B 組');await teacher.getByRole('button',{name:'新增組別',exact:true}).click();
  const codeB=await teacher.getByRole('article').filter({has:teacher.getByRole('heading',{name:'B 組',exact:true})}).locator('code').innerText();
  await teacher.getByRole('button',{name:'返回教室',exact:true}).click();
  await teacher.getByRole('button',{name:'產生投影加入碼'}).click();
  const projectorNotice=teacher.locator('.notice').filter({hasText:'投影 加入碼'});
  const projectorCode=await projectorNotice.locator('code').innerText();
  await projectorNotice.getByRole('button',{name:'收起加入碼'}).click();
  await expect(projectorNotice.locator('code')).toBeHidden();
  await projectorNotice.getByRole('button',{name:'顯示加入碼',expanded:false}).click();
  await expect(projectorNotice.locator('code')).toHaveText(projectorCode);
  const popup=teacher.waitForEvent('popup');
  await teacher.getByRole('link',{name:'學生端入口 ↗'}).click();
  const student=await popup;await student.setViewportSize({width:390,height:844});
  await expect(student).toHaveURL(/\/student$/);
  await expect(student.getByRole('heading',{name:'學生加入課堂'})).toBeVisible();
  await expect(student.getByLabel('活動名稱')).toHaveCount(0);
  await student.getByLabel('你的名稱').fill('小明');
  await student.getByLabel('組別加入碼').fill('invalid-test-code');
  await student.getByRole('button',{name:'加入課堂'}).click();await expect(student.getByRole('alert')).toBeVisible();
  await student.getByLabel('組別加入碼').fill(code);await student.getByRole('button',{name:'加入課堂'}).click();
  await expect(student.getByText('我的組別：A 組')).toBeVisible();
  await expect(student.getByText('系統已連線')).toBeVisible();
  await student.reload();await expect(student.getByText('等待老師出題中...')).toBeVisible();
  await member.goto(invite);
  await expect(member.getByLabel('組別加入碼')).toHaveValue(code);
  await member.getByLabel('你的名稱').fill('小華');await member.getByRole('button',{name:'加入課堂'}).click();
  await projector.goto('/projector');await projector.getByLabel('投影加入碼').fill(projectorCode);await projector.getByRole('button',{name:'加入課堂'}).click();
  await second.goto('/student');await second.getByLabel('組別加入碼').fill(codeB);await second.getByLabel('你的名稱').fill('乙同學');await second.getByRole('button',{name:'加入課堂'}).click();
  await expect(member.getByText('我的組別：A 組')).toBeVisible();await expect(second.getByText('我的組別：B 組')).toBeVisible();await expect(projector.getByRole('heading',{name:'端到端教室',exact:true})).toBeVisible();
  for(const page of [member,projector,second])await expect(page.getByText('系統已連線')).toBeVisible();
  await teacher.bringToFront();
  const mapped=teacher.waitForResponse(response=>response.url().endsWith('/mapping')&&response.request().method()==='PUT');
  await teacher.getByRole('button',{name:'儲存設定並確認預覽'}).click();expect((await mapped).status()).toBe(200);
  await expect(teacher.getByText('設定已儲存，預覽已確認。')).toBeVisible();
  await expect(teacher.getByRole('button',{name:'進入開題'})).toBeEnabled();await teacher.getByRole('button',{name:'進入開題'}).click();
  await teacher.reload();await expect(teacher).toHaveURL(/\/teacher$/);
  await expect(teacher.getByText(firstPrompt,{exact:true})).toBeVisible();
  await expect(student.getByText(firstPrompt,{exact:true})).toHaveCount(0);
  await teacher.getByRole('button',{name:'開放搶答'}).click();
  for(const page of [teacher,student]){
   await expect(page.getByLabel('作答進度')).toContainText('題組 1／3');await expect(page.getByLabel('作答進度')).toContainText('小題 1–3／7');
   await expect(page.getByRole('region',{name:'組別排名'})).toContainText('已定案 0／3 題組');
  }
  await expect(student.getByText('我的組別：A 組',{exact:true})).toBeVisible();
  await expect(second.getByText('我的組別：B 組',{exact:true})).toBeVisible();
  await student.reload();await second.reload();
  await expect(student.getByText('我的組別：A 組',{exact:true})).toBeVisible();
  await expect(second.getByText('我的組別：B 組',{exact:true})).toBeVisible();
  await expect(student.getByRole('textbox',{name:'小題 1',exact:true})).toHaveAccessibleDescription(firstPrompt);
  await expect(student.getByRole('textbox',{name:'小題 2',exact:true})).toHaveAccessibleDescription('甲 ___ 乙 【___】 丙 ___');
  await expect(projector.getByText(firstPrompt,{exact:true})).toHaveCount(0);
  await expect(student.getByLabel('小題 1',{exact:true})).toBeEnabled();
  await student.getByLabel('小題 1',{exact:true}).fill('!!!');await student.getByLabel('小題 2',{exact:true}).fill('no');await student.getByLabel('小題 3',{exact:true}).fill('no');
  await member.getByLabel('小題 1',{exact:true}).fill('自己的草稿');
  await student.getByRole('button',{name:'送出本組答案'}).click();await expect(student.getByRole('alert')).toBeVisible();await expect(student.getByRole('textbox',{name:'小題 2',exact:true})).toHaveValue('no');await student.getByRole('textbox',{name:'小題 1',exact:true}).fill('yes');
  await student.getByRole('button',{name:'送出本組答案'}).click();await expect(member.getByText('本組已鎖定送出')).toBeVisible();await expect(member.getByText('自己的草稿')).toHaveCount(0);
  await expect(second.getByRole('button',{name:'送出本組答案'})).toBeEnabled();
  await expect(second.getByText('本組已鎖定送出')).toHaveCount(0);
  await expect(projector.getByText('已作答 1／2 組')).toBeVisible();await expect(projector.locator('.answer')).toHaveCount(0);
  for(let i=1;i<=3;i++)await second.getByLabel('小題 '+i,{exact:true}).fill(i===1?'yes':'no');await second.getByRole('button',{name:'送出本組答案'}).click();await expect(projector.getByText('已作答 2／2 組')).toBeVisible();
  await member.reload();await expect(member.getByText('本組已鎖定送出')).toBeVisible();
  await expect(member.getByText(firstPrompt,{exact:true})).toBeVisible();
  await teacher.getByRole('button',{name:'結束搶答，開始審核'}).click();await expect(teacher.getByText('候選：A 組 · 答對 1 題')).toBeVisible();
  await expect(teacher.locator('.submission').first().getByText(firstPrompt,{exact:true})).toBeVisible();
  await expect(teacher.getByRole('textbox',{name:'小題 1',exact:true})).toHaveAccessibleDescription(firstPrompt);
  await teacher.getByRole('button',{name:'判正確',exact:true}).nth(1).click();await expect(teacher.getByText('候選：A 組 · 答對 2 題')).toBeVisible();await teacher.getByRole('button',{name:'判錯誤',exact:true}).nth(1).click();await expect(teacher.getByText('候選：A 組 · 答對 1 題')).toBeVisible();
  teacher.once('dialog',d=>d.accept('課堂覆核'));await teacher.getByRole('button',{name:'取消資格'}).first().click();await expect(teacher.getByText('候選：B 組 · 答對 1 題')).toBeVisible();teacher.once('dialog',d=>d.accept('恢復'));await teacher.getByRole('button',{name:'恢復資格'}).click();await expect(teacher.getByText('候選：A 組 · 答對 1 題')).toBeVisible();
  await teacher.getByRole('button',{name:'確認定案'}).click();await expect(projector.getByText('教師補正',{exact:true})).toHaveCount(2);
  for(const page of [teacher,student]){
   const board=page.getByRole('region',{name:'組別排名'});await expect(board).toContainText('已定案 1／3 題組');
   for(const name of ['A 組','B 組']){const row=board.getByRole('row').filter({hasText:name});await expect(row.locator('td').first()).toHaveText('1');await expect(row.locator('td').last()).toHaveText('1');}
  }
  await expect(student.locator('.results').getByText(firstPrompt,{exact:true})).toBeVisible();
  await teacher.getByRole('button',{name:'開放搶答'}).click();await expect(student.getByRole('button',{name:/冷卻中/})).toBeDisabled();
  await student.reload();await expect(student.getByRole('button',{name:/冷卻中/})).toBeDisabled();
  await expect(student.getByLabel('作答進度')).toContainText('題組 2／3');await expect(student.getByLabel('作答進度')).toContainText('小題 4–6／7');
  await expect(student.getByRole('region',{name:'組別排名'})).toContainText('本組第 1 名，答對 1 小題');
  for(const label of ['小題 1','小題 2','小題 3'])await second.getByLabel(label,{exact:true}).fill('yes');await second.getByRole('button',{name:'送出本組答案'}).click();
  await student.bringToFront();
  for(const label of ['小題 1','小題 2','小題 3'])await student.getByLabel(label,{exact:true}).fill('no');
  await expect(student.getByRole('button',{name:'送出本組答案'})).toBeEnabled({timeout:8000});
  const submitted=student.waitForResponse(response=>response.url().endsWith('/commands')&&response.request().method()==='POST');
  await student.getByRole('button',{name:'送出本組答案'}).click();expect((await submitted).status()).toBe(200);
  await expect(student.getByText('本組已鎖定送出')).toBeVisible();await teacher.getByRole('button',{name:'結束搶答，開始審核'}).click();await expect(teacher.getByText('候選：B 組 · 答對 3 題')).toBeVisible();await teacher.getByRole('button',{name:'確認定案'}).click();await teacher.getByRole('button',{name:'開放搶答'}).click();
  await teacher.getByRole('button',{name:'結束搶答，開始審核'}).click();await expect(teacher.getByText('沒有組別答對',{exact:true})).toBeVisible();await teacher.getByRole('button',{name:'確認定案'}).click();await expect(teacher.getByText('活動完成 · 老師')).toBeVisible();
  await expect(projector.getByText('教師提供答案（無組別答對）',{exact:true})).toHaveCount(1);
  for(const page of [teacher,student]){
   const board=page.getByRole('region',{name:'組別排名'});await expect(board).toContainText('已定案 3／3 題組');
   await expect(board.getByRole('row').filter({hasText:'B 組'}).locator('td')).toHaveText(['1','4']);
   await expect(board.getByRole('row').filter({hasText:'A 組'}).locator('td')).toHaveText(['2','1']);
   await expect(page.getByLabel('作答進度')).toContainText('小題 7／7');
  }
  const download=teacher.waitForEvent('download');await teacher.getByRole('button',{name:'作答紀錄 CSV',exact:true}).click();const file=await download;expect(file.suggestedFilename()).toBe('submissions.csv');
  const records=await readFile((await file.path())!,'utf8');expect(records.trim().split('\r\n')).toHaveLength(13);expect(records).toContain('teacher_correction');
  const other=teacher.waitForEvent('download');await teacher.getByRole('button',{name:'最終答案 CSV'}).click();const csv=await readFile((await (await other).path())!,'utf8');
  const {schema}=JSON.parse(await readFile('.local/e2e-database.json','utf8'));const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL??'postgresql://quiz:quiz_local_only@127.0.0.1:55432/quiz',options:'-c search_path='+schema});
  const {session_id}=await (await teacher.request.get('/api/me',{headers:{'X-Quiz-View':'teacher'}})).json();
  try{const rows=(await pool.query('SELECT question_id,answer,source FROM final_answers WHERE session_id=$1',[session_id])).rows;expect(rows).toHaveLength(7);for(const row of rows){const line=csv.split('\r\n').find(l=>l.includes(row.question_id));expect(line).toContain(row.source);expect(line).toContain(row.answer);}}finally{await pool.end();}
  const notes=teacher.waitForEvent('download');await teacher.getByRole('button',{name:'完成版學習單'}).click();expect(await readFile((await (await notes).path())!,'utf8')).toContain('教師提供答案（無組別答對）');
 }finally{await Promise.all(contexts.map(c=>c.close()));}
});
