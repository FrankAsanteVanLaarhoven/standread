import assert from 'node:assert/strict'

const replace=(s,from,to)=>{assert.ok(s.includes(from),'Probe anchor missing: '+from);return s.replace(from,to)}
export function instrument(path,source){
 let s=source
 if(path.endsWith('/simulation.ts')){
  const original='const bodies=Object.fromEntries(intents.map(intent=>[intent.id,stepBody(state.bodies[intent.id],intent.x,intent.z,intent.sprint,TICK_SECONDS,team.roles[intent.id]!==\'GK\',.32)]))'
  s=replace(s,original,`globalThis.__probeTick=tick;
    globalThis.__record?.('intent',{tick,id:'home-9',prior:state.bodies['home-9'],intent:intents.find(i=>i.id==='home-9')});
    const bodies=Object.fromEntries(intents.map(intent=>{globalThis.__probeActor=intent.id;const body=stepBody(state.bodies[intent.id],intent.x,intent.z,intent.sprint,TICK_SECONDS,team.roles[intent.id]!=='GK',.32);globalThis.__record?.('motor-result',{tick,id:intent.id,body});return [intent.id,body]}));globalThis.__probeActor=null;`)
 }
 if(path.endsWith('/motor.ts')){
  s=replace(s,'return Math.atan2(-vx, -vz)',`const value=Math.atan2(-vx,-vz);globalThis.__record?.('facingYaw',{vx,vz,value});return value`)
  s=replace(s,'return { x: -Math.sin(yaw), z: -Math.cos(yaw) }',`const sin=Math.sin(yaw),cos=Math.cos(yaw);globalThis.__record?.('bodyForward',{yaw,sin,cos});return {x:-sin,z:-cos}`)
  s=replace(s,'return current + Math.sign(delta) * step',`const result=current+Math.sign(delta)*step;globalThis.__record?.('turnTo',{current,target,speed,dt,delta,step,result});return result`)
  s=replace(s,'const mag = pushing ? Math.min(1, wish) : 0',`const mag = pushing ? Math.min(1, wish) : 0;globalThis.__record?.('motor-input',{body,wishX,wishZ,dt,step,wish,top,pushing,nx,nz,mag})`)
  s=replace(s,'const forward = bodyForward(yaw)',`globalThis.__record?.('motor-yaw',{speed,yaw});const forward = bodyForward(yaw)`)
  s=replace(s,'return { x, z, vx, vz, yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)) }',`const sin=Math.sin(yaw),cos=Math.cos(yaw),normalized=Math.atan2(sin,cos);globalThis.__record?.('motor-normalize',{x,z,vx,vz,yaw,sin,cos,normalized});return {x,z,vx,vz,yaw:normalized}`)
 }
 if(path.endsWith('/football-interaction.ts')){
  s=replace(s,'const angular = Math.atan2(Math.sin(b.yaw - prior.yaw), Math.cos(b.yaw - prior.yaw)) / DT',`globalThis.__probeActor=p.id;
    const delta=b.yaw-prior.yaw,sin=Math.sin(delta),cos=Math.cos(delta),atan=Math.atan2(sin,cos);
    const angular=atan/DT;
    globalThis.__record?.('angular',{tick,playTick,id:p.id,body:b,prior,delta,sin,cos,atan,dt:DT,angular,scaled:angular*1e9,rounded:Math.round(angular*1e9),quantized:Math.round(angular*1e9)/1e9,speed});`)
 }
 return s
}

export const entry=`
import {createSimulation,stepSimulation} from './lib/league/simulation.ts';
import {canonical} from './experiments/m22-baseline/measure.mjs';
globalThis.__auditRun=(f,collect=false)=>{
 const records=[],texts=[];
 const encode=(v)=>{if(typeof v==='number'){const a=new DataView(new ArrayBuffer(8));a.setFloat64(0,v,false);return {value:v,hex:a.getBigUint64(0,false).toString(16).padStart(16,'0'),decimal17:v.toPrecision(17)}}if(Array.isArray(v))return v.map(encode);if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]));return v};
 globalThis.__probeTick=0;globalThis.__probeActor=null;
 globalThis.__record=collect?(stage,values)=>{const id=values.id??globalThis.__probeActor;if(id!=='home-9')return;records.push({tick:globalThis.__probeTick,stage,values:encode(values)})}:null;
 let state=createSimulation(f.setup,f.seed,f.rulesVersion);texts.push(canonical(state));
 for(const input of f.inputs){state=stepSimulation(state,input);texts.push(canonical(state))}
 globalThis.__record=null;globalThis.__probeActor=null;
 return {texts,records};
};`
