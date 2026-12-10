import React,{useCallback,useEffect,useState} from 'react';
import PracticeTests from './PracticeTests.jsx';
import Flashcards from './Flashcards.jsx';

const ACCEPT=['image/png','image/jpeg','image/webp','application/pdf'];
const MAX_BYTES=10*1024*1024;
export default function StudyHub({db,member,session}){
 const [activeTab,setActiveTab]=useState(()=>{try{const t=sessionStorage.getItem('averi:hub-section:'+session.user.id);return ['notes','guides','flashcards','quizzes'].includes(t)?t:'notes'}catch{return 'notes'}});
 const [classes,setClasses]=useState([]),[folders,setFolders]=useState([]),[materials,setMaterials]=useState([]);
 const [selected,setSelected]=useState(()=>{try{return sessionStorage.getItem('averi:hub-class:'+session.user.id)||''}catch{return ''}}),[folder,setFolder]=useState(()=>{try{return sessionStorage.getItem('averi:hub-folder:'+session.user.id)||''}catch{return ''}}),[newClass,setNewClass]=useState(''),[newFolder,setNewFolder]=useState('');
 const [title,setTitle]=useState(''),[body,setBody]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [guideIds,setGuideIds]=useState([]),[guide,setGuide]=useState(''),[generating,setGenerating]=useState(false),[guides,setGuides]=useState([]),[activeGuide,setActiveGuide]=useState(''),[guideExpanded,setGuideExpanded]=useState(false);
 const canEdit=['admin','parent','student'].includes(member.role),family=member.family_id,uid=session.user.id;
 const refresh=useCallback(async()=>{
  const [a,b,c]=await Promise.all(['study_classes','study_folders','study_materials'].map(t=>db.from(t).select('*').eq('family_id',family).order('created_at',{ascending:false})));
  const failure=[a,b,c].find(x=>x.error);if(failure){setError(failure.error.message);return}
  setClasses(a.data||[]);setFolders(b.data||[]);setMaterials(c.data||[]);
 },[db,family]);
 useEffect(()=>{refresh()},[refresh]);
 useEffect(()=>{try{sessionStorage.setItem('averi:hub-section:'+uid,activeTab);sessionStorage.setItem('averi:hub-class:'+uid,selected);sessionStorage.setItem('averi:hub-folder:'+uid,folder)}catch{}},[uid,activeTab,selected,folder]);
 useEffect(()=>{if(classes.length&&selected&&!classes.some(c=>c.id===selected)){setSelected('');setFolder('')}},[classes,selected]);
 useEffect(()=>{if(folder&&folders.length&&!folders.some(f=>f.id===folder&&f.class_id===selected))setFolder('')},[folders,folder,selected]);
 const refreshGuides=useCallback(async()=>{if(!selected){setGuides([]);return}const {data,error}=await db.from('study_guides').select('*').eq('family_id',family).eq('class_id',selected).order('created_at',{ascending:false});if(error)setError(error.message);else setGuides(data||[])},[db,family,selected]);
 useEffect(()=>{refreshGuides()},[refreshGuides]);
 const fail=e=>{setError(e.message||String(e));setMessage('')};
 async function addClass(e){e.preventDefault();if(!newClass.trim())return;const {error}=await db.from('study_classes').insert({name:newClass.trim(),family_id:family,student_id:uid});if(error)return fail(error);setNewClass('');await refresh()}
 async function addFolder(e){e.preventDefault();if(!selected||!newFolder.trim())return;const {error}=await db.from('study_folders').insert({name:newFolder.trim(),class_id:selected,family_id:family});if(error)return fail(error);setNewFolder('');await refresh()}
 async function saveNote(e){e.preventDefault();if(!selected||!title.trim()||!body.trim())return;const {error}=await db.from('study_materials').insert({class_id:selected,folder_id:folder||null,family_id:family,student_id:uid,title:title.trim(),kind:'note',body});if(error)return fail(error);setTitle('');setBody('');setMessage('Note saved');await refresh()}
 async function uploadFiles(files){
  if(!canEdit||!selected||busy)return;
  setError('');setMessage('');setBusy(true);
  try{
   for(const original of Array.from(files)){
    let file=original;
    const heic=/\.(heic|heif)$/i.test(original.name)||/^image\/(heic|heif)(-sequence)?$/i.test(original.type);
    if(original.size>MAX_BYTES)throw new Error('Files must be 10 MB or smaller.');
    if(heic){
     const errors=[];
     const name=original.name.replace(/\.(heic|heif)$/i,'')+'.jpg';
     const native=async()=>{
      const url=URL.createObjectURL(original);
      try{
       const img=new Image();
       await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error('Native image decoding unavailable'));img.src=url});
       const scale=Math.min(1,3000/Math.max(img.naturalWidth,img.naturalHeight));
       const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
       const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canvas unavailable');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
       return await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.85));
      }finally{URL.revokeObjectURL(url)}
     };
     const methods=[
      ['native',native],
      ['heic-to',async()=>{const {heicTo}=await import('heic-to');return heicTo({blob:original,type:'image/jpeg',quality:0.85})}],
      ['heic2any',async()=>{const {default:convert}=await import('heic2any');return convert({blob:original,toType:'image/jpeg',quality:0.85})}]
     ];
     let success=false;
     for(const [method,decode] of methods){
      try{
       const result=await decode(),blob=Array.isArray(result)?result[0]:result;
       if(!blob||!blob.size||blob.type!=='image/jpeg')throw new Error('No valid JPEG returned');
       let candidate=new File([blob],name,{type:'image/jpeg'});
       if(candidate.size>MAX_BYTES)candidate=await optimizeImage(candidate,name);
       if(candidate.size>MAX_BYTES)throw new Error('Converted image exceeds limit');
       file=candidate;success=true;break;
      }catch(e){errors.push(method+': '+String(e?.message||e?.code||e).slice(0,180))}
     }
     if(!success){
      const detail=(original.type||'unknown MIME')+'; '+(original.size/1048576).toFixed(2)+' MB; '+navigator.userAgent+'; '+errors.join(' | ');
      console.warn('HEIC conversion failed',detail);
      throw new Error('HEIC conversion failed. Please share these diagnostic details with your parent: '+detail);
     }
    }
    if(!ACCEPT.includes(file.type)||file.size>MAX_BYTES){throw new Error('Only PNG, JPG, HEIC, HEIF, WebP and PDF files up to 10 MB are allowed.')}
    const extension=({ 'image/png':'png','image/jpeg':'jpg','image/webp':'webp','application/pdf':'pdf'})[file.type];
    const path=family+'/'+uid+'/'+crypto.randomUUID()+'.'+extension;
    const {error:uploadError}=await db.storage.from('study-materials').upload(path,file,{contentType:file.type,upsert:false});if(uploadError)throw uploadError;
    const {error:recordError}=await db.from('study_materials').insert({class_id:selected,folder_id:folder||null,family_id:family,student_id:uid,title:file.name.slice(0,200),kind:'file',storage_path:path,mime_type:file.type});
    if(recordError){await db.storage.from('study-materials').remove([path]);throw recordError}
   }
   setMessage('Files uploaded');await refresh();
  }catch(e){fail(e)}finally{setBusy(false)}
 }
 async function viewFile(item){const {data,error}=await db.storage.from('study-materials').createSignedUrl(item.storage_path,60);if(error)return fail(error);window.open(data.signedUrl,'_blank','noopener,noreferrer')}
 async function removeMaterial(item){if(!window.confirm('Delete this material?'))return;if(item.storage_path){const {error:storageError}=await db.storage.from('study-materials').remove([item.storage_path]);if(storageError)return fail(storageError)}const {error}=await db.from('study_materials').delete().eq('id',item.id);if(error)return fail(error);await refresh()}
 async function optimizeImage(file,filename){
  const bitmap=await createImageBitmap(file);try{
   let scale=Math.min(1,2000/Math.max(bitmap.width,bitmap.height));
   for(let attempt=0;attempt<5;attempt++){
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Image processing unavailable');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));if(blob&&blob.size<=3*1024*1024){return new File([blob],(filename||'study-photo').replace(/\\.[^.]+$/,'.jpg'),{type:'image/jpeg'})}scale*=0.75;
   }throw new Error('Could not optimize the image; try a smaller photo');
  }finally{bitmap.close()}
 }
 async function generateGuide(){if(!guideIds.length)return;setGenerating(true);setError('');setMessage('');setGuide('');try{const optimizedImages={};for(const id of guideIds){const material=materials.find(m=>m.id===id);if(!material||material.kind!=='file'||!material.mime_type?.startsWith('image/'))continue;const {data:original,error:downloadError}=await db.storage.from('study-materials').download(material.storage_path);if(downloadError)throw downloadError;if(original.size<=4*1024*1024)continue;const optimized=await optimizeImage(original,material.title);const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(optimized)});optimizedImages[id]=base64;}const {data,error}=await db.functions.invoke('generate-study-guide',{body:{classId:selected,materialIds:guideIds,optimizedImages}});if(error){let detail='';try{const response=error.context;if(response&&typeof response.json==='function'){const payload=await response.json();detail=payload?.error||''}}catch(_ignored){}throw new Error(detail||error.message)}if(data?.error)throw new Error(data.error);const generated=data.guide||'';if(!generated)throw new Error('Empty guide');const sourceNames=(data.sources||[]).map(s=>s.title).join(', ');const {data:saved,error:saveError}=await db.from('study_guides').insert({family_id:family,class_id:selected,created_by:uid,title:('Study guide: '+(sourceNames||'Selected notes')).slice(0,200),body:generated,source_material_ids:guideIds}).select('id').single();if(saveError)throw new Error('Guide generated but could not be saved: '+saveError.message);setGuide(generated);setActiveGuide(saved.id);setGuideExpanded(true);setMessage('Study guide generated and saved');await refreshGuides();}catch(e){fail(e)}finally{setGenerating(false)}}
 function printGuide(){if(!guide)return;const popup=window.open('','_blank');if(!popup){fail(new Error('Allow pop-ups to print the study guide.'));return}popup.document.title='Averi School — Study Guide';const style=popup.document.createElement('style');style.textContent='body{font:12pt/1.5 system-ui,Arial,sans-serif;max-width:800px;margin:36px auto;padding:0 18px;color:#111}h1{font-size:20pt}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}@media print{body{margin:0;max-width:none;padding:0}}';popup.document.head.appendChild(style);const heading=popup.document.createElement('h1');heading.textContent=guides.find(g=>g.id===activeGuide)?.title||'Study Guide';const body=popup.document.createElement('pre');body.textContent=guide;popup.document.body.append(heading,body);popup.focus();popup.print()}
 const visible=materials.filter(m=>m.class_id===selected&&(!folder||m.folder_id===folder));
 return <section className="study-hub">
  <style>{` .study-hub{--hub-navy:#152747;--hub-blue:#2563eb;--hub-violet:#7c3aed;--hub-teal:#0d9488;--hub-orange:#ea580c}.study-hub>article:first-of-type{border-top:5px solid var(--hub-blue);background:linear-gradient(115deg,rgba(37,99,235,.09),rgba(124,58,237,.06) 60%,transparent);border-radius:14px}.study-hub>article:first-of-type h2{color:var(--hub-navy)}.study-hub .study-class-list{display:flex;flex-wrap:wrap;gap:8px}.study-hub .study-class-list button{border:1px solid rgba(37,99,235,.3);border-radius:999px;padding:9px 15px}.study-hub .study-class-list button.study-selected{background:var(--hub-blue);border-color:var(--hub-blue);color:white;font-weight:700}.study-hub-workspace{display:grid;grid-template-columns:205px minmax(0,1fr);gap:18px;align-items:start}.study-hub-sidebar{position:sticky;top:12px;display:flex;flex-direction:column;gap:9px;padding:12px;border:1px solid rgba(37,99,235,.17);border-radius:14px;background:linear-gradient(165deg,#f2f7ff,#f7f4ff);box-shadow:0 5px 18px rgba(21,39,71,.06)}.study-hub-nav-item{--accent:var(--hub-blue);display:flex;align-items:center;gap:11px;text-align:left;padding:13px 12px;border-radius:10px;border:1px solid transparent;border-left:4px solid var(--accent);background:white;color:var(--hub-navy);font:inherit;cursor:pointer;width:100%;box-shadow:0 2px 6px rgba(21,39,71,.04);transition:background .15s,transform .15s}.study-hub-nav-item:nth-child(2){--accent:var(--hub-violet)}.study-hub-nav-item:nth-child(3){--accent:var(--hub-teal)}.study-hub-nav-item:nth-child(4){--accent:var(--hub-orange)}.study-hub-nav-item:hover{background:#eef3ff;transform:translateX(2px)}.study-hub-nav-active{background:var(--accent)!important;border-color:var(--accent);color:#fff!important;font-weight:700;box-shadow:0 5px 13px rgba(21,39,71,.15)}.study-hub-panel{min-width:0}.study-hub-panel>article{margin-top:0;border-top:4px solid var(--hub-blue);border-radius:13px}.study-hub-workspace:has(.study-hub-nav-item:nth-child(2).study-hub-nav-active) .study-hub-panel>article{border-top-color:var(--hub-violet)}.study-hub-workspace:has(.study-hub-nav-item:nth-child(3).study-hub-nav-active) .study-hub-panel>article{border-top-color:var(--hub-teal)}.study-hub-workspace:has(.study-hub-nav-item:nth-child(4).study-hub-nav-active) .study-hub-panel>article{border-top-color:var(--hub-orange)}@media(max-width:700px){.study-hub-workspace{grid-template-columns:1fr}.study-hub-sidebar{position:static;flex-direction:row;overflow-x:auto;gap:7px;padding:8px}.study-hub-nav-item{flex:0 0 auto;width:auto;padding:10px 11px;white-space:nowrap;font-size:.9em}.study-hub-nav-item:hover{transform:none}}@media(prefers-color-scheme:dark){.study-hub-sidebar{background:linear-gradient(165deg,#17233c,#241e3c);border-color:#394662}.study-hub-nav-item{background:#26334d;color:#e9efff}.study-hub-nav-item:hover{background:#34476b}.study-hub>article:first-of-type h2{color:inherit}.study-hub .study-class-list button{color:inherit}.study-hub .study-class-list button.study-selected{color:#fff}} `}</style>

  <article><h2>📚 Study Hub</h2><p className="muted">Select a class, then choose a study tool from the left navigation.</p>
  {error&&<p className="warning" role="alert">{error}</p>}{message&&<p className="success" role="status">{message}</p>}
  <div className="study-class-list">{classes.map(c=><button key={c.id} className={'subtle '+(selected===c.id?'study-selected':'')} onClick={()=>{setSelected(c.id);setFolder('');setGuideIds([]);setGuide('');setActiveGuide('');setGuideExpanded(false)}}>{c.name}</button>)}</div>
  {canEdit&&<form onSubmit={addClass} className="study-inline"><input aria-label="New class name" placeholder="New class (e.g. Biology)" maxLength="100" value={newClass} onChange={e=>setNewClass(e.target.value)}/><button className="primary">Add class</button></form>}
  {!selected&&<p className="empty">Choose a class to view materials.</p>}
  </article>
  {selected&&<div className="study-hub-workspace"><nav className="study-hub-sidebar" aria-label="Study Hub sections">{[['notes','📝','Notes'],['guides','✨','Study Guides'],['flashcards','🗂️','Flashcards'],['quizzes','🧠','Practice Tests']].map(([id,emoji,label])=><button type="button" key={id} className={'study-hub-nav-item '+(activeTab===id?'study-hub-nav-active':'')} aria-current={activeTab===id?'page':undefined} onClick={()=>{setActiveTab(id);setError('');setMessage('')}}><span aria-hidden="true">{emoji}</span><span>{label}</span></button>)}</nav><div className="study-hub-panel" role="region" aria-label={activeTab==='notes'?'Notes':activeTab==='guides'?'Study Guides':activeTab==='quizzes'?'Practice Tests':'Flashcards'}>
  {activeTab==='guides'&&<article><h2>✨ AI Study Guide</h2><p className="muted">Select up to 20 materials (notes, screenshots or PDFs) from this class or folder. AI processing supports up to 3 files, 4 MB each and 8 MB total. Larger files can still be stored, but must be reduced before AI processing. AI-generated content may contain mistakes; check against the originals.</p><div>{visible.map(m=><label className="check" key={m.id}><input type="checkbox" checked={guideIds.includes(m.id)} onChange={e=>setGuideIds(ids=>e.target.checked?[...ids,m.id].slice(0,20):ids.filter(id=>id!==m.id))}/>{m.kind==='file'?'📎 ':'📝 '}{m.title}</label>)}</div><button className="primary" disabled={generating||!guideIds.length} onClick={generateGuide}>{generating?'Generating…':'Generate study guide'}</button>{guides.length>0&&<div><h3>Saved study guides</h3>{guides.map(g=><div className="item" key={g.id}><button className="subtle" onClick={()=>{setGuide(g.body);setActiveGuide(g.id);setGuideExpanded(true)}}>{g.title} · {new Date(g.created_at).toLocaleString()}</button>{canEdit&&<button className="subtle" onClick={async()=>{const next=window.prompt('Rename study guide',g.title);if(next===null)return;const name=next.trim();if(!name||name.length>200){fail(new Error('Guide title must be 1–200 characters'));return}if(name===g.title)return;const {error}=await db.from('study_guides').update({title:name}).eq('id',g.id);if(error)return fail(error);setMessage('Study guide renamed');await refreshGuides()}}>Rename</button>}{canEdit&&<button className="subtle" onClick={async()=>{if(!window.confirm('Delete this saved guide?'))return;const {error}=await db.from('study_guides').delete().eq('id',g.id);if(error)return fail(error);if(activeGuide===g.id){setGuide('');setActiveGuide('')}await refreshGuides()}}>Delete guide</button>}</div>)}</div>}{guide&&<div className="item"><button className="subtle" aria-expanded={guideExpanded} onClick={()=>setGuideExpanded(v=>!v)}>{guideExpanded?'▾ Hide study guide':'▸ Show study guide'}</button>{guideExpanded&&<div><h3>Your study guide</h3><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{guide}</p></div>}<div className="row"><button className="subtle" onClick={()=>navigator.clipboard.writeText(guide)}>Copy guide</button><button className="subtle" onClick={printGuide}>Print guide</button></div></div>}</article>}
  {activeTab==='quizzes'&&<PracticeTests db={db} member={member} session={session} classId={selected} guides={guides}/>}
  {activeTab==='flashcards'&&<Flashcards db={db} member={member} session={session} classId={selected} guides={guides}/>}
  {activeTab==='notes'&&<div className="grid">
   <article><h2>Folders</h2><button className={'subtle '+(!folder?'study-selected':'')} onClick={()=>{setFolder('');setGuideIds([]);setGuide('')}}>All materials</button>
    {folders.filter(f=>f.class_id===selected).map(f=><button key={f.id} className={'subtle '+(folder===f.id?'study-selected':'')} onClick={()=>{setFolder(f.id);setGuideIds([]);setGuide('')}}>📁 {f.name}</button>)}
    {canEdit&&<form onSubmit={addFolder} className="study-inline"><input aria-label="New folder name" placeholder="New unit or chapter" maxLength="100" value={newFolder} onChange={e=>setNewFolder(e.target.value)}/><button className="primary">Add folder</button></form>}
    <h3>Saved materials</h3>{visible.map(m=><div className="item" key={m.id}><b>{m.kind==='note'?'📝':'📎'} {m.title}</b>{m.kind==='note'?<p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{m.body}</p>:<button className="subtle" onClick={()=>viewFile(m)}>Open file</button>}{canEdit&&<button className="subtle" onClick={()=>removeMaterial(m)}>Delete</button>}</div>)}
    {!visible.length&&<p className="empty">No materials in this selection yet.</p>}
   </article>
   <article><h2>Add study materials</h2>{canEdit?<><form onSubmit={saveNote}><label className="field">Note title<input required maxLength="200" value={title} onChange={e=>setTitle(e.target.value)}/></label><label className="field">Notes<textarea required rows="6" value={body} onChange={e=>setBody(e.target.value)}/></label><button className="primary">Save note</button></form>
    <div className="study-drop" tabIndex="0" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();uploadFiles(e.dataTransfer.files)}} onPaste={e=>{const files=Array.from(e.clipboardData.files);if(files.length){e.preventDefault();uploadFiles(files)}}}>
     <strong>Drop files or paste a screenshot here</strong><p className="muted">Click this area and press Command+V (Mac) or Ctrl+V (Windows).</p><label className="subtle study-upload">Choose files<input type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic,.heif,application/pdf" multiple hidden disabled={busy} onChange={e=>{uploadFiles(e.target.files);e.target.value=''}}/></label><p className="muted">PNG, JPG, HEIC, HEIF, WebP or PDF · 10 MB maximum each · HEIC/HEIF automatically converted to JPEG</p>{busy&&<p>Uploading…</p>}
    </div></>:<p className="muted">You do not have permission to edit study materials.</p>}</article>
  </div>}
 </div></div>}
 </section>
}
