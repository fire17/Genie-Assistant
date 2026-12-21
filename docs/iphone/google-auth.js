// The sign-in helper is active only as the direct child of Genie. Never
// initialize Google on a standalone visit or under a foreign ancestor.
(()=>{
 'use strict';
 function embedded(){
  try{
   return isSecureContext&&parent!==window&&parent===top&&parent.location.origin===location.origin&&
    frameElement?.id==='browserGoogleFrame'&&frameElement.contentWindow===window
  }catch{return false}
 }
 if(!embedded())return;
 const script=document.createElement('script');
 script.src='https://accounts.google.com/gsi/client';
 script.onload=()=>{
  const oauth=window.google?.accounts?.oauth2;
  if(!embedded()||typeof oauth?.initTokenClient!=='function')return;
  // A direct same-origin call retains the initiating click. The frame is
  // discarded after one attempt. No authorization URL or message relay.
  window.beginGoogleGrant=(event,id,scope,complete)=>{
   if(!embedded()||!event.isTrusted||event.type!=='click'||
     event.currentTarget!==parent.document.getElementById('browserGoogleConnect'))return complete('cancelled');
   delete window.beginGoogleGrant;
   const client=oauth.initTokenClient({
    client_id:id,scope,include_granted_scopes:false,prompt:'select_account',
    callback:reply=>{
     if(reply?.error||typeof reply?.scope!=='string'||reply.scope.trim()!==scope||
       (reply.token_type!=null&&!/^bearer$/i.test(reply.token_type)))return complete('auth');
     complete(null,reply.access_token,Number(reply.expires_in))
    },
    error_callback:error=>complete(error?.type==='popup_closed'?'cancelled':
     error?.type==='popup_failed_to_open'?'unsupported':'connection')
   });
   client.requestAccessToken()
  }
 };
 document.head.append(script)
})();
