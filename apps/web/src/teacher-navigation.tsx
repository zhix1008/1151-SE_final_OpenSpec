import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Icon} from './ui';

const destinations = [
  {view: 'classroom', name: '目前教室', icon: 'home', needsRoom: true},
  {view: 'rooms', name: '我的教室', icon: 'school', needsRoom: false},
  {view: 'groups', name: '分組管理', icon: 'group', needsRoom: true},
  {view: 'settings', name: '帳號設定', icon: 'settings', needsRoom: false},
] as const;
export type TeacherView = typeof destinations[number]['view'];

const narrowScreen = '(max-width: 840px)';
function savedMenu(mode: 'mobile' | 'desktop') {
  try {
    const saved = localStorage.getItem('quiz-teacher-menu-' + mode);
    if (saved !== null) return saved === 'open';
  } catch { /* Browser storage is optional. */ }
  return mode === 'desktop';
}

type Props = {
  brand: ReactNode; connection: ReactNode; username: string; isAdmin: boolean; view: TeacherView;
  hasRoom: boolean; roomTitle?: string; navigate: (view: TeacherView) => void;
};
export function TeacherNavigation({brand, connection, username, isAdmin, view, hasRoom, roomTitle, navigate}: Props) {
  const [mobile, setMobile] = useState(() => window.matchMedia(narrowScreen).matches);
  const [menus, setMenus] = useState(() => ({desktop: savedMenu('desktop'), mobile: savedMenu('mobile')}));
  const toggle = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  const mode = mobile ? 'mobile' : 'desktop';
  const open = menus[mode];
  useEffect(() => {
    const media = window.matchMedia(narrowScreen);
    function resize() {
      if (!menus[media.matches ? 'mobile' : 'desktop'] && menu.current?.contains(document.activeElement)) {
        toggle.current?.focus({preventScroll:true});
      }
      setMobile(media.matches);
    }
    resize();
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, [menus]);
  function setOpen(next: boolean) {
    setMenus(current => ({...current, [mode]: next}));
    try { localStorage.setItem('quiz-teacher-menu-' + mode, next ? 'open' : 'closed'); } catch { /* Keep the choice for this visit. */ }
  }
  return <>
    <header className="workspace-bar">
      <div className="workspace-brand">{brand}{connection}</div>
      <a className="room-nav student-entry" href="/student" target="_blank" rel="noopener noreferrer" aria-description="在新分頁開啟">
        學生端入口 <Icon name="external"/>
      </a>
    </header>
    <div className="workspace-tools">
      <button type="button" className="menu-toggle" ref={toggle} aria-controls="teacher-menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? 'collapse' : 'menu'}/>{open ? '收合選單' : '展開選單'}
      </button>
    </div>
    <aside className="workspace-menu" id="teacher-menu" hidden={!open} ref={menu} aria-label="教師功能" onKeyDown={event => {
      if (event.key === 'Escape') {setOpen(false); toggle.current?.focus();}
    }}>
      <nav className="classroom-links" aria-label="教室導覽">
        {destinations.map(item => <button key={item.view} data-panel={item.view} disabled={item.needsRoom && !hasRoom}
          aria-describedby={item.view==='settings' && isAdmin ? 'account-menu-hint' : undefined}
          aria-label={item.name}
          title={item.needsRoom && !hasRoom ? '建立教室或恢復主持後開啟' : item.view === 'classroom' ? roomTitle : undefined}
          aria-current={view === item.view ? 'page' : undefined} onClick={() => navigate(item.view)}>
          <Icon name={item.icon}/>{item.view==='settings' && isAdmin
            ? <span className="account-menu-label">{item.name}<small id="account-menu-hint">新增老師帳號</small></span>
            : item.name}
        </button>)}
      </nav>
      <div className="workspace-profile"><span className="profile-initial" aria-hidden="true">{username.slice(0,1).toUpperCase()}</span>
        <div><strong>{username}</strong><small>教師控制台</small></div>
      </div>
    </aside>
  </>;
}
