// Delete Gmail drafts from the outreach queue: which rows qualify, the inline confirmation and the result summary.
// Deleting a draft never sends anything, and a failure is never retried automatically.
export function deletableDraft(item){return Boolean(item&&item.status==='drafted'&&typeof item.draftId==='string'&&item.draftId);}
const plural=(count,one,many)=>count===1?one:many;
export function draftDeleteLabel(count){return `Delete drafts (${count})`;}
// Inline confirmation (no browser dialog). Resolves true on Delete, false on Cancel or when replaced by a newer one.
export function confirmDraftDeletion({anchor,count}){
  const previous=anchor.parentElement?.querySelector('[data-draft-delete-confirm]');previous?.__cancel?.();
  return new Promise(resolve=>{
    const panel=document.createElement('div');panel.className='outreach-draft-delete-confirm';panel.dataset.draftDeleteConfirm='';
    panel.setAttribute('role','group');panel.setAttribute('aria-label','Confirm deleting Gmail drafts');
    const text=document.createElement('p');
    text.textContent=`Delete ${count} Gmail ${plural(count,'draft','drafts')}? ${plural(count,'It','They')} will be removed from Gmail Drafts and the ${plural(count,'row goes','rows go')} back to new, ready to draft again. Nothing will be sent.`;
    const yes=document.createElement('button');yes.type='button';yes.dataset.draftDeleteConfirmYes='';yes.textContent=count===1?'Delete draft':`Delete ${count} drafts`;
    const no=document.createElement('button');no.type='button';no.dataset.draftDeleteConfirmNo='';no.textContent='Cancel';
    const close=value=>{panel.remove();resolve(value);};
    panel.__cancel=()=>close(false);
    yes.addEventListener('click',()=>close(true));no.addEventListener('click',()=>close(false));
    panel.addEventListener('keydown',event=>{if(event.key==='Escape')close(false);});
    panel.append(text,yes,no);anchor.after(panel);yes.focus();
  });
}
export function draftDeleteSummary(result){
  const parts=[`${result.deleted||0} ${plural(result.deleted||0,'draft','drafts')} deleted`];
  if(result.alreadyGone)parts.push(`${result.alreadyGone} already gone in Gmail (recorded as deleted)`);
  if(result.failed)parts.push(`${result.failed} failed`);
  if(result.skipped)parts.push(`${result.skipped} skipped`);
  const failures=(result.results||[]).filter(r=>r.outcome==='failed').map(r=>`${r.email||r.queueId}: ${r.message}`);
  return `${parts.join(' · ')}. Nothing was sent.${failures.length?'\n'+failures.join('\n'):''}`;
}
