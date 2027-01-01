(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const editor = $('editor');
  const files = {}, pending = new Set(), tickets = {};
  let building = false, output = null, busy = false;
  const pages = n => n + (n===1?' page':' pages');
  const status = (message, error=false) => {
    $('status').textContent = message;
    $('status').classList.toggle('error',error);
  };
  const prettyMonth = delta => {
    const [year,month] = $('month').value.split('-').map(Number);
    return new Date(year,month-1+delta,1).toLocaleDateString('en-US',{month:'long',year:'numeric'});
  };
  function initMonth() {
    const now = new Date();
    now.setDate(1);
    now.setMonth(now.getMonth()-1);
    $('month').value = now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
  }
  function filename() {
    const source = $('client').value.trim() || (!building && files.report?.name.replace(/\.pdf$/i,'')) || 'Monthly-Report';
    const slug = source.replace(/[^\p{L}\p{M}\p{N}_-]+/gu,'-').slice(0,85).replace(/^-+|-+$/g,'')||'Report';
    const month = $('month').value;
    return slug+(slug.includes(month)?'':'-'+month)+'-Invoice.pdf';
  }
  function invalidate() {
    if (output) URL.revokeObjectURL(output.url);
    output=null;
    $('archive').hidden=true;
    status('');
    refresh();
  }
  function refresh() {
    $('client').placeholder=building?'Client name':'Client name (optional)';
    const r=building ? output?.reportPages : files.report?.doc.getPageCount();
    const i=files.invoice?.doc.getPageCount();
    $('rCount').textContent=r?pages(r):building?'In editor':'Waiting';
    $('iCount').textContent=i?pages(i):'Waiting';
    $('count').textContent=i&&r?pages(r+i):'Single PDF';
    $('name').textContent=filename();
    for (const id of ['rCount','iCount']) $(id).classList.toggle('good',$(id).textContent.includes('page'));
    if (building) stats();
  }
  function mode(create) {
    building=create;
    $('client').required=create;
    $('existing').setAttribute('aria-pressed',String(!create));
    $('create').setAttribute('aria-pressed',String(create));
    $('builder').hidden=!create;
    $('reportDrop').hidden=create;
    invalidate();
  }
  $('existing').onclick=()=>mode(false);
  $('create').onclick=()=>mode(true);
  editor.onsubmit=e=>e.preventDefault();
  editor.oninput=e=>{if (e.target.type!=='file') invalidate();};

  function dropZone(key, title) {
    const image=key==='snapshot';
    const area=$(key+'Drop');
    area.className='drop';
    area.innerHTML='<svg aria-hidden="true"><use href="#upload"/></svg><div><b></b><small></small></div><input type="file"><button type="button" hidden>×</button>';
    const input=area.querySelector('input'), remove=area.querySelector('button');
    input.id=key; input.accept=image?'image/png,image/jpeg':'application/pdf,.pdf';
    input.setAttribute('aria-label',title);
    remove.setAttribute('aria-label','Remove '+title);
    const label=area.querySelector('b'), sub=area.querySelector('small');
    function clear() {
      tickets[key]=(tickets[key]||0)+1;
      pending.delete(key);
      delete files[key];
      input.value='';
      remove.hidden=true;
      label.textContent='Choose '+title;
      sub.textContent='or drop '+(image?'a PNG or JPG':'a PDF')+' here · '+(image?'10':'40')+' MB max';
      area.classList.remove('ready');
      invalidate();
    }
    async function pick(file) {
      if (!file || busy) return;
      clear();
      const ticket=tickets[key];
      pending.add(key);
      label.textContent='Checking file…'; sub.textContent='';
      try {
        if (file.size>(image?10:40)*1024*1024) throw Error('File exceeds the size limit.');
        const bytes=new Uint8Array(await file.arrayBuffer());
        const entry={name:file.name,bytes,type:file.type};
        if (image) {
          if (!['image/png','image/jpeg'].includes(file.type)) throw Error('Choose a PNG or JPEG image.');
          const bitmap=await createImageBitmap(file);
          bitmap.close();
        } else entry.doc=await Reports.readPDF(bytes);
        if (ticket!==tickets[key]) return;
        files[key]=entry;
        label.textContent=file.name;
        sub.textContent=(image?'Snapshot':pages(entry.doc.getPageCount()))+' · Click to replace';
        area.classList.add('ready');
        remove.hidden=false;
        invalidate();
      } catch(err) {
        if (ticket!==tickets[key]) return;
        clear();
        sub.textContent=err.message;
        status(title+' — '+err.message,true);
      } finally {
        if (ticket===tickets[key]) pending.delete(key);
      }
    }
    input.onchange=()=>pick(input.files[0]);
    area.ondragover=e=>{e.preventDefault(); area.classList.add('over');};
    area.ondragleave=()=>area.classList.remove('over');
    area.ondrop=e=>{
      e.preventDefault(); area.classList.remove('over');
      if (busy) return;
      if (e.dataTransfer.files.length!==1) {
        clear();
        sub.textContent='Drop one file at a time.';
        return status(sub.textContent,true);
      }
      pick(e.dataTransfer.files[0]);
    };
    remove.onclick=clear;
    clear();
    return clear;
  }

  function addRow(data={},deferRefresh=false) {
    const row=document.createElement('div');
    row.className='campaign';
    row.innerHTML='<label>Ad set<input maxlength="80" placeholder="All campaigns"></label>'+
      '<label>Spend (₹)<input type="number" min="0" max="999999999" step=".01" required></label>'+
      '<label>Conversations<input type="number" min="0" max="999999999" required></label>'+
      '<label>Reach<input type="number" min="0" max="99999999999" placeholder="Optional"></label>'+
      '<label>Impressions<input type="number" min="0" max="99999999999" placeholder="Optional"></label>'+
      '<button type="button" aria-label="Remove ad set">×</button>';
    const [name,spend,results,reach,impressions]=row.querySelectorAll('input');
    name.value=data.name??''; spend.value=data.spend??''; results.value=data.results??'';
    reach.value=data.reach??''; impressions.value=data.impressions??'';
    row.querySelector('button').onclick=()=>{row.remove(); invalidate();};
    $('campaigns').append(row);
    if(!deferRefresh) invalidate();
  }
  $('add').onclick=()=>addRow();
  function rows() {
    const all=[...$('campaigns').children];
    return all.map((row,i)=>{
      const [name,spend,results,reach,impressions]=row.querySelectorAll('input');
      row.querySelector('button').hidden=all.length===1;
      name.placeholder=all.length===1?'All campaigns':'Ad set '+(i+1);
      return {name:name.value.trim()||name.placeholder,spend:spend.valueAsNumber,results:results.valueAsNumber,
        reach:reach.value===''?null:reach.valueAsNumber,impressions:impressions.value===''?null:impressions.valueAsNumber};
    });
  }
  const billingFields=['base','rate','previous','fee'];
  const billingValues=()=>Object.fromEntries(billingFields.map(k=>[k,$(k).valueAsNumber]));
  function stats() {
    const entries=rows();
    const valid=entries.length && entries.every(({spend,results})=>Number.isFinite(spend) && spend>=0 && Number.isInteger(results) && results>=0) && !$('campaigns').querySelector(':invalid');
    const t=Reports.total(entries);
    $('stats').replaceChildren();
    for (const [label,value] of [['Total spend',valid?Reports.money(t.spend):'—'],['Conversations',t.results],['Cost per conversation',t.cost]]) {
      const cell=document.createElement('div'), b=document.createElement('b');
      b.textContent=valid?value:'—';
      cell.append(label,b); $('stats').append(cell);
    }
    const billing=billingFields.some(k=>$(k).value!=='') || !!$('paid').value;
    for(const key of billingFields) $(key).required=billing;
    const show=valid && billing && billingFields.every(k=>$(k).validity.valid);
    const due=show?Reports.billing(t.spend,billingValues()).due:0;
    $('due').textContent=show?(due<0?'Credit':'Net payable')+' · '+Reports.money(Math.abs(due)):'';
    $('tax').required=!!$('budget').value;
    const ready=+$('budget').value>0 && $('budget').validity.valid && $('tax').value && $('tax').validity.valid;
    $('advance').textContent=ready?'Proposed advance · '+Reports.money(Reports.proposal(+$('budget').value,+$('tax').value).advance):'';
  }
  function saveLink(url,name) {
    const link=document.createElement('a');
    link.href=url; link.download=name;
    document.body.append(link); link.click(); link.remove();
  }
  function saveBlob(blob,name) {
    const url=URL.createObjectURL(blob);
    saveLink(url,name);
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  $('csvTemplate').onclick=()=>saveBlob(new Blob(['Ad set name,Amount spent (INR),Messaging conversations started,Reach,Impressions\r\n'],{type:'text/csv'}),'Ad-sets.csv');
  function parseCSV(source) {
    const data=[];
    let quoted=false, field='', row=[];
    for(let i=0;i<=source.length;i++) {
      const ch=source[i]??'\n';
      if(ch==='"') {
        if(quoted && source[i+1]==='"') {field+='"'; i++;}
        else quoted=!quoted;
      } else if(!quoted && [',','\r','\n'].includes(ch)) {
        row.push(field.trim()); field='';
        if(ch!==',') {if(row.some(Boolean)) data.push(row); row=[];}
      } else field+=ch;
    }
    if(quoted || data.length<2 || data.length>101) throw Error('Choose a CSV with headers and 1–100 ad sets.');
    const headers=data.shift().map(h=>h.toLowerCase());
    const indices=[['ad set name','ad set','campaign name'],['amount spent (inr)','spend (inr)','spend'],['messaging conversations started','conversations']].map(names=>headers.findIndex(h=>names.includes(h)));
    if(indices.includes(-1)) throw Error('Use the template headers for ad set, INR spend and conversations.');
    return data.map((fields,i)=>{
      const [name,amount,n]=indices.map(index=>fields[index]||'');
      if(fields.length!==headers.length || !name || name.length>80 || !/^\d{1,9}(\.\d{1,2})?$/.test(amount) || +amount>999999999 || !/^\d{1,9}$/.test(n)) {
        throw Error('Check row '+(i+2)+'. Use a name, plain INR amount and whole conversation count.');
      }
      const optional=label=>{
        const value=fields[headers.indexOf(label)];
        if(!value) return null;
        if(!/^\d{1,11}$/.test(value)) throw Error('Check '+label+' in row '+(i+2)+'.');
        return +value;
      };
      return {name,spend:+amount,results:+n,reach:optional('reach'),impressions:optional('impressions')};
    });
  }
  $('csv').onchange=async e=>{
    const f=e.target.files[0]; if(!f) return;
    e.target.value='';
    const ticket=tickets.csv=(tickets.csv||0)+1;
    pending.add('csv');
    $('importError').hidden=true;
    try {
      if(f.size>1024*1024) throw Error('Choose a CSV under 1 MB.');
      const parsed=parseCSV(await f.text());
      if(ticket!==tickets.csv) return;
      if([...$('campaigns').querySelectorAll('input')].some(input=>input.value) && !confirm('Replace existing ad sets with the CSV rows?')) return;
      $('campaigns').replaceChildren();
      parsed.forEach(row=>addRow(row,true));
      invalidate();
      status('Imported '+parsed.length+' rows. Check the month and exclude totals before exporting.');
    } catch(err) {
      if (ticket===tickets.csv) {
        $('importError').textContent=err.message+' Existing rows were kept.';
        $('importError').hidden=false;
        status(err.message,true);
      }
    }
    finally {if(ticket===tickets.csv) pending.delete('csv');}
  };

  function values() {
    if (!/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test($('month').value)) {
      $('month').focus();
      throw Error('Choose a valid reporting month.');
    }
    for (const el of editor.querySelectorAll('input,textarea')) {
      if (!building && $('builder').contains(el)) continue;
      if (!el.validity.valid) {
        const detail=el.closest('details'); if(detail) detail.open=true;
        el.reportValidity();
        throw Error('Check the highlighted field.');
      }
    }
    if (!building) return null;
    if (!$('client').value.trim()) throw Error('Enter the client name.');
    const optional=id=>$(id).value===''?null:+$(id).value;
    const data={rows:rows(),client:$('client').value.trim(),month:prettyMonth(0),next:prettyMonth(1),
      reach:optional('reach'),impressions:optional('impressions'),budget:optional('budget'),tax:optional('tax'),
      period:$('month').value,package:$('package').value.trim(),channels:$('channels').value.trim(),
      billing:$('base').value!==''?billingValues():null,paid:$('paid').value,billNote:$('billNote').value.trim(),
      findings:$('findings').value.trim(),work:$('work').value.trim(),plan:$('plan').value.trim(),image:files.snapshot};
    if(data.impressions!==null && data.reach>data.impressions) throw Error('Monthly reach cannot exceed impressions.');
    if(data.rows.some(r=>r.impressions!==null && r.reach>r.impressions)) throw Error('Ad set reach cannot exceed impressions.');
    return data;
  }
  function download() {
    saveLink(output.url,output.name);
    $('archive').hidden=false;
    status('Download requested · '+pages(output.reportPages+output.invoicePages));
  }
  async function generate(preview) {
    if(busy) return;
    try {
      if(pending.size) throw Error('Wait for file checks to finish.');
      if(!building && !files.report) throw Error('Choose a monthly report PDF or build a report.');
      if(!files.invoice) throw Error('Choose the Zoho invoice PDF.');
      if (!building && files.report.bytes.length===files.invoice.bytes.length &&
          files.report.bytes.every((byte,i)=>byte===files.invoice.bytes[i])) {
        throw Error('The report and invoice are identical. Select two different PDFs.');
      }
      const data=values();
      busy=true;
      for (const id of ['controls','download','preview','reset','history']) $(id).disabled=true;
      if (!output) {
        status('Preparing PDF…');
        const report=building?await Reports.build(data):files.report.doc;
        const invoice=files.invoice.doc;
        const name=filename();
        const bytes=await Reports.combine(report,invoice,name.slice(0,-4));
        const blob=new Blob([bytes],{type:'application/pdf'});
        output={name,blob,url:URL.createObjectURL(blob),reportPages:report.getPageCount(),invoicePages:invoice.getPageCount()};
        refresh();
      }
      if (preview) {
        status('');
        $('dialogTitle').textContent='Review combined PDF';
        $('library').hidden=true; $('proof').hidden=false;
        const frame=$('proof').querySelector('iframe');
        frame.hidden=navigator.pdfViewerEnabled===false;
        if (!frame.hidden) frame.src=output.url;
        $('previewHelp').textContent=frame.hidden
          ? 'This browser cannot display PDFs here. Export and open the file to review it.'
          : 'If the preview is blank, open the exported file in your PDF reader.';
        $('review').textContent='Report · '+pages(output.reportPages)+'  /  Invoice begins on page '+(output.reportPages+1);
        $('viewer').showModal();
      } else download();
    } catch(err) {status(err.message,true);}
    finally {
      busy=false;
      for (const id of ['controls','download','preview','reset','history']) $(id).disabled=false;
    }
  }
  $('preview').onclick=()=>generate(true);
  $('download').onclick=()=>generate(false);
  $('final').onclick=()=>{download();$('viewer').close();};
  $('close').onclick=()=>$('viewer').close();
  $('viewer').onclose=()=>$('proof').querySelector('iframe').removeAttribute('src');
  $('reset').onclick=()=>{if(confirm('Clear this report and invoice? Saved copies stay on this device.')) location.reload();};

  // Saving is opt-in. The browser stores only finished exports, never raw inputs.
  function localPDFs(action,key) {
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('skhub-monthly',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('pdfs',{autoIncrement:true,keyPath:'id'});
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result;
        const tx=db.transaction('pdfs',action.startsWith('get')?'readonly':'readwrite');
        const store=tx.objectStore('pdfs');
        const op=key===undefined?store[action]():store[action](key);
        tx.oncomplete=()=>{db.close();resolve(op.result);};
        tx.onabort=()=>{db.close();reject(tx.error);};
      };
    });
  }
  $('archive').onclick=async ()=>{
    if(!output) return;
    const current=output;
    $('archive').disabled=true;
    try {
      await localPDFs('add',{name:current.name,blob:current.blob,time:Date.now()});
      if(current===output) {status('Saved in this browser.'); $('archive').hidden=true;}
    } catch {if(current===output) status('Local save failed. Keep the downloaded PDF.',true);}
    finally { $('archive').disabled=false; }
  };
  $('history').onclick=async ()=>{
    const list=$('library');
    $('dialogTitle').textContent='Saved PDFs';
    $('proof').hidden=true; list.hidden=false;
    list.textContent='Loading…';
    $('viewer').showModal();
    try {
      const records=await localPDFs('getAll');
      list.textContent=records.length?'Available to anyone using this browser profile.':'No PDFs saved on this device.';
      for(const item of records.reverse()) {
        const row=document.createElement('div'), title=document.createElement('span');
        row.className='line'; title.textContent=item.name+' · '+new Date(item.time).toLocaleDateString();
        const get=document.createElement('button'), remove=document.createElement('button');
        get.textContent='Download'; get.onclick=()=>saveBlob(item.blob,item.name);
        remove.textContent='Delete';
        remove.onclick=async ()=>{
          if(!confirm('Delete this saved PDF from the browser?'))return;
          try{await localPDFs('delete',item.id);row.remove();
            if(!list.children.length) list.textContent='No PDFs saved on this device.';
          }catch{remove.textContent='Retry delete';}
        };
        row.append(title,get,remove); list.append(row);
      }
    } catch {list.textContent='Browser storage is unavailable.';}
  };
  initMonth();
  dropZone('report','report PDF');
  const clearInvoice=dropZone('invoice','Zoho invoice PDF');
  dropZone('snapshot','snapshot');
  addRow(); mode(false);
  setupZoho({
    invalidate,
    clearInvoice,
    loading:on=>on ? pending.add('zoho') : pending.delete('zoho'),
    attach(entry) { files.invoice=entry; invalidate(); }
  });
})();
