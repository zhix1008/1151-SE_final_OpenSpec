import type {ReactNode} from 'react';

const paths={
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
 return <span className={'connection-status '+(connected?'is-connected':'is-disconnected')} role="status"><span className={connected?'status-dot animate-pulse':'status-dot'} aria-hidden="true"/>{children}</span>;
}
export function WaitingCard(){
 return <><section className="card waiting-card"><span className="waiting-orbit animate-pulse" aria-hidden="true"><span/></span><h3>等待老師出題中...</h3><p>題目發布後將自動顯示於此畫面，請保持螢幕開啟</p></section><p className="rules-hint">依伺服器收到完整作答的時間排序 · 每組每回合僅一次有效提交</p></>;
}
