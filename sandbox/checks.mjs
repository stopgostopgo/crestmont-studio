import {lineItems,mode,total,valid,sandboxReady,nextState} from './plans.mjs'
const check=(v,msg)=>{if(!v)throw Error(msg)}
const env={DB:{},STRIPE_SECRET:'sk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',ORIGIN:'https://sandbox.example.org'}
check(sandboxReady(env),'configured fixture')
for(const change of [{STRIPE_SECRET:'sk_live_fixture'},{DB:null},{STRIPE_WEBHOOK_SECRET:''},{ORIGIN:'http://example.org'}]){
  check(!sandboxReady({...env,...change}),'fail closed')
}
const input={customer:'Example',project:'example.org',email:'test@example.org',attempt:'aaaabbbb-0000-4111-aaaa-111111111111',amount:1}
for(const plan of [0,1,2]){
  check(valid({...input,plan}),'valid')
  check(!valid({...input,plan,email:'bad'}),'email')
  const amount=[20000,18000,35000][plan]
  check(total(plan)===amount,'server price')
  const items=lineItems(plan)
  check(items[0].price_data.unit_amount===[20000,15000,35000][plan],'setup')
  check(!items[0].price_data.recurring,'one-off')
  if(plan===1)check(items[1].price_data.recurring.interval==='month'&&items[1].price_data.unit_amount===3000,'recurring')
  const row={plan,amount,session:'cs_test_123'}
  const o={id:row.session,livemode:false,amount_total:amount,currency:'usd',mode:mode(plan),payment_status:'paid'}
  const result=(changes={},kind='completed')=>nextState(row,{...o,...changes},'checkout.session.'+kind)
  check(result()==='paid','paid')
  check(result({payment_status:'unpaid'})==='pending','unpaid')
  check(result({payment_status:'unpaid'},'expired')==='expired','expired')
  for(const change of [{id:'unexpected'},{livemode:true},{amount_total:1},{currency:'eur'},{mode:'setup'}]){
    check(!result(change),'reject mismatch')
  }
}
check(!valid({...input,plan:3}),'invalid plan')
console.log('Sandbox pricing, inputs, configuration and event tests passed.')
