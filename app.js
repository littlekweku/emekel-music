(() => {
"use strict";
const DB_NAME="emekel-music-db", DB_VERSION=3;
const AUDIO_TYPES=["audio/mpeg","audio/mp3","audio/wav","audio/x-wav","audio/flac","audio/aac","audio/mp4","audio/ogg","audio/opus","audio/webm"];
let db, songs=[], playlists=[], listeningHistory=[], currentSongId=null, currentUrl=null;
let currentPage="home", searchTerm="", shuffle=false, repeatMode="off", activeHistoryEntry=null, listenStart=null, songStarting=0, lastMediaPos=0, wakeLock=null, toastTimer;
const audio=document.getElementById("audio-player");
const $=id=>document.getElementById(id);
const safe=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const request=(r)=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
function openDB(){return new Promise((resolve,reject)=>{const r=indexedDB.open(DB_NAME,DB_VERSION);r.onupgradeneeded=()=>{const d=r.result;if(!d.objectStoreNames.contains("songs"))d.createObjectStore("songs",{keyPath:"id"});if(!d.objectStoreNames.contains("settings"))d.createObjectStore("settings",{keyPath:"key"});if(!d.objectStoreNames.contains("playlists"))d.createObjectStore("playlists",{keyPath:"id"});if(!d.objectStoreNames.contains("history"))d.createObjectStore("history",{keyPath:"id"});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
function tx(store,mode="readonly"){return db.transaction(store,mode).objectStore(store)}
function getAll(store){return request(tx(store).getAll())}
function put(store,value){return new Promise((resolve,reject)=>{const t=db.transaction(store,"readwrite");t.objectStore(store).put(value);t.oncomplete=()=>resolve();t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);});}
function remove(store,id){return new Promise((resolve,reject)=>{const t=db.transaction(store,"readwrite");t.objectStore(store).delete(id);t.oncomplete=resolve;t.onerror=()=>reject(t.error);});}
function clearStore(store){return new Promise((resolve,reject)=>{const t=db.transaction(store,"readwrite");t.objectStore(store).clear();t.oncomplete=resolve;t.onerror=()=>reject(t.error);});}
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2600);}
function fmtTime(n){if(!Number.isFinite(n)||n<0)return"0:00";return Math.floor(n/60)+":"+String(Math.floor(n%60)).padStart(2,"0");}
function fmtSize(n){return n<1048576?(n/1024).toFixed(0)+" KB":(n/1048576).toFixed(1)+" MB";}
function duration(song){return Number(song.duration)||0;}
function titleOf(s){return s.title||s.name.replace(/\.[^.]+$/,"");}
function byId(id){return songs.find(s=>s.id===id);}
async function reload(){[songs,playlists,listeningHistory]=await Promise.all([getAll("songs"),getAll("playlists"),getAll("history")]);songs.sort((a,b)=>b.addedAt-a.addedAt);listeningHistory.sort((a,b)=>b.playedAt-a.playedAt);}
async function importFiles(fileList){const files=[...fileList].filter(f=>f.type.startsWith("audio/")||/\.(mp3|wav|flac|aac|m4a|ogg|opus|webm)$/i.test(f.name));if(!files.length){toast("No supported audio files found.");return;}let added=0,full=false;for(const file of files){const duplicate=songs.some(s=>s.name===file.name&&s.size===file.size&&s.lastModified===file.lastModified);if(duplicate)continue;const song={id:crypto.randomUUID(),name:file.name,title:file.name.replace(/\.[^.]+$/,""),artist:"Unknown artist",album:"Unknown album",size:file.size,lastModified:file.lastModified,type:file.type,blob:file,addedAt:Date.now(),plays:0,duration:0};try{await put("songs",song);added++;}catch(e){full=true;break;}}await reload();setPage("library");toast(full?`Storage is full — ${added} imported. Free up space and try again.`:added?`${added} track${added===1?"":"s"} imported.`:"Those tracks are already in your library.");}
function songRows(items){if(!items.length)return'<div class="empty-state"><h3>No music here yet</h3><p>Import audio files from your device to start listening.</p><button class="button button-primary" id="empty-import">Import music</button></div>';return'<div class="song-list">'+items.map((s,i)=>`<div class="song-row" data-play="${s.id}"><span class="song-index">${String(i+1).padStart(2,"0")}</span><span class="song-info"><strong>${safe(titleOf(s))}</strong><small>${safe(s.artist||"Unknown artist")} · ${safe(s.album||"Unknown album")}</small></span><span class="song-duration">${fmtTime(duration(s))}</span><span class="row-actions"><button class="tiny-button" data-fav="${s.id}" title="Favourite">${s.favourite?"♥":"♡"}</button><button class="tiny-button" data-more="${s.id}" title="More options">•••</button></span></div>`).join("")+'</div>';}
function pageHeading(title,desc=""){return`<h1 class="page-heading">${title}</h1>${desc?`<p class="page-description">${desc}</p>`:""}`;}
function renderHome(){return`<div class="hero"><div><span class="eyebrow">YOUR MUSIC. YOUR SPACE.</span><h1>Listen to what<br>moves you.</h1><p>Your personal music library, right on your device. Import your tracks and enjoy them offline.</p><button class="button button-primary" id="start-listening">Start listening</button></div><img class="hero-mark" src="fingerprint-mark.png" alt="Emekel Music fingerprint"></div><div class="section-head"><h2>Recently added</h2><button class="button button-quiet" data-goto="library">View library</button></div>${songRows(songs.slice(0,8))}<div class="section-head"><h2>Your space</h2></div><div class="card-grid"><button class="feature-card" data-goto="favourites"><strong>Favourites</strong><small>Your saved tracks</small></button><button class="feature-card" data-goto="playlists"><strong>Playlists</strong><small>Collections made by you</small></button><button class="feature-card" data-goto="soundprint"><strong>Soundprint</strong><small>Your listening journey</small></button></div>`;}
function renderPage(){const root=$("page-content");let html="";if(currentPage==="home")html=renderHome();else if(currentPage==="library")html=pageHeading("Your library",`${songs.length} track${songs.length===1?"":"s"} stored on this device.`)+songRows(songs);else if(currentPage==="explore")html=pageHeading("Explore","Explore your own collection by browsing recently added tracks and your listening history.")+`<div class="section-head"><h2>Recently added</h2></div>${songRows(songs.slice(0,20))}<div class="section-head"><h2>Recently played</h2></div>${songRows(listeningHistory.map(h=>byId(h.songId)).filter(Boolean).slice(0,10))}`;else if(currentPage==="search")html=pageHeading("Search","Find tracks in your local music library.")+`<input class="search-input" id="search-box" placeholder="Search songs, artists, albums…" value="${safe(searchTerm)}" autocomplete="off"><div id="search-results" style="margin-top:20px">${songRows(searchSongs())}</div>`;else if(currentPage==="favourites")html=pageHeading("Favourites","The tracks you have saved.")+songRows(songs.filter(s=>s.favourite));else if(currentPage==="playlists")html=pageHeading("Playlists","Make collections from the music stored on this device.")+`<button class="button button-primary" id="create-playlist">＋ New playlist</button><div class="settings-list">${playlists.map(p=>`<div class="setting-card"><div><strong>${safe(p.name)}</strong><p>${p.songIds.length} tracks</p></div><div><button class="button" data-open-playlist="${p.id}">Open</button> <button class="button" data-delete-playlist="${p.id}">Delete</button></div></div>`).join("")||'<p class="page-description">You have not created a playlist yet.</p>'}</div><div id="playlist-detail"></div>`;else if(currentPage==="soundprint"){const total=totalListenedSeconds();const counts={};listeningHistory.forEach(h=>counts[h.songId]=(counts[h.songId]||0)+1);const top=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0];html=pageHeading("Soundprint","A record of the music you have spent time with.")+`<div class="card-grid"><div class="feature-card"><strong id="listening-total">${fmtListening(total)}</strong><small>Listening time recorded</small></div><div class="feature-card"><strong>${listeningHistory.length}</strong><small>Listening sessions</small></div><div class="feature-card"><strong>${songs.length}</strong><small>Tracks in your library</small></div></div><div class="section-head"><h2>Most played</h2></div>${top&&byId(top[0])?songRows([byId(top[0])]):'<p class="page-description">Your listening history will appear here.</p>'}<div class="section-head"><h2>Recently played</h2><button class="button" id="clear-history">Clear history</button></div>${songRows(listeningHistory.map(h=>byId(h.songId)).filter(Boolean).slice(0,15))}`;}else if(currentPage==="settings")html=pageHeading("Settings","Manage your offline library and device permissions.")+`<div class="settings-list"><div class="setting-card"><div><strong>Accent colour</strong><p>Choose the highlight colour used in the player.</p></div><select class="settings-select" id="accent-choice" style="width:150px"><option value="#d2b38a">Warm ivory</option><option value="#b9c9b1">Sage</option><option value="#c69b9b">Rose</option><option value="#9eb9cf">Blue</option></select></div><div class="setting-card"><div><strong>Notifications</strong><p>Only requested when you choose to enable them.</p><p id="notification-status"></p></div><button class="button" id="notification-permission">Enable / check</button></div><div class="setting-card"><div><strong>Persistent storage</strong><p>Ask the browser to protect your local music data from automatic storage cleanup.</p><p id="storage-status"></p></div><button class="button" id="storage-permission">Request</button></div><div class="setting-card"><div><strong>Clear listening history</strong><p>Remove listening records without deleting your music.</p></div><button class="button" id="clear-history-settings">Clear</button></div><div class="setting-card"><div><strong>Delete music library</strong><p>Permanently remove imported tracks and playlists from this app.</p></div><button class="button" id="clear-library">Delete library</button></div><div class="setting-card"><div><strong>Offline app</strong><p>App shell is cached for offline use after the first successful visit.</p><p id="offline-status"></p></div><span class="offline-dot"></span></div></div>`;root.innerHTML=html;$("top-title").textContent=currentPage.charAt(0).toUpperCase()+currentPage.slice(1);document.querySelectorAll("[data-page]").forEach(b=>b.classList.toggle("active",b.dataset.page===currentPage));bindPageActions();}
function searchSongs(){const q=searchTerm.trim().toLowerCase();return songs.filter(s=>!q||[s.name,s.title,s.artist,s.album].some(v=>String(v||"").toLowerCase().includes(q)));}
function bindPageActions(){const start=$("start-listening");if(start)start.onclick=()=>songs.length?playSong(songs[0].id):$("file-input").click();const empty=$("empty-import");if(empty)empty.onclick=()=>$("file-input").click();document.querySelectorAll("[data-play]").forEach(el=>el.onclick=e=>{if(e.target.closest("button"))return;playSong(el.dataset.play);});document.querySelectorAll("[data-fav]").forEach(b=>b.onclick=async e=>{e.stopPropagation();const s=byId(b.dataset.fav);s.favourite=!s.favourite;await put("songs",s);await reload();renderPage();});document.querySelectorAll("[data-more]").forEach(b=>b.onclick=e=>{e.stopPropagation();const s=byId(b.dataset.more);const name=prompt("Edit track title:",titleOf(s));if(name&&name.trim()){s.title=name.trim();put("songs",s).then(async()=>{await reload();renderPage();updatePlayer();updateMediaMetadata();});}});document.querySelectorAll("[data-goto]").forEach(b=>b.onclick=()=>setPage(b.dataset.goto));const search=$("search-box");if(search){search.oninput=()=>{searchTerm=search.value;$("search-results").innerHTML=songRows(searchSongs());bindSongRows();};}const create=$("create-playlist");if(create)create.onclick=async()=>{const name=prompt("Name your playlist:");if(name&&name.trim()){await put("playlists",{id:crypto.randomUUID(),name:name.trim(),songIds:[],createdAt:Date.now()});await reload();renderPage();}};document.querySelectorAll("[data-open-playlist]").forEach(b=>b.onclick=()=>openPlaylist(b.dataset.openPlaylist));document.querySelectorAll("[data-delete-playlist]").forEach(b=>b.onclick=async()=>{if(confirm("Delete this playlist?")){await remove("playlists",b.dataset.deletePlaylist);await reload();renderPage();}});const clear=$("clear-history")||$("clear-history-settings");if(clear)clear.onclick=clearHistory;const clearLib=$("clear-library");if(clearLib)clearLib.onclick=clearLibrary;const np=$("notification-permission");if(np)np.onclick=requestNotificationPermission;const sp=$("storage-permission");if(sp)sp.onclick=requestPersistentStorage;const accent=$("accent-choice");if(accent){accent.value=localStorage.getItem("emekel-accent")||"#d2b38a";accent.onchange=()=>{document.documentElement.style.setProperty("--accent",accent.value);localStorage.setItem("emekel-accent",accent.value);};refreshPermissionLabels();refreshOfflineStatus();}bindSongRows();}
function bindSongRows(){document.querySelectorAll("[data-play]").forEach(el=>el.onclick=e=>{if(e.target.closest("button"))return;playSong(el.dataset.play);});document.querySelectorAll("[data-fav]").forEach(b=>b.onclick=async e=>{e.stopPropagation();const s=byId(b.dataset.fav);s.favourite=!s.favourite;await put("songs",s);await reload();renderPage();});}
async function openPlaylist(id){const p=playlists.find(x=>x.id===id);if(!p)return;const box=$("playlist-detail");box.innerHTML=`<div class="section-head"><h2>${safe(p.name)}</h2><button class="button" id="add-playlist-song">Add track</button></div>${songRows(p.songIds.map(byId).filter(Boolean))}`;bindSongRows();$("add-playlist-song").onclick=async()=>{if(!songs.length)return toast("Import music first.");const list=songs.map((s,i)=>`${i+1}. ${titleOf(s)}`).join("\n");const n=Number(prompt("Enter the track number to add:\n"+list));if(n>0&&songs[n-1]){p.songIds.push(songs[n-1].id);await put("playlists",p);await reload();openPlaylist(id);}};}
async function clearHistory(){if(!confirm("Clear all listening history?"))return;commitListening(false);activeHistoryEntry=null;await clearStore("history");await reload();if(!audio.paused)await ensureHistoryEntry();renderPage();toast("Listening history cleared.");}
async function clearLibrary(){if(!confirm("Delete all imported music and playlists from Emekel Music? This cannot be undone."))return;audio.pause();audio.removeAttribute("src");audio.load();await clearStore("songs");await clearStore("playlists");await reload();currentSongId=null;updatePlayer();updateMediaMetadata();syncMediaState();renderPage();toast("Library deleted.");}
async function setPage(page){currentPage=page;renderPage();if(page==="search")$("search-box")?.focus();history.replaceState({page},"","#"+page);}
function updatePlayer(){const s=byId(currentSongId);$("mini-title").textContent=s?titleOf(s):"Nothing playing";$("mini-artist").textContent=s?(s.artist||"Unknown artist"):"Choose a song to begin";$("full-title").textContent=s?titleOf(s):"Nothing playing";$("full-artist").textContent=s?(s.artist||"Unknown artist"):"Choose a song to begin";const playIcon=audio.paused?"play":"pause";$("play-pause").innerHTML=`<svg class="play-icon"><use href="./ui-icons.svg#${playIcon}"/></svg>`;$("full-play").innerHTML=`<svg class="play-icon"><use href="./ui-icons.svg#${playIcon}"/></svg>`;}
async function playSong(id){const s=byId(id);if(!s)return;commitListening(true);let started=false;if(currentSongId!==id){audio.pause();if(currentUrl)URL.revokeObjectURL(currentUrl);currentUrl=URL.createObjectURL(s.blob);audio.src=currentUrl;currentSongId=id;activeHistoryEntry=null;updateMediaMetadata();}songStarting++;try{await audio.play();s.plays=(s.plays||0)+1;await put("songs",s);activeHistoryEntry={id:crypto.randomUUID(),songId:id,playedAt:Date.now(),listenedSeconds:0};started=true;startListening();await put("history",activeHistoryEntry);await reload();updatePlayer();updateMediaMetadata();syncMediaState();syncMediaPosition();if(currentPage==="soundprint")renderPage();requestWakeLock();}catch(e){if(!started)listenStart=null;if(e&&e.name==="AbortError")return;toast("This audio format may not be supported by your browser.");}finally{songStarting--;}}
function next(){if(!songs.length)return;let i=songs.findIndex(s=>s.id===currentSongId);let target;if(shuffle&&songs.length>1){const choices=songs.filter(s=>s.id!==currentSongId);target=choices[Math.floor(Math.random()*choices.length)];}else target=songs[(i+1+ songs.length)%songs.length];if(target)playSong(target.id);}
function previous(){if(audio.currentTime>3){audio.currentTime=0;return;}let i=songs.findIndex(s=>s.id===currentSongId);const target=songs[(i-1+songs.length)%songs.length];if(target)playSong(target.id);}
function togglePlay(){if(!currentSongId){if(songs[0])playSong(songs[0].id);else $("file-input").click();}else if(audio.paused)audio.play().catch(()=>{});else audio.pause();}
function toggleShuffle(){shuffle=!shuffle;$("full-shuffle")?.classList.toggle("active",shuffle);toast(shuffle?"Shuffle on":"Shuffle off");}
function toggleRepeat(){repeatMode=repeatMode==="off"?"all":repeatMode==="all"?"one":"off";$("full-repeat")?.classList.toggle("active",repeatMode!=="off");$("full-repeat").title="Repeat: "+repeatMode;toast("Repeat "+repeatMode);}
function syncTimeline(){const d=audio.duration||0,t=audio.currentTime||0,v=d?t/d*1000:0;const seek=$("full-seek");if(seek){seek.value=v;seek.style.setProperty("--seek",v/10+"%");}$("full-current").textContent=fmtTime(t);$("full-duration").textContent=fmtTime(d);listeningTick();}
function connectPlayer(){["play-pause","full-play"].forEach(id=>$(id).onclick=togglePlay);$("full-previous").onclick=previous;$("full-next").onclick=next;$("full-shuffle").onclick=toggleShuffle;$("full-repeat").onclick=toggleRepeat;$("full-seek").oninput=e=>{if(audio.duration)audio.currentTime=Number(e.target.value)/1000*audio.duration;e.target.style.setProperty("--seek",Number(e.target.value)/10+"%");};$("open-full-player").onclick=()=>$("full-player").classList.remove("hidden");$("close-full-player").onclick=()=>$("full-player").classList.add("hidden");audio.volume=.8;audio.onplay=()=>{updatePlayer();syncMediaState();};audio.onplaying=()=>{startListening();syncMediaState();syncMediaPosition();};audio.onpause=()=>{updatePlayer();releaseWakeLock();if(audio.paused)commitListening(true);syncMediaState();syncMediaPosition();};audio.onseeked=syncMediaPosition;audio.ontimeupdate=syncTimeline;audio.onloadedmetadata=()=>{const s=byId(currentSongId);if(s){s.duration=audio.duration;put("songs",s);}syncTimeline();syncMediaPosition();};audio.onended=()=>{commitListening(true);syncMediaState();if(repeatMode==="one"){audio.currentTime=0;audio.play();}else if(repeatMode==="all"||shuffle||songs.findIndex(s=>s.id===currentSongId)<songs.length-1)next();else updatePlayer();};}
async function requestWakeLock(){if(!("wakeLock"in navigator)||audio.paused)return;try{wakeLock=await navigator.wakeLock.request("screen");}catch(e){}}
async function releaseWakeLock(){try{await wakeLock?.release();}catch(e){}wakeLock=null;}
async function requestNotificationPermission(){if(!("Notification"in window)){toast("Notifications are not supported here.");return;}const result=await Notification.requestPermission();await saveSetting("notifications",result);refreshPermissionLabels();toast("Notification permission: "+result);}
async function requestPersistentStorage(){if(!navigator.storage?.persist){toast("Persistent storage is not supported by this browser.");return;}const granted=await navigator.storage.persist();await saveSetting("persistentStorage",granted?"granted":"denied");refreshPermissionLabels();toast(granted?"Persistent storage granted.":"Browser did not grant persistent storage.");}
async function saveSetting(key,value){await put("settings",{key,value});}
async function refreshPermissionLabels(){const n=$("notification-status"),s=$("storage-status");if(n){const pref=await request(tx("settings").get("notifications"));n.textContent="Browser: "+(window.Notification?Notification.permission:"unsupported")+(pref?" · App preference: "+pref.value:"");}if(s){const persisted=navigator.storage?.persisted?await navigator.storage.persisted():false;s.textContent=persisted?"Storage protection is active.":"Storage protection has not been confirmed.";}}
function bindNavigation(){document.querySelectorAll("[data-page]").forEach(b=>b.onclick=()=>setPage(b.dataset.page));}
function registerSW(){if("serviceWorker"in navigator&&location.protocol!=="file:")navigator.serviceWorker.register("./sw.js").catch(()=>{});}
/* ================= ADDED: listening-time tracking =================
   Counts real playback time (pauses, seeks and repeat loops are handled) and saves it
   every 10 seconds, on pause, on track change and when the app is hidden or closed. */
function pendingSeconds(){return listenStart===null?0:Math.max(0,(performance.now()-listenStart)/1000);}
async function ensureHistoryEntry(){
  if(activeHistoryEntry||songStarting>0||!currentSongId)return;
  const entry=activeHistoryEntry={id:crypto.randomUUID(),songId:currentSongId,playedAt:Date.now(),listenedSeconds:0};
  try{await put("history",entry);await reload();if(currentPage==="soundprint")renderPage();}catch(e){}
}
function startListening(){
  if(audio.paused)return;
  ensureHistoryEntry();
  if(listenStart===null)listenStart=performance.now();
}
function commitListening(stop){
  if(listenStart===null)return;
  const entry=activeHistoryEntry;
  if(!entry){if(stop)listenStart=null;return;}
  const now=performance.now();
  entry.listenedSeconds=(entry.listenedSeconds||0)+Math.max(0,(now-listenStart)/1000);
  listenStart=stop||audio.paused?null:now;
  put("history",entry).catch(()=>{});
}
function totalListenedSeconds(){
  let total=0;
  for(const h of listeningHistory)if(!activeHistoryEntry||h.id!==activeHistoryEntry.id)total+=h.listenedSeconds||0;
  if(activeHistoryEntry)total+=(activeHistoryEntry.listenedSeconds||0)+pendingSeconds();
  return total;
}
function fmtListening(sec){
  sec=Math.floor(Math.max(0,sec));
  const d=Math.floor(sec/86400),h=Math.floor(sec%86400/3600),m=Math.floor(sec%3600/60);
  return `${d}d ${h}h ${m}m ${sec%60}s`;
}
function listeningTick(){
  if(pendingSeconds()>=10)commitListening(false);
  const el=$("listening-total");if(el)el.textContent=fmtListening(totalListenedSeconds());
  const now=performance.now();if(now-lastMediaPos>10000){lastMediaPos=now;syncMediaPosition();}
}

/* ================= ADDED: notification / lock-screen player (Media Session) =================
   The browser shows previous, play/pause, next and a seek bar there. Web apps cannot add
   shuffle or repeat buttons to it: the Media Session API has no such actions. */
function updateMediaMetadata(){
  if(!("mediaSession"in navigator)||typeof MediaMetadata==="undefined")return;
  try{
    const s=byId(currentSongId);
    navigator.mediaSession.metadata=s?new MediaMetadata({title:titleOf(s),artist:s.artist||"Unknown artist",album:s.album||"Emekel Music",artwork:[{src:"icon-512-maskable.png",sizes:"512x512",type:"image/png"},{src:"icon-192.png",sizes:"192x192",type:"image/png"}]}):null;
  }catch(e){}
}
function syncMediaState(){if("mediaSession"in navigator)navigator.mediaSession.playbackState=!currentSongId?"none":audio.paused?"paused":"playing";}
function syncMediaPosition(){
  if(!("mediaSession"in navigator)||!navigator.mediaSession.setPositionState)return;
  const d=audio.duration;if(!Number.isFinite(d)||d<=0)return;
  try{navigator.mediaSession.setPositionState({duration:d,playbackRate:audio.playbackRate||1,position:Math.min(Math.max(audio.currentTime||0,0),d)});}catch(e){}
}
function setupMediaSession(){
  if(!("mediaSession"in navigator))return;
  const on=(action,handler)=>{try{navigator.mediaSession.setActionHandler(action,handler);}catch(e){}};
  on("play",()=>{if(!currentSongId)togglePlay();else audio.play().catch(()=>{});});
  on("pause",()=>audio.pause());
  on("previoustrack",previous);
  on("nexttrack",next);
  on("seekto",d=>{if(!audio.duration)return;const t=Math.min(Math.max(Number(d.seekTime)||0,0),audio.duration);if(d.fastSeek&&audio.fastSeek)audio.fastSeek(t);else audio.currentTime=t;syncMediaPosition();});
}

/* ================= ADDED: offline support (page side) =================
   sw.js saves the app; this part checks that everything really is saved, shows the status
   in Settings and tells you when the connection drops or comes back. */
let offlineInfo={state:"checking"};
function offlineText(){
  const away=navigator.onLine?"":" You're offline right now.";
  switch(offlineInfo.state){
    case"ready":return"Ready — the app opens and plays your music with no internet."+away;
    case"partial":return"Almost ready — open the app once while online to finish saving."+away;
    case"unsupported":return"Not available here. Offline mode needs HTTPS or localhost, not a file.";
    case"error":return"Offline mode isn't active yet. Reload the app once while online."+away;
    default:return"Checking offline files…"+away;
  }
}
function refreshOfflineStatus(){
  const el=$("offline-status");if(el)el.textContent=offlineText();
  const dot=document.querySelector(".offline-dot");if(dot)dot.style.background=offlineInfo.state==="ready"?"":"#d9a441";
}
function askServiceWorker(message,timeout=12000){
  return new Promise(resolve=>{
    if(!("serviceWorker"in navigator)){resolve(null);return;}
    const timer=setTimeout(()=>resolve(null),timeout);
    navigator.serviceWorker.ready.then(reg=>{
      const worker=reg.active||navigator.serviceWorker.controller;
      if(!worker){clearTimeout(timer);resolve(null);return;}
      const channel=new MessageChannel();
      channel.port1.onmessage=e=>{clearTimeout(timer);resolve(e.data);};
      worker.postMessage(message,[channel.port2]);
    }).catch(()=>{clearTimeout(timer);resolve(null);});
  });
}
function pageAssetUrls(){
  const urls=new Set([location.href.split("#")[0]]);
  const add=u=>{try{const x=new URL(u,location.href);if(x.origin===location.origin&&/^https?:$/.test(x.protocol))urls.add(x.href.split("#")[0]);}catch(e){}};
  performance.getEntriesByType("resource").forEach(e=>add(e.name));
  document.querySelectorAll("link[href],script[src],img[src]").forEach(el=>add(el.href||el.src));
  return [...urls];
}
async function checkOffline(attempt=0,quiet=false){
  if(!("serviceWorker"in navigator)||location.protocol==="file:"){offlineInfo={state:"unsupported"};refreshOfflineStatus();return;}
  const reply=await askServiceWorker({type:"CACHE_URLS",urls:pageAssetUrls()});
  if(!reply){
    const reg=await navigator.serviceWorker.getRegistration().catch(()=>null);
    offlineInfo={state:reg&&(reg.installing||reg.waiting||reg.active)?"checking":"error"};
    refreshOfflineStatus();
    if(offlineInfo.state==="checking"&&attempt<6)setTimeout(()=>checkOffline(attempt+1,quiet),8000);
    return;
  }
  offlineInfo=reply.ready?{state:"ready",version:reply.version}:{state:"partial",missing:reply.missing};
  refreshOfflineStatus();
  if(reply.ready){
    try{if(localStorage.getItem("emekel-offline-ready")!==reply.version){localStorage.setItem("emekel-offline-ready",reply.version);if(!quiet)toast("Ready to use offline.");}}catch(e){}
  }
}
function setupOffline(){
  const firstCheck=()=>setTimeout(checkOffline,1500); // a moment after load, so every file the page loaded is known
  if(document.readyState==="complete")firstCheck();else window.addEventListener("load",firstCheck);
  window.addEventListener("online",()=>{toast("Back online.");refreshOfflineStatus();checkOffline();});
  window.addEventListener("offline",()=>{toast("You're offline — your music still works.");refreshOfflineStatus();});
  if("serviceWorker"in navigator){
    let hadController=!!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange",()=>{
      if(hadController){toast("App updated — reload to use the latest version.");checkOffline(0,true);}else checkOffline();
      hadController=true;
    });
  }
}

async function init(){db=await openDB();await reload();const accent=localStorage.getItem("emekel-accent");if(accent)document.documentElement.style.setProperty("--accent",accent);bindNavigation();connectPlayer();setupMediaSession();
$("settings-menu-toggle").onclick=()=>{const m=$("settings-menu");m.classList.toggle("hidden");$("settings-menu-toggle").setAttribute("aria-expanded",String(!m.classList.contains("hidden")));};
$("open-settings").onclick=()=>{$("settings-menu").classList.add("hidden");setPage("settings");};
$("menu-import-folder").onclick=()=>{$("settings-menu").classList.add("hidden");$("folder-input").click();};
$("menu-about").onclick=()=>{$("settings-menu").classList.add("hidden");toast("Emekel Music · Your music, on your device.");};
document.addEventListener("click",e=>{if(!e.target.closest(".settings-menu-wrap"))$("settings-menu")?.classList.add("hidden");});
$("import-button").onclick=()=>$("file-input").click();$("file-input").onchange=e=>{importFiles(e.target.files);e.target.value="";};$("folder-input").onchange=e=>{importFiles(e.target.files);e.target.value="";};$("import-button").addEventListener("contextmenu",e=>{e.preventDefault();$("folder-input").click();});const hash=location.hash.slice(1);setPage(["home","explore","search","library","playlists","favourites","soundprint","settings"].includes(hash)?hash:"home");registerSW();setupOffline();if("launchQueue"in window&&"files"in LaunchParams.prototype){launchQueue.setConsumer(async params=>{for(const handle of params.files){const file=await handle.getFile();await importFiles([file]);}});}document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&!audio.paused)requestWakeLock();});window.addEventListener("beforeunload",()=>{commitListening(false);if(currentUrl)URL.revokeObjectURL(currentUrl);});document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")commitListening(false);});window.addEventListener("pagehide",()=>commitListening(false));document.addEventListener("keydown",e=>{if(["INPUT","TEXTAREA","SELECT"].includes(document.activeElement.tagName))return;if(e.code==="Space"){e.preventDefault();togglePlay();}if(e.code==="ArrowRight"&&currentSongId)audio.currentTime=Math.min(audio.duration||0,audio.currentTime+5);if(e.code==="ArrowLeft"&&currentSongId)audio.currentTime=Math.max(0,audio.currentTime-5);});}
init().catch(e=>{console.error(e);toast("Could not open your music library. Please reload the app.");});
})();
