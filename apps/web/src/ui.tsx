import type {ReactNode} from 'react';

const paths={
 grid:<><rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/></>,
 list:<path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/>,
 calendar:<><rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M7 3v4m10-4v4M3 10h18"/></>,
 menu:<path d="M3 6h18M3 12h18M3 18h18"/>,
 collapse:<><rect x="2.5" y="4" width="19" height="16" rx="2.5"/><path d="M9 4v16m7.5-11-3 3 3 3"/></>,
 external:<><path d="M13 4h7v7m0-7-9 9M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></>,
 chat:<><path d="M3 4h13v9H8l-4 3v-3H3z"/><path d="M9 16h7l4 3v-3h1V8h-2"/></>,
 home:<><path d="m2 11 10-8 10 8M5 10v11h14V10M10 21v-7h4v7"/></>,
 school:<><path d="M3 21V8l9-5 9 5v13zM9 21v-5h6v5M7 11h1m8 0h1"/><circle cx="12" cy="9" r="1"/></>,
 group:<><circle cx="9" cy="8" r="3.5"/><path d="M2 20v-2a7 7 0 0 1 14 0v2m0-15a3.5 3.5 0 0 1 0 7m2 2a6 6 0 0 1 4 6"/></>,
 link:<><path d="m10 14 4-4m-6 2-2 2a3.5 3.5 0 0 0 5 5l3-3m-4-8 3-3a3.5 3.5 0 0 1 5 5l-2 2"/></>,
 search:<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
 plus:<path d="M12 5v14M5 12h14"/>,
 play:<path d="m7 4 12 8-12 8z" fill="currentColor" stroke="none"/>,
 chart:<path d="M4 20V9m6 11V4m6 16v-7m5 7H3"/>,
 previous:<path d="m15 5-7 7 7 7"/>,
 next:<path d="m9 5 7 7-7 7"/>,
 clock:<><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></>,
 flag:<><path d="M5 21V4c5-4 9 4 15 0l-2 8c-5 3-9-3-13 0"/></>,
 check:<><circle cx="12" cy="12" r="9"/><path d="m7.5 12 3 3 6-6"/></>,
 lock:<><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/></>,
 buzzer:<><path d="M4 15h16v4H4zM6 15a6 6 0 0 1 12 0M12 2v3M4 5l2 2m14-2-2 2"/></>,
 teacher:<><path d="M3 4h18v12H3zM8 21h8M12 16v5"/><path d="m7 9 3 3 7-5"/></>,
 student:<><path d="m2 8 10-5 10 5-10 5zM6 10v7c4 3 8 3 12 0v-7M22 8v7"/></>,
 projector:<><rect x="2" y="5" width="20" height="14" rx="3"/><circle cx="16" cy="12" r="3"/><path d="M5 10h4M5 14h2M6 19v2M18 19v2"/></>,
 settings:<><path d="m9 3-1 3-3 1-2 3 2 2-1 3 3 2 2 4h5l1-3 3-1 3-3-2-2 1-3-3-2-2-4z"/><circle cx="12" cy="12" r="3"/></>,
 trash:<><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></>,
 copy:<><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/></>,
 arrow:<path d="M4 12h16m-6-6 6 6-6 6"/>,
};
export function Icon({name}:{name:keyof typeof paths}){
 return <svg className="icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
export function ConnectionStatus({connected,children}:{connected:boolean;children:ReactNode}){
 return <span className={'connection-status '+(connected?'is-connected':'is-disconnected')} role="status"><span className="status-dot" aria-hidden="true"/>{children}</span>;
}
export function WaitingCard(){
 return <><section className="card waiting-card"><span className="waiting-orbit" aria-hidden="true"><Icon name="clock"/></span><h3>等待老師出題中...</h3><p>老師開題後，這裡會自動顯示題目。</p></section><p className="rules-hint">每組每回合可送出一次，依伺服器收到完整作答的時間排序。</p></>;
}
