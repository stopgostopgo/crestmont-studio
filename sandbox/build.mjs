import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
export function render(source,template){
  const scene=source.split('\n').find(line=>line.startsWith('html{--m:')&&line.includes('--scene:url(data:image/webp'))
  if(!scene||!template.includes('/* CRESTMOUT_SCENE */'))throw Error('Missing Crestmout artwork')
  return template.replace('/* CRESTMOUT_SCENE */',()=>scene)
}
const html=render(readFileSync('crestmont-studio.html','utf8'),readFileSync('sandbox/index.template.html','utf8'))
mkdirSync('sandbox/dist',{recursive:true})
writeFileSync('sandbox/dist/index.html',html)
