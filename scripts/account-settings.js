import {EmailAuthProvider, reauthenticateWithCredential, updatePassword, verifyBeforeUpdateEmail, reload}
  from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';

const launch = document.getElementById('wcAccountSettings');
const profile = document.getElementById('wcProfileOverlay');
const dialog = document.createElement('dialog');
dialog.id = 'wcIdentity';
dialog.setAttribute('aria-labelledby','wcIdentityTitle');
dialog.innerHTML = `
  <header><h2 id="wcIdentityTitle" tabindex="-1">Account settings</h2>
    <button type="button" id="idClose" aria-label="Close account settings">×</button></header>
  <p>Current sign-in email<br><strong id="idAddress"></strong></p>
  <p id="idProvider"></p>
  <div id="idActions">
    <button type="button" id="idEmail">Change email</button>
    <button type="button" id="idPassword">Change password</button>
  </div>
  <form hidden autocomplete="off">
    <label>Current password<input type="password" id="idCurrent" autocomplete="current-password" required></label>
    <label>New email<input type="email" id="idNext" autocomplete="email" required></label>
    <label>New password<input type="password" id="idNew" autocomplete="new-password" minlength="6" required></label>
    <label>Confirm new password<input type="password" id="idAgain" autocomplete="new-password" minlength="6" required></label>
    <button type="submit" id="idSubmit"></button>
    <button type="button" id="idCancel">Cancel</button>
  </form>
  <p role="status" aria-live="polite" id="idStatus"></p>
  <button type="button" id="idCheck" hidden>Check email verification</button>`;
document.body.append(dialog);
const byId = id => dialog.querySelector('#id'+id);
const form = dialog.querySelector('form');
const say = message => { byId('Status').textContent = message; };
const linked = user => user.providerData.find(p => p.providerId === 'password');
let active;
const guardReady = () => window.wcAdventureGuard?.valid() && !window.wcAdventureGuard.paused();
const guardNotice = new MutationObserver(() => {
  if(active && (document.getElementById('wcSaveBlocked') || document.getElementById('wcSavePaused'))) close();
});
function close(){
  guardNotice.disconnect();
  active?.unsubscribe?.();
  active = null;
  form.reset();
  byId('Address').textContent = '';
  say('');
  dialog.close();
}
function valid(session){
  if(!session || active !== session || !dialog.open) return false;
  const current = session.auth.currentUser;
  if(profile.hidden || !guardReady() || current !== session.user || current?.uid !== session.uid || window.wcAccountActions?.getUser()?.uid !== session.uid){
    close();
    return false;
  }
  return true;
}
function choose(mode){
  const session = active;
  if(!valid(session)) return;
  session.request++;
  session.mode = mode;
  form.reset();
  form.hidden = !mode;
  byId('Actions').hidden = !!mode || !linked(session.user)?.email;
  byId('Check').hidden = !!mode || !linked(session.user)?.email;
  byId('Check').disabled = byId('Submit').disabled = false;
  byId('Cancel').hidden = false;
  for(const field of form.querySelectorAll('input')){
    field.disabled = !mode || (field.id !== 'idCurrent' && (field.id === 'idNext') !== (mode === 'email'));
    field.parentElement.hidden = field.disabled;
  }
  byId('Submit').textContent = mode === 'email' ? 'Send verification email' : 'Update password';
  say(mode === 'email' ? 'Your sign-in email stays the same until you verify the new address.' : '');
  (mode ? byId('Current') : document.getElementById('wcIdentityTitle')).focus();
}
function display(user){
  const google = user.providerData.some(p => p.providerId === 'google.com');
  byId('Address').textContent = user.email || 'Unavailable';
  byId('Provider').textContent = linked(user)?.email
    ? 'Enter your current Wheel Child password to confirm changes.' + (google ? ' Your Google Account stays separate.' : '')
    : google ? 'Manage your email and password in your Google Account.' : 'Manage your credentials with your sign-in provider.';
}
launch.onclick = () => {
  const auth = window.wcFirebase?.auth, user = auth?.currentUser;
  if(!user || !guardReady() || profile.hidden || active || user.uid !== window.wcAccountActions?.getUser()?.uid) return;
  const session = active = {auth,user,uid:user.uid,email:user.email,request:0};
  display(user);
  guardNotice.observe(document.body,{childList:true});
  dialog.showModal();
  choose(null);
  session.unsubscribe = auth.onAuthStateChanged(() => valid(session));
};
if(dialog.showModal) launch.hidden = false;
byId('Email').onclick = () => choose('email');
byId('Password').onclick = () => choose('password');
byId('Cancel').onclick = () => choose(null);
byId('Close').onclick = close;
dialog.addEventListener('keydown', e => { if(e.key === 'Escape'){e.preventDefault();e.stopPropagation();close();} });
dialog.addEventListener('cancel', e => {e.preventDefault();close();});
window.addEventListener('pagehide',close);
new MutationObserver(() => {if(profile.hidden && active) close();}).observe(profile,{attributes:true,attributeFilter:['hidden']});

function failure(error){
  switch(error?.code){
    case 'auth/invalid-user-token': case 'auth/user-not-found': case 'auth/user-token-expired': case 'auth/user-disabled': case 'auth/requires-recent-login':
      return 'Sign in again before making changes.';
    case 'auth/invalid-credential': case 'auth/wrong-password':
      return 'Could not confirm your current password. Try again.';
    case 'auth/weak-password': case 'auth/password-does-not-meet-requirements':
      return 'Choose a stronger password and try again.';
    case 'auth/too-many-requests': return 'Please wait before trying again.';
    default: return 'Could not confirm this request. Check your sign-in details and connection before retrying.';
  }
}
form.onsubmit = async event => {
  event.preventDefault();
  const s = active;
  if(!valid(s) || !s.mode || byId('Submit').disabled) return;
  const provider = linked(s.user)?.email, email = s.mode === 'email';
  if(!provider || s.user.email !== s.email) return close();
  const next = email ? byId('Next').value.trim() : byId('New').value;
  const credential = EmailAuthProvider.credential(provider,byId('Current').value);
  const mismatch = !email && next !== byId('Again').value;
  form.reset();
  if(mismatch) return say('New passwords must match. Re-enter your passwords.');
  if(email && next.toLowerCase() === s.email?.toLowerCase()) return say('Enter a different email address.');
  const request = ++s.request;
  for(const input of form.querySelectorAll('input')) input.disabled = true;
  byId('Submit').disabled = byId('Check').disabled = true;
  say('Checking your password…');
  try {
    await reauthenticateWithCredential(s.user,credential);
    if(!valid(s) || request !== s.request) return;
    if(s.email !== s.user.email || provider !== linked(s.user)?.email) return close();
    byId('Cancel').hidden = true;
    say('Request in progress. Closing this window won’t cancel it.');
    if(email) await verifyBeforeUpdateEmail(s.user,next);
    else await updatePassword(s.user,next);
    if(!valid(s) || request !== s.request) return;
    if(email) s.pending = true;
    choose(null);
    say(email ? 'Check the new inbox for a verification link. Your email change is pending until verified.' : 'Password updated.');
  }catch(error){
    if(!valid(s) || request !== s.request) return;
    choose(s.mode);
    say(failure(error));
  }
};
byId('Check').onclick = async () => {
  const s = active;
  if(!valid(s) || !linked(s.user)?.email || s.mode || byId('Check').disabled) return;
  const request = ++s.request;
  byId('Check').disabled = true;
  say('Checking verification…');
  try {
    await reload(s.user);
    if(!valid(s) || request !== s.request) return;
    const pending=s.pending, previous=s.email;
    s.email=s.user.email;
    display(s.user);
    choose(null);
    if(pending && s.user.emailVerified && s.email && s.email!==previous){
      s.pending=null;
      say('New sign-in email verified.');
    }else if(pending && linked(s.user)?.email){
      say('Verification is still pending. You may need to sign in again after verification.');
    }else say('Sign-in details refreshed. If you requested a change, check the address above after verifying your new inbox.');
  }catch(error){
    if(valid(s) && request === s.request) say(failure(error));
  }finally{
    if(valid(s) && request === s.request) byId('Check').disabled = false;
  }
};
