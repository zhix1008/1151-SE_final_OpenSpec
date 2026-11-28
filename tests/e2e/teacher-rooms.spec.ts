import {test, expect} from '@playwright/test';
import {enterTeacher} from '../helpers/teacher-page.js';

test('教室清單可搜尋、依狀態篩選、翻頁，並可用鍵盤建立或取消', async ({page}) => {
  const names = ['自然科學｜校園生態觀察', '國文｜閱讀理解練習', '地理｜臺灣的氣候', '數學｜等差數列'];
  const rooms = names.map((title, i) => ({
    id: 'room-' + i, title, status: i === 0 ? 'ACTIVE' : 'COMPLETED',
    created_at: new Date(Date.UTC(2026, 10, 18 - i, 1, 30)).toISOString(),
  }));
  await page.route('**/api/teacher/rooms', route => route.fulfill({json: rooms}));
  await page.setViewportSize({width: 1100, height: 750});
  await enterTeacher(page);
  const list = page.getByRole('region', {name:'我的教室'});
  await expect(list.getByRole('article')).toHaveCount(4);
  await expect(page.getByRole('button', {name:'我的教室'})).toHaveAttribute('aria-current','page');
  await expect(list.getByRole('button', {name:'上一頁'})).toBeDisabled();
  await expect(list.getByRole('button', {name:'下一頁'})).toBeDisabled();
  await page.screenshot({path:'.local/ui-classrooms-desktop.png'});
  await expect(list.getByRole('button',{name:'網格',exact:true})).toHaveAttribute('aria-pressed','true');
  await list.getByRole('button',{name:'快速建立教室'}).click();
  await expect(page.getByLabel('活動名稱')).toBeFocused();
  await page.keyboard.press('Escape');
  await list.getByRole('button',{name:'清單',exact:true}).click();
  const quickCreate = list.getByRole('button',{name:'快速建立教室'});
  await quickCreate.press('Enter');
  await expect(page.getByLabel('活動名稱')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(quickCreate).toBeFocused();
  await page.reload();
  await expect(list.getByRole('button',{name:'清單',exact:true})).toHaveAttribute('aria-pressed','true');
  await expect(list.getByRole('article')).toHaveCount(4);
  await page.screenshot({path:'.local/ui-room-list-desktop.png'});
  for (const width of [320, 390, 720]) {
    await page.setViewportSize({width,height:844});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(list.getByRole('button',{name:'恢復主持'})).toBeInViewport();
    if (width === 390) await page.screenshot({path:'.local/ui-room-list-mobile.png'});
  }
  await page.setViewportSize({width:1100,height:750});
  await list.getByRole('button',{name:'網格',exact:true}).click();
  const search = list.getByRole('searchbox', {name:'搜尋教室名稱'});
  await list.getByRole('button',{name:'已完成 (3)'}).click();
  await expect(list.getByRole('article')).toHaveCount(3);
  await search.fill('生態');
  await expect(list.getByRole('heading', {name:'沒有符合條件的教室'})).toBeVisible();
  await list.getByRole('button',{name:'進行中 (1)'}).click();
  await expect(list.getByRole('article')).toHaveCount(1);
  await search.fill('不在清單中');
  await list.getByRole('button',{name:'清除篩選'}).click();
  await expect(search).toBeFocused();
  await expect(list.getByRole('article')).toHaveCount(4);

  const create = list.getByRole('button',{name:'建立新教室'});
  await create.press('Enter');
  await expect(page.getByLabel('活動名稱')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(create).toBeFocused();
  for (const width of [320, 390]) {
    await page.setViewportSize({width, height:844});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(list.getByRole('button',{name:'恢復主持'})).toBeInViewport();
  }
  await list.getByRole('heading',{name:'我的教室'}).click();
  await page.screenshot({path:'.local/ui-classrooms-mobile.png'});

  for (let i = 4; i < 11; i++) rooms.push({...rooms[0],id:'room-'+i,title:'備課 '+i,status:'PREPARED'});
  await page.reload();
  await expect(list.getByRole('article')).toHaveCount(10);
  await list.getByRole('button',{name:'下一頁'}).click();
  await expect(list.getByRole('article')).toHaveCount(1);
  await expect(list.getByRole('heading',{name:'備課 10'})).toBeVisible();
  await page.route('**/api/teacher/rooms/room-10', route => route.fulfill({json:{ok:true}}));
  page.once('dialog', dialog => dialog.accept());
  await list.getByRole('button',{name:'刪除教室'}).click();
  await expect(list.getByRole('article')).toHaveCount(10);
  await expect(list.getByRole('button',{name:'下一頁'})).toBeDisabled();
  await list.getByRole('button',{name:'準備中 (6)'}).click();
  await expect(list.getByRole('article')).toHaveCount(6);
  const settings = page.getByRole('button', {name:'帳號設定'});
  await list.getByRole('article').last().scrollIntoViewIfNeeded();
  await page.getByRole('button', {name:'展開選單'}).click();
  await expect(settings).toBeInViewport();
  await settings.click();
  await expect(page).toHaveURL(/view=settings$/);
  const reopen = page.getByRole('button',{name:'展開選單'});
  await expect(reopen).toBeFocused();
  await expect(reopen).toHaveAttribute('aria-expanded','false');
  await page.reload();
  await reopen.press('Enter');
  await expect(settings).toHaveAttribute('aria-current','page');
  await page.goBack();
  await expect(list).toBeVisible();
});

test('收合選單可擴大工作區，手機與桌面分別記住選擇，右上角仍可進入學生端', async ({page}) => {
  await page.setViewportSize({width:1100,height:750});
  await enterTeacher(page);
  const nav = page.getByRole('navigation',{name:'教室導覽'});
  const toggle = page.getByRole('button',{name:/^(展開|收合)選單$/});
  const entry = page.getByRole('link',{name:'學生端入口'});
  const content = page.locator('.workspace-content');
  await expect(nav).toBeVisible();
  const initialContent = (await content.boundingBox())!;
  const sidebar = (await nav.boundingBox())!;
  expect(sidebar.x + sidebar.width).toBeLessThanOrEqual(initialContent.x);
  await expect(toggle).toHaveAccessibleName('收合選單');
  await toggle.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await expect(nav).toBeHidden();
  expect((await content.boundingBox())!.width).toBeGreaterThan(initialContent.width);
  await page.reload();
  await expect(nav).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await page.mouse.move(1,1);
  await expect(toggle).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  for (const width of [1100,320,390]) {
    await page.setViewportSize({width,height:750});
    const box = (await entry.boundingBox())!;
    const header = (await page.locator('.workspace-bar').boundingBox())!;
    const button = (await toggle.boundingBox())!;
    await expect(toggle).toHaveAccessibleName('展開選單');
    expect(button.y).toBeGreaterThanOrEqual(header.y);
    expect(button.y + button.height).toBeLessThanOrEqual(header.y + header.height);
    expect(button.x).toBeLessThan(32);
    expect(button.width).toBeLessThanOrEqual(44);
    expect(button.height).toBeLessThanOrEqual(44);
    expect(box.y + box.height).toBeLessThanOrEqual(header.y + header.height);
    expect(width - box.x - box.width).toBeLessThan(40);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  const popup = page.waitForEvent('popup');
  await entry.click();
  const student = await popup;
  await expect(student.getByRole('heading',{name:'學生加入課堂'})).toBeVisible();
  await student.close();
  await toggle.click();
  await page.reload();
  await expect(nav).toBeVisible();
  await page.setViewportSize({width:1100,height:750});
  await expect(nav).toBeHidden();
  await toggle.click();
  const rooms = nav.getByRole('button',{name:'我的教室'});
  await rooms.focus();
  await rooms.press('Escape');
  await expect(toggle).toBeFocused();
  await expect(nav).toBeHidden();
});
