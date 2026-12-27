// A DNS absolute name ends with a dot. WebKit rejects that spelling
// when checking the relay's certificate. Only normalize the known relay
// host suffix for the browser HTTP and WebSocket constructors.
function relayUrl(value){
 return value.replace(/^((?:https|wss):\/\/[a-z0-9-]+\.relay\.n0\.iroh\.link)\.(?=[:/]|$)/i,'$1')
}

// wasm-bindgen caches an instance only after instantiation. If startup
// overlaps, a second instance replaces the first one's callback table.
// Share initialization, never endpoint identities, sockets or permissions.
let iphoneTransportReady;
function initializeIphoneTransport(options){
 return iphoneTransportReady??=__wbg_init(options).catch(error=>{
  iphoneTransportReady=undefined;
  throw error
 })
}
