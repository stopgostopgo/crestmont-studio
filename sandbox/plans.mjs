const fees = [
  [['Optimize',20000]],
  [['SEO setup',15000],['Monthly SEO maintenance',3000]],
  [['Build My Website',35000]]
]
export const total=plan=>fees[plan].reduce((sum,[,amount])=>sum+amount,0)
export const mode=plan=>plan===1?'subscription':'payment'
export const lineItems=plan=>fees[plan].map(([name,unit_amount],index)=>({
  quantity:1,price_data:{currency:'usd',product_data:{name},unit_amount,
    ...(index===1?{recurring:{interval:'month'}}:{})}
}))
const field=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n
export const valid=b=>!!b&&[0,1,2].includes(b.plan)&&field(b.customer,90)
  &&field(b.email,200)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)&&field(b.project,800)
  &&typeof b.attempt==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(b.attempt)
export const sandboxReady=env=>Boolean(env.DB&&/^https:\/\/[a-z0-9.-]+$/.test(env.ORIGIN||'')
  &&env.STRIPE_SECRET?.startsWith('sk_test_')&&env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_'))
export function nextState(row,session,type){
  if(session.livemode!==false||!row.session||session.id!==row.session||session.amount_total!==row.amount||
    session.currency!=='usd'||session.mode!==mode(row.plan))return null
  const paid=session.payment_status==='paid'
  if(type==='checkout.session.completed')return paid?'paid':'pending'
  if(type==='checkout.session.async_payment_succeeded')return paid?'paid':null
  if(type==='checkout.session.async_payment_failed'&&!paid)return 'failed'
  if(type==='checkout.session.expired'&&!paid)return 'expired'
  return null
}
