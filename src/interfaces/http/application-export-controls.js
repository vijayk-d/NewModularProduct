export async function exportFromEditor({save,getVersions,isDirty,getCvRoleCode,includeCv,cvFormat='saved',reviewId,fetchImpl,download}){
 await save();if(isDirty())throw new Error('Edits are still pending. Save the current letter before exporting.');
 const v={...getVersions()},code=getCvRoleCode();
 const response=await fetchImpl('/api/application-reviews/export',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({reviewId,expectedBodyVersion:v.bodyVersion,expectedSubjectVersion:v.subjectVersion,expectedRevision:v.revision,expectedCvRoleCode:code,includeCv,cvFormat})});
 if(!response.ok){const data=await response.json();throw new Error(data.error||'Application export failed. Nothing downloaded.');}
 const blob=await response.blob(),current=getVersions();
 if(isDirty()||current.bodyVersion!==v.bodyVersion||current.subjectVersion!==v.subjectVersion||current.revision!==v.revision||(includeCv&&getCvRoleCode()!==code))throw new Error('Edits or CV selection changed during export. Save/review, then export again. Nothing downloaded.');
 const name=/filename="([-A-Za-z0-9_]+-application\.zip)"/.exec(response.headers.get('content-disposition')||'')?.[1];
 if(!name)throw new Error('Invalid download receipt. Nothing downloaded.');await download(blob,name);
}
// Save pack to folder: the same checks as Export pack, but the server writes the files into the output folder.
export async function saveToFolderFromEditor({save,getVersions,isDirty,getCvRoleCode,includeCv,cvFormat='saved',reviewId,fetchImpl}){
 await save();if(isDirty())throw new Error('Edits are still pending. Save the current letter before saving to a folder.');
 const v={...getVersions()},code=getCvRoleCode();
 const response=await fetchImpl('/api/application-reviews/export-to-folder',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({reviewId,expectedBodyVersion:v.bodyVersion,expectedSubjectVersion:v.subjectVersion,expectedRevision:v.revision,expectedCvRoleCode:code,includeCv,cvFormat})});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!data.ok)throw new Error(data.error||'Save to folder failed. Nothing was written.');
 return data;
}
// Asks the server to open this review's saved pack folder in Explorer. Only the review id is sent, never a path.
export async function openSavedFolder({reviewId,fetchImpl}){
 const response=await fetchImpl('/api/application-reviews/open-folder',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({reviewId})});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!data.ok)throw new Error(data.error||'The folder could not be opened.');
 return data;
}
export const CV_CHOICES=[['none','No CV'],['saved','CV as saved'],['pdf','CV as PDF'],['docx','CV as DOCX'],['both','CV as PDF and DOCX'],['tailored','Tailored CV (DOCX)']];
export function packSummary(choice,cvCode){
 const cv=choice==='none'?'no CV':!cvCode?'no CV selected yet':`CV ${cvCode} ${{saved:'in its saved format',pdf:'as PDF',docx:'as DOCX',both:'as PDF and DOCX',tailored:'tailored for this job (DOCX)'}[choice]}`;
 return `Pack: career-portal cover letter (Word, plus PDF when the letter template is set up) and ${cv}.`;
}
export function attachApplicationExportControls({doc,bar,save,getVersions,isDirty,reviewId,fetchImpl}){
 const button=doc.createElement('button');button.type='button';button.textContent='Export pack';button.title='Save current edits and download the career-portal letter and chosen CV; no paid or Gmail action.';
 const label=doc.createElement('label'),select=doc.createElement('select');select.setAttribute('aria-label','CV to include in export');select.dataset.exportCvChoice='';
 for(const [value,text] of CV_CHOICES){const o=doc.createElement('option');o.value=value;o.textContent=text;select.append(o);}
 // Remembered per browser only; private windows or blocked storage simply start at No CV.
 const KEY='jobapp.exportCvChoice';let remembered=null;try{remembered=doc.defaultView?.localStorage?.getItem(KEY);}catch{}
 select.value=CV_CHOICES.some(([v])=>v===remembered)?remembered:'none';label.append(select);
 select.addEventListener('change',()=>{try{doc.defaultView?.localStorage?.setItem(KEY,select.value);}catch{}});
 const summary=doc.createElement('span');summary.dataset.exportSummary='';
 const message=doc.createElement('span');message.setAttribute('role','status');message.setAttribute('aria-live','polite');const group=doc.createElement('div');group.className='save-bar-group save-bar-group-export';group.setAttribute('role','group');group.setAttribute('aria-label','Export pack');summary.className='save-bar-note';message.className='save-bar-status';const folderButton=doc.createElement('button');folderButton.type='button';folderButton.textContent='Save pack to folder';folderButton.dataset.exportSaveFolder='';folderButton.title='Save current edits and write the pack files (not a ZIP) into your application output folder (APPLICATION_OUTPUT_FOLDER). Word opens them without Unblock.';
 group.append(button,folderButton,label,summary,message);bar.append(group);
 const cvCode=()=>doc.querySelector('input[name="selectedCvRoleCode"]:checked')?.value||'';
 const refresh=()=>{summary.textContent=' '+packSummary(select.value,cvCode());};
 select.addEventListener('change',refresh);doc.addEventListener('change',e=>{if(e.target?.name==='selectedCvRoleCode')refresh();});refresh();
 folderButton.addEventListener('click',async()=>{
  if(folderButton.disabled)return;folderButton.disabled=true;button.disabled=true;select.disabled=true;message.textContent='Saving and writing files to the output folder…';
  const includeCv=select.value!=='none';
  try{const r=await saveToFolderFromEditor({save,getVersions,isDirty,reviewId,fetchImpl,includeCv,cvFormat:includeCv?select.value:'saved',getCvRoleCode:cvCode});const fresh=r.files.length-(r.unchanged?.length||0);message.textContent=`${fresh?`Saved ${fresh} file(s)`:'No new files'}${r.unchanged?.length?`; ${r.unchanged.length} already saved and unchanged`:''} in `;
   // The folder path is a button: the server opens Explorer there, because browsers block file:// links.
   const open=doc.createElement('button'),note=doc.createElement('span');open.type='button';open.className='save-bar-folder-link';open.dataset.exportOpenFolder='';open.textContent=r.folder;open.title='Open this folder in Windows Explorer';
   open.addEventListener('click',async()=>{if(open.disabled)return;open.disabled=true;note.textContent=' Opening in Explorer…';try{await openSavedFolder({reviewId,fetchImpl});note.textContent=' Opened in Explorer.';}catch(e){note.textContent=' '+e.message;}finally{open.disabled=false;}});
   message.append(open,'. Not an ATS submission.',note);}
  catch(e){message.textContent=e.message+' Queue/Gmail unchanged.';}
  finally{folderButton.disabled=false;button.disabled=false;select.disabled=false;}
 });
 button.addEventListener('click',async()=>{
  if(button.disabled)return;button.disabled=true;select.disabled=true;message.textContent='Saving and preparing local download…';
  const includeCv=select.value!=='none';
  try{await exportFromEditor({save,getVersions,isDirty,reviewId,fetchImpl,includeCv,cvFormat:includeCv?select.value:'saved',getCvRoleCode:cvCode,download:async(blob,name)=>{
   const urls=doc.defaultView?.URL||globalThis.URL,url=urls.createObjectURL(blob),a=doc.createElement('a');a.href=url;a.download=name;doc.body.appendChild(a);try{a.click();}finally{a.remove();setTimeout(()=>urls.revokeObjectURL(url),60000);}
  }});message.textContent='Download requested. Pack contains private application files; inspect it before use. Not an ATS submission.';}
  catch(e){message.textContent=e.message+' Queue/Gmail unchanged.';}
  finally{button.disabled=false;select.disabled=false;}
 });
}
