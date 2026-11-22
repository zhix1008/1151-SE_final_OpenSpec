import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
import {ActivityResults} from '../../apps/web/src/activity-results.js';

const rows = [
  {teamId: '1', teamName: '飛魚隊', rank: 1, correctCount: 9, retired: false},
  {teamId: '2', teamName: '海豚隊', rank: 2, correctCount: 7, retired: false},
  {teamId: '3', teamName: '企鵝隊', rank: 3, correctCount: 5, retired: false},
  {teamId: '4', teamName: '海獅隊', rank: 3, correctCount: 5, retired: true},
  {teamId: '5', teamName: '河馬隊', rank: 5, correctCount: 2, retired: false},
].map(row=>({...row,points:row.correctCount+2,lastCorrect:0,lastBonus:0}));
const progress = {completedGroups: 4, totalQuestions: 10};

it('結算保留並列第三的所有組別，組外學生可另見自己的名次與成績', () => {
  const publicResult = renderToStaticMarkup(createElement(ActivityResults, {rows, progress}));
  expect(publicResult).toContain('並列第三名');
  expect(publicResult).toContain('企鵝隊');
  expect(publicResult).toContain('海獅隊');
  expect(publicResult).not.toContain('河馬隊');
  const studentResult = renderToStaticMarkup(createElement(ActivityResults, {rows, progress, teamId: '5'}));
  expect(studentResult).toContain('本組第 5 名，答對 2／10 小題');
});

it('無組別與零分場次均可結算，沿用實際名次並提供回顧提示', () => {
  const empty = renderToStaticMarkup(createElement(ActivityResults, {rows: [], progress}));
  expect(empty).toContain('沒有組別可列入排名');
  const tied = rows.slice(0, 2).map(row => ({...row, rank: 1, correctCount: 0, points: 0}));
  const scoreless = renderToStaticMarkup(createElement(ActivityResults, {rows: tied, progress}));
  expect(scoreless).toContain('各組都尚未得分');
  expect(scoreless).toContain('並列第一名');
  expect(scoreless).not.toContain('第二名');
});
