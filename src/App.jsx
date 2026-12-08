import { useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, MessageSquare, Bell, Check, ChevronRight, Clock3, Crown, FileText, Home, Image as ImageIcon, LoaderCircle, LockKeyhole, LogOut, Pin, Receipt, Search, Settings, ShieldCheck, Trash2, Unlock, UserRound, Users, X, ZoomIn, Eye, EyeOff, Store, Menu } from 'lucide-react';
import { collection, deleteDoc, doc, getDoc, getDocs, getDocsFromCache, getDocsFromServer, increment, onSnapshot, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth, db, functions } from './firebase';
import FastImg from './FastImg';
import { receiptMap, removeEmailRecords, stripAdSecrets, usersWithEmails } from './privacy';
import { cleanOrphans, deleteUserLeftovers } from './orphans';
import { httpsCallable } from 'firebase/functions';
import AdPricing from './AdPricing';
import AdReviews from './AdReviews';
import ShopAdsBrowser from './ShopAds';
import BusinessPage from './Business';
import { DialogHost } from './dialog';
import { ExpiryChip, ExpiryModal, formatDateTime, getAdExpiry, toMillis, useNow } from './ExpiryEditor';



const normalizeEmail=email=>(email||'').trim().toLowerCase();
const ENV_ADMIN_EMAILS=`${import.meta.env.VITE_ADMIN_EMAILS||''},${import.meta.env.VITE_ADMIN_EMAIL||''}`;
const ADMIN_EMAILS=Array.from(new Set([
  'hobbyplus312@gmail.com',
  'smagilov91@gmail.com',
  ...ENV_ADMIN_EMAILS.split(',')
].map(normalizeEmail).filter(Boolean)));
const isAdminEmail=email=>ADMIN_EMAILS.includes(normalizeEmail(email));



const pages=[['dashboard','Башкы бет',Home],['ads','Жарнамалар',FileText],['business','Бизнес',Store],['reviews','Пикирлер',MessageSquare],['users','Колдонуучулар',Users],['violations','Эрежелер',AlertTriangle],['logs','Журнал',Clock3],['settings','Жөндөөлөр',Settings]];
const asDate=v=>{if(!v)return null;if(v?.toDate)return v.toDate();const d=new Date(typeof v==='number'?v:v?.seconds?v.seconds*1000:v);return isNaN(d)?null:d};
const toMs=v=>asDate(v)?.getTime?.()||Number(v)||0;
const ago=v=>{const d=asDate(v);if(!d)return 'азыр';const m=Math.max(0,Math.floor((Date.now()-d)/60000));return m<1?'азыр':m<60?`${m} мүн. мурун`:m<1440?`${Math.floor(m/60)} саат мурун`:`${Math.floor(m/1440)} күн мурун`};
const money=v=>v?`${Number(v).toLocaleString('ru-RU')} сом`:'Көрсөтүлгөн эмес';

const VIP_PRICE_PER_DAY=50;
const requestDays=v=>Math.max(0,Math.trunc(Number(v?.requestedDays||v?.vipDays||v?.durationDays||v?.days||0)));
const requestPayment=v=>{
  const days=requestDays(v);
  const explicit=Number(v?.totalPrice||v?.vipTotalCost||v?.amount||0);
  return explicit>0?explicit:days*VIP_PRICE_PER_DAY;

};

const titleOf=v=>v?.title||v?.adTitle||v?.name||v?.productName||'Жарнама';

const ownerOf=v=>v?.userName||v?.ownerName||v?.displayName||v?.authorName||v?.email||v?.userEmail||'Белгисиз';

const normalizeImage=x=>{if(!x)return '';if(typeof x==='string')return x;if(typeof x==='object')return x.url||x.uri||x.secure_url||x.imageUrl||x.downloadURL||'';return ''};

const imagesOf=v=>{const raw=[v?.images,v?.imageUrls,v?.photos,v?.photoUrls,v?.media,v?.gallery,v?.adImages,v?.bannerImages,v?.imageUrl,v?.image,v?.photoURL,v?.photo,v?.bannerImage,v?.coverImage,v?.thumbnail];const out=[];raw.forEach(value=>{(Array.isArray(value)?value:[value]).forEach(x=>{const url=normalizeImage(x);if(url&&!out.includes(url))out.push(url)})});return out};

const imageOf=v=>imagesOf(v)[0]||'';

function Logo({small=false,className=''}){return <div className={`logo ${small?'small':''} ${className}`.trim()}><img src="/tb-logo.svg" alt="ТБ — Токтогул Базар"/></div>}

function Badge({children,tone='purple'}){return <span className={`badge ${tone}`}>{children}</span>}

function Empty({text}){return <div className="empty"><FileText/><b>{text}</b><span>Азырынча көрсөтүлө турган маалымат жок</span></div>}

function Stat({icon:Icon,label,value,color}){return <article className="stat"><i className={color}><Icon/></i><div><span>{label}</span><strong>{value}</strong></div></article>}

const receiptOf=v=>v?.receiptUrl||v?.receiptImage||v?.receiptImageUrl||v?.paymentReceipt||v?.paymentReceiptUrl||v?.paymentReceiptImage||v?.checkUrl||v?.checkImage||v?.proofUrl||v?.paymentProof||v?.receipt||v?.receiptUri||v?.receiptURL||receiptMap[v?.id]||'';

const requestKind=v=>{
  if(v?.requestType==='normal_ad_extension') return {label:'Жарнаманы узартуу',tone:'green',icon:Clock3};

  if(v?._collection==='ads'&&v?.isPaidAd) return {label:`Акылуу жарнама${v?.paidAmount?` · ${v.paidAmount} сом`:''}`,tone:'orange',icon:Receipt};

  if(v?._collection==='ads'&&!v?.isVip&&!v?.isPromoted)

    return {label:'Кадимки жарнама',tone:'green',icon:FileText};



  const pinned=Boolean(

    v?.requestedPinned||

    v?.isPinned||

    v?.promotionType==='pinned'||

    v?.vipType==='pinned'||

    v?.type==='pinned'

  );

  if(pinned) return {label:'Закрепленный VIP',tone:'red',icon:Pin};



  // vip_ads / VIP Banner сурамдары VIP жарнама болуп көрүнүп калбашы үчүн.

  const rawType=`${v?.requestType||''} ${v?.type||''} ${v?.vipType||''} ${v?.promotionType||''} ${v?.adType||''} ${v?.kind||''}`.toLowerCase();

  const isBanner=

    v?._collection==='vip_ads'||

    /banner|баннер/.test(rawType)||

    Boolean(v?.bannerId||v?.bannerImage||v?.bannerImages||v?.bannerUrl||v?.vipLink||v?.link||v?.url);



  if(isBanner) return {label:'VIP баннер',tone:'orange',icon:Crown};

  return {label:'VIP жарнама',tone:'orange',icon:Crown};

};

function ImageViewer({images=[],startIndex=0,title='Сүрөт',onClose}){

  const[index,setIndex]=useState(startIndex);

  useEffect(()=>setIndex(startIndex),[startIndex]);

  useEffect(()=>{const key=e=>{if(e.key==='Escape')onClose();if(e.key==='ArrowRight')setIndex(i=>(i+1)%images.length);if(e.key==='ArrowLeft')setIndex(i=>(i-1+images.length)%images.length)};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[images.length,onClose]);

  if(!images.length)return null;

  return <div className="image-modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><div className="image-modal"><div className="image-modal-head"><div><ImageIcon/><span><b>{title}</b><small>{images.length>1?`${index+1} / ${images.length}`:'Толук өлчөмдө'}</small></span></div><button onClick={onClose} aria-label="Жабуу"><X/></button></div><div className="image-modal-body">{images.length>1&&<button className="gallery-arrow left" onClick={()=>setIndex(i=>(i-1+images.length)%images.length)}>‹</button>}<FastImg key={images[index]} w={1400} src={images[index]} alt={`${title} ${index+1}`}/>{images.length>1&&<button className="gallery-arrow right" onClick={()=>setIndex(i=>(i+1)%images.length)}>›</button>}</div>{images.length>1&&<div className="image-modal-thumbs">{images.map((src,i)=><button key={`${src}-${i}`} className={i===index?'active':''} onClick={()=>setIndex(i)}><FastImg src={src} alt=""/></button>)}</div>}</div></div>

}

function AdCard({ad,onApprove,onReject,onEditExpiry,expiry,now,busy=false}){

  const kind=requestKind(ad),KindIcon=kind.icon,receipt=receiptOf(ad),adImages=imagesOf(ad);

  const[viewer,setViewer]=useState(null);

  const openAdImage=index=>setViewer({images:adImages,index,title:'Жарнаманын сүрөтү'});

  const openReceipt=()=>setViewer({images:[receipt],index:0,title:'Төлөм чеги'});

  return <>

    <article className="ad-card request-card">

      <button type="button" className="ad-image ad-image-button" disabled={!adImages.length} onClick={()=>adImages.length&&openAdImage(0)}>{adImages.length?<><FastImg src={adImages[0]} alt="Жарнаманын сүрөтү"/><span className="image-zoom-hint"><ZoomIn/> Чоңойтуу</span>{adImages.length>1&&<em className="image-count"><ImageIcon/> {adImages.length}</em>}</>:<div className="ad-no-image"><ImageIcon/><span>Сүрөт жок</span></div>}</button>

      <div className="ad-info">

        <div className="row"><div className="request-badges"><Badge tone={kind.tone}><KindIcon size={13}/>{kind.label}</Badge>{kind.label!=='VIP баннер'&&(ad.categoryName||ad.category)&&<Badge>{ad.categoryName||ad.category}</Badge>}</div><span className="muted">{ago(ad.createdAt||ad.timestamp||ad.requestedAt)}</span></div>

        <h3>{titleOf(ad)}</h3><p>{ad.description||ad.desc||'Сүрөттөмө берилген эмес'}</p>

        {adImages.length>1&&<div className="mini-gallery">{adImages.slice(0,5).map((src,i)=><button key={`${src}-${i}`} onClick={()=>openAdImage(i)}><FastImg src={src} alt=""/>{i===4&&adImages.length>5?<span>+{adImages.length-5}</span>:null}</button>)}</div>}

        {ad._collection!=='vip_requests'&&expiry&&<ExpiryChip ad={ad} expiry={expiry} now={now} onEdit={()=>onEditExpiry?.(ad,expiry)}/>}<div className="request-details">{requestDays(ad)>0&&<span><b>Мөөнөт:</b> {requestDays(ad)} күн</span>}{requestPayment(ad)>0&&<span><b>Төлөм:</b> {money(requestPayment(ad))}</span>}</div>

        <div className="ad-meta"><b>{money(ad.price||ad.adPrice)}</b><span>{ownerOf(ad)}</span></div>

      </div>

      <div className="request-side">

        {(ad._collection==='vip_requests'||ad._collection==='vip_ads'||ad.isPaidAd)&&(receipt?<button type="button" className="receipt-card" onClick={openReceipt}><div className="receipt-thumb"><FastImg src={receipt} alt="Төлөм чеги"/><span><ZoomIn/>Чоңойтуу</span></div><div className="receipt-caption"><Receipt/><div><b>Төлөм чеги</b><small>Басып чоңойтуңуз</small></div></div></button>:<div className="receipt-empty"><Receipt/><b>Чек жок</b><small>Сүрөт келген эмес</small></div>)}

        <div className="ad-actions">{ad._pending&&<button className="approve" disabled={busy} onClick={()=>onApprove(ad)}>{busy?<LoaderCircle className="spin"/>:<Check/>}{busy?'Сакталууда…':'Уруксат'}</button>}<button className="reject" disabled={busy} onClick={()=>onReject(ad)}><Trash2/>{ad._collection==='vip_requests'?'Четке кагуу':'Өчүрүү'}</button></div>

      </div>

    </article>

    {viewer&&<ImageViewer images={viewer.images} startIndex={viewer.index} title={viewer.title} onClose={()=>setViewer(null)}/>} 

  </>

}

function Dashboard({users,ads,vipAds,pending,logs,setPage}){const blocked=users.filter(u=>u.status==='blocked').length;const today=new Date().toDateString();const newUsers=users.filter(u=>asDate(u.createdAt)?.toDateString()===today).length;const newAds=ads.filter(a=>asDate(a.createdAt||a.timestamp)?.toDateString()===today).length;return <><section className="dashboard-brand"><Logo className="dashboard-logo"/><div><span className="dashboard-kicker">ТОКТОГУЛ БАЗАР</span><h1>Башкаруу борбору</h1><p>Жарнамалар, колдонуучулар жана системанын бүгүнкү абалы бир жерде.</p></div></section><header className="page-title dashboard-title"><div><h1>Жалпы маалымат</h1><p className="subtitle">Системанын бүгүнкү абалы</p></div></header><section className="stats"><Stat icon={Users} label="Катталган аккаунттар" value={users.length} color="purple"/><Stat icon={FileText} label="Активдүү жарыялар" value={ads.filter(a=>a.status==='approved'||a.status==='active').length+vipAds.filter(a=>a.status==='active').length} color="violet"/><Stat icon={Clock3} label="Текшерүүдө" value={pending.length} color="orange"/><Stat icon={ShieldCheck} label="Блоктолгондор" value={blocked} color="red"/></section><section className="dashboard-middle"><div className="activity-card"><div className="activity-title">Бүгүнкү активдүүлүк</div><div className="activity-number"><strong>+{newUsers}</strong><small>жаңы колдонуучу</small></div><div className="activity-number"><strong>+{newAds}</strong><small>жаңы жарыя</small></div><svg viewBox="0 0 300 100" preserveAspectRatio="none"><path d="M0 78 C35 36,50 88,85 58 S135 65,160 38 S210 54,240 24 S270 35,300 8"/><circle cx="300" cy="8" r="5"/></svg></div><div className="quick-panel"><h2>Тез башкаруу</h2><button className="quick" onClick={()=>setPage('ads')}><i><FileText/></i><div><b>Жарнамаларды текшерүү</b><span>{pending.length} жарыя чечим күтүп турат</span></div><ChevronRight/></button><button className="quick warning" onClick={()=>setPage('violations')}><i><AlertTriangle/></i><div><b>Эреже бузуулар</b><span>{blocked} жаңы билдирүү</span></div><ChevronRight/></button><button className="quick" onClick={()=>setPage('users')}><i><Users/></i><div><b>Колдонуучулар</b><span>Издөө жана блоктоо</span></div><ChevronRight/></button></div></section><section className="recent"><div className="section-head"><h2>Акыркы аракеттер</h2><button onClick={()=>setPage('logs')}>Баарын көрүү <ChevronRight/></button></div><div className="list-card">{logs.slice(0,5).map(l=><div className="log" key={l.id}><i><Activity/></i><div><b>{l.message||l.action||'Аракет'}</b><span>{l.details||l.adminEmail||'Админ'}</span></div><time>{ago(l.createdAt)}</time></div>)}{!logs.length&&<Empty text="Аракеттер жок"/>}</div></section></>}

function AdsPage({ pending, normal, banners, approve, reject, onEditExpiry, ratingOf, busyId = null, globalSearch = '', allAds = [], deleteAd, writeLog, flash }) {
  const [tab, setTab] = useState('pending');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('newest');
  const now = useNow(30000);

  // Бизнес аккаунттардын жарнамалары өзүнчө — «Дүкөндөр» өтмөгүндө, дүкөн боюнча.
  const isShopAd = (ad) => ad.sellerType === 'business' || Boolean(ad.shopLevel);
  const isActiveVip = (ad) =>
    ad.promotionStatus === 'active' && toMs(ad.vipUntil || ad.expiresAt) > now;

  const sections = [
    { id: 'pending', label: 'Текшерүүдө', ads: pending },
    { id: 'normal', label: 'Кадимки', ads: normal.filter((ad) => !isActiveVip(ad) && !isShopAd(ad)) },
    { id: 'shops', label: 'Дүкөндөр', ads: allAds.filter((ad) => isShopAd(ad) && ad.status !== 'pending') },
    { id: 'vip', label: 'VIP жарыялар', ads: normal.filter(isActiveVip) },
    { id: 'banner', label: 'VIP баннерлер', ads: banners.filter((ad) => ad.status === 'active') },
  ];
  const selected = sections.find((section) => section.id === tab);
  const queryText = (search || globalSearch).trim().toLowerCase();
  const withExpiry = selected.ads.map((ad) => ({ ad, expiry: getAdExpiry(ad, ratingOf) }));
  const matched = withExpiry.filter(({ ad }) =>
    [titleOf(ad), ownerOf(ad), ad.categoryName || ad.category || ''].join(' ').toLowerCase().includes(queryText));
  const isExpired = ({ expiry }) => expiry.ms > 0 && expiry.ms <= now;
  const expiryTime = ({ expiry }) => expiry.ms || Number.MAX_SAFE_INTEGER;
  const filtered = sort === 'expiry'
    ? matched.sort((a, b) => expiryTime(a) - expiryTime(b))
    : sort === 'expired'
      ? matched.filter(isExpired)
      : matched.sort((a, b) => toMillis(b.ad.createdAt) - toMillis(a.ad.createdAt));
  const expiredCount = withExpiry.filter(isExpired).length;

  return (
    <>
      <header className="page-title"><div><h1>Жарнамалар</h1><p className="subtitle">Бардык жарыяларды башкаруу</p></div></header>
      <div className="toolbar">
        <div className="tabs" style={{ flexWrap: 'wrap' }}>
          {sections.map(({ id, label, ads }) => (
            <button key={id} className={tab === id ? 'active' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>
              {label} <em>{ads.length}</em>
            </button>
          ))}
        </div>
        <div className="toolbar-right">
          <div className="sort-pills" role="group" aria-label="Иреттөө">
            <button className={sort === 'newest' ? 'active' : ''} onClick={() => setSort('newest')}>Жаңылар</button>
            <button className={sort === 'expiry' ? 'active' : ''} onClick={() => setSort('expiry')}>Мөөнөтү жакын</button>
            <button className={sort === 'expired' ? 'active danger' : ''} onClick={() => setSort('expired')}>
              Бүткөндөр{expiredCount > 0 && <em>{expiredCount}</em>}
            </button>
          </div>
          <label className="search"><Search/><input placeholder="Жарнаманы издөө" value={search} onChange={(event) => setSearch(event.target.value)}/></label>
        </div>
      </div>
      {tab === 'shops' ? <ShopAdsBrowser ads={allAds} deleteAd={deleteAd} writeLog={writeLog} flash={flash} /> : <div className="ad-list">
        {filtered.map(({ ad, expiry }) => (
          <AdCard
            key={`${ad._collection}-${ad.id}`}
            ad={ad}
            expiry={expiry}
            now={now}
            onEditExpiry={onEditExpiry}
            onApprove={approve}
            onReject={reject}
            busy={busyId === `${ad._collection}-${ad.id}`}
          />
        ))}
        {!filtered.length && <Empty text={tab === 'banner' ? 'VIP баннер табылган жок' : 'Жарнама табылган жок'}/>}
      </div>}
    </>
  );
}

function UsersPage({users,onBlock,onUnblock,onDelete,freeLimits={},onToggleFree,globalSearch=''}){const[search,setSearch]=useState('');const q=(search||globalSearch).trim().toLowerCase();const filtered=users.filter(u=>`${u.name||u.displayName||''} ${u.email||''} ${u.phone||''}`.toLowerCase().includes(q));return <><header className="page-title"><div><h1>Колдонуучулар</h1><p className="subtitle">Аккаунттарды издөө, текшерүү жана башкаруу</p></div></header><label className="search wide"><Search/><input placeholder="Аты, почтасы же телефону менен издөө" value={search} onChange={e=>setSearch(e.target.value)}/></label><div className="table-card"><div className="table-head"><span>Колдонуучу</span><span>Рейтинг</span><span>Статус</span><span>Катталган</span><span>Аракет</span></div>{filtered.map(u=><div className="user-row" key={u.id}><div className="user"><div className="avatar">{imageOf(u)?<FastImg src={imageOf(u)} alt=""/>:<UserRound/>}</div><div><b>{u.name||u.displayName||'Аты жок'}</b><span>{u.email||u.phone||u.id}</span></div></div><b>{Number(u.rating||0).toFixed(1)}</b><div>{u.status==='blocked'?<Badge tone="red">Блоктолгон</Badge>:<Badge tone="green">Активдүү</Badge>}</div><span>{asDate(u.createdAt)?.toLocaleDateString('ky-KG')||'—'}</span><div className="user-actions"><button className={`outline mini ${freeLimits[u.id]===10?'green':''}`} title="Күнүнө 10 акысыз жарыя" onClick={()=>onToggleFree?.(u)}>{freeLimits[u.id]===10?<Check/>:<Crown/>}{freeLimits[u.id]===10?'10 акысыз':'10 акысыз берүү'}</button><button className={`outline mini ${u.status==='blocked'?'green':''}`} onClick={()=>u.status==='blocked'?onUnblock(u):onBlock(u)}>{u.status==='blocked'?<Unlock/>:<LockKeyhole/>}{u.status==='blocked'?'Блоктон чыгаруу':'Блоктоо'}</button><button className="outline mini danger" onClick={()=>onDelete(u)}><Trash2/>Өчүрүү</button></div></div>)}{!filtered.length&&<Empty text="Колдонуучу табылган жок"/>}</div></>}

function LogsPage({logs,title='Аракеттер журналы'}){return <><header className="page-title"><h1>{title}</h1></header><div className="list-card large">{logs.map(l=><div className="log" key={l.id}><i><Activity/></i><div><b>{l.message||l.action||'Аракет'}</b><span>{l.details||l.adminEmail||'Администратор'}</span></div><time>{ago(l.createdAt)}</time></div>)}{!logs.length&&<Empty text="Журнал бош"/>}</div></>}

function Modal({title,children,onClose}){return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><div className="modal"><h3>{title}</h3>{children}<button className="outline" onClick={onClose}>Жабуу</button></div></div>}

function ConfirmModal({title,text,confirmText='Ооба',cancelText='Жок',tone='danger',onConfirm,onClose}){return <div className="confirm-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><div className="confirm-modal" role="dialog" aria-modal="true"><div className={`confirm-icon ${tone}`}><AlertTriangle/></div><h3>{title}</h3><p>{text}</p><div className="confirm-actions"><button className="confirm-cancel" onClick={onClose}>{cancelText}</button><button className={`confirm-yes ${tone}`} onClick={onConfirm}>{confirmText}</button></div></div></div>}

function AdminApp({authUser}){const[page,setPage]=useState('dashboard'),[notice,setNotice]=useState(''),[error,setError]=useState(''),[globalSearch,setGlobalSearch]=useState('');const[ads,setAds]=useState([]),[vipAds,setVipAds]=useState([]),[requests,setRequests]=useState([]),[users,setUsers]=useState([]),[logs,setLogs]=useState([]),[reports,setReports]=useState([]);const[freeLimits,setFreeLimits]=useState({});const[blockTarget,setBlockTarget]=useState(null),[deleteTarget,setDeleteTarget]=useState(null),[userDeleteTarget,setUserDeleteTarget]=useState(null),[clearTarget,setClearTarget]=useState(null),[reason,setReason]=useState('Эрежени бузган'),[days,setDays]=useState(3),[busyId,setBusyId]=useState(null),[expiryTarget,setExpiryTarget]=useState(null),[menuOpen,setMenuOpen]=useState(false),[notificationPermission,setNotificationPermission]=useState(()=>typeof Notification==='undefined'?'unsupported':Notification.permission);

useEffect(()=>{
  let alive=true;
  const mapDocs=(snap,name)=>snap.docs.map(d=>({id:d.id,docId:d.id,_collection:name,...d.data()}));

  // Users / logs / reports do not need permanent realtime listeners.
  // Read local Firestore cache first; hit the server only when cache is empty/unavailable.
  // fresh=true: журнал менен арыздар ар дайым серверден окулат — башка түзмөктөн
  // жазылгандары да көрүнсүн жана тазалоодо эч нерсе калбасын.
  const loadOnce=async(name,setter,fresh=false)=>{
    try{
      let snap=null;
      if(fresh){try{snap=await getDocs(collection(db,name))}catch{}}
      if(!snap){try{snap=await getDocsFromCache(collection(db,name))}catch{}}
      if(!snap||snap.empty) snap=await getDocs(collection(db,name));
      if(alive) setter(mapDocs(snap,name));
    }catch(e){if(alive)setError(`Firebase: ${e.message}`)}
  };
  // Email жабык жыйнактан кошулат; ачык профилде калган email'дер көчүрүлүп, өчүрүлөт.
  loadOnce('users',list=>{setUsers(list);usersWithEmails(list,mapDocs).then(next=>{if(alive)setUsers(next)}).catch(e=>console.warn('Email migration:',e))});
  loadOnce('admin_logs',setLogs,true);
  loadOnce('reports',setReports,true);
  loadOnce('sellerPrivileges',list=>setFreeLimits(Object.fromEntries(list.map(x=>[x.id,Number(x.dailyFreeLimit)||1]))));

  // Keep only ad queues realtime, because these are the collections where the admin
  // actually needs new requests to appear without manually refreshing the page.
  let seen=new Set();
  const seenKey='tb_admin_seen_pending_notifications_v1';
  try{seen=new Set(JSON.parse(localStorage.getItem(seenKey)||'[]'))}catch{}
  const notifyChanges=(name,snap)=>{
    if(typeof Notification==='undefined'||Notification.permission!=='granted')return;
    snap.docChanges().forEach(change=>{
      if(change.type!=='added')return;
      const data=change.doc.data();
      const pendingItem=name==='ads'?(data.status==='pending'||!data.status):name==='vip_ads'?(data.status==='pending'||data.status==='pending_approval'||!data.status):data.status!=='approved';
      if(!pendingItem)return;
      const key=`${name}:${change.doc.id}`;
      if(seen.has(key))return;
      seen.add(key);
      try{
        const label=name==='ads'?'Жаңы жарнама келди':name==='vip_ads'?'Жаңы VIP баннер келди':'Жаңы VIP сурам келди';
        const n=new Notification(label,{body:`${titleOf(data)} · ${ownerOf(data)}`,icon:'/tb-logo.svg',tag:key});
        n.onclick=()=>{window.focus();setPage('ads');n.close()};
      }catch{}
    });
    try{localStorage.setItem(seenKey,JSON.stringify(Array.from(seen).slice(-300)))}catch{}
  };
  const bind=(name,setter)=>onSnapshot(collection(db,name),snap=>{
    setter(mapDocs(snap,name));
    notifyChanges(name,snap);
    setError('');
  },e=>setError(`Firebase: ${e.message}`));
  const stops=[bind('ads',setAds),bind('vip_ads',setVipAds),bind('vip_requests',setRequests),
    // Төлөм чектери жабык жыйнакта сакталат.
    onSnapshot(collection(db,'adReceipts'),snap=>{snap.docs.forEach(d=>{receiptMap[d.id]=d.data().url||''});if(alive)setReceiptsTick(t=>t+1)},e=>console.warn('Receipts:',e.message))];
  return()=>{alive=false;stops.forEach(stop=>stop())};
},[]);



const enableNotifications=async()=>{

  if(typeof Notification==='undefined'){flash('Бул браузер уведомлениени колдобойт');return}

  try{

    const permission=await Notification.requestPermission();

    setNotificationPermission(permission);

    flash(permission==='granted'?'Уведомление күйгүзүлдү':'Уведомление уруксаты берилген жок');

  }catch(e){flash(`Уведомление катасы: ${e.message}`)}

};





const pending=useMemo(()=>[

  ...ads.filter(a=>a.status==='pending'||!a.status).map(a=>({...a,_pending:true})),

  ...vipAds.filter(a=>a.status==='pending'||a.status==='pending_approval'||!a.status).map(a=>({...a,_pending:true})),

  ...requests.filter(r=>r.status!=='approved').map(r=>{

    // VIP request көбүнчө жарнаманын сүрөтүн өзүндө сактабайт.

    // adId аркылуу негизги ads документин таап, анын сүрөт/аталыш/баа маалыматтарын кошобуз.

    const linkId=r.adId||r.targetAdId||r.adDocId||r.vipAdId||r.bannerId||r.sourceAdId;

    const linkedAd=ads.find(a=>a.id===linkId)||vipAds.find(a=>a.id===linkId);

    const merged={...(linkedAd||{}),...r,id:r.id,docId:r.docId,_collection:'vip_requests',_pending:true,_linkedAdId:linkedAd?.id||linkId||null};

    // request документинде images: [] сыяктуу бош талаа болсо, негизги жарнаманын сүрөттөрүн жоготпойбуз.

    if(linkedAd&&imagesOf(merged).length===0){merged.images=linkedAd.images||linkedAd.imageUrls||linkedAd.photos||linkedAd.media||[];merged.imageUrl=linkedAd.imageUrl||linkedAd.image||linkedAd.bannerImage||''}

    return merged;

  })

],[ads,vipAds,requests]);

const normal=ads.filter(a=>a.status==='approved'||(a.status!=='pending'&&!a.isVip&&a.type!=='vip'));const sortedLogs=[...logs].sort((a,b)=>toMs(b.createdAt)-toMs(a.createdAt));const flash=s=>{setNotice(s);setTimeout(()=>setNotice(''),2800)};

const writeLog=async(action,details)=>{try{const ref=doc(collection(db,'admin_logs'));await setDoc(ref,{action,message:action,details,adminEmail:authUser?.email||ADMIN_EMAILS[0],createdAt:serverTimestamp()});setLogs(prev=>[{id:ref.id,docId:ref.id,_collection:'admin_logs',action,message:action,details,adminEmail:authUser?.email||ADMIN_EMAILS[0],createdAt:Date.now()},...prev])}catch{}};

const clearHistory=()=>setClearTarget('history');

const clearViolations=()=>setClearTarget('violations');

// Жыйнакты серверден толук окуп, бардык документин өчүрөт (кэштеги тизмеге ишенбейт).
const wipeCollection=async name=>{
  const snap=await getDocs(collection(db,name));
  await Promise.all(snap.docs.map(d=>deleteDoc(d.ref)));
};

const confirmClear=async()=>{

  const target=clearTarget;

  setClearTarget(null);

  try{

    if(target==='history'){

      await wipeCollection('admin_logs');
      setLogs([]);

      flash('Тарых толугу менен тазаланды');

    }else if(target==='violations'){

      await wipeCollection('reports');
      setReports([]);

      flash('Эреже бузуулар толугу менен тазаланды');

    }

  }catch(e){flash(`Тазалоодо ката: ${e.message}`)}

};

// ─── Firestore каталарын түшүнүктүү кылуу ───────────────────────────────
const explainError=e=>{
  const code=e?.code||'';
  if(code.includes('permission-denied'))return 'Firestore эрежеси бул аракетке уруксат бербей жатат (Rules). Админ email эрежеде бар экенин текшериңиз.';
  if(code.includes('unavailable'))return 'Интернет же Firebase жеткиликсиз. Кайра аракет кылыңыз.';
  if(code.includes('not-found'))return 'Документ табылган жок (мурда эле өчүрүлгөн болушу мүмкүн).';
  return e?.message||'Белгисиз ката';
};

// Маанилүү эмес кадамдар (журнал ж.б.) ката берсе да негизги аракетти токтотпойт.
const safe=async(label,fn)=>{try{return await fn()}catch(e){console.warn(label,e);return null}};

const DAY_MS=24*60*60*1000;
const AD_SUBCOLLECTIONS={ads:['viewers','rating_favorites','callers','whatsapp_users','reviews'],vip_ads:['viewers']};

// Жарнаманы түп-тамыры менен өчүрүү: подколлекциялар + тандалмалардагы көчүрмө + өзү.
// (Мобилдик колдонмодогу utils/adCleanup.ts менен бирдей логика.)
const deleteAdCompletely=async(collectionName,adId)=>{
  const adRef=doc(db,collectionName,adId);
  const refs=[];
  for(const sub of AD_SUBCOLLECTIONS[collectionName]||[]){
    const snap=await safe(`${collectionName}/${adId}/${sub}`,()=>getDocs(collection(adRef,sub)));
    snap?.docs.forEach(d=>{
      refs.push(d.ref);
      if(sub==='rating_favorites')refs.push(doc(db,'users',d.id,'favorites',adId));
    });
  }
  for(let i=0;i<refs.length;i+=400){
    const chunk=refs.slice(i,i+400);
    try{const b=writeBatch(db);chunk.forEach(r=>b.delete(r));await b.commit()}
    catch{await Promise.all(chunk.map(r=>deleteDoc(r).catch(()=>{})))}
  }
  await deleteDoc(doc(db,'adReceipts',adId)).catch(()=>{});
  await deleteDoc(adRef);
};

const approve=async item=>{
  const key=`${item._collection}-${item.id}`;
  if(busyId)return;
  setBusyId(key);
  try{
    const now=Date.now();

    // 1) Кадимки жарнама
    if(item._collection==='ads'){
      await updateDoc(doc(db,'ads',item.id),{status:'active',approvedAt:now,updatedAt:now});
      await safe('log',()=>writeLog('Жарнама кабыл алынды',titleOf(item)));
      flash('Жарнама жарыяланды');
      return;
    }

    // 2) Жаңы VIP баннер (мобилдик "Жарыя берүү → VIP" аркылуу келет)
    if(item._collection==='vip_ads'){
      const vipRef=doc(db,'vip_ads',item.id);
      const vipSnap=await getDoc(vipRef);
      if(!vipSnap.exists())throw new Error('VIP баннер табылган жок (өчүрүлгөн болушу мүмкүн)');
      const source=vipSnap.data();
      const daysN=requestDays(source)||requestDays(item);
      if(daysN<=0)throw new Error('VIP баннердин күн саны (vipDays) көрсөтүлгөн эмес');

      // Убакыт бекитилген учурдан башталат (күтүп турган күндөр күйүп кетпейт).
      const expiry=Math.max(toMs(source.expiresAt),now)+daysN*DAY_MS;
      await updateDoc(vipRef,{
        status:'active',
        isVip:true,
        expiresAt:expiry,
        approvedAt:now,
        updatedAt:now,
      });
      await safe('log',()=>writeLog('VIP баннер кабыл алынды',`${titleOf(item)} · ${daysN} күн`));
      flash(`VIP баннер ${daysN} күнгө жарыяланды`);
      return;
    }

    // 3) Узартуу / VIP'ке көтөрүү сурамы (Профиль → "VIP кылуу/узартуу")
    if(item._collection==='vip_requests'){
      const requestRef=doc(db,'vip_requests',item.id);
      const snap=await getDoc(requestRef);
      if(!snap.exists())throw new Error('Сурам табылган жок (мурда каралган болушу мүмкүн)');
      const req=snap.data();
      const targetId=req.adId||req.targetAdId||req.adDocId||req.vipAdId||req.bannerId||req.sourceAdId||item._linkedAdId;
      if(!targetId)throw new Error('Сурамда жарнаманын ID жок');
      const daysN=requestDays(req);
      if(daysN<=0)throw new Error('Узартуу мөөнөтү туура эмес');
      const added=daysN*DAY_MS;
      const isExtension=req.requestType==='normal_ad_extension';
      const isNormalAd=isExtension||req.requestType==='normal_ad_promotion'||req.sourceCollection==='ads';

      await runTransaction(db,async transaction=>{
        const pending=await transaction.get(requestRef);
        if(!pending.exists())throw new Error('Сурам мурда каралган');
        if(isNormalAd){
          const adRef=doc(db,'ads',targetId);
          const adSnap=await transaction.get(adRef);
          if(!adSnap.exists())throw new Error('Жарнама табылган жок (мөөнөтү бүтүп өчүп калган болушу мүмкүн)');
          const adData=adSnap.data();
          if(!isExtension&&req.requestedPinned){
            const pins=await getDocsFromServer(query(collection(db,'ads'),where('isPinned','==',true)));
            const checkedAt=Date.now();
            const occupied=pins.docs.filter(entry=>{
              if(entry.id===targetId)return false;
              const ad=entry.data();
              const vipEnd=toMs(ad.vipUntil??ad.expiresAt);
              const pinEnd=toMs(ad.pinnedUntil??ad.vipUntil??ad.expiresAt);
              const adEnd=toMs(ad.expiresAt)||vipEnd;
              return ad.promotionStatus==='active'&&Math.min(vipEnd,pinEnd,adEnd)>checkedAt;
            }).length;
            if(occupied>=3)throw new Error('Азыр башына бекитүүгө бош орун жок.');
          }
          const previousPinEnd=adData.isPinned?toMs(adData.pinnedUntil??adData.vipUntil??adData.expiresAt):0;
          const pinnedUntil=req.requestedPinned?Math.max(previousPinEnd,now)+added:Math.max(0,previousPinEnd);
          const isPinned=pinnedUntil>now;
          let expiresAt=getAdExpiry(adData).ms;
          if(!toMs(adData.expiresAt)&&adData.userId){
            const owner=await transaction.get(doc(db,'users',adData.userId));
            expiresAt=getAdExpiry(adData,()=>Math.min(10,Number(owner.data()?.profileRating)||0)).ms;
          }
          if(isExtension){
            transaction.update(adRef,{
              expiresAt:Math.max(expiresAt,now)+added,
              bumpedAt:now,
              updatedAt:now,
            });
          }else transaction.update(adRef,{
            promotionStatus:'active',
            isPromoted:true,
            isPinned,
            pinnedUntil,
            promotionType:isPinned?'pinned':'rotating',
            promotionStartedAt:toMs(adData.vipUntil)>now?(adData.promotionStartedAt||now):now,
            vipUntil:Math.max(toMs(adData.vipUntil),now)+added,
            expiresAt:Math.max(expiresAt,now)+added,
            updatedAt:now,
          });
        }else{
          const vipRef=doc(db,'vip_ads',targetId);
          const vipSnap=await transaction.get(vipRef);
          if(!vipSnap.exists())throw new Error('VIP баннер табылган жок (мөөнөтү бүтүп өчүп калган болушу мүмкүн)');
          const source=vipSnap.data();
          const expiresAt=getAdExpiry({...source,_collection:'vip_ads'}).ms;
          transaction.update(vipRef,{
            status:'active',
            isVip:true,
            expiresAt:Math.max(expiresAt,now)+added,
            vipDays:Math.max(0,Number(source.vipDays||0))+daysN,
            updatedAt:now,
          });
        }
        transaction.delete(requestRef);
      });

      const label=isExtension?'Жарнама узартылды':isNormalAd?(req.requestedPinned?'Закрепленный VIP берилди':'VIP жарнама берилди'):'VIP баннер узартылды';
      await safe('log',()=>writeLog(label,`${titleOf(item)} · +${daysN} күн`));
      flash(`${label}: +${daysN} күн`);
      return;
    }

    throw new Error(`Белгисиз түр: ${item._collection}`);
  }catch(e){
    console.error('Approve error:',e);
    flash(`Ката: ${explainError(e)}`);
  }finally{
    setBusyId(null);
  }
};

// Ар бир колдонуучунун рейтинги (мөөнөтү жазылбаган эски жарнамалардын мөөнөтүн эсептөө үчүн).
const ratingMap=useMemo(()=>new Map(users.map(u=>[u.id,Number(u.profileRating??0)||0])),[users]);
const ratingOf=uid=>ratingMap.get(uid)||0;

// Жарнаманын же VIP көтөрүүнүн мөөнөтүн мүнөткө чейин так өзгөртүү.
const saveExpiry=async({field,ms})=>{
  const target=expiryTarget;
  if(!target)return false;
  const{ad}=target;
  const now=Date.now();
  try{
    const ref=doc(db,ad._collection,ad.id);
    const snap=await getDoc(ref);
    if(!snap.exists())throw new Error('Жарнама табылган жок (өчүрүлгөн болушу мүмкүн)');
    const data=snap.data();
    const adExpiry=getAdExpiry({...data,_collection:ad._collection},ratingOf).ms;
    const vipUntil=toMillis(data.vipUntil);
    const patch={updatedAt:now,expiryEditedAt:now,expiryEditedBy:authUser?.email||''};

    if(field==='vipUntil'){
      patch.vipUntil=ms;
      if(ms>now){
        patch.promotionStatus='active';
        patch.isPromoted=true;
        // VIP жарнаманын өзүнөн узак боло албайт — керек болсо жарнаманы да узартабыз.
        if(ms>adExpiry)patch.expiresAt=ms;
      }else{
        patch.promotionStatus='expired';
        patch.isPromoted=false;
        patch.isPinned=false;
      }
    }else{
      patch.expiresAt=ms;
      if(vipUntil>ms)patch.vipUntil=ms;
    }

    await updateDoc(ref,patch);
    const label=field==='vipUntil'?'VIP мөөнөтү өзгөртүлдү':'Жарнаманын мөөнөтү өзгөртүлдү';
    await safe('log',()=>writeLog(label,`${titleOf(ad)} · ${formatDateTime(ms)}`));
    flash(`${label}: ${formatDateTime(ms)}`);
    return true;
  }catch(e){
    console.error('Expiry save error:',e);
    flash(`Ката: ${explainError(e)}`);
    return false;
  }
};

const reject=item=>setDeleteTarget(item);

const confirmDelete=async()=>{
  const item=deleteTarget;
  if(!item)return;
  setDeleteTarget(null);
  try{
    if(item._collection==='vip_requests'){
      // Сурам гана өчөт, негизги жарнамага тийбейбиз. Чек ImgBB'ден 7 күндө өзү өчөт.
      await deleteDoc(doc(db,'vip_requests',item.id));
      await safe('log',()=>writeLog('VIP суранычы четке кагылды',titleOf(item)));
      flash('Сурам четке кагылды');
      return;
    }
    await deleteAdCompletely(item._collection,item.id);
    await safe('log',()=>writeLog('Жарнама толук өчүрүлдү',titleOf(item)));
    flash('Жарнама толук өчүрүлдү');
  }catch(e){
    console.error('Delete error:',e);
    flash(`Ката: ${explainError(e)}`);
  }
};

// Жарнамалардагы купуя талаалар (email, сүрөт өчүрүү шилтемелери) автоматтык тазаланат.
useEffect(()=>{stripAdSecrets([...ads,...vipAds]).catch(e=>console.warn('Ad cleanup:',e))},[ads,vipAds]);

const[,setReceiptsTick]=useState(0);
// Өчүрүлгөн жарнамалардан калган ички жазуулар күнүнө бир жолу тазаланат.
useEffect(()=>{cleanOrphans().then(n=>{if(n)safe('log',()=>writeLog('Өчүрүлгөн жарнамалардын калдыктары тазаланды',`${n} жазуу`))}).catch(e=>console.warn('Orphan cleanup:',e.message))},[]);
const toggleFreeLimit=async u=>{const next=freeLimits[u.id]===10?1:10;try{await setDoc(doc(db,'sellerPrivileges',u.id),{dailyFreeLimit:next,updatedAt:serverTimestamp(),grantedBy:authUser?.email||''},{merge:true});setFreeLimits(prev=>({...prev,[u.id]:next}));await writeLog(next===10?'10 акысыз жарыя берилди':'Акысыз жарыя 1ге кайтарылды',u.email||u.name||u.id);flash(next===10?'Күнүнө 10 акысыз жарыя берилди':'Күнүнө 1 акысыз жарыяга кайтарылды')}catch(e){setError(`Firebase: ${e.message}`)}};
const block=async()=>{try{const blockedUntil=Date.now()+Number(days)*86400000;await setDoc(doc(db,'users',blockTarget.id),{status:'blocked',blockedUntil,blockReason:reason,warningCount:increment(1),updatedAt:serverTimestamp()},{merge:true});setUsers(prev=>prev.map(u=>u.id===blockTarget.id?{...u,status:'blocked',blockedUntil,blockReason:reason,warningCount:Number(u.warningCount||0)+1}:u));await safe('log',()=>writeLog('Колдонуучу блоктолду',`${blockTarget.displayName||blockTarget.name||blockTarget.email||blockTarget.id} · ${days} күн`));setBlockTarget(null);flash('Колдонуучу блоктолду')}catch(e){flash(`Ката: ${explainError(e)}`)}};const unblock=async u=>{try{await setDoc(doc(db,'users',u.id),{status:'active',blockedUntil:null,blockReason:null,updatedAt:serverTimestamp()},{merge:true});setUsers(prev=>prev.map(x=>x.id===u.id?{...x,status:'active',blockedUntil:null,blockReason:null}:x));await safe('log',()=>writeLog('Колдонуучу блоктон чыгарылды',u.displayName||u.name||u.email||u.id));flash('Колдонуучу блоктон чыгарылды')}catch(e){flash(`Ката: ${explainError(e)}`)}};

// Cloud Function иштебесе (Spark тарифинде функциялар жок) — Firestore'догу маалыматын
// панелдин өзү өчүрөт. Firebase Auth аккаунту гана калат (аны Console'дон өчүрүү керек).
const deleteUserDataFromClient=async uid=>{
  for(const name of ['ads','vip_ads']){
    const snap=await getDocs(query(collection(db,name),where('userId','==',uid)));
    for(const d of snap.docs)await deleteAdCompletely(name,d.id);
  }
  const reqs=await getDocs(query(collection(db,'vip_requests'),where('userId','==',uid)));
  await Promise.all(reqs.docs.map(d=>deleteDoc(d.ref)));
  const favs=await safe('favs',()=>getDocs(collection(db,'users',uid,'favorites')));
  if(favs)await Promise.all(favs.docs.map(d=>deleteDoc(d.ref).catch(()=>{})));
  // Пикирлери, дүкөнү, төлөмдөрү, күндүк эсеби, артыкчылыгы — эч нерсе калбайт.
  await deleteUserLeftovers(uid);
  await deleteDoc(doc(db,'users',uid));
};

// Кайтарат: true — өчтү; 'not-configured' — серверде ачкыч жок; false — ката.
const deleteAuthAccount=async uid=>{
  try{
    const token=await auth.currentUser?.getIdToken();
    const res=await fetch('/api/delete-user',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({uid})});
    const data=await res.json().catch(()=>({}));
    if(res.ok&&data.ok)return true;
    return data.error==='not-configured'?'not-configured':false;
  }catch(e){console.warn('Auth delete:',e);return false}
};

const confirmUserDelete=async()=>{
  const u=userDeleteTarget;
  if(!u)return;
  setUserDeleteTarget(null);
  const name=u.displayName||u.name||u.email||u.id;
  await removeEmailRecords(u.id,u.email);
  try{
    const deleteUserCompletely=httpsCallable(functions,'adminDeleteUserCompletely');
    await deleteUserCompletely({uid:u.id});
    await deleteUserLeftovers(u.id).catch(()=>{});
    setUsers(prev=>prev.filter(x=>x.id!==u.id));
    await safe('log',()=>writeLog('Колдонуучу толук өчүрүлдү',name));
    flash('Аккаунт Firebase Auth жана Firestore маалыматтары менен толук өчүрүлдү');
  }catch(fnError){
    const code=fnError?.code||'';
    // Функция деплой болбосо: functions/not-found, internal же unavailable келет.
    if(!/not-found|internal|unavailable|unimplemented/.test(code)){flash(`Ката: ${explainError(fnError)}`);return}
    try{
      await deleteUserDataFromClient(u.id);
      setUsers(prev=>prev.filter(x=>x.id!==u.id));
      // Firebase Authentication аккаунту серверден гана өчөт (api/delete-user — акысыз Vercel функциясы).
      const authDeleted=await deleteAuthAccount(u.id);
      await safe('log',()=>writeLog(authDeleted===true?'Колдонуучу толук өчүрүлдү':'Колдонуучунун маалыматтары өчүрүлдү',name));
      flash(authDeleted===true?'Аккаунт толук өчүрүлдү (кирүү аккаунту менен кошо)':authDeleted==='not-configured'?'Маалыматтары өчүрүлдү. Кирүү аккаунту калды: Vercel\'де FIREBASE_SERVICE_ACCOUNT жөндөлө элек.':'Маалыматтары өчүрүлдү, бирок кирүү аккаунту өчкөн жок. Firebase Console\'дон өчүрүңүз.');
    }catch(e){flash(`Колдонуучуну өчүрүүдө ката: ${explainError(e)}`)}
  }
};

return <div className="app">

  {menuOpen&&<div className="drawer-shade" onClick={()=>setMenuOpen(false)}/>}<aside className={menuOpen?'open':''}>

    <div className="brand">

      <Logo/><div><b>Токтогул Базар</b><span>Админ-панель</span></div><button className="mobile-close" aria-label="Менюну жабуу" onClick={()=>setMenuOpen(false)}><X/></button></div>

      <nav>{pages.map(([id,label,Icon])=><button key={id} className={page===id?'active':''} onClick={()=>{setPage(id);setGlobalSearch('');setMenuOpen(false);window.scrollTo(0,0)}}><Icon/>

      <span>{label}</span>{id==='ads'&&pending.length>0&&<em>{pending.length}</em>}</button>)}</nav><div className="admin">

        <div className="avatar"><UserRound/></div><div><b>Администратор</b><span>{authUser?.email}</span></div>

        <button className="logout-mini" title="Чыгуу" aria-label="Аккаунттан чыгуу" onClick={()=>signOut(auth)}><LogOut/></button></div></aside><section className="workspace"><div className="topbar"><button className="hamburger-btn" aria-label="Меню" onClick={()=>setMenuOpen(true)}><Menu/></button><div className="mobile-brand"><Logo small/><div><b>Админ-панель</b><span>Токтогул Базар</span></div></div><label className="top-search"><Search/><input placeholder="Жарнама же колдонуучу издөө" value={globalSearch} onChange={e=>setGlobalSearch(e.target.value)} onFocus={()=>page==='dashboard'&&setPage('ads')}/></label><div className="top-actions"><button className="icon" title={notificationPermission==='granted'?'Текшерүүдөгү жарыялар':'Уведомлениени күйгүзүү'} onClick={()=>notificationPermission==='granted'?setPage('ads'):enableNotifications()}><Bell/>{pending.length>0&&<i/>}</button><button className="avatar avatar-button" title="Жөндөөлөр" onClick={()=>setPage('settings')}><UserRound/></button><button className="mobile-header-logout mobile-header-settings" title="Жөндөөлөр" aria-label="Жөндөөлөр" onClick={()=>setPage('settings')}><Settings/></button></div></div><main>{error&&<div className="error firebase-error"><AlertTriangle/>{error}</div>}{page==='dashboard'&&<Dashboard users={users} ads={ads} vipAds={vipAds} pending={pending} logs={sortedLogs} setPage={setPage}/>} {page==='ads'&&<AdsPage pending={pending} normal={normal} banners={vipAds} approve={approve} reject={reject} onEditExpiry={(ad,expiry)=>setExpiryTarget({ad,expiry})} ratingOf={ratingOf} busyId={busyId} globalSearch={globalSearch} allAds={ads} deleteAd={deleteAdCompletely} writeLog={writeLog} flash={flash}/>} {page==='business'&&<BusinessPage writeLog={writeLog} flash={flash} ads={ads} deleteAd={deleteAdCompletely} users={users}/>}{page==='reviews'&&<AdReviews ads={ads} ConfirmModal={ConfirmModal}/>}{page==='users'&&<UsersPage users={users} freeLimits={freeLimits} onToggleFree={toggleFreeLimit} onBlock={setBlockTarget} onUnblock={unblock} onDelete={setUserDeleteTarget} globalSearch={globalSearch}/>} {page==='violations'&&<LogsPage title="Эреже бузуулар" logs={reports.length?reports:sortedLogs.filter(l=>/блок|өчүр|эреже/i.test(`${l.action} ${l.details}`))}/>} {page==='logs'&&<LogsPage logs={sortedLogs}/>} {page==='settings'&&<><header className="page-title"><div><h1>Жөндөөлөр</h1><p className="subtitle">Админ аккаунту жана система</p></div></header><div className="settings-grid"><AdPricing/><div className="settings-card"><ShieldCheck/><div><h3>Firebase байланыш</h3><p>reklamakg-73685</p><span>Firestore менен реалдуу убакытта байланышкан.</span></div></div><div className="settings-card"><UserRound/><div><h3>Администратор</h3><p>{authUser?.email}</p><span>Жөндөөлөр компьютерде сол менюдан жана профиль иконкасынан ачылат.</span></div></div><div className="settings-card cleanup-card"><Clock3/><div><h3>Тарыхты тазалоо</h3><p>{logs.length} жазуу</p><span>Администратордун аракеттер тарыхын толугу менен өчүрөт.</span><button className="cleanup-button" onClick={clearHistory}><Trash2/>Тарыхты толук тазалоо</button></div></div><div className="settings-card cleanup-card danger-cleanup"><AlertTriangle/><div><h3>Эреже бузууларды тазалоо</h3><p>{reports.length} жазуу</p><span>Эреже бузуу боюнча бардык жазууларды толугу менен өчүрөт.</span><button className="cleanup-button danger" onClick={clearViolations}><Trash2/>Эреже бузууларды толук тазалоо</button></div></div><div className="settings-card logout-settings-card"><LogOut/><div><h3>Аккаунттан чыгуу</h3><p>{authUser?.email}</p><span>Админ аккаунтунан коопсуз чыгуу.</span><button className="settings-logout-button" onClick={()=>signOut(auth)}><LogOut/>Аккаунттан чыгуу</button></div></div></div></>}</main></section><nav className="bottom-nav">{pages.filter(([id])=>id!=='settings').map(([id,label,Icon])=><button key={id} className={page===id?'active':''} onClick={()=>{setPage(id);setGlobalSearch('')}}><Icon/><span>{id==='logs'?'Тарых':label}</span>{id==='ads'&&pending.length>0&&<em>{pending.length}</em>}</button>)}</nav>{notice&&<div className="toast">{notice}</div>}<DialogHost/>{clearTarget&&<ConfirmModal

  title={clearTarget==='history'?'Тарыхты толук тазалайсызбы?':'Эреже бузууларды толук тазалайсызбы?'}

  text={clearTarget==='history'?`Бардык ${logs.length} аракет жазуусу өчүрүлөт. Бул аракетти артка кайтарууга болбойт.`:`Бардык ${reports.length} эреже бузуу жазуусу өчүрүлөт. Бул аракетти артка кайтарууга болбойт.`}

  confirmText="Ооба, тазалоо"

  cancelText="Жок"

  tone="danger"

  onConfirm={confirmClear}

  onClose={()=>setClearTarget(null)}

/>}{deleteTarget&&<ConfirmModal title={deleteTarget._collection==='vip_requests'?'Сурамды четке кагасызбы?':'Жарнаманы өчүрөсүзбү?'} text={deleteTarget._collection==='vip_requests'?`«${titleOf(deleteTarget)}» боюнча VIP сурамы өчүрүлөт жана төлөм чеги тазаланат. Негизги жарнама өчпөйт.`:`«${titleOf(deleteTarget)}» жарнамасы жана ага тиешелүү сүрөттөр тазаланат. Бул аракетти артка кайтарууга болбойт.`} confirmText={deleteTarget._collection==='vip_requests'?'Ооба, четке кагуу':'Ооба, өчүрүү'} cancelText="Жок" onConfirm={confirmDelete} onClose={()=>setDeleteTarget(null)}/>}{userDeleteTarget&&<ConfirmModal title="Колдонуучуну өчүрөсүзбү?" text={`«${userDeleteTarget.displayName||userDeleteTarget.name||userDeleteTarget.email||userDeleteTarget.id}» Firebase Authentication жана Firestore'догу ага тиешелүү маалыматтары менен толук өчүрүлөт. Бул аракетти артка кайтарууга болбойт.`} confirmText="Ооба, өчүрүү" cancelText="Жок" tone="danger" onConfirm={confirmUserDelete} onClose={()=>setUserDeleteTarget(null)}/>}{expiryTarget&&<ExpiryModal ad={expiryTarget.ad} expiry={expiryTarget.expiry} title={titleOf(expiryTarget.ad)} onSave={saveExpiry} onClose={()=>setExpiryTarget(null)}/>}{blockTarget&&<Modal title="Убактылуу блоктоо" onClose={()=>setBlockTarget(null)}><label>Мөөнөт<select value={days} onChange={e=>setDays(e.target.value)}><option value="1">1 күн</option><option value="3">3 күн</option><option value="7">7 күн</option><option value="30">30 күн</option></select></label><label>Себеби<textarea value={reason} onChange={e=>setReason(e.target.value)}/></label><button className="danger" onClick={block}><LockKeyhole/>Блоктоо</button></Modal>}</div>}



function LoginScreen(){

  const[email,setEmail]=useState(''),[password,setPassword]=useState(''),[showPassword,setShowPassword]=useState(false),[loading,setLoading]=useState(false),[message,setMessage]=useState('');

  const submit=async e=>{e.preventDefault();setMessage('');if(!isAdminEmail(email)){setMessage('Бул почта администратор катары катталган эмес.');return}try{setLoading(true);await signInWithEmailAndPassword(auth,normalizeEmail(email),password)}catch(err){const code=err?.code||'';setMessage(code.includes('invalid-credential')?'Почта же сырсөз туура эмес.':'Кирүүдө ката кетти. Интернетти жана Firebase Authentication бөлүмүн текшериңиз.')}finally{setLoading(false)}};

  return <div className="login-shell"><section className="login-brand"><div className="login-orb one"/><div className="login-orb two"/><Logo/><h1>Токтогул Базар</h1><p>Жарыяларды, колдонуучуларды жана эрежелерди бир жерден коопсуз башкарыңыз.</p><div className="login-feature"><ShieldCheck/><span>Firebase менен корголгон админ-панель</span></div></section><form className="login-card" onSubmit={submit}><div className="mobile-login-logo"><Logo/></div><Badge>АДМИН КИРҮҮ</Badge><h2>Кош келиңиз!</h2><p className="muted">Башкаруу панелине кирүү үчүн маалыматтарыңызды жазыңыз.</p>{message&&<div className="error"><AlertTriangle/>{message}</div>}<label>Электрондук почта<input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" placeholder="admin@gmail.com" required/></label><label>Сырсөз<div className="password-field"><input type={showPassword?'text':'password'} value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" placeholder="Сырсөзүңүз" required/><button type="button" className="password-toggle" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?'Сырсөздү жашыруу':'Сырсөздү көрсөтүү'} title={showPassword?'Сырсөздү жашыруу':'Сырсөздү көрсөтүү'}>{showPassword?<EyeOff/>:<Eye/>}</button></div></label><button className="primary" disabled={loading}>{loading?<><LoaderCircle className="spin"/> Кирип жатат...</>:<>Кирүү <ChevronRight/></>}</button><div className="admin-hint"><ShieldCheck/><span>{ADMIN_EMAILS.length} администраторго кирүүгө уруксат берилген</span></div></form></div>

}



export default function App(){

  const[user,setUser]=useState(null),[checking,setChecking]=useState(true);

  useEffect(()=>onAuthStateChanged(auth,current=>{setUser(current);setChecking(false)}),[]);

  if(checking)return <div className="loader"><Logo/><LoaderCircle className="spin"/><b>Админ-панель жүктөлүүдө...</b></div>;

  if(!user)return <LoginScreen/>;

  if(!isAdminEmail(user.email))return <div className="denied"><ShieldCheck/><h2>Кирүүгө уруксат жок</h2><p>Бул аккаунт администратор катары катталган эмес.</p><button className="primary" onClick={()=>signOut(auth)}>Башка аккаунт менен кирүү</button></div>;

  return <AdminApp authUser={user}/>;

}