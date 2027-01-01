'use strict';
// All requests are server-to-server. Never derive the upstream host from a callback.
const regions = {in:'in',com:'com',eu:'eu','com.au':'com.au',jp:'jp',ca:'ca'};
const scopes='ZohoInvoice.contacts.READ,ZohoInvoice.invoices.READ';
class Problem extends Error {
  constructor(message,status=400) { super(message); this.status=status; }
}
function check(ok,message='Invalid request.',status) {
  if (!ok) throw new Problem(message,status);
}
function id(value) {
  check(typeof value==='string' && /^\d{1,30}$/.test(value),'Invalid Zoho ID.');
  return value;
}
function validate(config) {
  check(Object.hasOwn(regions, config.region),'Select the Zoho account region.');
  id(config.org);
  check([config.client_id,config.client_secret].every(s=>typeof s==='string' && /^[\w.~-]{5,300}$/.test(s)),
    'Check your server-based app credentials.');
}
function accounts(dc) { return dc==='ca'?'https://accounts.zohocloud.ca':'https://accounts.zoho.'+dc; }
function authorize(config,redirect,state) {
  validate(config);
  const params=new URLSearchParams({scope:scopes,client_id:config.client_id,redirect_uri:redirect,
    state,response_type:'code',access_type:'offline',prompt:'consent'});
  return accounts(config.region)+'/oauth/v2/auth?'+params;
}
function eligible(inv,customer,month) {
  return String(inv.customer_id)===customer && /^\d{4}-\d\d-\d\d$/.test(inv.date) &&
    inv.date.slice(0,7)===month && ['sent','overdue','paid','unpaid','partially_paid','viewed'].includes(inv.status);
}
function parseJSON(text) {
  // JSON integer IDs must never be rounded by JavaScript.
  return JSON.parse(text, (key,value,context)=>{
    if (typeof value==='number' && key.endsWith('_id')) {
      check(context?.source || Number.isSafeInteger(value),'Zoho returned an unreadable ID.',502);
      return context?.source ?? String(value);
    }
    return value;
  });
}
function zoho(config,request=fetch) {
  validate(config);
  const {region,client_id,client_secret,org}=config;
  let access, refresh, expires, renewing;
  async function token(fields) {
    const response=await request(accounts(region)+'/oauth/v2/token',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
      body:new URLSearchParams({client_id,client_secret,...fields})
    });
    const data=await response.json();
    check(response.ok && typeof data.access_token==='string' && data.access_token,
      'Zoho sign-in failed. Check the data centre and OAuth settings and reconnect.',401);
    access=data.access_token;
    refresh=data.refresh_token||refresh;
    expires=Date.now()+Math.max(1,Number(data.expires_in||3600)-75)*1000;
  }
  async function get(path,params={},pdf=false,retry=true) {
    if (!access || Date.now()>=expires) {
      check(refresh,'Session expired. Reconnect Zoho.',401);
      renewing??=token({grant_type:'refresh_token',refresh_token:refresh}).finally(()=>{renewing=null;});
      await renewing;
    }
    const used=access;
    const res=await request('https://www.zohoapis.'+region+'/invoice/v3/'+path+'?'+new URLSearchParams(params),{
      headers:{'X-com-zoho-invoice-organizationid':org,Authorization:'Zoho-oauthtoken '+used,
        Accept:pdf?'application/pdf':'application/json'},signal:AbortSignal.timeout(30000),redirect:'error'
    });
    if (res.status===401 && retry && refresh) {
      if (access===used) expires=0;
      return get(path,params,pdf,false);
    }
    check(res.status!==429,'Zoho rate limit reached. Retry in a few minutes.',429);
    check(res.ok, 'Zoho request failed ('+res.status+'). Check the organization, region and permissions.',502);
    if (pdf) {
      const max=40*1024*1024;
      check(/^application\/pdf\b/i.test(res.headers.get('content-type')||''),'Zoho did not return a PDF.',502);
      const chunks=[]; let length=0;
      for await (const chunk of res.body) {
        length+=chunk.length;
        check(length<=max,'Invoice exceeds 40 MB.',413);
        chunks.push(chunk);
      }
      const result=Buffer.concat(chunks);
      check(result.subarray(0,1024).includes('%PDF-'),'Invalid invoice PDF.',502);
      return result;
    }
    const data=parseJSON(await res.text());
    check(data.code===0,'Zoho could not complete the request. Check the organization ID and access.',502);
    return data;
  }
  async function all(path,params={}) {
    const rows=[];
    for(let page=1;page<=100;page++) {
      const data=await get(path,{...params,page,per_page:200});
      check(Array.isArray(data[path]),'Unexpected list from Zoho.',502);
      rows.push(...data[path]);
      if (data.page_context?.has_more_page===false ||
          (data.page_context?.has_more_page==null && data[path].length<200)) return rows;
    }
    throw new Problem('Too many results to match safely. Upload the PDF manually.',422);
  }
  return {
    login:(code,redirect_uri)=>token({grant_type:'authorization_code',code,redirect_uri}),
    async clients() {
      const contacts=await all('contacts');
      return contacts.filter(c=>!c.contact_type || c.contact_type==='customer' || c.is_customer===true)
        .map(c=>({id:id(c.contact_id),name:c.contact_name||c.company_name||c.contact_id,company:c.company_name||''}))
        .sort((a,b)=>a.name.localeCompare(b.name));
    },
    async invoices(customer,month) {
      id(customer);
      check(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month),'Choose an invoice month.');
      const [year,m]=month.split('-').map(Number);
      const end=new Date(Date.UTC(year,m,0)).getUTCDate();
      const list=await all('invoices',{customer_id:customer,date_start:month+'-01',date_end:month+'-'+end});
      const matches=new Map();
      for(const inv of list.filter(inv=>eligible(inv,customer,month))) {
        const key=id(inv.invoice_id);
        matches.set(key,{id:key,number:inv.invoice_number||key,date:inv.date,total:inv.total,
          currency:inv.currency_code||'',status:inv.status});
      }
      return [...matches.values()].sort((a,b)=>b.date.localeCompare(a.date));
    },
    async pdf(customer,month,invoice) {
      id(customer); id(invoice);
      check(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month));
      const path='invoices/'+invoice;
      const {invoice:inv}=await get(path);
      check(inv && String(inv.invoice_id)===invoice && eligible(inv,customer,month),
        'The invoice no longer matches. Refresh the invoice list.',409);
      return get(path,{accept:'pdf'},true);
    }
  };
}
module.exports={Problem,check,authorize,zoho,parseJSON};
