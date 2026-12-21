import {DatabaseSync} from 'node:sqlite'
import worker from './worker.mjs'
import {createHmac} from 'node:crypto'
const db=new DatabaseSync(':memory:')
const DB={
  batch:async statements=>statements.map(q=>q.run()),
  prepare(sql){
    const st=db.prepare(sql)
    return {run:()=>st.run(),bind:(...values)=>({run:()=>st.run(...values),first:()=>st.get(...values)})}
  }
}
const origin='https://preview.example.org'
const env={DB,ORIGIN:origin,LIMIT:{limit:()=>({success:true})}}
const check=(flag,msg)=>{if(!flag)throw Error(msg)}
const post=(route,b,headers={origin,'content-type':'application/json'})=>worker.fetch(
  new Request(origin+'/api/'+route,{method:'POST',headers,body:JSON.stringify(b)}),env)
const form={customer:'Test',email:'test@example.org',plan:1,project:'example.org',amount:1,attempt:crypto.randomUUID()}
check((await post('checkout',form)).status===503,'unconfigured')
check((await post('lead',form)).ok,'lead')
check((await post('lead',form)).ok,'duplicate lead')
check(db.prepare('SELECT count(*) AS n FROM sandbox_orders').get().n===1,'only one row')
check((await post('lead',{...form,customer:'Other'})).status===409,'conflict')
check((await post('lead',form,{})).status===403,'origin')
env.STRIPE_SECRET='sk_test_fixture'
env.STRIPE_WEBHOOK_SECRET='whsec_fixture'
const session='cs_test_123456789012345'
const id='test-'+form.attempt
db.prepare("INSERT INTO sandbox_orders(id, plan, amount, brief, state, session) VALUES(?,1,18000,'{}','pending',?)").run(id,session)
const event={id:'evt_fixture',created:Math.floor(Date.now()/1000),type:'checkout.session.completed',livemode:false,
  data:{object:{id:session,amount_total:18000,currency:'usd',livemode:false,mode:'subscription',payment_status:'paid',
    metadata:{site:'crestmout-sandbox',order_id:id}}}}
const deliver=(key=env.STRIPE_WEBHOOK_SECRET)=>{
  const sig=createHmac('sha256',key).update(event.created+'.'+JSON.stringify(event)).digest('hex')
  return post('webhook',event,{'stripe-signature':'t='+event.created+',v1='+sig})
}
check((await deliver('wrong')).status===400,'bad signature')
check((await deliver()).ok,'valid signature')
check((await deliver()).ok,'repeat event')
check(db.prepare('SELECT count(*) AS n FROM sandbox_events').get().n===1,'single event')
check((await (await post('status',{session})).json()).state==='paid','confirmed')
console.log('SQLite and signed fixture tests passed.')
