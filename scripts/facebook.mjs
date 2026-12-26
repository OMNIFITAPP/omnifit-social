import {readFileSync,lstatSync} from 'node:fs';
import {createHash} from 'node:crypto';
const page='1254141734447829', ig='17841438694723238';
const {POST,CONFIRMATION,FB_ACCESS_TOKEN,ENABLED}=process.env;
function check(ok,msg){if(!ok){console.log('FB blocked:',msg);throw Error()}}
async function request(path,token,params,write=false){
  const u=new URL('https://graph.facebook.com/v23.0/'+path);
  const body=new URLSearchParams(params);
  if(!write) u.search=body.toString();
  const r=await fetch(u,{method:write?'POST':'GET',body:write?body:undefined,headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(45000)});
  const j=await r.json();
  check(r.ok && !j.error,'Graph HTTP '+r.status+' code '+Number(j.error?.code));
  return j;
}
async function main(){
  check(/^[a-z0-9-]{1,64}$/.test(POST||''),'invalid post ID');
  const file='facebook/'+POST+'.json';
  check(lstatSync('facebook').isDirectory() && lstatSync(file).isFile(),'regular files only');
  const bytes=readFileSync(file), hash=createHash('sha256').update(bytes).digest('hex');
  const data=JSON.parse(bytes);
  check(Object.keys(data).sort().join()==='images,message,page,status','unexpected format');
  const {images,message}=data;
  check(data.status==='approved' && data.page===page && typeof message==='string' && message.trim(),'approval or target missing');
  check(Array.isArray(images) && images.length<=10 && new Set(images).size===images.length,'invalid image count');
  for(const name of images)check(/^[a-zA-Z0-9_-]+\.(png|jpe?g)$/.test(name),'invalid filename');
  check(lstatSync('assets').isDirectory(),'assets folder');
  const photos=images.map(name=>{
    const path='assets/'+POST+'/'+name;
    check(lstatSync('assets/'+POST).isDirectory() && lstatSync(path).isFile(),'image missing');
    return readFileSync(path);
  });
  const digest=createHash('sha256').update(hash);
  for(const photo of photos)digest.update(createHash('sha256').update(photo).digest());
  const approval=digest.digest('hex');
  console.log('FB reviewed bundle SHA256',approval);
  if(!CONFIRMATION){console.log('Preview only. Nothing sent.');return}
  check(ENABLED==='true' && CONFIRMATION===approval && FB_ACCESS_TOKEN,'disabled, missing credential or confirmation mismatch');
  const perms=await request('me/permissions',FB_ACCESS_TOKEN,{});
  check(['pages_show_list','pages_read_engagement','pages_manage_posts'].every(p=>perms.data.some(x=>x.permission===p && x.status==='granted')),'permissions');
  const pages=await request('me/accounts',FB_ACCESS_TOKEN,{fields:'id,instagram_business_account{id},tasks,access_token',limit:100});
  const p=pages.data.find(x=>x.id===page && x.instagram_business_account?.id===ig);
  check(p?.access_token && p.tasks?.some(t=>['CREATE_CONTENT','PROFILE_PLUS_CREATE_CONTENT','PROFILE_PLUS_FULL_CONTROL'].includes(t)),'linked Page');
  const recent=await request(page+'/published_posts',p.access_token,{fields:'message',limit:100});
  check(Array.isArray(recent.data) && !recent.data.some(x=>x.message?.trim()===message.trim()),'duplicate or unreadable history');
  const form={message};
  for(const [i,buf] of photos.entries()){
    const f=new FormData();f.set('published','false');f.set('source',new Blob([buf],{type:images[i].endsWith('.png')?'image/png':'image/jpeg'}),images[i]);
    const r=await fetch('https://graph.facebook.com/v23.0/'+page+'/photos',{method:'POST',headers:{Authorization:'Bearer '+p.access_token},body:f,redirect:'error',signal:AbortSignal.timeout(45000)});
    const j=await r.json();
    check(r.ok && /^\d+$/.test(j.id||''),'photo upload');
    form['attached_media['+i+']']=JSON.stringify({media_fbid:j.id});
  }
  const result=await request(page+'/feed',p.access_token,form,true);
  check(/^[0-9_]+$/.test(result.id||''),'unknown result');
  console.log('FB post ID',result.id);
}
main().catch(()=>{console.log('Stopped. Check the Page before any retry.');process.exitCode=1});
