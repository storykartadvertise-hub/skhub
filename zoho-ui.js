'use strict';
function setupZoho({invalidate,clearInvoice,loading,attach}) {
  const $=id=>document.getElementById(id);
  const base='http://127.0.0.1:47831';
  const local=location.origin===base;
  let key='', connected=false, automatic=false, customers=[], matches=[];
  let version=0, active=null;

  async function call(action,data={},signal) {
    const headers={'Content-Type':'application/json'};
    if (key) headers.Authorization='Bearer '+key;
    let response;
    try {
      response=await fetch(base+'/api/zoho',{
        method:'POST',headers,body:JSON.stringify({action,...data}),credentials:local?'same-origin':'omit',
        cache:'no-store',redirect:'error',signal
      });
    } catch {
      throw Error('Cannot reach the connector. Start it on this computer or use its local SK Hub page.');
    }
    if(!response.ok) {
      const info=await response.json().catch(()=>({}));
      throw Error(info.error||'Could not read Zoho Invoice. Reconnect and retry.');
    }
    return action==='pdf'?new Uint8Array(await response.arrayBuffer()):response.json();
  }
  function message(id,value,error=false) {
    $(id).textContent=value;
    $(id).classList.toggle('error',error);
  }
  function cancel() {
    version++;
    active?.abort();
    active=null;
    loading(false);
    clearInvoice();
    $('matchStatus').classList.remove('good');
    message('matchStatus','');
  }
  function issueMonth() {
    const period=$('invoicePeriod').value;
    if(period==='custom') return $('customMonth').value;
    const value=$('month').value;
    if(period!=='next'||!value) return value;
    const [y,m]=value.split('-').map(Number);
    return (m===12?y+1:y)+'-'+String(m%12+1).padStart(2,'0');
  }
  const describe=i=>[i.number,i.date,i.currency+' '+i.total,i.status].join(' · ');
  async function match(selected='') {
    if(!automatic) return;
    cancel();
    const current=version;
    const customer=$('customer').value,month=issueMonth();
    if(!selected) {
      matches=[];
      $('choiceLabel').hidden=true;
      $('invoiceChoice').replaceChildren(new Option('Choose an invoice',''));
    }
    if(!customer) return message('matchStatus','Select a Zoho client to fetch an invoice.');
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return message('matchStatus','Select a valid issue month.');
    const controller=active=new AbortController();
    loading(true);
    try {
      if(!selected) {
        message('matchStatus','Checking invoices for '+month+'…');
        const list=await call('invoices',{customer,month},controller.signal);
        if(current!==version) return;
        matches=list;
        if(!matches.length) return message('matchStatus','No final invoice issued in '+month+'. Check the issue month or upload a PDF.');
        if(matches.length>1) {
          for(const row of matches) $('invoiceChoice').add(new Option(describe(row),row.id));
          $('choiceLabel').hidden=false;
          return message('matchStatus',matches.length+' invoices found. Select one to attach.');
        }
        selected=matches[0].id;
      }
      const row=matches.find(item=>item.id===selected);
      if(!row) throw Error('Choose a matching invoice.');
      message('matchStatus','Fetching '+row.number+'…');
      const bytes=await call('pdf',{customer,month,invoice:selected},controller.signal);
      if(current!==version) return;
      const doc=await Reports.readPDF(bytes);
      if(current!==version) return;
      attach({bytes,doc,name:row.number+'.pdf'});
      message('matchStatus','Attached · '+describe(row)+' · '+doc.getPageCount()+' page(s)');
      $('matchStatus').classList.add('good');
    } catch(err) {
      if(current===version) message('matchStatus',err.message,true);
    } finally {
      if(current===version) { loading(false); active=null; }
    }
  }
  function setAuto(on) {
    automatic=on;
    cancel();
    $('invoiceDrop').hidden=on;
    $('zohoMatch').hidden=!connected;
    $('invoicePeriod').parentElement.parentElement.hidden=!on;
    $('customMonth').disabled=!on||$('invoicePeriod').value!=='custom';
    $('customLabel').hidden=$('customMonth').disabled;
    $('choiceLabel').hidden=true;
    $('useUpload').textContent=on?'Use a PDF upload instead':'Fetch from Zoho instead';
    if(on) match();
  }
  function selection() {
    const c=customers.find(item=>item.id===$('customer').value);
    $('client').value=c?.name||'';
    invalidate();
    if(automatic) match();
    else clearInvoice();
  }
  $('customer').onchange=selection;
  $('month').addEventListener('input',()=>{if(automatic) match(); else if(connected) clearInvoice();});
  $('invoicePeriod').onchange=()=>{
    $('customMonth').disabled=$('invoicePeriod').value!=='custom';
    $('customLabel').hidden=$('customMonth').disabled;
    match();
  };
  $('customMonth').oninput=()=>match();
  $('invoiceChoice').onchange=()=>match($('invoiceChoice').value);
  $('retryInvoice').onclick=()=>match();
  $('useUpload').onclick=()=>setAuto(!automatic);
  function lock(on) {
    for(const id of ['controls','download','preview','reset','history']) $(id).disabled=on;
  }
  async function connect() {
    lock(true);
    message('connectionStatus','Loading Zoho clients…');
    try {
      if(!local) {
        const code=$('pairCode').value.trim().toUpperCase();
        $('pairCode').value='';
        if(!/^[A-F0-9]{16}$/.test(code)) throw Error('Enter the 16-character pairing code from the connector.');
        key=(await call('pair',{code})).key;
      }
      customers=await call('clients');
      $('customer').replaceChildren(new Option('Select client',''));
      for(const c of customers) {
        const label=[c.name,c.company!==c.name?c.company:'','ID '+c.id].filter(Boolean).join(' · ');
        $('customer').add(new Option(label,c.id));
      }
      connected=true;
      $('client').value='';
      $('clientLabel').hidden=true;
      $('customerLabel').hidden=false;
      $('zohoSetup').hidden=true;
      $('zohoConnect').setAttribute('aria-expanded','false');
      $('zohoConnect').textContent='Disconnect Zoho';
      message('connectionStatus','Zoho connected · '+customers.length+' clients · Read only');
      setAuto(true);
    } catch(err) {
      message('connectionStatus',err.message,true);
      if(local) $('zohoConnect').textContent='Open Zoho setup';
    } finally {lock(false);}
  }
  $('pair').onclick=connect;
  $('zohoConnect').onclick=async()=>{
    if(!connected) {
      if(local) {location.assign('/');return;}
      $('zohoSetup').hidden=!$('zohoSetup').hidden;
      $('zohoConnect').setAttribute('aria-expanded',String(!$('zohoSetup').hidden));
      return;
    }
    lock(true);
    connected=false;
    setAuto(false);
    $('client').value='';
    $('clientLabel').hidden=false;
    $('customerLabel').hidden=true;
    $('customer').replaceChildren();
    $('invoiceChoice').replaceChildren();
    customers=[];matches=[];
    $('zohoConnect').textContent=local?'Open Zoho setup':'Connect Zoho';
    try {await call('disconnect');message('connectionStatus','Zoho disconnected.');}
    catch {message('connectionStatus','Tab disconnected. Close the connector window to end the local session.',true);}
    finally {key='';lock(false);invalidate();}
  };
  if(local) connect();
}
