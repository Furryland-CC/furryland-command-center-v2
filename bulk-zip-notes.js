/* Command Center 2.0 — bulk ZIP notes, using the existing authenticated API. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const anchor = $('specialZipMessage');
  if (!anchor || $('bulkZipPanel')) return;
  const panel = document.createElement('details');
  panel.id = 'bulkZipPanel'; panel.className = 'advisory-editor';
  panel.innerHTML = `<summary style="cursor:pointer;font-weight:bold">Bulk Edit ZIP Notes (up to 500)</summary>
  <p class="admin-note">Choose a location above. Paste ZIPs separated by commas, spaces or new lines.</p>
  <div class="field"><label for="bulkZipInput">ZIP codes</label><textarea id="bulkZipInput" rows="6" placeholder="30816, 30817&#10;30818"></textarea></div>
  <p id="bulkZipCount" class="admin-status"></p>
  <div class="field"><label for="bulkZipMode">Action</label><select id="bulkZipMode"><option value="append">Append to existing notes</option><option value="replace">Replace notes</option><option value="remove">Delete notes</option></select></div>
  <div class="field"><label for="bulkZipText">Booking note</label><textarea id="bulkZipText" rows="3" maxlength="2000"></textarea></div>
  <label><input type="checkbox" id="bulkZipApproval"> Manager approval required before booking</label>
  <div class="admin-form-row"><button type="button" id="bulkZipPreview">Preview changes</button><button type="button" id="bulkZipApply" disabled>Apply selected changes</button></div>
  <p id="bulkZipStatus" class="admin-message" role="status" aria-live="polite"></p>
  <div id="bulkZipReview" style="max-height:360px;overflow:auto"></div>`;
  anchor.after(panel);
  const input=$('bulkZipInput'), mode=$('bulkZipMode'), note=$('bulkZipText'), approval=$('bulkZipApproval'), preview=$('bulkZipPreview'), apply=$('bulkZipApply'), status=$('bulkZipStatus'), review=$('bulkZipReview'), pick=$('zipLocationPick');
  let plan=null, busy=false, version=0;
  const parse = () => [...new Set(input.value.split(/[\s,;]+/).filter(Boolean))];
  const say = s => {status.textContent=s;};
  function invalidate(){version++;plan=null;review.replaceChildren();apply.disabled=true;const tokens=parse();const valid=tokens.filter(z=>/^\d{5}$/.test(z));$('bulkZipCount').textContent=`${valid.length} / 500 unique ZIPs; ${tokens.length-valid.length} invalid`;note.disabled=mode.value==='remove';approval.disabled=mode.value==='remove';say('');}
  function lock(value){busy=value;for(const n of [input,mode,note,approval,preview,pick])n.disabled=value; if(!value){note.disabled=mode.value==='remove';approval.disabled=mode.value==='remove';}apply.disabled=true;}
  for(const n of [input,mode,note,approval,pick])n.addEventListener(n===input||n===note?'input':'change',invalidate);
  const path=id=>'/locations/'+encodeURIComponent(id)+'/zip-notes';
  const mapNotes=r=>new Map((r.notes||[]).map(n=>[String(n.zip),String(n.note||'')]));
  const header='MANAGER APPROVAL REQUIRED BEFORE BOOKING';
  function proposed(old){if(mode.value==='remove')return '';const text=note.value.trim();const combined=mode.value==='append'&&old?(old.includes(text)&&text?old:old+'\n'+text).trim():text;return approval.checked&&!combined.includes(header)?header+' — '+combined:combined;}
  preview.addEventListener('click',async()=>{
    if(busy)return;invalidate();const v=version;const id=pick.value;const tokens=parse();
    if(!sessionToken||!can('update_locations'))return say('You do not have permission to edit ZIP notes.');
    if(!id)return say('Choose a location first.');
    if(!tokens.length||tokens.length>500)return say('Enter between 1 and 500 unique ZIP codes.');
    const invalid=tokens.filter(z=>!/^\d{5}$/.test(z));if(invalid.length)return say('Invalid ZIPs: '+invalid.join(', '));
    if(mode.value!=='remove'&&!note.value.trim()&&!approval.checked)return say('Enter a note first.');
    lock(true);say('Loading current notes…');
    try{const locations=await apiRequest('/locations');const loc=(locations.locations||[]).find(l=>String(l.id)===id);if(!loc)throw Error('Location not found.');const assigned=new Set((loc.zips||[]).map(String));const old=mapNotes(await apiRequest(path(id)));if(v!==version||pick.value!==id)return;
      const outside=tokens.filter(z=>!assigned.has(z));const rows=tokens.filter(z=>assigned.has(z)).map(zip=>({zip,old:old.get(zip)||'',next:proposed(old.get(zip)||'')})).filter(r=>r.old!==r.next);
      if(rows.some(r=>r.next.length>2000))throw Error('At least one resulting note exceeds 2,000 characters. Shorten the note or use replace.');
      plan={id,rows};for(const row of rows){const label=document.createElement('label');label.style.cssText='display:block;padding:8px;border-bottom:1px solid #465365;white-space:pre-wrap';const check=document.createElement('input');check.type='checkbox';check.checked=true;row.check=check;label.append(check,document.createTextNode(' '+row.zip+'\nBefore: '+(row.old||'(none)')+'\nAfter: '+(row.next||'(deleted)')));review.append(label);check.addEventListener('change',()=>{apply.disabled=!rows.some(r=>r.check.checked);});}
      say(rows.length+' changes ready. '+(tokens.length-outside.length-rows.length)+' unchanged. '+(outside.length?'Excluded (not assigned): '+outside.join(', '):''));
    }catch(e){say('Preview failed: '+e.message);}finally{lock(false);apply.disabled=!plan?.rows.length;}
  });
  apply.addEventListener('click',async()=>{
    if(busy||!plan||!sessionToken||!can('update_locations')||pick.value!==plan.id)return;
    const {id,rows}=plan;const selected=rows.filter(r=>r.check.checked);if(!selected.length||!confirm('Apply '+selected.length+' ZIP note changes?'))return;
    const token=sessionToken;lock(true);for(const r of rows)r.check.disabled=true;let done=0;const failures=[];
    try{const locations=await apiRequest('/locations');const loc=(locations.locations||[]).find(l=>String(l.id)===id);if(!loc)throw Error('Location not found.');const assigned=new Set((loc.zips||[]).map(String));const fresh=mapNotes(await apiRequest(path(id)));
      for(const r of selected){if(sessionToken!==token||pick.value!==id){failures.push(r.zip+': session or location changed');continue;}if(!assigned.has(r.zip)||(fresh.get(r.zip)||'')!==r.old){failures.push(r.zip+': changed since preview');continue;}
        try{await apiRequest(path(id),{method:r.next?'PUT':'DELETE',body:JSON.stringify({zip:r.zip,note:r.next})});done++;}catch(e){failures.push(r.zip+': '+e.message);}say('Processed '+(done+failures.length)+' / '+selected.length+'…');}
    }catch(e){failures.push('Preflight: '+e.message);}finally{publicZipNotes=null;plan=null;review.replaceChildren();lock(false);say(done+' saved out of '+selected.length+'. '+(failures.length?'Errors: '+failures.join(' | ')+'. Preview again before retrying.':'All selected changes saved.'));if(sessionToken&&pick.value===id)loadActiveZipNotes();}
  });
  invalidate();
})();
