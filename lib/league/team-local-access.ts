/** Explicit local laboratory opt-in; never an authentication or hosting bypass. */
export function localTeamPractice(host:string|null,enabled:string|undefined,hosted:string|undefined){
 if(enabled!=='1'||hosted==='1'||!host)return false
 try{const url=new URL(`http://${host}`);return !url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)}catch{return false}
}
