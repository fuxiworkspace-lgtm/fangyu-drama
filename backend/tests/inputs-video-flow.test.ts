import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import http from 'node:http'
import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'inputs-video-flow-'))
process.env.SQLITE_PATH=path.join(dir,'db.sqlite'); process.env.HUOBAO_DATA_DIR=dir; process.env.STORAGE_PATH=path.join(dir,'static'); process.env.MYSQL_AUTO_IMPORT='false'; delete process.env.PUBLIC_BASE_URL
process.env.FFMPEG_BIN='/usr/bin/false';process.env.FFPROBE_BIN='/usr/bin/false'
const {db,schema}=await import('../src/db/index.ts')
const {generateVideo}=await import('../src/services/generation.ts')
const configRoutes=(await import('../src/routes/aiConfigs.ts')).default
const requests: {url:string,method:string,auth:string|undefined,body:any}[]=[]
const server=http.createServer(async (req,res)=>{
  const b=[]; for await(const chunk of req)b.push(chunk)
  const raw=Buffer.concat(b).toString(); requests.push({url:req.url||'',method:req.method||'',auth:req.headers.authorization,body:raw?JSON.parse(raw):null})
  if(req.url==='/v1/models'){res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({data:[{id:'seedance-2.0-mini'}]}));return}
  if(req.url==='/v1/videos' && req.method==='POST'){res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({id:'mock-task'}));return}
  if(req.url==='/v1/videos/mock-task'){res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({status:'completed'}));return}
  if(req.url==='/v1/videos/mock-task/content'){res.writeHead(200,{'Content-Type':'video/mp4'}).end(Buffer.from('000000186674797069736f6d00000000','hex'));return}
  res.writeHead(404).end()
})
await new Promise<void>(r=>server.listen(0,'127.0.0.1',r))
const url=`http://127.0.0.1:${(server.address() as any).port}/v1`
const ts=new Date().toISOString()
const config=db.insert(schema.aiServiceConfigs).values({serviceType:'video',provider:'video_inputs',name:'mock',baseUrl:url,apiKey:'test',model:'["seedance-2.0-mini"]',settings:'{"video_preset":"discount"}',createdAt:ts,updatedAt:ts}).returning().get()
const app=new Hono().route('/ai-configs',configRoutes)
after(async()=>{await new Promise<void>(r=>server.close(()=>r()));await fs.rm(dir,{recursive:true,force:true})})
test('connection probe uses models endpoint without submitting generation',async()=>{
  const res=await app.request('/ai-configs/test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({service_type:'video',provider:'video_inputs',base_url:url,model:['seedance-2.0-mini'],api_key:'test'})})
  assert.equal(res.status,200);assert.equal((await res.json() as any).data.reachable,true)
  assert.equal(requests.at(-1)?.url,'/v1/models');assert.equal(requests.at(-1)?.method,'GET')
})
test('submission polls original ID and downloads authenticated content',async()=>{
  const id=await generateVideo({prompt:'test',model:'seedance-2.0-mini',duration:4,aspectRatio:'16:9',resolution:'480p',configId:config.id,referenceImageUrls:['https://example.test/ref.png']})
  let row:any
  for(let n=0;n<300;n++){row=db.select().from(schema.sysTask).where(eq(schema.sysTask.id,id)).get();if(['completed','failed'].includes(row.status))break;await new Promise(r=>setTimeout(r,100))}
  assert.equal(row.status,'completed',row.errorMsg)
  assert.equal(row.taskId,'mock-task')
  const create=requests.find(x=>x.url==='/v1/videos'&&x.method==='POST')!
  assert.equal(create.body.preset,'discount');assert.equal(create.body.inputs[0].url,'https://example.test/ref.png')
  assert.equal(requests.find(x=>x.url==='/v1/videos/mock-task/content')?.auth,'Bearer test')
})
test('local references require a public address before submitting',async()=>{
  const before=requests.length
  await assert.rejects(generateVideo({prompt:'test',configId:config.id,referenceImageUrls:['static/uploads/ref.png']}),/PUBLIC_BASE_URL/)
  assert.equal(requests.length,before)
})
