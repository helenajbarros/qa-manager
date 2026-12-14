const fs=require('fs');
const src=fs.readFileSync(process.argv[2],'utf8').replace(/\r/g,'');
const enums={},models={};
const re=/^(enum|model)\s+(\w+)\s*\{([\s\S]*?)^\}/gm;let m;
while((m=re.exec(src))){
  const body=m[3].split('\n').map(l=>l.replace(/\/\/.*$/,'').trim()).filter(Boolean);
  if(m[1]==='enum')enums[m[2]]=body;else models[m[2]]=body;
}
const tmap={String:'TEXT',Int:'INTEGER',Float:'DOUBLE PRECISION',Boolean:'BOOLEAN',DateTime:'TIMESTAMP(3)',Json:'JSONB'};
const q=s=>`"${s}"`;
let out=[];
for(const [n,v] of Object.entries(enums))out.push(`-- CreateEnum\nCREATE TYPE ${q(n)} AS ENUM (${v.map(x=>`'${x}'`).join(', ')});\n`);
const fks=[],idx=[];
for(const [name,lines] of Object.entries(models)){
  const cols=[];let pk=null;const uniques=[];
  const fields=[];
  for(const l of lines){
    if(l.startsWith('@@unique')){uniques.push(l.match(/\[(.*?)\]/)[1].split(',').map(s=>s.trim()));continue;}
    const f=l.match(/^(\w+)\s+(\w+)(\[\]|\?)?\s*(.*)$/);if(!f)continue;
    fields.push({name:f[1],type:f[2],mod:f[3]||'',attrs:f[4]});
  }
  for(const f of fields){
    const isRel=models[f.type]!==undefined;
    if(isRel){
      const r=f.attrs.match(/@relation\((?:"\w+",\s*)?fields:\s*\[(\w+)\],\s*references:\s*\[(\w+)\](?:,\s*onDelete:\s*(\w+))?/);
      if(r){
        const optional=fields.find(x=>x.name===r[1]).mod==='?';
        const del=r[3]==='Cascade'?'CASCADE':optional?'SET NULL':'RESTRICT';
        fks.push(`-- AddForeignKey\nALTER TABLE ${q(name)} ADD CONSTRAINT ${q(`${name}_${r[1]}_fkey`)} FOREIGN KEY (${q(r[1])}) REFERENCES ${q(f.type)}(${q(r[2])}) ON DELETE ${del} ON UPDATE CASCADE;\n`);
      }
      continue;
    }
    let t=enums[f.type]?q(f.type):tmap[f.type];
    if(f.mod==='[]')t+='[]';
    let c=`    ${q(f.name)} ${t}`;
    const nullable=f.mod==='?';
    if(!nullable&&f.mod!=='[]')c+=' NOT NULL';
    
    const d=f.attrs.match(/@default\((.*?)\)(?:\s|$)/);
    if(d){
      const v=d[1];
      if(v==='now()')c+=' DEFAULT CURRENT_TIMESTAMP';
      else if(v==='uuid()'){}
      else if(/^"/.test(v))c+=` DEFAULT '${v.slice(1,-1)}'`;
      else if(/^(true|false|-?\d+(\.\d+)?)$/.test(v))c+=` DEFAULT ${v}`;
      else c+=` DEFAULT '${v}'`; // enum
    }
    cols.push(c);
    if(/@id\b/.test(f.attrs))pk=f.name;
    if(/@unique\b/.test(f.attrs))idx.push(`-- CreateIndex\nCREATE UNIQUE INDEX ${q(`${name}_${f.name}_key`)} ON ${q(name)}(${q(f.name)});\n`);
  }
  for(const u of uniques)idx.push(`-- CreateIndex\nCREATE UNIQUE INDEX ${q(`${name}_${u.join('_')}_key`)} ON ${q(name)}(${u.map(q).join(', ')});\n`);
  cols.push(`\n    CONSTRAINT ${q(name+'_pkey')} PRIMARY KEY (${q(pk)})`);
  out.push(`-- CreateTable\nCREATE TABLE ${q(name)} (\n${cols.join(',\n').replace(',\n\n',',\n\n')}\n);\n`);
}
console.log([...out,...idx,...fks].join('\n'));
