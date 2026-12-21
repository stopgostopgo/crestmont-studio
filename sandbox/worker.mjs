import Stripe from 'stripe'
import { lineItems, total, valid, nextState, mode, sandboxReady } from './plans.mjs'

const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
const fail=status=>json({error:'Request unavailable'},status)
const initialized=new WeakMap()
async function initialize(db){
  if(!initialized.has(db)) initialized.set(db,db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS sandbox_orders (
      id TEXT PRIMARY KEY, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      plan INTEGER NOT NULL, amount INTEGER NOT NULL, brief TEXT NOT NULL,
      state TEXT NOT NULL, session TEXT UNIQUE, subscription TEXT, payment_intent TEXT,
      paid_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sandbox_events (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, created INTEGER, object_id TEXT,
      subscription TEXT, payment_intent TEXT, amount INTEGER, currency TEXT, status TEXT)`)
  ]).catch(err=>{initialized.delete(db);throw err}))
  await initialized.get(db)
}
const client=env=>new Stripe(env.STRIPE_SECRET,{
  httpClient:Stripe.createFetchHttpClient(),timeout:7000,maxNetworkRetries:0
})

async function webhook(req,env){
  const db=env.DB
  if(!sandboxReady(env))return fail(503)
  if(Number(req.headers.get('content-length'))>512000)return fail(413)
  const raw=await req.text()
  if(raw.length>512000)return fail(413)
  let event
  try {
    event=await client(env).webhooks.constructEventAsync(raw,req.headers.get('stripe-signature'),
      env.STRIPE_WEBHOOK_SECRET,300,Stripe.createSubtleCryptoProvider())
  }catch{return fail(400)}
  if(event.livemode!==false)return fail(400)
  const o=event.data.object
  const sub=o.subscription??o.parent?.subscription_details?.subscription??(o.object==='subscription'?o.id:null)
  const tasks=[]
  if(event.type.startsWith('checkout.session.')){
    if(o.metadata?.site!=='crestmout-sandbox')return json({ignored:true})
    const order=await db.prepare('SELECT * FROM sandbox_orders WHERE id=?').bind(o.metadata.order_id).first()
    if(!order)return fail(409)
    const state=nextState(order,o,event.type)
    if(!state)return fail(409)
    tasks.push(db.prepare(`UPDATE sandbox_orders SET state=?,subscription=COALESCE(?,subscription),
      payment_intent=COALESCE(?,payment_intent), paid_at=CASE WHEN ?='paid'
      THEN COALESCE(paid_at,CURRENT_TIMESTAMP) ELSE paid_at END
      WHERE id=? AND (state='pending' OR ?='paid')`)
      .bind(state,sub,o.payment_intent??null,state,order.id,state))
  }else if(!['invoice.paid','invoice.payment_failed','customer.subscription.updated',
    'customer.subscription.deleted','charge.refunded'].includes(event.type))return json({ignored:true})
  // Use a dedicated Stripe sandbox. Store provider references, never the raw event.
  tasks.push(db.prepare('INSERT OR IGNORE INTO sandbox_events VALUES(?,?,?,?,?,?,?,?,?)')
    .bind(event.id,event.type,event.created,o.id,sub,o.payment_intent??null,
      o.amount_total??o.amount_refunded??o.amount_paid??o.amount_due??null,
      o.currency??null,o.payment_status??o.status??null))
  await db.batch(tasks)
  return json({received:true})
}

async function handle(req,env){
  const {origin,pathname}=new URL(req.url)
  if(!pathname.startsWith('/api/'))return env.ASSETS.fetch(req)
  if(!env.DB)return fail(503)
  if(pathname==='/api/webhook'&&req.method==='POST'){
    if(!sandboxReady(env))return fail(503)
    await initialize(env.DB)
    return webhook(req,env)
  }
  if(req.method==='GET'&&pathname==='/api/config'){
    await initialize(env.DB)
    return json({test:true,checkout:sandboxReady(env)&&origin===env.ORIGIN})
  }
  if(req.method!=='POST'||req.headers.get('origin')!==origin||
     !req.headers.get('content-type')?.startsWith('application/json'))return fail(403)
  const route=pathname.slice(5)
  if(!['status','checkout','lead'].includes(route))return fail(404)
  if(!(await env.LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'local'})).success)return fail(429)
  if(Number(req.headers.get('content-length'))>12000)return fail(413)
  const raw=await req.text()
  if(raw.length>12000)return fail(413)
  let b
  try{b=JSON.parse(raw)}catch{return fail(400)}
  const db=env.DB
  await initialize(db)
  if(route==='status'){
    if(typeof b?.session!=='string'||!/^cs_test_[a-zA-Z0-9]{12,180}$/.test(b.session))return fail(400)
    const row=await db.prepare('SELECT state,amount FROM sandbox_orders WHERE session=?').bind(b.session).first()
    return row?json(row):fail(404)
  }
  if(!valid(b))return fail(400)
  const lead=route==='lead'
  if(!lead&&(!sandboxReady(env)||origin!==env.ORIGIN))return fail(503)
  const id=(lead?'lead-':'test-')+b.attempt
  const brief=JSON.stringify({customer:b.customer,email:b.email,project:b.project,focus:b.focus,design:b.design})
  await db.prepare('INSERT OR IGNORE INTO sandbox_orders(id,plan,amount,brief,state) VALUES(?,?,?,?,?)')
    .bind(id,b.plan,total(b.plan),brief,lead?'inquiry':'creating').run()
  const saved=await db.prepare('SELECT plan,brief,state FROM sandbox_orders WHERE id=?').bind(id).first()
  if(!saved||saved.plan!==b.plan||saved.brief!==brief)return fail(409)
  if(lead)return json({sent:true})
  if(!['creating','pending'].includes(saved.state))return fail(409)
  const metadata={order_id:id,site:'crestmout-sandbox'}
  const session=await client(env).checkout.sessions.create({
    mode:mode(b.plan),line_items:lineItems(b.plan),metadata,
    [b.plan===1?'subscription_data':'payment_intent_data']:{metadata},
    customer_email:b.email,
    success_url:origin+'/?session={CHECKOUT_SESSION_ID}',cancel_url:origin+'/?cancelled=1#pricing'
  },{idempotencyKey:id})
  if(session.livemode!==false||!session.id.startsWith('cs_test_')||
    !session.url?.startsWith('https://checkout.stripe.com/'))return fail(502)
  await db.prepare("UPDATE sandbox_orders SET session=?,state='pending' WHERE id=? AND state='creating'")
    .bind(session.id,id).run()
  const linked=await db.prepare('SELECT session,state FROM sandbox_orders WHERE id=?').bind(id).first()
  if(linked?.session!==session.id||linked.state!=='pending')return fail(409)
  return json({url:session.url})
}
export default {async fetch(req,env){
  try{return await handle(req,env)}catch{return fail(502)}
}}
