import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { Actions } from './main';
import { Icon } from './ui';

const phaseNames = { PREPARED: '準備中', ACTIVE: '進行中', COMPLETED: '已完成' } as const;
type Phase = keyof typeof phaseNames;
type Room = { id: string; title: string; status: Phase; created_at: string };
type Filter = 'all' | Phase;
const filters: Filter[] = ['all', 'PREPARED', 'ACTIVE', 'COMPLETED'];
const pageSize = 10;
const createdDate = new Intl.DateTimeFormat('zh-TW', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
type LobbyProps = Actions & {
  enter: () => Promise<void>;
  removed: (id: string) => void;
  currentRoomId?: string;
  returnToRoom: () => void;
  canSwitch: () => boolean;
};

export function TeacherLobby({busy, run, enter, removed, currentRoomId, returnToRoom, canSwitch}: LobbyProps) {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loadFailed, setLoadFailed] = useState(false);
  const [createError, setCreateError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);

  async function reload() {
    setLoadFailed(false);
    try { setRooms(await api('/teacher/rooms')); }
    catch (error) { setLoadFailed(true); throw error; }
  }
  useEffect(() => { void run(reload); }, []);

  const keyword = query.trim().normalize('NFKC').toLocaleLowerCase();
  const matches = (rooms ?? []).filter(room => room.title.normalize('NFKC').toLocaleLowerCase().includes(keyword));
  const counts = {all: matches.length, PREPARED: 0, ACTIVE: 0, COMPLETED: 0};
  for (const room of matches) counts[room.status]++;
  const filtered = filter === 'all' ? matches : matches.filter(room => room.status === filter);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  function openRoom(room: Room) {
    if (room.id === currentRoomId) { returnToRoom(); return; }
    if (canSwitch()) void run(async () => { await api('/teacher/rooms/' + room.id + '/resume', {}); await enter(); });
  }
  function deleteRoom(room: Room) {
    if (!window.confirm('永久刪除「' + room.title + '」及其分組、學習單和作答紀錄？')) return;
    void run(async () => {
      await api('/teacher/rooms/' + room.id, {}, 'DELETE');
      setRooms(current => current?.filter(item => item.id !== room.id) ?? null);
      removed(room.id);
      search.current?.focus({preventScroll:true});
    });
  }
  function openCreate() {
    setCreateError('');
    dialog.current?.querySelector('form')?.reset();
    dialog.current?.showModal();
  }

  return <section className="rooms-view" aria-labelledby="rooms-heading">
    <div className="rooms-header workspace-heading">
      <div><h2 id="rooms-heading">我的教室</h2>{rooms && <p>共 <strong>{rooms.length}</strong> 間教室</p>}</div>
      <div className="rooms-tools">
        <label className="rooms-search"><Icon name="search"/>
          <input type="search" ref={search} aria-label="搜尋教室名稱" placeholder="搜尋教室名稱…" value={query}
            onChange={event => {setQuery(event.target.value); setPage(1);}}/>
        </label>
        <button className="create-room" onClick={openCreate} disabled={busy}><Icon name="plus"/>建立新教室</button>
      </div>
    </div>
    <div className="room-filters" role="group" aria-label="教室狀態">
      {filters.filter(value => value !== 'PREPARED' || filter === value || rooms?.some(room => room.status === value)).map(value =>
        <button key={value} aria-pressed={filter === value} onClick={() => {setFilter(value); setPage(1);}}>
          {value !== 'all' && <i className="phase-dot" data-phase={value} aria-hidden="true"/>}
          {value === 'all' ? '全部' : phaseNames[value]} <span>({counts[value]})</span>
        </button>)}
    </div>
    <p className="sr-only" role="status">{rooms && '符合條件的教室共 ' + filtered.length + ' 間，第 ' + currentPage + ' 頁'}</p>
    {rooms === null ? <div className="rooms-empty">
      {loadFailed?<button className="secondary" onClick={() => void run(reload)}>重新載入教室</button>:<p>載入教室中…</p>}
    </div> : visible.length ? <div className="rooms-list">
      {visible.map(room => <article className="room-row" data-phase={room.status} key={room.id}>
        <div className="room-identity"><h3>{room.title}</h3><span className="room-phase" data-phase={room.status}><i className="phase-dot" aria-hidden="true"/>{phaseNames[room.status]}</span></div>
        <small className="room-date">建立於<time dateTime={room.created_at}>{createdDate.format(new Date(room.created_at))}</time></small>
        <div className="room-actions">
          <button className={room.status === 'COMPLETED' ? 'room-results' : 'room-resume'} disabled={busy} onClick={() => openRoom(room)}>
            <Icon name={room.status === 'COMPLETED' ? 'chart' : 'play'}/>{room.status === 'COMPLETED' ? '查看結算' : '恢復主持'}
          </button>
          <button className="danger" disabled={busy} onClick={() => deleteRoom(room)}><Icon name="trash"/>刪除教室</button>
        </div>
      </article>)}
    </div> : <div className="rooms-empty"><Icon name={rooms.length?'search':'school'}/>
      <h3>{rooms.length?'沒有符合條件的教室':'尚未建立教室'}</h3>
      {rooms.length ? <button className="secondary" onClick={() => {setQuery(''); setFilter('all'); setPage(1); search.current?.focus();}}>清除篩選</button>
        : <p>點選「建立新教室」開始準備學習單與分組。</p>}
    </div>}
    {!!visible.length && <nav className="rooms-pager" aria-label="教室分頁">
      <button aria-label="上一頁" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}><Icon name="previous"/></button>
      <span aria-current="page" aria-label={'第 ' + currentPage + ' 頁，共 ' + pages + ' 頁'}>{currentPage}{pages > 1 && ' / ' + pages}</span>
      <button aria-label="下一頁" disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}><Icon name="next"/></button>
      <small>每頁顯示 {pageSize} 筆</small>
    </nav>}
    <dialog className="room-dialog" ref={dialog} aria-labelledby="create-room-heading" onCancel={event => {if(busy) event.preventDefault();}}>
      <form onSubmit={event => {
        event.preventDefault();
        const title = String(new FormData(event.currentTarget).get('title') ?? '').trim();
        if (!title) {setCreateError('請輸入活動名稱。'); return;}
        if (!canSwitch()) return;
        void run(async () => {
          try { await api('/sessions', {title}); }
          catch (error) {
            if ((error as {code?:string}).code === 'TEACHER_LOGIN_REQUIRED') throw error;
            setCreateError((error as Error).message); return;
          }
          dialog.current?.close();
          await enter();
        });
      }}>
        <h2 id="create-room-heading">建立教室</h2>
        <label>活動名稱<input name="title" autoFocus required maxLength={120} onChange={() => setCreateError('')}/></label>
        {createError && <p className="field-error" role="alert">{createError}</p>}
        <div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={() => dialog.current?.close()}>取消</button>
          <button className="create-room" disabled={busy}>{busy?'建立中…':'建立教室'}</button></div>
      </form>
    </dialog>
  </section>;
}
