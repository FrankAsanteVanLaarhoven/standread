import {z} from 'zod'
import type {SimulationSetup,SimulationInput} from './simulation.ts'
export const M21_RULES='standread-football-m2.1-v3' as const
export const teamConfigSchema=z.object({revision:z.literal('m21-policy-v1'),control:z.enum(['automatic','human','neutral']),activeIds:z.array(z.string()).max(22).refine(ids=>new Set(ids).size===ids.length).optional(),roles:z.record(z.string(),z.enum(['GK','D','M','F']))}).strict()
export type TeamConfig=z.infer<typeof teamConfigSchema>
export type TeamSetup=SimulationSetup & {team:TeamConfig}
export type TeamState=TeamConfig & {phase:'home'|'away'|'loose';previousActor:string|null;previousAction:SimulationInput;intents?:ActorIntent[]}
export type ActorIntent={id:string;x:number;z:number;sprint:boolean;shoot:boolean;passTargetId:string|null}
export const TEAM_FORMATION=[{x:0,z:49,role:'GK' as const},...[-23,-8,8,23].map(x=>({x,z:32,role:'D' as const})),...[-23,-8,8,23].map(x=>({x,z:15,role:'M' as const})),...[-9,9].map(x=>({x,z:3,role:'F' as const}))]
export function createTeamSetup(control:TeamConfig['control']='human'):TeamSetup{
 const roles:TeamConfig['roles']={}
 const players=(['home','away'] as const).flatMap(side=>TEAM_FORMATION.map((a,i)=>{const id=`${side}-${i}`;roles[id]=a.role;return {id,side,body:{x:side==='home'?a.x:-a.x,z:side==='home'?a.z:-a.z,vx:0,vz:0,yaw:side==='home'?0:Math.PI}}}))
 return {players,controlledId:'home-9',holder:{id:'home-9',side:'home'},ball:{x:-9,y:.11,z:3},team:{revision:'m21-policy-v1',control,roles}} as TeamSetup
}
export function validateTeamSetup(setup:TeamSetup){
 const config=teamConfigSchema.parse(setup.team)
 if(config.activeIds?.some(id=>!setup.players.some(p=>p.id===id)))throw new Error('Unknown active actor')
 if(setup.players.length!==22||Object.keys(config.roles).length!==22)throw new Error('Team rules require22explicit actor roles')
 for(const side of ['home','away']){
  const actors=setup.players.filter(p=>p.side===side),roles=actors.map(p=>config.roles[p.id])
  if(actors.length!==11||roles.filter(r=>r==='GK').length!==1||roles.filter(r=>r==='D').length!==4||roles.filter(r=>r==='M').length!==4||roles.filter(r=>r==='F').length!==2)throw new Error('Team formation requires1GK/4D/4M/2F per side')
 }
 if(Object.keys(config.roles).some(id=>!setup.players.some(p=>p.id===id)))throw new Error('Unknown actor role')
 return config
}
export function validateIntents(setup:SimulationSetup,intents:readonly ActorIntent[]){
 const ids=new Set(intents.map(p=>p.id))
 if(ids.size!==setup.players.length||intents.length!==setup.players.length||setup.players.some(p=>!ids.has(p.id)))throw new Error('Actor frame must contain each player exactly once')
 for(const action of intents){
  if(!Number.isFinite(action.x)||!Number.isFinite(action.z)||Math.hypot(action.x,action.z)>1+1e-9)throw new Error('Invalid actor movement')
  if(action.passTargetId&&!setup.players.some(p=>p.id===action.passTargetId&&p.id!==action.id&&p.side===setup.players.find(p=>p.id===action.id)!.side))throw new Error('Invalid same-side pass target')
 }
}
