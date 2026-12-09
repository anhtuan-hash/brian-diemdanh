import { createClient } from '@supabase/supabase-js';

export const SANDBOX_ACCOUNT_ID = '2b172374-cde6-4a2e-a404-25d607ef6652';
export const SANDBOX_URL = 'https://lwgedsqsbaypgimifoay.supabase.co';
export const SANDBOX_KEY = String(import.meta.env.VITE_ATTENDANCE_SANDBOX_ANON_KEY || '').trim();
const MODE_KEY = 'pek-sandbox-mode-v1';
const EXPIRY_KEY = 'pek-sandbox-expiry-v1';
export const SANDBOX_AUTH_KEY = 'pek-sandbox-auth-v1';
const endpoint = SANDBOX_URL + '/functions/v1/pek-sandbox-session';

export function sandboxMode() {
  try { return sessionStorage.getItem(MODE_KEY) === '1'; } catch { return false; }
}
export const IS_SANDBOX = sandboxMode();
export function sandboxExpiry() {
  try { return Date.parse(sessionStorage.getItem(EXPIRY_KEY) || '') || 0; } catch { return 0; }
}
export function sandboxAuthOptions() {
  return { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
    storageKey: SANDBOX_AUTH_KEY, storage: window.sessionStorage };
}
async function callSession(client, action) {
  if (!SANDBOX_KEY || !client) throw new Error('Sandbox chưa được cấu hình.');
  const {data, error} = await client.auth.getSession();
  if (error || !data?.session?.access_token || data.session.user.id !== SANDBOX_ACCOUNT_ID)
    throw new Error('Phiên đăng nhập không hợp lệ.');
  const response = await fetch(endpoint, {method:'POST', cache:'no-store',
    headers:{'Content-Type':'application/json',apikey:SANDBOX_KEY,Authorization:'Bearer '+data.session.access_token},
    body:JSON.stringify({action})});
  const result = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(result.message || 'Không thể kết nối Sandbox.');
  return result;
}
export async function enterSandbox(productionClient) {
  if (IS_SANDBOX) throw new Error('Đã ở trong Sandbox.');
  const result = await callSession(productionClient,'start');
  if (!result.access_token || !result.refresh_token || !result.expires_at)
    throw new Error('Không nhận được phiên Sandbox.');
  const client = createClient(SANDBOX_URL, SANDBOX_KEY, {auth:sandboxAuthOptions()});
  const {data,error}=await client.auth.setSession({access_token:result.access_token,refresh_token:result.refresh_token});
  if(error || data.user?.id!==SANDBOX_ACCOUNT_ID) throw new Error('Không thể xác nhận phiên Sandbox.');
  client.auth.stopAutoRefresh();
  sessionStorage.setItem(EXPIRY_KEY,result.expires_at);
  sessionStorage.setItem(MODE_KEY,'1');
  try { await productionClient.auth.signOut({scope:'local'}); } catch { /* sandbox token never used against production */ }
  window.location.hash='#/attendance';
  window.location.reload();
}
export async function resetSandbox(client) {
  if(!IS_SANDBOX) throw new Error('Chỉ dùng trong Sandbox.');
  await callSession(client,'reset');
  window.location.hash='#/attendance';
  window.location.reload();
}
export async function exitSandbox(client,{expired=false}={}) {
  if(!IS_SANDBOX) return;
  if(!expired) await callSession(client,'end');
  try { await client?.auth.signOut({scope:'local'}); } catch { /* server has already ended the session or it expired */ }
  sessionStorage.removeItem(SANDBOX_AUTH_KEY);
  sessionStorage.removeItem(EXPIRY_KEY);
  sessionStorage.removeItem(MODE_KEY);
  window.location.hash='#/login';
  window.location.reload();
}
