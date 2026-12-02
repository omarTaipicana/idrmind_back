'use strict';
const fs=require('node:fs'); const path=require('node:path'); const crypto=require('node:crypto');
require('dotenv').config();
const checksumOf=sql=>crypto.createHash('sha256').update(sql).digest('hex');
const status=process.argv.includes('--status');
const dir=path.join(__dirname,'..','migrations');
async function main(){
 const env=require('../src/utils/environment'); env.validateEnvironment();
 if (!env.isLocal() && !status && process.env.CONFIRM_PRODUCTION_MIGRATION!=='YES') throw Error('Producción requiere CONFIRM_PRODUCTION_MIGRATION=YES');
 const db=require('../src/utils/connection');
 try { await db.authenticate();
 const files=fs.readdirSync(dir).filter(f=>/^\d.*\.sql$/i.test(f)).sort();
 await db.transaction(async transaction=>{
 const q=(sql,replacements={})=>db.query(sql,{transaction,replacements});
 await q('SELECT pg_advisory_xact_lock(731920260)');
 const [[meta]]=await q("SELECT to_regclass('schema_migrations') AS present");
 if (!status) await q('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum varchar(64) NOT NULL, executed_at timestamptz NOT NULL DEFAULT now())');
 const [applied]=meta.present||!status?await q('SELECT name,checksum FROM schema_migrations'):[[]];
 const known=new Map(applied.map(x=>[x.name,x.checksum]));
 for(const name of files){
 const sql=fs.readFileSync(path.join(dir,name),'utf8'); const normalized=sql.replace(/\r\n/g,'\n'); const checksum=checksumOf(normalized);
 if(known.has(name)){if(![checksum,checksumOf(sql),checksumOf(normalized.replace(/\n/g,'\r\n'))].includes(known.get(name)))throw Error('Checksum distinto: '+name); console.log('Aplicada: '+name);continue;}
 if(name<'20261202_rbac_foundation.sql'){console.log('Histórica sin registro; verificar por separado: '+name);continue;}
 if(status){console.log('Pendiente: '+name);continue;}
 await q(sql); await q('INSERT INTO schema_migrations(name,checksum) VALUES (:name,:checksum)',{name,checksum}); console.log('Preparada: '+name);
 }
 }); if(!status)console.log('Transacción confirmada.');
 } finally {await db.close();}
}
main().catch(e=>{console.error('Migración detenida:',e.message);process.exitCode=1;});
