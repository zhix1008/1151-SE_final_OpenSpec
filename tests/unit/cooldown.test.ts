import {it,expect} from 'vitest';
import {calculateCooldowns,type FinalizedRound} from '../../apps/server/src/classroom/cooldown.js';
const row=(winnerTeamId:string|null,totalQuestions:number,correctByTeam:Record<string,number>):FinalizedRound=>({winnerTeamId,totalQuestions,correctByTeam});
it('各組答對率獨立，只有最近兩題得標組冷卻，同組連勝取最大不累加',()=>{
 const result=calculateCooldowns([row('A',2,{A:1,B:2,C:2}),row('B',2,{A:1,B:2,C:2})],5,8,10000);
 expect(result.A).toMatchObject({accuracy:0.5,durationMs:5750,eligibleAt:15750,lookback:1});
 expect(result.B).toMatchObject({accuracy:1,durationMs:4800,lookback:2});expect(result.C).toBeUndefined();
 expect(calculateCooldowns([row('A',1,{A:1}),row('A',1,{A:1})],5,8,0).A.durationMs).toBe(8000);
 expect(calculateCooldowns([row('A',5,{A:4})],5,8,0).A.durationMs).toBe(6920);
});
it('最近五個題組按小題加權，未作答算零；無得標仍占一題位置，兩題後解除',()=>{
 const history=[row(null,2,{}),row('A',2,{A:2}),row(null,1,{}),row(null,3,{A:3}),row(null,2,{A:2}),row('B',100,{A:100,B:100})];
 const result=calculateCooldowns(history,5,8,0);
 expect(result.A).toMatchObject({correctCount:7,totalQuestions:10,accuracy:0.7,durationMs:3882,lookback:2});
 expect(result.B).toBeUndefined();
 expect(calculateCooldowns([row(null,1,{}),...history],5,8,0)).toEqual({});
 expect(calculateCooldowns([],5,8,0)).toEqual({});
 expect(calculateCooldowns([row('A',1,{A:1})],6,9,0).A.durationMs).toBe(9000);
});
