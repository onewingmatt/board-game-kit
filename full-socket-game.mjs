import { io } from 'socket.io-client'
const URL='http://localhost:3201'
const once=(s,ev,to=5000)=>new Promise((res,rej)=>{const t=setTimeout(()=>rej(new Error('timeout:'+ev)),to); s.once(ev,d=>{clearTimeout(t);res(d)})})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const host = await new Promise(res=>{const s=io(URL,{transports:['websocket']}); s.on('connect',()=>res(s))})
host.emit('room:create',{playerName:'Alice'})
const self = await once(host,'player:self')
const rs = await once(host,'room:state')
console.log('room',rs.code,'alice',self.playerId)
host.emit('room:add-bot',{difficulty:'medium'}); await sleep(300)
host.emit('room:add-bot',{difficulty:'hard'}); await sleep(300)
host.emit('room:add-bot',{difficulty:'easy'}); await sleep(300)
let last=null
host.on('game:state',v=>{ last=v })
host.on('game:over',v=>{ last=v; console.log('GAME OVER winner',v.winnerId, 'scores',v.scores) })
host.emit('game:start')
await sleep(800)
console.log('after start last phase',last?.phase,'trick',last?.trickCount,'hand',last?.handsPlayed)
// play until game_over: whenever it's Alice's turn, pick first legal card
let moves=0
while (moves<500) {
  await sleep(150)
  if (!last) break
  if (last.phase==='game_over') break
  if (last.phase==='hand_over') { await sleep(300); continue }
  const me = last.me, active = last.players[last.activeIndex]
  if (active!==me) { await sleep(200); continue }
  // alice's turn
  const legal = (()=>{ if(last.trickSuit===null) return last.hand; const has=last.hand.some(c=>c.suit===last.trickSuit); return last.hand.filter(c=> has ? c.suit===last.trickSuit : true) })()
  if (!legal.length) break
  const card = legal[0]
  // console.log('Alice plays',card,'trickSuit',last.trickSuit)
  host.emit('game:play-card', card)
  moves++
  await sleep(400)
}
console.log('loop done moves',moves,'last phase',last?.phase,'winner',last?.winnerId,'scores',JSON.stringify(last?.scores),'handsPlayed',last?.handsPlayed)
host.close()
