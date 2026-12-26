// Read-only inspection. Never print Graph responses, links, errors or credentials.
const {IG_USER_ID: id, IG_ACCESS_TOKEN: ig, FB_ACCESS_TOKEN: fb} = process.env;
const valid = value => /^\d+$/.test(value ?? '');
async function get(path, token, fields) {
  const u = new URL('https://graph.facebook.com/v23.0/'+path);
  if (fields) u.searchParams.set('fields',fields);
  u.searchParams.set('limit','100');
  const r = await fetch(u,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
  const j = await r.json();
  if (!r.ok || j.error) {
    console.log('Meta check: HTTP',r.status,'code',Number(j.error?.code));
    return null;
  }
  return j;
}
async function check(){
  if (!ig || !valid(id)) return false;
  const user = await get(id,ig,'id,username');
  if (user?.id !== id || user.username !== 'omnifit.world') return false;
  console.log('Meta check: Instagram identity verified');
  let igPublish=false, fbPublish=false;
  for (const [key,t] of [['instagram',ig],['facebook',fb||ig]]){
    const p = await get('me/permissions',t);
    const has = name => p?.data?.some(x=>x.permission===name && x.status==='granted');
    if(key==='instagram') igPublish = !!has('instagram_content_publish');
    else fbPublish = !!has('pages_show_list') && !!has('pages_manage_posts') && !!has('pages_read_engagement');
    console.log('Meta check:',key,'permission list available',!!p?.data);
    for(const name of key==='instagram'?['instagram_content_publish']:['pages_show_list','pages_read_engagement','pages_manage_posts'])
      console.log('Meta check:',name,has(name)?'granted':'unconfirmed');
  }
  const pages = await get('me/accounts',fb||ig,'id,instagram_business_account{id},tasks,access_token');
  const match = pages?.data?.filter(x=>x.instagram_business_account?.id===id) || [];
  if(match.length!==1 || !valid(match[0].id)) {
    console.log('Meta check: no unique linked Page verified');
    return false;
  }
  const page = match[0];
  const create = page.tasks?.some(t=>['CREATE_CONTENT','PROFILE_PLUS_CREATE_CONTENT','PROFILE_PLUS_FULL_CONTROL'].includes(t));
  console.log('Meta check: linked Page',page.id,'content task',!!create,'Page credential available',!!page.access_token);
  return !!(create && page.access_token && igPublish && fbPublish);
}
check().then(ok=>console.log('Meta check: all prerequisites verified',ok)).catch(()=>{console.log('Meta check: request failed');process.exitCode=1});
