// A DNS absolute name ends with a dot. WebKit rejects that spelling
// when checking the relay's certificate. Only normalize the known relay
// host suffix for the browser HTTP and WebSocket constructors.
function relayUrl(value){
 return value.replace(/^((?:https|wss):\/\/[a-z0-9-]+\.relay\.n0\.iroh\.link)\.(?=[:/]|$)/i,'$1')
}
